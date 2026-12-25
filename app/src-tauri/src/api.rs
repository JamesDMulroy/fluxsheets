use axum::{
    extract::{DefaultBodyLimit, Json, Query, Request, State},
    http::{HeaderValue, Method, StatusCode},
    middleware::{self, Next},
    response::IntoResponse,
    routing::{get, post},
    Router,
};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use subtle::ConstantTimeEq;
use tauri::{AppHandle, Emitter};
use tokio::sync::oneshot;
use tower_http::cors::CorsLayer;

// ─── Per-session auth token ─────────────────────────────────────
static API_TOKEN: std::sync::OnceLock<String> = std::sync::OnceLock::new();

/// Generate a 256-bit API token from the OS CSPRNG (was a weak SystemTime+pid PRNG — B6).
fn generate_token() -> String {
    let mut bytes = [0u8; 32];
    getrandom::getrandom(&mut bytes).expect("OS CSPRNG unavailable");
    bytes
        .iter()
        .map(|b| format!("{:02x}", b))
        .collect::<String>()
}

fn get_or_init_token() -> &'static str {
    API_TOKEN.get_or_init(generate_token)
}

/// IPC command: return the in-memory session API token. With the world-readable
/// `%TEMP%\fluxsheets-api-token` file removed, this is the sole in-process retrieval
/// path an operator uses to authenticate against the opt-in local REST server
/// (`X-Api-Token` header). Never writes the token to disk.
#[tauri::command]
pub fn get_api_token() -> String {
    get_or_init_token().to_string()
}

async fn auth_middleware(req: Request, next: Next) -> impl IntoResponse {
    let path = req.uri().path().to_string();
    if path == "/health" || path == "/api/health" {
        return next.run(req).await;
    }
    let token = get_or_init_token();
    let provided = req
        .headers()
        .get("x-api-token")
        .map(|v| v.as_bytes())
        .unwrap_or(b"");
    // Constant-time compare (length isn't secret, so the length gate short-circuit is fine).
    let ok =
        provided.len() == token.as_bytes().len() && bool::from(provided.ct_eq(token.as_bytes()));
    if ok {
        next.run(req).await
    } else {
        (
            StatusCode::UNAUTHORIZED,
            "Missing or invalid X-Api-Token header",
        )
            .into_response()
    }
}

const API_PORT: u16 = 18428;

#[derive(Deserialize)]
struct ApiRequest {
    /// The caller's own JSON-RPC id: string, number or null. Echoed back verbatim and
    /// never used as a registry key (the bridge mints its own internal u64), so it is
    /// kept as a raw `Value` instead of being forced to `u64`.
    #[serde(default)]
    id: serde_json::Value,
    method: String,
    params: Option<serde_json::Value>,
}

#[derive(Serialize)]
struct ApiResponse {
    id: serde_json::Value,
    result: Option<serde_json::Value>,
    error: Option<String>,
}

/// Shared oneshot request/response registry for the HTTP <-> webview bridge (B5-full).
///
/// Each named/generic REST route generates a request id, parks a `oneshot::Sender`
/// here, emits `api-request {id, method, params}` to the frontend, and awaits the
/// matching reply. The frontend answers by invoking the `api_respond` IPC command,
/// which pops the sender by id and resolves the awaiting HTTP handler. This turns the
/// former fire-and-forget dispatch into a real request/response round-trip so reads
/// (e.g. GET /api/state) return the frontend's actual state instead of a dispatch ack.
#[derive(Default)]
pub struct ApiBridge {
    pending: Mutex<HashMap<u64, oneshot::Sender<serde_json::Value>>>,
    next_id: AtomicU64,
}

/// Hard cap on concurrently-parked HTTP requests. The endpoint is loopback + token-gated,
/// but an authenticated caller could otherwise pile up parked requests during the 10s
/// window; past the cap we load-shed rather than grow the map without bound.
const MAX_PENDING_REQUESTS: usize = 1024;

/// Removes its pending-registry entry on drop, so a cancelled/dropped `emit_action`
/// future cannot leak its oneshot sender in the map. `tokio::time::timeout` only governs
/// the wrapped receiver; if the OUTER future is dropped (client disconnect, task abort)
/// the timeout/error branches never run — this Drop is the guarantee that covers that gap.
/// On the success path `api_respond` has already removed the entry; the extra remove is a
/// harmless no-op.
struct PendingGuard {
    bridge: Arc<ApiBridge>,
    id: u64,
}

impl Drop for PendingGuard {
    fn drop(&mut self) {
        if let Ok(mut pending) = self.bridge.pending.lock() {
            pending.remove(&self.id);
        }
    }
}

/// IPC command the frontend bridge calls to answer a parked HTTP request. `response`
/// is the full `ApiResponse` envelope (`{id, result, error}`). Popping an unknown id
/// (e.g. a stale/timed-out request) is a harmless no-op — it must NOT error, so probes
/// and late replies resolve cleanly.
#[tauri::command]
pub fn api_respond(bridge: tauri::State<'_, Arc<ApiBridge>>, id: u64, response: serde_json::Value) {
    resolve_pending(&bridge, id, response);
}

/// The whole body of the `api_respond` IPC command, split out so the pop-and-resolve
/// logic can be exercised directly by tests (a `tauri::State` wrapper cannot be built
/// outside a running Tauri app). The command above is now a one-line forwarder.
pub(crate) fn resolve_pending(bridge: &ApiBridge, id: u64, response: serde_json::Value) {
    if let Ok(mut pending) = bridge.pending.lock() {
        if let Some(tx) = pending.remove(&id) {
            let _ = tx.send(response);
        }
    }
}

/// The single event-emission boundary between the HTTP server and the webview bridge.
/// Production is the real Tauri `AppHandle` (`TauriEmitter`); tests substitute a fake so
/// the REAL pending registry, oneshot round-trip, timeout, cap and envelope parsing can be
/// driven without a live webview. Nothing else about the bridge is faked.
pub(crate) trait ActionEmitter: Send + Sync + 'static {
    fn emit_api_request(&self, payload: String) -> Result<(), String>;
}

struct TauriEmitter(AppHandle);

impl ActionEmitter for TauriEmitter {
    fn emit_api_request(&self, payload: String) -> Result<(), String> {
        self.0
            .emit("api-request", payload)
            .map_err(|e| format!("Failed to emit event: {}", e))
    }
}

struct AppState {
    emitter: Arc<dyn ActionEmitter>,
    bridge: Arc<ApiBridge>,
}

// ─── Query / body types for named routes ────────────────────────
#[derive(Deserialize)]
struct CellRangeQuery {
    range: String,
}

#[derive(Deserialize)]
struct SetCellsBody {
    cells: serde_json::Value,
}

#[derive(Deserialize)]
struct FormulaBody {
    formula: String,
    context: Option<serde_json::Value>,
}

