//! Secrets the app keeps for the user (the AI provider API keys).
//!
//! - Values live in the OS credential store (Windows Credential Manager, macOS Keychain) under the
//!   service `com.summitflux.fluxsheets.secrets`, never in the WebView's localStorage.
//! - Names come from a fixed allow-list (`SecretName`); a caller cannot pick an arbitrary entry.
//!   Each provider has its own key, so an Anthropic or OpenAI key is never sent anywhere else.
//! - A key for a custom OpenAI-compatible endpoint is bound to that endpoint's host: it is stored
//!   under a name that includes the host, and it is only ever sent to that host. Changing the
//!   endpoint to another host means no key is sent there until the user saves one for it, so a
//!   script in the WebView cannot repoint a saved key at another server.
//! - No command returns a stored value to the WebView. The UI gets `SecretStatus` only: whether a
//!   value is saved and its last four characters, kept as a separate non-secret entry.
//! - The AI request that needs a key is made here (`ai_query`), so a key never crosses IPC after
//!   it is saved. URLs come from the `AiProvider` enum (fixed hosts, loopback only, or a validated
//!   public https endpoint); redirects are never followed; errors never contain a key or request
//!   headers; nothing here logs headers.

use serde::{Deserialize, Serialize};
use std::time::Duration;

const SERVICE: &str = "com.summitflux.fluxsheets.secrets";
/// Upper bound on a stored secret, so a pasted file cannot fill the credential store.
const MAX_SECRET_LEN: usize = 4096;
/// Upper bound on the prompt the app sends (the analysis prompts are a few KB).
const MAX_PROMPT_LEN: usize = 200_000;
/// Upper bound on a provider response body.
const MAX_RESPONSE_BYTES: usize = 2 * 1024 * 1024;
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const REQUEST_TIMEOUT: Duration = Duration::from_secs(120);

/// The allow-list of secret names. Deserialising anything else fails before any store access.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum SecretName {
    AnthropicKey,
    OpenaiKey,
    /// Needs the endpoint it belongs to; stored per host.
    CustomKey,
}

/// What the WebView may know about a secret.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct SecretStatus {
    pub saved: bool,
    pub last4: Option<String>,
}

/// Parse a custom endpoint: https only, a host, no user/password, and the host must not be a
/// loopback, private or link-local address (that is what `Local` is for). Names are checked again
/// after DNS resolution when a request is sent. Returns the normalised `host[:port]` binding key.
fn custom_binding(endpoint: &str) -> Result<(reqwest::Url, String), String> {
    let url = reqwest::Url::parse(endpoint.trim()).map_err(|_| "the endpoint is not a valid URL".to_string())?;
    if url.scheme() != "https" {
        return Err("the endpoint must use https".into());
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("the endpoint must not contain a user name or password".into());
    }
    let host = url.host_str().filter(|h| !h.is_empty()).ok_or("the endpoint has no host")?.to_ascii_lowercase();
    if let Ok(ip) = host.trim_start_matches('[').trim_end_matches(']').parse::<std::net::IpAddr>() {
        crate::webfetch::require_public_ip(&ip)?;
    }
    if host == "localhost" || host.ends_with(".localhost") {
        return Err("use the Local option for a model on this computer".into());
    }
    let port = url.port_or_known_default().unwrap_or(443);
    let binding = if port == 443 { host } else { format!("{host}:{port}") };
    Ok((url, binding))
}

fn account(name: SecretName, endpoint: Option<&str>) -> Result<String, String> {
    Ok(match name {
        SecretName::AnthropicKey => "anthropic_key".into(),
        SecretName::OpenaiKey => "openai_key".into(),
        SecretName::CustomKey => {
            let endpoint = endpoint.ok_or("a custom key needs its endpoint")?;
            format!("custom_key@{}", custom_binding(endpoint)?.1)
        }
    })
}

// ── Store (OS credential store; an in-memory store replaces it in tests) ─────────────────────────

