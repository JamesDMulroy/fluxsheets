mod api;
mod app_state;
mod fs_commands;
mod keystore;
mod webfetch;

/// Fetch a PUBLIC http(s) URL and return its body as text.
///
/// SSRF-hardened in `webfetch`: http(s) only, no embedded credentials, every
/// resolved address must be globally routable, approved addresses are pinned
/// against DNS rebinding, no system/environment proxy, automatic redirects
/// disabled with each hop re-validated, bounded redirects/timeout, and an 8 MiB
/// cap on both the advertised Content-Length and the streamed body.
///
/// This is the ONLY transport allowed for URLs that come from a workbook or
/// from the Import-from-URL dialog. It is unrelated to the user-configured AI
/// endpoint and the local REST health probe, which are user-typed addresses.
#[tauri::command]
async fn fetch_public_text(url: String) -> Result<String, String> {
    webfetch::fetch_guarded(&url).await
}

/// The only local HTTP request the app makes: is the opt-in REST API (FLUXSHEETS_API=1)
/// answering on this computer? The URL is fixed here; the WebView passes nothing.
const LOCAL_API_HEALTH_URL: &str = "http://127.0.0.1:18428/api/health";

async fn probe_url(url: &str) -> bool {
    let Ok(client) = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(std::time::Duration::from_millis(1500))
        .build()
    else {
        return false;
    };
    matches!(client.get(url).send().await, Ok(r) if r.status().is_success())
}

/// Settings uses this to show whether the local REST API is running.
#[tauri::command]
async fn probe_local_api() -> bool {
    probe_url(LOCAL_API_HEALTH_URL).await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(app_state::AppStates::default())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            app_state::app_state_get,
            app_state::app_state_set,
            app_state::app_state_take_notice,
            fs_commands::read_text_spreadsheet_file,
            fs_commands::write_text_spreadsheet_file,
            fs_commands::read_binary_spreadsheet_file,
            fs_commands::write_binary_spreadsheet_file,
            fs_commands::backup_spreadsheet_file,
            fs_commands::read_confined_spreadsheet_file,
            fs_commands::fs_pick_open_file,
            fs_commands::fs_pick_save_file,
            fetch_public_text,
            probe_local_api,
            api::get_api_token,
            api::api_respond,
            keystore::secret_set,
            keystore::secret_clear,
            keystore::secret_status,
            keystore::ai_query,
        ])
        .setup(|app| {
            use tauri::Manager;
            let handle = app.handle().clone();
            // Shared HTTP<->webview oneshot registry (B5-full). Managed unconditionally so the
            // always-registered `api_respond` IPC command can resolve parked requests; the same
            // Arc is handed to the REST server when the opt-in API is enabled below.
            let bridge = std::sync::Arc::new(api::ApiBridge::default());
            app.manage(bridge.clone());
            // REST API (port 18428) is OPT-IN: only start when FLUXSHEETS_API is truthy.
            // Default OFF — the UI drives the Zustand store directly and never needs the HTTP
            // server, so gating it avoids exposing an authed local surface unless an operator
            // explicitly asks for it (matches the sibling FluxSlate hardening).
            let api_enabled = std::env::var("FLUXSHEETS_API")
                .map(|v| matches!(v.trim().to_ascii_lowercase().as_str(), "1" | "true" | "yes" | "on"))
                .unwrap_or(false);
            if api_enabled {
                std::thread::spawn(move || {
                    let rt = tokio::runtime::Runtime::new().expect("Failed to create tokio runtime");
                    rt.block_on(api::start_server(handle, bridge));
                });
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod probe_tests {
    use super::*;

    #[tokio::test]
    async fn probe_is_true_only_when_something_answers_200() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let server = tokio::spawn(async move {
            let (mut sock, _) = listener.accept().await.unwrap();
            let mut buf = vec![0u8; 2048];
            let _ = sock.read(&mut buf).await;
            sock.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok").await.unwrap();
        });
        assert!(probe_url(&format!("http://127.0.0.1:{port}/api/health")).await);
        server.await.unwrap();
        let closed = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let dead = closed.local_addr().unwrap().port();
        drop(closed);
        assert!(!probe_url(&format!("http://127.0.0.1:{dead}/api/health")).await);
    }

    #[test]
    fn the_probe_url_is_fixed_to_the_local_api() {
        assert_eq!(LOCAL_API_HEALTH_URL, "http://127.0.0.1:18428/api/health");
    }
}