// ─── Helper: emit an action to the frontend bridge and await its reply ─
//
// B5-full: registers a oneshot receiver, emits `api-request {id, method, params}`
// (NOTE the key is `method`, matching bridge.ts `req.method` — the old `action` key
// left every named route dispatching to `undefined`), then awaits the frontend's
// `api_respond` reply with a 10s timeout. Returns the frontend's real `result` value
// (unwrapped from the ApiResponse envelope) so HTTP handlers return actual state;
// surfaces a frontend `error` or a timeout as `Err` (mapped to a 500 envelope).
async fn emit_action(
    state: &AppState,
    action: &str,
    params: serde_json::Value,
) -> Result<serde_json::Value, String> {
    let id = state.bridge.next_id.fetch_add(1, Ordering::Relaxed);
    let (tx, rx) = oneshot::channel::<serde_json::Value>();
    {
        let mut pending = state
            .bridge
            .pending
            .lock()
            .map_err(|e| format!("bridge registry poisoned: {}", e))?;
        if pending.len() >= MAX_PENDING_REQUESTS {
            return Err("too many in-flight API requests; try again shortly".to_string());
        }
        pending.insert(id, tx);
    }
    // From here, this guard removes the registry entry on EVERY exit — normal return,
    // early `?`, timeout, or the outer future being dropped/cancelled. Must outlive the await.
    let _guard = PendingGuard {
        bridge: state.bridge.clone(),
        id,
    };

    let payload = serde_json::json!({
        "id": id,
        "method": action,
        "params": params,
    });
    state.emitter.emit_api_request(payload.to_string())?;

    match tokio::time::timeout(Duration::from_secs(10), rx).await {
        Ok(Ok(response)) => {
            // ApiResponse envelope: { id, result?, error? }. Only a well-formed envelope
            // may be reported as success — anything else is a frontend/bridge defect and
            // must surface as an error, never as a silent `Null` "result".
            let envelope = response
                .as_object()
                .ok_or_else(|| "frontend reply was not a JSON object".to_string())?;
            // The id is REQUIRED and must be the unsigned integer we parked. A missing or
            // wrongly-typed id means we cannot attribute this reply to this request.
            match envelope.get("id").and_then(|v| v.as_u64()) {
                Some(rid) if rid == id => {}
                Some(_) => return Err("frontend reply id did not match the request".to_string()),
                None => return Err("frontend reply had no usable request id".to_string()),
            }
            // A present, non-null error is failure and wins over any accompanying result.
            if let Some(err) = envelope.get("error") {
                if !err.is_null() {
                    let msg = err
                        .as_str()
                        .map(|s| s.to_string())
                        .unwrap_or_else(|| err.to_string());
                    return Err(msg);
                }
            }
            // Otherwise a `result` key must be PRESENT; its value may legitimately be
            // JSON null (e.g. "no selection"). Absent entirely, the frontend answered
            // nothing usable.
            match envelope.get("result") {
                Some(result) => Ok(result.clone()),
                None => Err("frontend reply carried neither a result nor an error".to_string()),
            }
        }
        // Sender dropped without answering (e.g. frontend bridge unavailable).
        Ok(Err(_)) => Err("frontend bridge closed the request without responding".to_string()),
        // Timed out. (Guard removes the parked sender on drop.)
        Err(_) => Err("frontend did not respond within 10s".to_string()),
    }
}

// ─── Generic JSON-RPC route (backward compat) ───────────────────
//
// Runs the SAME bounded round-trip as every named route: `emit_action` parks a oneshot
// in the bridge registry, emits `api-request`, and awaits the frontend's `api_respond`
// reply with a 10s timeout and guaranteed registry cleanup. It used to emit and return
// `{"status":"dispatched"}` immediately, so callers (including the MCP server's generic
// dispatch path) were told every action succeeded even when the frontend failed, never
// answered, or was never listening.
//
// The caller's JSON-RPC `id` is echoed back untouched; the bridge keeps its own
// monotonic internal id on the wire so two callers reusing the same `id` cannot collide
// in the pending registry. Missing `params` becomes `{}`, matching what `bridge.ts`
// expects to read off `req.params`.
async fn generic_api(
    State(state): State<Arc<AppState>>,
    Json(req): Json<ApiRequest>,
) -> impl IntoResponse {
    let params = req.params.unwrap_or_else(|| serde_json::json!({}));
    match emit_action(&state, &req.method, params).await {
        Ok(result) => (
            StatusCode::OK,
            Json(ApiResponse {
                id: req.id,
                result: Some(result),
                error: None,
            }),
        ),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(ApiResponse {
                id: req.id,
                result: None,
                error: Some(e),
            }),
        ),
    }
}

// ─── Named route handlers ───────────────────────────────────────
async fn list_sheets(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    match emit_action(&state, "list_sheets", serde_json::json!({})).await {
        Ok(result) => (
            StatusCode::OK,
            Json(serde_json::json!({ "result": result })),
        ),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e })),
        ),
    }
}

async fn get_cells(
    State(state): State<Arc<AppState>>,
    Query(q): Query<CellRangeQuery>,
) -> impl IntoResponse {
    match emit_action(&state, "get_cells", serde_json::json!({ "range": q.range })).await {
        Ok(result) => (
            StatusCode::OK,
            Json(serde_json::json!({ "result": result })),
        ),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e })),
        ),
    }
}

async fn set_cells(
    State(state): State<Arc<AppState>>,
    Json(body): Json<SetCellsBody>,
) -> impl IntoResponse {
    match emit_action(
        &state,
        "set_cells",
        serde_json::json!({ "cells": body.cells }),
    )
    .await
    {
        Ok(result) => (
            StatusCode::OK,
            Json(serde_json::json!({ "result": result })),
        ),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e })),
        ),
    }
}

async fn get_selection(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    match emit_action(&state, "get_selection", serde_json::json!({})).await {
        Ok(result) => (
            StatusCode::OK,
            Json(serde_json::json!({ "result": result })),
        ),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e })),
        ),
    }
}

async fn evaluate_formula(
    State(state): State<Arc<AppState>>,
    Json(body): Json<FormulaBody>,
) -> impl IntoResponse {
    let params = serde_json::json!({
        "formula": body.formula,
        "context": body.context,
    });
    match emit_action(&state, "evaluate_formula", params).await {
        Ok(result) => (
            StatusCode::OK,
            Json(serde_json::json!({ "result": result })),
        ),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": e })),
        ),
    }
}

