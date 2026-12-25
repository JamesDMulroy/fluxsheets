/**
 * Thin HTTP client for FluxSheets' opt-in local REST bridge (default 127.0.0.1:18428).
 *
 * Design facts verified against the app source (do not "fix" these — they are the contract):
 *   - The server is OFF unless FluxSheets was launched with FLUXSHEETS_API=1
 *     (`app/src-tauri/src/lib.rs`). When off, connecting yields ECONNREFUSED.
 *   - Every non-health route requires the `X-Api-Token` header. The token is the
 *     per-session, in-memory value from the app's `get_api_token` IPC command; it is
 *     never written to disk. A wrong/absent token returns HTTP 401 with a plain-text body.
 *   - NAMED routes (e.g. GET /api/sheets, GET|POST /api/cells, GET /api/stats) perform a
 *     real request/response round-trip to the webview and return `{ result }` on success
 *     or `{ error }` with a non-2xx status on failure (`app/src-tauri/src/api.rs`).
 *   - The GENERIC POST /api ({id, method, params}) runs the SAME real round-trip as the
 *     named routes: it emits the action to the webview and awaits the frontend's reply
 *     (10s timeout), returning `{id, result, error}` on HTTP 200. A present non-null
 *     `error` means the frontend rejected the action; this client throws for it, for a
 *     missing/mismatched `id`, and for any other malformed envelope, so a caller can never
 *     read a false success out of it (`app/src-tauri/src/api.rs`, `emit_action`).
 *
 * This client only ever makes loopback HTTP calls. It performs no shell, eval, or
 * filesystem access.
 */

/** Raised when the server rejects the token (HTTP 401/403). */
export class AuthError extends Error {
  override readonly name = "AuthError";
}

/** Raised when the server is not reachable (typically: the API was not enabled). */
export class ConnectionError extends Error {
  override readonly name = "ConnectionError";
}

/** Raised for any other non-2xx REST response. */
export class RestError extends Error {
  override readonly name = "RestError";
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export interface SheetInfo {
  id: string;
  name: string;
}

export interface SheetStats {
  maxRow: number;
  maxCol: number;
  cellCount: number;
  sheetCount: number;
}

/** One populated cell, as returned by the app's `cellEntriesInRange` (GET /api/cells). */
export interface CellEntry {
  ref: string;
  value: unknown;
  formula: string | null;
  computedValue: unknown;
}

export interface CellWrite {
  row: number;
  col: number;
  value: string;
}

export interface FluxClientOptions {
  baseUrl: string;
  token: string;
  /** Injectable for tests; defaults to the global fetch. */
  fetchImpl?: typeof fetch;
}

const CONN_HINT =
  "cannot reach the FluxSheets REST API. Launch FluxSheets with the environment " +
  "variable FLUXSHEETS_API=1 (the API is off by default), and confirm FLUXSHEETS_API_URL.";

const AUTH_HINT =
  "FluxSheets rejected the API token (HTTP {status}). Set FLUXSHEETS_API_TOKEN to the " +
  "current session token — copy it from FluxSheets: Settings -> API Access (Developer). " +
  "The token is regenerated every time the app restarts.";

export class FluxClient {
  readonly #baseUrl: string;
  readonly #token: string;
  readonly #fetch: typeof fetch;
  #genId = 1;

  constructor(opts: FluxClientOptions) {
    // Normalize: drop a single trailing slash so path joins are predictable.
    this.#baseUrl = opts.baseUrl.replace(/\/+$/, "");
    this.#token = opts.token;
    this.#fetch = opts.fetchImpl ?? globalThis.fetch;
    if (typeof this.#fetch !== "function") {
      throw new Error("global fetch is unavailable; Node 18+ is required");
    }
  }

  // ── low-level ────────────────────────────────────────────────────────────
  async #request(
    method: "GET" | "POST",
    path: string,
    opts: { query?: Record<string, string>; body?: unknown } = {},
  ): Promise<unknown> {
    let url = `${this.#baseUrl}${path}`;
    if (opts.query) {
      const qs = new URLSearchParams(opts.query).toString();
      if (qs) url += `?${qs}`;
    }
    const headers: Record<string, string> = { "X-Api-Token": this.#token };
    let bodyStr: string | undefined;
    if (opts.body !== undefined) {
      headers["Content-Type"] = "application/json";
      bodyStr = JSON.stringify(opts.body);
    }

    let res: Response;
    try {
      res = await this.#fetch(url, { method, headers, body: bodyStr });
    } catch (err) {
      if (isConnRefused(err)) {
        throw new ConnectionError(CONN_HINT);
      }
      throw new ConnectionError(`${CONN_HINT} (underlying error: ${describeError(err)})`);
    }

    if (res.status === 401 || res.status === 403) {
      throw new AuthError(AUTH_HINT.replace("{status}", String(res.status)));
    }

    const text = await res.text();
    let json: unknown = undefined;
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        json = undefined;
      }
    }