trait Store {
    fn get(&self, account: &str) -> Result<Option<String>, String>;
    fn set(&self, account: &str, value: &str) -> Result<(), String>;
    fn delete(&self, account: &str) -> Result<(), String>;
    /// "keyring" or "memory": lets the guards below prove which store a build uses.
    fn kind(&self) -> &'static str;
}

#[cfg(not(test))]
struct KeyringStore;

#[cfg(not(test))]
impl Store for KeyringStore {
    fn get(&self, account: &str) -> Result<Option<String>, String> {
        let entry = keyring::Entry::new(SERVICE, account).map_err(|_| "credential store unavailable".to_string())?;
        match entry.get_password() {
            Ok(v) => Ok(Some(v)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(_) => Err("could not read the credential store".into()),
        }
    }
    fn set(&self, account: &str, value: &str) -> Result<(), String> {
        let entry = keyring::Entry::new(SERVICE, account).map_err(|_| "credential store unavailable".to_string())?;
        entry.set_password(value).map_err(|_| "could not write to the credential store".to_string())
    }
    fn delete(&self, account: &str) -> Result<(), String> {
        let entry = keyring::Entry::new(SERVICE, account).map_err(|_| "credential store unavailable".to_string())?;
        match entry.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),

            Err(_) => Err("could not remove the entry from the credential store".into()),
        }
    }
    fn kind(&self) -> &'static str {
        "keyring"
    }
}

#[cfg(test)]
thread_local! {
    static TEST_STORE: std::cell::RefCell<std::collections::HashMap<String, String>> = std::cell::RefCell::new(Default::default());
}

#[cfg(test)]
struct MemStore;

#[cfg(test)]
impl Store for MemStore {
    fn get(&self, account: &str) -> Result<Option<String>, String> {
        Ok(TEST_STORE.with(|s| s.borrow().get(account).cloned()))
    }
    fn set(&self, account: &str, value: &str) -> Result<(), String> {
        TEST_STORE.with(|s| s.borrow_mut().insert(account.into(), value.into()));
        Ok(())
    }
    fn delete(&self, account: &str) -> Result<(), String> {
        TEST_STORE.with(|s| s.borrow_mut().remove(account));
        Ok(())
    }
    fn kind(&self) -> &'static str {
        "memory"
    }
}

fn store() -> Box<dyn Store> {
    #[cfg(test)]
    {
        Box::new(MemStore)
    }
    #[cfg(not(test))]
    {
        Box::new(KeyringStore)
    }
}

fn last4(value: &str) -> String {
    let chars: Vec<char> = value.chars().collect();
    chars[chars.len().saturating_sub(4)..].iter().collect()
}

fn status_in(s: &dyn Store, acct: &str) -> Result<SecretStatus, String> {
    let saved = s.get(acct)?.is_some_and(|v| !v.is_empty());
    let last4 = if saved { s.get(&format!("{acct}.hint"))? } else { None };
    Ok(SecretStatus { saved, last4 })
}

fn set_in(s: &dyn Store, acct: &str, value: &str) -> Result<SecretStatus, String> {
    let value = value.trim();
    if value.is_empty() {
        return Err("the value is empty".into());
    }
    if value.len() > MAX_SECRET_LEN {
        return Err("the value is too long".into());
    }
    s.set(acct, value)?;
    s.set(&format!("{acct}.hint"), &last4(value))?;
    status_in(s, acct)
}

fn clear_in(s: &dyn Store, acct: &str) -> Result<SecretStatus, String> {
    s.delete(acct)?;
    s.delete(&format!("{acct}.hint"))?;
    status_in(s, acct)
}

/// Save a secret. `endpoint` is required for `custom_key` (the key is bound to its host).
/// Returns only the status (saved + last 4), never the value.
#[tauri::command]
pub fn secret_set(name: SecretName, value: String, endpoint: Option<String>) -> Result<SecretStatus, String> {
    set_in(store().as_ref(), &account(name, endpoint.as_deref())?, &value)
}

/// Remove a secret and its hint.
#[tauri::command]
pub fn secret_clear(name: SecretName, endpoint: Option<String>) -> Result<SecretStatus, String> {
    clear_in(store().as_ref(), &account(name, endpoint.as_deref())?)
}