pub async fn start_server(handle: AppHandle, bridge: Arc<ApiBridge>) {
    // Initialize the session token. It stays in-memory (OnceLock) and is NEVER written to a
    // world-readable file — a %TEMP%\fluxsheets-api-token file let any same-user process read it
    // and drive the authed REST API. Operators that enable the API retrieve the token in-process.
    let _ = get_or_init_token();

    let state = Arc::new(AppState {
        emitter: Arc::new(TauriEmitter(handle)),
        bridge,
    });

    let cors = CorsLayer::new()
        .allow_origin([
            "http://localhost:1427".parse::<HeaderValue>().unwrap(),
            "http://tauri.localhost".parse::<HeaderValue>().unwrap(),
            "https://tauri.localhost".parse::<HeaderValue>().unwrap(),
        ])
        .allow_methods([
            Method::GET,
            Method::POST,
            Method::PUT,
            Method::DELETE,
            Method::OPTIONS,
        ])
        // Only the headers the API actually uses (was: Any — B6).
        .allow_headers([
            axum::http::header::CONTENT_TYPE,
            axum::http::HeaderName::from_static("x-api-token"),
        ]);

    let app = Router::new()
        // Generic JSON-RPC endpoint (kept for backward compat)
        .route("/api", post(generic_api))
        // ── Named REST routes ──────────────────────────────────
        .route("/api/sheets", get(list_sheets))
        .route("/api/cells", get(get_cells).post(set_cells))
        .route("/api/selection", get(get_selection))
        .route("/api/formula/evaluate", post(evaluate_formula))
        // ── Extended REST routes (S142) ──────────────────────
        .route("/api/sheets/active", get({
            let state = state.clone();
            move || { let state = state.clone(); async move {
                match emit_action(&state, "get_active_sheet", serde_json::json!({})).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/stats", get({
            let state = state.clone();
            move || { let state = state.clone(); async move {
                match emit_action(&state, "get_stats", serde_json::json!({})).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/undo", post({
            let state = state.clone();
            move || { let state = state.clone(); async move {
                match emit_action(&state, "undo", serde_json::json!({})).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/redo", post({
            let state = state.clone();
            move || { let state = state.clone(); async move {
                match emit_action(&state, "redo", serde_json::json!({})).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/sort", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "sort_column", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/charts", get({
            let state = state.clone();
            move || { let state = state.clone(); async move {
                match emit_action(&state, "get_charts", serde_json::json!({})).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/named-ranges", get({
            let state = state.clone();
            move || { let state = state.clone(); async move {
                match emit_action(&state, "get_named_ranges", serde_json::json!({})).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/named-ranges/upsert", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                let action = if body.get("existing").and_then(|value| value.as_bool()).unwrap_or(false) { "update_named_range" } else { "define_named_range" };
                match emit_action(&state, action, body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/named-ranges/remove", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "remove_named_range", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/import/queries", get({
            let state = state.clone();
            move || { let state = state.clone(); async move {
                match emit_action(&state, "get_import_queries", serde_json::json!({})).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }).post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "save_import_query", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/import/queries/delete", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "delete_import_query", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/import/preview", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "preview_import_pipeline", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/import/xlsm-inspect", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "inspect_vba_project", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/summary", get({
            let state = state.clone();
            move || { let state = state.clone(); async move {
                match emit_action(&state, "get_selection_summary", serde_json::json!({})).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/settings", get({
            let state = state.clone();
            move || { let state = state.clone(); async move {
                match emit_action(&state, "get_settings", serde_json::json!({})).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/find", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "find", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/goal-seek", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "goal_seek", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        // ── Solver ─────────────────────────────────────────────
        .route("/api/solver", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "solver_run", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    // A rejected body is the CALLER'S error, so it answers 400 —
                    // see `solver_error_status`.
                    Err(e) => (solver_error_status(&e), Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        // ── Scenarios ─────────────────────────────────────────
        .route("/api/scenarios", get({
            let state = state.clone();
            move || { let state = state.clone(); async move {
                match emit_action(&state, "get_scenarios", serde_json::json!({})).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }).post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "add_scenario", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        // ── Protection ────────────────────────────────────────
        .route("/api/protection", get({
            let state = state.clone();
            move || { let state = state.clone(); async move {
                match emit_action(&state, "get_protection", serde_json::json!({})).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }).post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "set_protection", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        // ── Slicers ───────────────────────────────────────────
        .route("/api/slicers", get({
            let state = state.clone();
            move || { let state = state.clone(); async move {
                match emit_action(&state, "get_slicers", serde_json::json!({})).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }).post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "add_slicer", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        // ── Macros ────────────────────────────────────────────
        .route("/api/macros/start", post({
            let state = state.clone();
            move || { let state = state.clone(); async move {
                match emit_action(&state, "start_macro_recording", serde_json::json!({})).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/macros/stop", post({
            let state = state.clone();
            move || { let state = state.clone(); async move {
                match emit_action(&state, "stop_macro_recording", serde_json::json!({})).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/macros/run", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "run_macro", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        // ── Validation ────────────────────────────────────────
        .route("/api/validation", get({
            let state = state.clone();
            move || { let state = state.clone(); async move {
                match emit_action(&state, "get_validation_rules", serde_json::json!({})).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }).post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "add_validation_rule", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        // ── Conditional Formatting ────────────────────────────
        .route("/api/conditional-formats", get({
            let state = state.clone();
            move || { let state = state.clone(); async move {
                match emit_action(&state, "get_conditional_formats", serde_json::json!({})).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }).post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "add_conditional_format", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        // ── Import/Export ─────────────────────────────────────
        .route("/api/export/csv", post({
            let state = state.clone();
            move || { let state = state.clone(); async move {
                match emit_action(&state, "export_csv", serde_json::json!({})).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/file/new", post({
            let state = state.clone();
            move || { let state = state.clone(); async move {
                match emit_action(&state, "new_file", serde_json::json!({})).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/file/save", post({
            let state = state.clone();
            move || { let state = state.clone(); async move {
                match emit_action(&state, "save", serde_json::json!({})).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/file/info", get({
            let state = state.clone();
            move || { let state = state.clone(); async move {
                match emit_action(&state, "get_file_info", serde_json::json!({})).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        // ── Freeze Panes ──────────────────────────────────────
        .route("/api/freeze", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                let (rows, cols) = match parse_freeze_counts(&body) {
                    Ok(c) => c,
                    Err(e) => return (StatusCode::BAD_REQUEST, Json(serde_json::json!({ "error": e }))),
                };
                // Both halves must succeed. Propagate a rows failure instead of silently
                // returning 200 for a half-applied freeze (B5-full made emit_action's
                // Result real, so ignoring the first one is now a partial-success bug).
                let result = async {
                    emit_action(&state, "set_frozen_rows", serde_json::json!({ "count": rows })).await?;
                    emit_action(&state, "set_frozen_cols", serde_json::json!({ "count": cols })).await
                }.await;
                match result {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        // ── Comments ──────────────────────────────────────────
        .route("/api/comments", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "set_comment", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        // ── Clipboard ─────────────────────────────────────────
        .route("/api/clipboard/copy", post({
            let state = state.clone();
            move || { let state = state.clone(); async move {
                match emit_action(&state, "copy", serde_json::json!({})).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/clipboard/paste", post({
            let state = state.clone();
            move || { let state = state.clone(); async move {
                match emit_action(&state, "paste", serde_json::json!({})).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        // ── Pivots ────────────────────────────────────────────
        .route("/api/pivots", get({
            let state = state.clone();
            move || { let state = state.clone(); async move {
                match emit_action(&state, "get_pivot_configs", serde_json::json!({})).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        // ── Sheets Management ─────────────────────────────────
        .route("/api/sheets/add", post({
            let state = state.clone();
            move || { let state = state.clone(); async move {
                match emit_action(&state, "add_sheet", serde_json::json!({})).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/sheets/rename", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "rename_sheet", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/sheets/duplicate", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "duplicate_sheet", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/sheets/delete", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "delete_sheet", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        // ── Structure ─────────────────────────────────────────
        .route("/api/rows/insert", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "insert_rows", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/rows/delete", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "delete_rows", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/cols/insert", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "insert_cols", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/cols/delete", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "delete_cols", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        // ── Hide/Unhide ──────────────────────────────────────
        .route("/api/rows/hide", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "hide_rows", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/rows/unhide", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "unhide_rows", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/cols/hide", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "hide_cols", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/cols/unhide", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "unhide_cols", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        // ── Auto-fit ─────────────────────────────────────────
        .route("/api/cols/autofit", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "auto_fit_col", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/rows/autofit", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "auto_fit_row", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        // ── Format Painter ───────────────────────────────────
        .route("/api/format-painter/copy", post({
            let state = state.clone();
            move || { let state = state.clone(); async move {
                match emit_action(&state, "copy_format_painter", serde_json::json!({})).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/format-painter/apply", post({
            let state = state.clone();
            move || { let state = state.clone(); async move {
                match emit_action(&state, "apply_format_painter", serde_json::json!({})).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        // ── Subtotals ────────────────────────────────────────
        .route("/api/subtotals", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "insert_subtotals", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/subtotals/remove", post({
            let state = state.clone();
            move || { let state = state.clone(); async move {
                match emit_action(&state, "remove_subtotals", serde_json::json!({})).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        // ── Text to Columns ──────────────────────────────────
        .route("/api/text-to-columns", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "text_to_columns", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        // ── Auto-fill ────────────────────────────────────────
        .route("/api/auto-fill", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "auto_fill", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        // ── Sheet Tab Color ──────────────────────────────────
        .route("/api/sheets/tab-color", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "set_tab_color", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        // ── Sheet Reorder ────────────────────────────────────
        .route("/api/sheets/reorder", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "reorder_sheet", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        // ── Formula Auditing ─────────────────────────────────
        .route("/api/formula/precedents", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "trace_precedents", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/formula/dependents", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "trace_dependents", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        // ── Recalc ───────────────────────────────────────────
        .route("/api/recalc", post({
            let state = state.clone();
            move || { let state = state.clone(); async move {
                match emit_action(&state, "recalc_all", serde_json::json!({})).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        // ── Page Breaks ──────────────────────────────────────
        .route("/api/page-breaks/add", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "add_page_break", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/page-breaks/remove", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "remove_page_break", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        // ── Pivot Refresh/Delete ─────────────────────────────
        .route("/api/pivots/refresh", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "refresh_pivot", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/pivots/delete", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "delete_pivot", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        // ── Slicer Selection ─────────────────────────────────
        .route("/api/slicers/select", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "update_slicer_selection", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        // ── Slicer Delete ────────────────────────────────────
        .route("/api/slicers/delete", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "remove_slicer", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        // ── Filter ─────────────────────────────────────────────
        .route("/api/filter", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "apply_filter", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/filter/clear", post({
            let state = state.clone();
            move || { let state = state.clone(); async move {
                match emit_action(&state, "clear_filter", serde_json::json!({})).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        // ── State ─────────────────────────────────────────────
        .route("/api/state", get({
            let state = state.clone();
            move || { let state = state.clone(); async move {
                match emit_action(&state, "get_state", serde_json::json!({})).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        // ── Protection (S9) ──────────────────────────────────────
        .route("/api/protection/sheet", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "protection:sheet", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/protection/workbook", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "protection:workbook", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/protection/cell-lock", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "protection:cell_lock", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        // ── Track Changes (S9) ──────────────────────────────────
        .route("/api/track-changes/toggle", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "track_changes:toggle", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/track-changes/list", get({
            let state = state.clone();
            move || { let state = state.clone(); async move {
                match emit_action(&state, "track_changes:list", serde_json::json!({})).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/track-changes/accept", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "track_changes:accept", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/track-changes/reject", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "track_changes:reject", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        // ── ODS Import/Export (S9) ──────────────────────────────
        .route("/api/ods/import", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "ods:import", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        .route("/api/ods/export", post({
            let state = state.clone();
            move |Json(body): Json<serde_json::Value>| { let state = state.clone(); async move {
                match emit_action(&state, "ods:export", body).await {
                    Ok(r) => (StatusCode::OK, Json(serde_json::json!({ "result": r }))),
                    Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(serde_json::json!({ "error": e }))),
                }
            }}
        }))
        // Licensing and the demo /v1/pro route were removed (the app is free). AI data analysis runs in the
        // frontend (src/lib/aiDataAnalysis.ts) with the user's own key.
        // ── Health ─────────────────────────────────────────────
        .route("/health", get(|| async {
            Json(serde_json::json!({"status": "ok", "app": "FluxSheets", "version": env!("CARGO_PKG_VERSION")}))
        }))
        .route("/api/health", get(|| async {
            Json(serde_json::json!({"status": "ok", "app": "FluxSheets", "version": env!("CARGO_PKG_VERSION")}))
        }))
        .with_state(state)
        .layer(middleware::from_fn(auth_middleware))
        // Cap request bodies at 2 MiB — spreadsheet payloads are small; this bounds
        // memory use and denies oversized-body DoS on the (opt-in) local surface.
        .layer(DefaultBodyLimit::max(2 * 1024 * 1024))
        .layer(cors);

    let addr = std::net::SocketAddr::from(([127, 0, 0, 1], API_PORT));
    // The port is fixed; another program (or a second FluxSheets) may hold it. That must
    // not take the app down: log it and run without the optional local API.
    let listener = match tokio::net::TcpListener::bind(addr).await {
        Ok(l) => l,
        Err(e) => {
            eprintln!("{}", bind_failure_message(API_PORT, &e));
            return;
        }
    };
    println!(
        "FluxSheets API server listening on http://127.0.0.1:{}",
        API_PORT
    );
    if let Err(e) = axum::serve(listener, app).await {
        eprintln!("FluxSheets API server stopped: {e}");
    }
}

fn bind_failure_message(port: u16, e: &std::io::Error) -> String {
    format!("FluxSheets local API not started: port {port} is unavailable ({e}). The app works without it.")
}

/// Largest freeze the grid supports (Excel's sheet limits).
const MAX_FREEZE_ROWS: u64 = 1_048_576;
const MAX_FREEZE_COLS: u64 = 16_384;

/// Read `rows` / `cols` for /api/freeze. An absent key means 0 (unfreeze that axis), but at
/// least one must be given; a present value must be a whole number within the sheet limits.
fn parse_freeze_counts(body: &serde_json::Value) -> Result<(u32, u32), String> {
    fn one(body: &serde_json::Value, key: &str, max: u64) -> Result<Option<u32>, String> {
        match body.get(key) {
            None | Some(serde_json::Value::Null) => Ok(None),
            Some(v) => match v.as_u64() {
                Some(n) if n <= max => Ok(Some(n as u32)),
                _ => Err(format!("\"{key}\" must be a whole number from 0 to {max}")),
            },
        }
    }
    let rows = one(body, "rows", MAX_FREEZE_ROWS)?;
    let cols = one(body, "cols", MAX_FREEZE_COLS)?;
    if rows.is_none() && cols.is_none() {
        return Err("give \"rows\" and/or \"cols\"".to_string());
    }
    Ok((rows.unwrap_or(0), cols.unwrap_or(0)))
}

/// Prefix the frontend bridge tags a `solver_run` VALIDATION failure with.
///
/// The bridge protocol only carries `{ id, result }` or `{ id, error }`, and
/// every bridge error otherwise maps to HTTP 500. A malformed solver body is the
/// caller's mistake, not the server's, so `/api/solver` looks for this exact
/// marker and answers 400 instead. Must stay byte-identical to
/// `SOLVER_BAD_REQUEST_PREFIX` in `app/src/api/bridge.ts`;
/// `solver_bad_request_prefix_matches_the_bridge` pins that by reading the
/// TypeScript source rather than trusting the comment.
pub(crate) const SOLVER_BAD_REQUEST_PREFIX: &str = "invalid solver request: ";

/// A rejected solver body is the caller's error (400); anything else that goes
/// wrong on the way to a solve is ours (500).
fn solver_error_status(error: &str) -> StatusCode {
    if error.contains(SOLVER_BAD_REQUEST_PREFIX) {
        StatusCode::BAD_REQUEST
    } else {
        StatusCode::INTERNAL_SERVER_ERROR
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn freeze_counts_reject_missing_fractional_negative_and_oversized_values() {
        use serde_json::json;
        assert_eq!(super::parse_freeze_counts(&json!({ "rows": 2, "cols": 1 })), Ok((2, 1)));
        assert_eq!(super::parse_freeze_counts(&json!({ "rows": 3 })), Ok((3, 0)));
        assert!(super::parse_freeze_counts(&json!({})).is_err(), "nothing given");
        assert!(super::parse_freeze_counts(&json!({ "rows": "2" })).is_err());
        assert!(super::parse_freeze_counts(&json!({ "rows": 1.5 })).is_err());
        assert!(super::parse_freeze_counts(&json!({ "rows": -1 })).is_err());
        assert!(super::parse_freeze_counts(&json!({ "rows": 4_294_967_297u64 })).is_err(), "no u32 truncation");
        assert!(super::parse_freeze_counts(&json!({ "cols": 16_385 })).is_err());
    }

    #[test]
    fn a_taken_port_is_reported_not_a_panic() {
        let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
        rt.block_on(async {
            let held = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            let port = held.local_addr().unwrap().port();
            let err = tokio::net::TcpListener::bind(("127.0.0.1", port)).await.unwrap_err();
            let msg = super::bind_failure_message(port, &err);
            assert!(msg.contains(&port.to_string()) && msg.contains("works without it"));
        });
    }

    use super::generate_token;

    #[test]
    fn token_is_256bit_hex_and_unique() {
        let a = generate_token();
        let b = generate_token();
        assert_eq!(a.len(), 64, "256-bit token = 64 hex chars");
        assert!(
            a.chars().all(|c| c.is_ascii_hexdigit()),
            "token must be hex"
        );
        assert_ne!(
            a, b,
            "CSPRNG tokens must differ across calls (was deterministic-ish pre-fix)"
        );
    }
}

#[cfg(test)]
mod generic_api_tests {
    //! Behavioral tests for the backward-compatible generic `POST /api` route.
    //!
    //! These drive the REAL bridge machinery — the `ApiBridge` pending registry, the
    //! `oneshot` round-trip, `resolve_pending` (the whole body of the `api_respond` IPC
    //! command), the 10s timeout, the `MAX_PENDING_REQUESTS` load shed and the
    //! `ApiResponse` envelope parsing. Only the event-emission boundary
    //! (`ActionEmitter`) is substituted, because emitting to a webview needs a live
    //! Tauri app; everything the bug lived in is exercised for real.

    use super::*;
    use axum::body::to_bytes;

    /// The marker is a cross-language contract, so it is pinned against the
    /// TypeScript source rather than against a comment.
    #[test]
    fn solver_bad_request_prefix_matches_the_bridge() {
        let bridge = include_str!("../../src/api/bridge.ts");
        let declaration =
            format!("export const SOLVER_BAD_REQUEST_PREFIX = \"{SOLVER_BAD_REQUEST_PREFIX}\";");
        assert!(
            bridge.contains(&declaration),
            "bridge.ts must declare exactly: {declaration}"
        );
    }

    /// Stands in for `TauriEmitter`: records the payload the bridge would have sent to
    /// the webview, or fails the emit when `fail` is set.
    struct FakeEmitter {
        sent: Mutex<Vec<serde_json::Value>>,
        fail: bool,
    }

    impl ActionEmitter for FakeEmitter {
        fn emit_api_request(&self, payload: String) -> Result<(), String> {
            if self.fail {
                return Err("Failed to emit event: webview gone".to_string());
            }
            let parsed: serde_json::Value =
                serde_json::from_str(&payload).expect("emitted payload must be JSON");
            self.sent.lock().unwrap().push(parsed);
            Ok(())
        }
    }

    impl FakeEmitter {
        fn emitted(&self) -> Vec<serde_json::Value> {
            self.sent.lock().unwrap().clone()
        }
    }

    struct Harness {
        state: Arc<AppState>,
        bridge: Arc<ApiBridge>,
        emitter: Arc<FakeEmitter>,
    }

    fn harness_with(fail_emit: bool) -> Harness {
        let bridge = Arc::new(ApiBridge::default());
        let emitter = Arc::new(FakeEmitter {
            sent: Mutex::new(Vec::new()),
            fail: fail_emit,
        });
        let state = Arc::new(AppState {
            emitter: emitter.clone(),
            bridge: bridge.clone(),
        });
        Harness {
            state,
            bridge,
            emitter,
        }
    }

    fn harness() -> Harness {
        harness_with(false)
    }

    async fn call(
        state: &Arc<AppState>,
        body: serde_json::Value,
    ) -> (StatusCode, serde_json::Value) {
        let req: ApiRequest = serde_json::from_value(body).expect("valid ApiRequest");
        let resp = generic_api(State(state.clone()), Json(req))
            .await
            .into_response();
        let status = resp.status();
        let bytes = to_bytes(resp.into_body(), 256 * 1024).await.expect("body");
        (status, serde_json::from_slice(&bytes).expect("JSON body"))
    }

    /// Wait until the bridge has emitted `n` requests, then return them. Bounded so a
    /// regression cannot hang the suite.
    async fn wait_for_emits(emitter: &FakeEmitter, n: usize) -> Vec<serde_json::Value> {
        for _ in 0..2000 {
            let sent = emitter.emitted();
            if sent.len() >= n {
                return sent;
            }
            tokio::time::sleep(Duration::from_millis(1)).await;
        }
        panic!("bridge never emitted {} api-request event(s)", n);
    }

    fn pending_len(bridge: &ApiBridge) -> usize {
        bridge.pending.lock().unwrap().len()
    }

    /// Drive `generic_api` on a current-thread runtime.
    fn call_blocking(
        state: &Arc<AppState>,
        body: serde_json::Value,
    ) -> (StatusCode, serde_json::Value) {
        tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .expect("runtime")
            .block_on(call(state, body))
    }

    // ── Solver route dispatches for every caller ────────────────────────────────

    #[test]
    fn solver_route_dispatches_without_any_tier() {
        let h = harness_with(true);
        let (status, body) = call_blocking(&h.state, serde_json::json!({
            "id": 1, "method": "solver_run", "params": {},
        }));
        // The emitter is made to fail, so reaching it (its own error comes back) proves the
        // request passed every check and was dispatched; nothing refused it for a tier.
        assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR, "body: {body}");
        assert!(body.to_string().contains("webview gone"), "solver_run must reach dispatch: {body}");
    }
    /// A malformed request body is answered 400, not 500 — the bridge marks its
    /// validation failures and this route honours the marker.
    #[test]
    fn a_rejected_solver_body_is_a_client_error() {
        assert_eq!(
            solver_error_status(&format!("{SOLVER_BAD_REQUEST_PREFIX}objective is required")),
            axum::http::StatusCode::BAD_REQUEST
        );
        // Anything else is still ours to own.
        for server_side in [
            "frontend reply carried neither a result nor an error",
            "bridge registry poisoned",
            "too many in-flight API requests; try again shortly",
            "",
        ] {
            assert_eq!(
                solver_error_status(server_side),
                axum::http::StatusCode::INTERNAL_SERVER_ERROR,
                "{server_side:?} is a server-side failure"
            );
        }
    }

    #[test]
    fn generic_route_dispatches_formerly_gated_methods() {
        let h = harness_with(true);
        for (id, method) in [
            "get_charts", "solver_run", "get_scenarios", "add_scenario",
            "start_macro_recording", "stop_macro_recording", "run_macro",
            "get_pivot_configs", "refresh_pivot", "delete_pivot",
        ].iter().enumerate() {
            let (status, body) = call_blocking(&h.state, serde_json::json!({
                "id": id, "method": method, "params": {},
            }));
            assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR, "{method}: {body}");
            assert!(body.to_string().contains("webview gone"), "{method} must reach dispatch: {body}");
        }
    }

    #[test]
    fn generic_route_still_dispatches_free_methods_on_the_free_tier() {
        let h = harness_with(true);
        let (status, body) = call_blocking(&h.state, serde_json::json!({
            "id": 3, "method": "list_sheets", "params": {},
        }));
        assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR, "body: {body}");
    }

    #[test]
    fn generic_route_leaves_unknown_methods_to_the_bridge() {
        let h = harness();
        let responder = {
            let bridge = h.bridge.clone();
            let emitter = h.emitter.clone();
            async move {
                let sent = wait_for_emits(&emitter, 1).await;
                let internal = sent[0]["id"].as_u64().unwrap();
                assert_eq!(sent[0]["method"], "definitely_not_a_method");
                resolve_pending(
                    &bridge,
                    internal,
                    serde_json::json!({
                        "id": internal,
                        "error": "Error: Unknown method: definitely_not_a_method",
                    }),
                );
            }
        };
        let rt = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .expect("runtime");
        let (status, body) = rt.block_on(async {
            let (res, _) = tokio::join!(
                call(&h.state, serde_json::json!({
                    "id": 4, "method": "definitely_not_a_method", "params": {},
                })),
                responder,
            );
            res
        });
        assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR);
        assert!(body["error"].as_str().unwrap_or_default().contains("Unknown method"));
    }
    #[tokio::test]
    async fn awaits_the_frontend_and_returns_its_real_result() {
        let h = harness();
        let responder = {
            let bridge = h.bridge.clone();
            let emitter = h.emitter.clone();
            async move {
                let sent = wait_for_emits(&emitter, 1).await;
                let internal = sent[0]["id"].as_u64().unwrap();
                resolve_pending(
                    &bridge,
                    internal,
                    serde_json::json!({
                        "id": internal,
                        "result": { "rows": 42, "cols": 7 },
                        "error": serde_json::Value::Null,
                    }),
                );
                internal
            }
        };
        let (call_out, internal) = tokio::join!(
            call(
                &h.state,
                serde_json::json!({ "id": 7777, "method": "get_stats", "params": { "sheet": "S1" } })
            ),
            responder
        );
        let (status, body) = call_out;

        assert_eq!(status, StatusCode::OK);
        // The caller's own JSON-RPC id is echoed...
        assert_eq!(body["id"], serde_json::json!(7777));
        // ...while the bridge used its own collision-safe internal id on the wire.
        assert_ne!(
            internal, 7777,
            "bridge must not reuse the caller-supplied id"
        );
        // The frontend's real value, NOT the old {"status":"dispatched"} ack.
        assert_eq!(body["result"], serde_json::json!({ "rows": 42, "cols": 7 }));
        assert!(body["error"].is_null());
        let sent = h.emitter.emitted();
        assert_eq!(sent[0]["method"], serde_json::json!("get_stats"));
        assert_eq!(sent[0]["params"], serde_json::json!({ "sheet": "S1" }));
        assert_eq!(pending_len(&h.bridge), 0, "registry must be cleaned up");
    }

    #[tokio::test]
    async fn missing_params_are_sent_as_an_empty_object() {
        let h = harness();
        let responder = {
            let bridge = h.bridge.clone();
            let emitter = h.emitter.clone();
            async move {
                let sent = wait_for_emits(&emitter, 1).await;
                let internal = sent[0]["id"].as_u64().unwrap();
                resolve_pending(
                    &bridge,
                    internal,
                    serde_json::json!({ "id": internal, "result": true }),
                );
            }
        };
        let (call_out, _) = tokio::join!(
            call(&h.state, serde_json::json!({ "id": 1, "method": "undo" })),
            responder
        );
        let (status, body) = call_out;

        assert_eq!(status, StatusCode::OK);
        assert_eq!(body["result"], serde_json::json!(true));
        let sent = h.emitter.emitted();
        // bridge.ts reads `req.params` as an object; a missing params must arrive as {}.
        assert_eq!(sent[0]["params"], serde_json::json!({}));
    }

    #[tokio::test]
    async fn a_frontend_error_is_never_reported_as_success() {
        let h = harness();
        let responder = {
            let bridge = h.bridge.clone();
            let emitter = h.emitter.clone();
            async move {
                let sent = wait_for_emits(&emitter, 1).await;
                let internal = sent[0]["id"].as_u64().unwrap();
                resolve_pending(
                    &bridge,
                    internal,
                    serde_json::json!({ "id": internal, "error": "sheet is protected" }),
                );
            }
        };
        let (call_out, _) = tokio::join!(
            call(
                &h.state,
                serde_json::json!({ "id": 5, "method": "set_cells", "params": {} })
            ),
            responder
        );
        let (status, body) = call_out;

        assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR);
        assert_eq!(body["id"], serde_json::json!(5));
        assert!(body["result"].is_null(), "no result on failure");
        assert_eq!(body["error"], serde_json::json!("sheet is protected"));
        assert_eq!(pending_len(&h.bridge), 0);
    }

    #[tokio::test]
    async fn a_mismatched_reply_id_is_rejected() {
        let h = harness();
        let responder = {
            let bridge = h.bridge.clone();
            let emitter = h.emitter.clone();
            async move {
                let sent = wait_for_emits(&emitter, 1).await;
                let internal = sent[0]["id"].as_u64().unwrap();
                // Frontend answers the parked slot with an envelope for a DIFFERENT id.
                resolve_pending(
                    &bridge,
                    internal,
                    serde_json::json!({ "id": internal + 9_000, "result": "not yours" }),
                );
            }
        };
        let (call_out, _) = tokio::join!(
            call(
                &h.state,
                serde_json::json!({ "id": 11, "method": "get_cells", "params": {} })
            ),
            responder
        );
        let (status, body) = call_out;

        assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR);
        assert!(body["result"].is_null());
        assert_eq!(
            body["error"],
            serde_json::json!("frontend reply id did not match the request")
        );
        assert_eq!(pending_len(&h.bridge), 0);
    }

    #[tokio::test]
    async fn a_closed_reply_channel_is_never_reported_as_success() {
        let h = harness();
        let responder = {
            let bridge = h.bridge.clone();
            let emitter = h.emitter.clone();
            async move {
                let sent = wait_for_emits(&emitter, 1).await;
                let internal = sent[0]["id"].as_u64().unwrap();
                // Frontend bridge goes away without answering: drop the parked sender.
                let _dropped = bridge.pending.lock().unwrap().remove(&internal);
            }
        };
        let (call_out, _) = tokio::join!(
            call(
                &h.state,
                serde_json::json!({ "id": 12, "method": "save", "params": {} })
            ),
            responder
        );
        let (status, body) = call_out;

        assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR);
        assert!(body["result"].is_null());
        assert_eq!(
            body["error"],
            serde_json::json!("frontend bridge closed the request without responding")
        );
    }

    #[tokio::test]
    async fn an_emit_failure_is_never_reported_as_success() {
        let h = harness_with(true);
        let (status, body) = call(
            &h.state,
            serde_json::json!({ "id": 13, "method": "copy", "params": {} }),
        )
        .await;

        assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR);
        assert_eq!(body["id"], serde_json::json!(13));
        assert!(body["result"].is_null());
        assert_eq!(
            body["error"],
            serde_json::json!("Failed to emit event: webview gone")
        );
        assert_eq!(
            pending_len(&h.bridge),
            0,
            "failed emit must not leak a parked sender"
        );
    }

    #[tokio::test(start_paused = true)]
    async fn a_silent_frontend_times_out_and_cleans_up() {
        let h = harness();
        // instead of exercising the bridge timeout this test is about.
        let (status, body) = call(
            &h.state,
            serde_json::json!({ "id": 14, "method": "recalc_all", "params": {} }),
        )
        .await;

        assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR);
        assert!(body["result"].is_null());
        assert_eq!(
            body["error"],
            serde_json::json!("frontend did not respond within 10s")
        );
        assert_eq!(
            pending_len(&h.bridge),
            0,
            "timeout must drop the parked sender"
        );
    }

    #[tokio::test]
    async fn load_shedding_at_the_pending_cap_is_never_reported_as_success() {
        let h = harness();
        {
            let mut pending = h.bridge.pending.lock().unwrap();
            for i in 0..MAX_PENDING_REQUESTS as u64 {
                let (tx, _rx) = tokio::sync::oneshot::channel();
                pending.insert(1_000_000 + i, tx);
            }
        }
        let (status, body) = call(
            &h.state,
            serde_json::json!({ "id": 15, "method": "get_stats", "params": {} }),
        )
        .await;

        assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR);
        assert!(body["result"].is_null());
        assert_eq!(
            body["error"],
            serde_json::json!("too many in-flight API requests; try again shortly")
        );
        assert!(h.emitter.emitted().is_empty(), "load-shed must not emit");
    }

    #[tokio::test]
    async fn concurrent_callers_reusing_the_same_json_rpc_id_do_not_cross_wires() {
        let h = harness();
        let responder = {
            let bridge = h.bridge.clone();
            let emitter = h.emitter.clone();
            async move {
                let sent = wait_for_emits(&emitter, 2).await;
                let mut ids = Vec::new();
                for req in sent.iter().take(2) {
                    let internal = req["id"].as_u64().unwrap();
                    let method = req["method"].as_str().unwrap().to_string();
                    ids.push(internal);
                    resolve_pending(
                        &bridge,
                        internal,
                        serde_json::json!({ "id": internal, "result": method }),
                    );
                }
                ids
            }
        };
        let (a, b, ids) = tokio::join!(
            call(
                &h.state,
                serde_json::json!({ "id": 1, "method": "alpha", "params": {} })
            ),
            call(
                &h.state,
                serde_json::json!({ "id": 1, "method": "beta", "params": {} })
            ),
            responder
        );

        assert_ne!(
            ids[0], ids[1],
            "internal ids must be unique per parked request"
        );
        assert_eq!(a.0, StatusCode::OK);
        assert_eq!(b.0, StatusCode::OK);
        assert_eq!(a.1["id"], serde_json::json!(1));
        assert_eq!(b.1["id"], serde_json::json!(1));
        // Each caller got ITS OWN action's result back, despite sharing a caller id.
        assert_eq!(a.1["result"], serde_json::json!("alpha"));
        assert_eq!(b.1["result"], serde_json::json!("beta"));
        assert_eq!(pending_len(&h.bridge), 0);
    }

    #[tokio::test]
    async fn never_answers_with_the_old_dispatched_acknowledgment() {
        // The original symptom, pinned: the generic route answered instantly with
        // {"status":"dispatched"} without any frontend involvement.
        let h = harness();
        let call_fut = call(
            &h.state,
            serde_json::json!({ "id": 99, "method": "set_cells", "params": { "cells": {} } }),
        );
        tokio::pin!(call_fut);
        // Give the handler real scheduling time; it must still be parked, not answered.
        for _ in 0..50 {
            tokio::select! {
                biased;
                out = &mut call_fut => {
                    panic!("generic /api answered without a frontend reply: {}", out.1);
                }
                _ = tokio::time::sleep(Duration::from_millis(1)) => {}
            }
        }
        assert_eq!(
            pending_len(&h.bridge),
            1,
            "request must be parked awaiting the frontend"
        );
        let internal = h.emitter.emitted()[0]["id"].as_u64().unwrap();
        resolve_pending(
            &h.bridge,
            internal,
            serde_json::json!({ "id": internal, "result": "ok" }),
        );
        let (status, body) = call_fut.await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(body["result"], serde_json::json!("ok"));
    }

    // ─── Envelope-validation contract (correction pass) ─────────────
    //
    // A frontend reply is only a success when it is a JSON OBJECT carrying an
    // unsigned-integer `id` equal to the parked request's internal id, no non-null
    // `error`, and a present `result` key (whose value may legitimately be null).
    // Every other shape must surface as an error — the pre-correction code accepted a
    // reply with a missing id and turned "no result, no error" (and non-object
    // envelopes) into a `Null` success.

    /// Drive one generic `/api` call and answer the parked request with whatever
    /// envelope `reply(internal_id)` builds. Returns the status + body the caller saw.
    async fn call_answered_with(
        h: &Harness,
        body: serde_json::Value,
        reply: impl Fn(u64) -> serde_json::Value + Send + 'static,
    ) -> (StatusCode, serde_json::Value) {
        let responder = {
            let bridge = h.bridge.clone();
            let emitter = h.emitter.clone();
            async move {
                let sent = wait_for_emits(&emitter, 1).await;
                let internal = sent[0]["id"].as_u64().unwrap();
                resolve_pending(&bridge, internal, reply(internal));
            }
        };
        let (out, _) = tokio::join!(call(&h.state, body), responder);
        out
    }

    #[tokio::test]
    async fn a_reply_without_an_id_is_rejected() {
        let h = harness();
        let (status, body) = call_answered_with(
            &h,
            serde_json::json!({ "id": 21, "method": "get_stats", "params": {} }),
            |_| serde_json::json!({ "result": { "rows": 1 } }),
        )
        .await;

        assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR);
        assert!(
            body["result"].is_null(),
            "an unidentified reply must not be handed back as a result"
        );
        assert_eq!(
            body["error"],
            serde_json::json!("frontend reply had no usable request id")
        );
        assert_eq!(pending_len(&h.bridge), 0);
    }

    #[tokio::test]
    async fn a_reply_whose_id_is_not_an_unsigned_integer_is_rejected() {
        // Every shape that is not a u64: string, null, negative, fractional, boolean.
        for bad_id in [
            serde_json::json!("7"),
            serde_json::Value::Null,
            serde_json::json!(-1),
            serde_json::json!(1.5),
            serde_json::json!(true),
        ] {
            let h = harness();
            let reply_id = bad_id.clone();
            let (status, body) = call_answered_with(
                &h,
                serde_json::json!({ "id": 22, "method": "get_stats", "params": {} }),
                move |_| serde_json::json!({ "id": reply_id, "result": "leaked" }),
            )
            .await;

            assert_eq!(
                status,
                StatusCode::INTERNAL_SERVER_ERROR,
                "id {} must not be accepted",
                bad_id
            );
            assert!(body["result"].is_null(), "id {} leaked a result", bad_id);
            assert_eq!(
                body["error"],
                serde_json::json!("frontend reply had no usable request id")
            );
            assert_eq!(pending_len(&h.bridge), 0);
        }
    }

    #[tokio::test]
    async fn a_non_object_reply_envelope_is_rejected() {
        for envelope in [
            serde_json::json!("dispatched"),
            serde_json::json!([{ "result": 1 }]),
            serde_json::json!(42),
            serde_json::Value::Null,
        ] {
            let h = harness();
            let e = envelope.clone();
            let (status, body) = call_answered_with(
                &h,
                serde_json::json!({ "id": 23, "method": "save", "params": {} }),
                move |_| e.clone(),
            )
            .await;

            assert_eq!(
                status,
                StatusCode::INTERNAL_SERVER_ERROR,
                "envelope {} must not be accepted",
                envelope
            );
            assert!(body["result"].is_null());
            assert_eq!(
                body["error"],
                serde_json::json!("frontend reply was not a JSON object")
            );
            assert_eq!(pending_len(&h.bridge), 0);
        }
    }

    #[tokio::test]
    async fn a_reply_with_neither_result_nor_error_is_rejected() {
        let h = harness();
        let (status, body) = call_answered_with(
            &h,
            serde_json::json!({ "id": 24, "method": "undo", "params": {} }),
            |internal| serde_json::json!({ "id": internal }),
        )
        .await;

        assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR);
        assert!(
            body["result"].is_null(),
            "an empty envelope must not become a null success"
        );
        assert_eq!(
            body["error"],
            serde_json::json!("frontend reply carried neither a result nor an error")
        );
        assert_eq!(pending_len(&h.bridge), 0);
    }

    #[tokio::test]
    async fn a_null_error_with_no_result_key_is_still_a_failure() {
        // `error: null` means "no error", so it cannot stand in for a missing result.
        let h = harness();
        let (status, body) = call_answered_with(
            &h,
            serde_json::json!({ "id": 25, "method": "redo", "params": {} }),
            |internal| serde_json::json!({ "id": internal, "error": serde_json::Value::Null }),
        )
        .await;

        assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR);
        assert!(body["result"].is_null());
        assert_eq!(
            body["error"],
            serde_json::json!("frontend reply carried neither a result nor an error")
        );
    }

    #[tokio::test]
    async fn an_explicit_null_result_is_a_legitimate_success() {
        // A present `result` key whose value IS null is a real answer (e.g. "no
        // selection"), and must not be confused with the missing-result failure above.
        let h = harness();
        let (status, body) = call_answered_with(
            &h,
            serde_json::json!({ "id": 26, "method": "get_selection", "params": {} }),
            |internal| {
                serde_json::json!({
                    "id": internal,
                    "result": serde_json::Value::Null,
                    "error": serde_json::Value::Null,
                })
            },
        )
        .await;

        assert_eq!(status, StatusCode::OK);
        assert_eq!(body["id"], serde_json::json!(26));
        assert!(body["result"].is_null());
        assert!(body["error"].is_null());
        assert_eq!(pending_len(&h.bridge), 0);
    }

    #[tokio::test]
    async fn a_non_null_error_wins_over_a_present_result() {
        let h = harness();
        let (status, body) = call_answered_with(
            &h,
            serde_json::json!({ "id": 27, "method": "set_cells", "params": {} }),
            |internal| {
                serde_json::json!({
                    "id": internal,
                    "result": { "written": 3 },
                    "error": "sheet is protected",
                })
            },
        )
        .await;

        assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR);
        assert!(
            body["result"].is_null(),
            "a partial result must not ride along with an error"
        );
        assert_eq!(body["error"], serde_json::json!("sheet is protected"));
    }

    #[tokio::test]
    async fn a_non_string_error_is_still_a_failure() {
        let h = harness();
        let (status, body) = call_answered_with(
            &h,
            serde_json::json!({ "id": 28, "method": "goal_seek", "params": {} }),
            |internal| {
                serde_json::json!({ "id": internal, "error": { "code": 7, "msg": "no solution" } })
            },
        )
        .await;

        assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR);
        assert!(body["result"].is_null());
        assert_eq!(
            body["error"],
            serde_json::json!(r#"{"code":7,"msg":"no solution"}"#)
        );
    }

    #[tokio::test]
    async fn caller_supplied_outer_ids_are_echoed_verbatim() {
        // JSON-RPC ids are string | number | null. Whatever the caller sent comes back
        // untouched, while the bridge still uses its own internal u64 on the wire.
        for caller_id in [
            serde_json::json!("req-abc"),
            serde_json::json!(31),
            serde_json::Value::Null,
        ] {
            let h = harness();
            let (status, body) = call_answered_with(
                &h,
                serde_json::json!({ "id": caller_id, "method": "get_stats", "params": {} }),
                |internal| serde_json::json!({ "id": internal, "result": "ok" }),
            )
            .await;

            assert_eq!(status, StatusCode::OK);
            assert_eq!(
                body["id"], caller_id,
                "caller id {} must be echoed unchanged",
                caller_id
            );
            assert_eq!(body["result"], serde_json::json!("ok"));
        }
    }

    #[tokio::test]
    async fn caller_supplied_outer_ids_survive_the_failure_path_too() {
        for caller_id in [
            serde_json::json!("req-xyz"),
            serde_json::json!(32),
            serde_json::Value::Null,
        ] {
            let h = harness();
            let (status, body) = call_answered_with(
                &h,
                serde_json::json!({ "id": caller_id, "method": "save", "params": {} }),
                |internal| serde_json::json!({ "id": internal, "error": "disk full" }),
            )
            .await;

            assert_eq!(status, StatusCode::INTERNAL_SERVER_ERROR);
            assert_eq!(
                body["id"], caller_id,
                "caller id {} must be echoed unchanged on failure",
                caller_id
            );
            assert_eq!(body["error"], serde_json::json!("disk full"));
        }
    }
}