    if (!res.ok) {
      const msg = extractError(json) ?? `HTTP ${res.status} ${res.statusText}`.trim();
      throw new RestError(msg, res.status);
    }
    return json;
  }

  /** Call a named route and unwrap its `{ result }` envelope. */
  async #named(
    method: "GET" | "POST",
    path: string,
    opts: { query?: Record<string, string>; body?: unknown } = {},
  ): Promise<unknown> {
    const json = await this.#request(method, path, opts);
    if (json && typeof json === "object" && "result" in json) {
      return (json as { result: unknown }).result;
    }
    return json;
  }

  /**
   * Dispatch through the generic /api endpoint and validate the `{id, result, error}`
   * envelope: the reply id must match the request id, a present non-null `error` throws,
   * and a well-formed reply must carry a `result` key. Returns the frontend's real
   * `result` value — never a synthetic success.
   */
  async #dispatch(dispatchMethod: string, params: Record<string, unknown>): Promise<unknown> {
    const id = this.#genId++;
    const json = await this.#request("POST", "/api", { body: { id, method: dispatchMethod, params } });
    if (!json || typeof json !== "object") {
      throw new RestError("generic /api reply was not a JSON object", 200);
    }
    const envelope = json as { id?: unknown; result?: unknown; error?: unknown };
    if (envelope.id !== id) {
      throw new RestError(
        `generic /api reply id (${JSON.stringify(envelope.id)}) did not match the request id (${id})`,
        200,
      );
    }
    if (envelope.error != null) {
      const msg =
        typeof envelope.error === "string" ? envelope.error : JSON.stringify(envelope.error);
      throw new RestError(msg, 200);
    }
    if (!("result" in envelope)) {
      throw new RestError("generic /api reply carried neither a result nor an error", 200);
    }
    return envelope.result;
  }

  /** Throws unless `result` is the bridge's evidence-backed `{ ok: true }` success shape. */
  #assertOk(action: string, result: unknown): void {
    const ok = !!result && typeof result === "object" && (result as { ok?: unknown }).ok === true;
    if (!ok) {
      throw new RestError(
        `${action} did not report success (frontend returned ${JSON.stringify(result)})`,
        200,
      );
    }
  }

  // ── named-route methods (real round-trip) ────────────────────────────────
  async listSheets(): Promise<SheetInfo[]> {
    const result = await this.#named("GET", "/api/sheets");
    return Array.isArray(result) ? (result as SheetInfo[]) : [];
  }

  async getActiveSheet(): Promise<SheetInfo> {
    return (await this.#named("GET", "/api/sheets/active")) as SheetInfo;
  }

  async getStats(): Promise<SheetStats> {
    return (await this.#named("GET", "/api/stats")) as SheetStats;
  }

  async getCells(range: string): Promise<CellEntry[]> {
    const result = await this.#named("GET", "/api/cells", { query: { range } });
    return Array.isArray(result) ? (result as CellEntry[]) : [];
  }

  async setCells(cells: CellWrite[]): Promise<unknown> {
    return this.#named("POST", "/api/cells", { body: { cells } });
  }

  // ── generic-dispatch writes (no named route exists for these) ─────────────
  async setActiveSheet(sheetId: string): Promise<void> {
    const result = await this.#dispatch("set_active_sheet", { id: sheetId });
    this.#assertOk("set_active_sheet", result);
  }

  async addChart(chart: unknown): Promise<void> {
    const result = await this.#dispatch("add_chart", { chart });
    this.#assertOk("add_chart", result);
  }
}

// ── error classification helpers ─────────────────────────────────────────────
function isConnRefused(err: unknown): boolean {
  const codes = new Set(["ECONNREFUSED", "ECONNRESET", "ENOTFOUND", "EADDRNOTAVAIL"]);
  const seen = new Set<unknown>();
  let cur: unknown = err;
  while (cur && typeof cur === "object" && !seen.has(cur)) {
    seen.add(cur);
    const code = (cur as { code?: unknown }).code;
    if (typeof code === "string" && codes.has(code)) return true;
    cur = (cur as { cause?: unknown }).cause;
  }
  // Node's undici surfaces connection refusals as a plain "fetch failed" TypeError.
  return err instanceof TypeError && /fetch failed/i.test(err.message);
}

function describeError(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

function extractError(json: unknown): string | undefined {
  if (json && typeof json === "object" && "error" in json) {
    const e = (json as { error: unknown }).error;
    if (typeof e === "string") return e;
    if (e != null) return JSON.stringify(e);
  }
  return undefined;
}