/// Whether a secret is saved, and its last four characters at most.
#[tauri::command]
pub fn secret_status(name: SecretName, endpoint: Option<String>) -> Result<SecretStatus, String> {
    status_in(store().as_ref(), &account(name, endpoint.as_deref())?)
}

// ── AI request ───────────────────────────────────────────────────────────────────────────────────

/// Where the request goes.
/// - `Anthropic`, `Openai`: fixed public URLs, each with its own key.
/// - `Local { port }`: a model server on this computer (e.g. Ollama), `http://127.0.0.1:{port}`, no key.
/// - `Custom { endpoint }`: any public https OpenAI-compatible endpoint, with the key saved for its host.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum AiProvider {
    Anthropic,
    Openai,
    Local { port: u16 },
    Custom { endpoint: String },
}

const DEFAULT_ANTHROPIC_MODEL: &str = "claude-sonnet-4-5-20250929";
const DEFAULT_OPENAI_MODEL: &str = "gpt-4o-mini";
const DEFAULT_LOCAL_MODEL: &str = "llama3";

#[derive(Debug, PartialEq)]
struct BuiltRequest {
    url: String,
    /// Header names and values; a key header is present only for the provider the key belongs to.
    headers: Vec<(&'static str, String)>,
    body: serde_json::Value,
}

fn valid_model(model: &str) -> bool {
    !model.is_empty() && model.len() <= 128 && model.chars().all(|c| c.is_ascii_alphanumeric() || "._:-/".contains(c))
}

fn pick_model<'a>(model: &'a str, default: &'a str) -> Result<&'a str, String> {
    let m = model.trim();
    let m = if m.is_empty() { default } else { m };
    if valid_model(m) { Ok(m) } else { Err("invalid model name".into()) }
}

/// Build the request for `provider`. Looks up only the key that belongs to that provider (or, for
/// `Custom`, to that endpoint's host) in `s`. Pure apart from the store read; no network.
fn build_request(s: &dyn Store, provider: &AiProvider, model: &str, prompt: &str) -> Result<BuiltRequest, String> {
    if prompt.is_empty() || prompt.len() > MAX_PROMPT_LEN {
        return Err("the prompt is empty or too long".into());
    }
    let no_key = || "no API key is saved for this provider; set it in Settings".to_string();
    let chat = |model: &str| serde_json::json!({ "model": model, "messages": [{ "role": "user", "content": prompt }], "stream": false });
    match provider {
        AiProvider::Anthropic => {
            let model = pick_model(model, DEFAULT_ANTHROPIC_MODEL)?;
            let key = s.get(&account(SecretName::AnthropicKey, None)?)?.ok_or_else(no_key)?;
            Ok(BuiltRequest {
                url: "https://api.anthropic.com/v1/messages".into(),
                headers: vec![("x-api-key", key), ("anthropic-version", "2023-06-01".into())],
                body: serde_json::json!({ "model": model, "max_tokens": 1024, "messages": [{ "role": "user", "content": prompt }] }),
            })
        }
        AiProvider::Openai => {
            let model = pick_model(model, DEFAULT_OPENAI_MODEL)?;
            let key = s.get(&account(SecretName::OpenaiKey, None)?)?.ok_or_else(no_key)?;
            Ok(BuiltRequest {
                url: "https://api.openai.com/v1/chat/completions".into(),
                headers: vec![("authorization", format!("Bearer {key}"))],
                body: chat(model),
            })
        }
        AiProvider::Local { port } => {
            if *port == 0 {
                return Err("invalid local port".into());
            }
            let model = pick_model(model, DEFAULT_LOCAL_MODEL)?;
            Ok(BuiltRequest { url: format!("http://127.0.0.1:{port}/v1/chat/completions"), headers: vec![], body: chat(model) })
        }
        AiProvider::Custom { endpoint } => {
            let (url, _) = custom_binding(endpoint)?;
            let model = pick_model(model, DEFAULT_OPENAI_MODEL)?;
            let key = s.get(&account(SecretName::CustomKey, Some(endpoint))?)?;
            let base = url.as_str().trim_end_matches('/').to_string();
            let headers = key.map(|k| vec![("authorization", format!("Bearer {k}"))]).unwrap_or_default();
            Ok(BuiltRequest { url: format!("{base}/chat/completions"), headers, body: chat(model) })
        }
    }
}

fn extract_text(provider: &AiProvider, body: &serde_json::Value) -> String {
    let text = match provider {
        AiProvider::Anthropic => body["content"][0]["text"].as_str(),
        _ => body["choices"][0]["message"]["content"].as_str(),
    };
    text.unwrap_or_default().trim().to_string()
}

/// Send the built request. No redirects, no proxy; a custom host is resolved and every address
/// must be public, then the connection is pinned to those addresses (no DNS rebinding).
async fn send(provider: &AiProvider, req: BuiltRequest) -> Result<String, String> {
    let mut builder = reqwest::Client::builder()
        .connect_timeout(CONNECT_TIMEOUT)
        .timeout(REQUEST_TIMEOUT)
        .redirect(reqwest::redirect::Policy::none())
        .no_proxy();
    if let AiProvider::Custom { .. } = provider {
        let (host, addrs) = crate::webfetch::resolve_public_https(&req.url).await?;
        builder = builder.resolve_to_addrs(&host, &addrs);
    }
    let client = builder.build().map_err(|_| "could not start the HTTP client".to_string())?;
    let mut rb = client.post(&req.url).header("content-type", "application/json").json(&req.body);
    for (name, value) in &req.headers {
        rb = rb.header(*name, value);
    }
    // Report only the kind of failure: never the request, its headers or the key.
    let mut resp = rb.send().await.map_err(|e| {
        if e.is_timeout() { "the AI service did not answer in time".to_string() } else { "could not reach the AI service".to_string() }
    })?;
    let status = resp.status();
    let mut bytes: Vec<u8> = Vec::new();
    while let Some(chunk) = resp.chunk().await.map_err(|_| "the AI response was interrupted".to_string())? {
        if bytes.len() + chunk.len() > MAX_RESPONSE_BYTES {
            return Err("the AI response is too large".into());
        }
        bytes.extend_from_slice(&chunk);
    }
    if !status.is_success() {
        return Err(format!("the AI service answered {}", status.as_u16()));
    }
    let body: serde_json::Value = serde_json::from_slice(&bytes).map_err(|_| "the AI response was not JSON".to_string())?;
    Ok(extract_text(provider, &body))
}

/// Send `prompt` to the chosen provider with the key saved for it, and return the model's text.
#[tauri::command]
pub async fn ai_query(provider: AiProvider, model: String, prompt: String) -> Result<String, String> {
    let req = build_request(store().as_ref(), &provider, &model, &prompt)?;
    send(&provider, req).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn reset() {
        TEST_STORE.with(|s| s.borrow_mut().clear());
    }

    #[test]
    fn a_test_build_without_a_guard_cannot_reach_a_real_keychain() {
        // Every test in this crate goes through store(); under cfg(test) it must be the in-memory one.
        assert_eq!(store().kind(), "memory");
    }

    #[test]
    fn the_credential_store_is_never_the_mock_one() {
        // A release build selects KeyringStore; the in-memory store exists only in test builds.
        // Normalise line endings: a Windows checkout may hold CRLF.
        let src = include_str!("keystore.rs").replace("\r\n", "\n");
        let src = src.as_str();
        let body = &src[src.find("fn store() -> Box<dyn Store> {").unwrap()..];
        let body = &body[..body.find("\n}\n").unwrap()];
        assert!(body.contains("#[cfg(not(test))]\n    {\n        Box::new(KeyringStore)"), "release builds must use the OS credential store");
        for decl in ["struct MemStore;", "impl Store for MemStore", "static TEST_STORE"] {
            let at = src.find(decl).expect(decl);
            let before = &src[..at];
            let line_start = before.trim_end().rfind('\n').map(|i| i + 1).unwrap_or(0);
            assert!(before[line_start..].contains("#[cfg(test)]") || before.trim_end().ends_with("#[cfg(test)]") || before.trim_end().ends_with("thread_local! {"),
                "{decl} must be compiled only in test builds");
        }
    }

    #[test]
    fn unknown_secret_names_are_rejected() {
        for ok in ["\"anthropic_key\"", "\"openai_key\"", "\"custom_key\""] {
            assert!(serde_json::from_str::<SecretName>(ok).is_ok());
        }
        for bad in ["\"license\"", "\"../x\"", "\"\"", "\"ANTHROPIC_KEY\"", "\"ai_api_key\""] {
            assert!(serde_json::from_str::<SecretName>(bad).is_err(), "{bad} must be refused");
        }
    }

    #[test]
    fn no_command_output_contains_a_stored_value() {
        reset();
        let out = serde_json::to_string(&secret_set(SecretName::AnthropicKey, "sk-ant-0123456789abcd".into(), None).unwrap()).unwrap();
        assert_eq!(out, r#"{"saved":true,"last4":"abcd"}"#);
        let out = serde_json::to_string(&secret_status(SecretName::AnthropicKey, None).unwrap()).unwrap();
        assert!(!out.contains("sk-ant"), "{out}");
        let out = serde_json::to_string(&secret_set(SecretName::CustomKey, "ck-zzzz9999".into(), Some("https://ai.example.com/v1".into())).unwrap()).unwrap();
        assert!(!out.contains("ck-zzzz"), "{out}");
    }

    #[test]
    fn clear_removes_the_value_and_hint() {
        reset();
        secret_set(SecretName::OpenaiKey, "sk-test-abcd".into(), None).unwrap();
        assert_eq!(secret_clear(SecretName::OpenaiKey, None).unwrap(), SecretStatus { saved: false, last4: None });
        assert_eq!(MemStore.get("openai_key").unwrap(), None);
        assert_eq!(MemStore.get("openai_key.hint").unwrap(), None);
    }

    #[test]
    fn empty_and_oversized_values_are_refused() {
        reset();
        assert!(secret_set(SecretName::OpenaiKey, "   ".into(), None).is_err());
        assert!(secret_set(SecretName::OpenaiKey, "x".repeat(MAX_SECRET_LEN + 1), None).is_err());
        assert!(!secret_status(SecretName::OpenaiKey, None).unwrap().saved);
        assert!(secret_set(SecretName::CustomKey, "k".into(), None).is_err(), "custom key needs its endpoint");
    }

    #[test]
    fn fixed_provider_urls_and_their_own_keys() {
        reset();
        secret_set(SecretName::AnthropicKey, "ka".into(), None).unwrap();
        secret_set(SecretName::OpenaiKey, "ko".into(), None).unwrap();
        let a = build_request(&MemStore, &AiProvider::Anthropic, "", "hi").unwrap();
        assert_eq!(a.url, "https://api.anthropic.com/v1/messages");
        assert!(a.headers.contains(&("x-api-key", "ka".to_string())));
        let o = build_request(&MemStore, &AiProvider::Openai, "gpt-4o-mini", "hi").unwrap();
        assert_eq!(o.url, "https://api.openai.com/v1/chat/completions");
        assert_eq!(o.headers, vec![("authorization", "Bearer ko".to_string())]);
    }

    #[test]
    fn provider_keys_are_never_sent_to_local_or_custom() {
        reset();
        secret_set(SecretName::AnthropicKey, "ka".into(), None).unwrap();
        secret_set(SecretName::OpenaiKey, "ko".into(), None).unwrap();
        let l = build_request(&MemStore, &AiProvider::Local { port: 11434 }, "", "hi").unwrap();
        assert_eq!(l.url, "http://127.0.0.1:11434/v1/chat/completions");
        assert!(l.headers.is_empty());
        let c = build_request(&MemStore, &AiProvider::Custom { endpoint: "https://ai.example.com/v1".into() }, "", "hi").unwrap();
        assert!(c.headers.is_empty(), "no custom key saved, and provider keys must not be used: {:?}", c.headers);
    }

    #[test]
    fn a_custom_key_is_not_sent_after_the_endpoint_moves_to_another_host() {
        reset();
        secret_set(SecretName::CustomKey, "key-for-a".into(), Some("https://a.example.com/v1".into())).unwrap();
        let a = build_request(&MemStore, &AiProvider::Custom { endpoint: "https://a.example.com/v1".into() }, "", "hi").unwrap();
        assert_eq!(a.url, "https://a.example.com/v1/chat/completions");
        assert_eq!(a.headers, vec![("authorization", "Bearer key-for-a".to_string())]);
        let b = build_request(&MemStore, &AiProvider::Custom { endpoint: "https://b.example.net/v1".into() }, "", "hi").unwrap();
        assert!(b.headers.is_empty(), "the key for host A must not go to host B");
        let other_port = build_request(&MemStore, &AiProvider::Custom { endpoint: "https://a.example.com:8443/v1".into() }, "", "hi").unwrap();
        assert!(other_port.headers.is_empty(), "a different port is a different binding");
        assert!(!secret_status(SecretName::CustomKey, Some("https://b.example.net/v1".into())).unwrap().saved);
    }

    #[test]
    fn custom_endpoints_must_be_public_https() {
        for bad in [
            "http://ai.example.com/v1",
            "https://user:pw@ai.example.com/v1",
            "https://127.0.0.1/v1",
            "https://10.0.0.5/v1",
            "https://192.168.1.2/v1",
            "https://169.254.169.254/latest",
            "https://[::1]/v1",
            "https://localhost/v1",
            "ftp://ai.example.com",
            "not a url",
        ] {
            assert!(custom_binding(bad).is_err(), "{bad} must be refused");
            assert!(secret_set(SecretName::CustomKey, "k".into(), Some(bad.into())).is_err(), "{bad} must be refused");
        }
        assert!(custom_binding("https://ai.example.com/v1").is_ok());
    }

    #[test]
    fn bad_model_prompt_and_port_are_refused_without_echoing_input() {
        reset();
        secret_set(SecretName::OpenaiKey, "sk-secret-value".into(), None).unwrap();
        let e = build_request(&MemStore, &AiProvider::Anthropic, "", "hi").unwrap_err();
        assert!(e.contains("Settings"));
        let e = build_request(&MemStore, &AiProvider::Openai, "bad model!", "hi").unwrap_err();
        assert!(!e.contains("sk-secret-value"));
        assert!(build_request(&MemStore, &AiProvider::Openai, "", "", ).is_err());
        assert!(build_request(&MemStore, &AiProvider::Local { port: 0 }, "", "hi").is_err());
        assert!(serde_json::from_str::<AiProvider>(r#"{"kind":"local","port":70000}"#).is_err());
        assert!(serde_json::from_str::<AiProvider>(r#"{"kind":"elsewhere","url":"http://evil"}"#).is_err());
    }

    #[test]
    fn response_text_is_extracted_per_provider() {
        let a = serde_json::json!({ "content": [{ "text": " answer " }] });
        assert_eq!(extract_text(&AiProvider::Anthropic, &a), "answer");
        let o = serde_json::json!({ "choices": [{ "message": { "content": "ok" } }] });
        assert_eq!(extract_text(&AiProvider::Openai, &o), "ok");
        assert_eq!(extract_text(&AiProvider::Openai, &serde_json::json!({})), "");
    }

    /// A local server that answers every request with a redirect: the client must report the
    /// redirect status and never follow it.
    #[tokio::test]
    async fn redirects_are_not_followed() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let server = tokio::spawn(async move {
            let (mut sock, _) = listener.accept().await.unwrap();
            let mut buf = vec![0u8; 8192];
            let _ = sock.read(&mut buf).await;
            let reply = "HTTP/1.1 302 Found\r\nLocation: http://example.com/steal\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
            sock.write_all(reply.as_bytes()).await.unwrap();
        });
        let provider = AiProvider::Local { port };
        let req = build_request(&MemStore, &provider, "", "hi").unwrap();
        let err = send(&provider, req).await.unwrap_err();
        assert_eq!(err, "the AI service answered 302");
        server.await.unwrap();
    }
}
