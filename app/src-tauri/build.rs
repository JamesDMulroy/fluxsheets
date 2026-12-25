fn main() {
    // Per-build fingerprint for the WebView2 cache guard. Release/reproducible
    // builds set SOURCE_DATE_EPOCH to a stable Unix timestamp derived from the
    // release source; release builds must provide a valid stable timestamp.
    //
    println!("cargo:rerun-if-env-changed=SOURCE_DATE_EPOCH");
    // Cargo caches build scripts, so without a trigger a new frontend build could
    // reuse the previous BUILD_FINGERPRINT. Watch the built frontend (frontendDist)
    // so any dist change refreshes the fingerprint (2026-08-10 review finding).
    println!("cargo:rerun-if-changed=../dist");
    let release = std::env::var("PROFILE").map(|p| p == "release").unwrap_or(false);
    let fingerprint = match std::env::var("SOURCE_DATE_EPOCH") {
        Ok(value) => parse_epoch(&value)
            .unwrap_or_else(|| panic!("SOURCE_DATE_EPOCH is not a Unix timestamp: {value:?}")),
        Err(_) if release => panic!("release builds must set SOURCE_DATE_EPOCH (for example the commit time: git log -1 --format=%ct)"),
        Err(_) => std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs()
            .to_string(),
    };
    println!("cargo:rustc-env=BUILD_FINGERPRINT={fingerprint}");
    tauri_build::build()
}

fn parse_epoch(value: &str) -> Option<String> {
    let trimmed = value.trim();
    (!trimmed.is_empty() && trimmed.parse::<u64>().is_ok()).then(|| trimmed.to_owned())
}

#[cfg(test)]
mod tests {
    use super::parse_epoch;

    #[test]
    fn invalid_epoch_is_rejected_instead_of_using_wall_clock() {
        assert_eq!(parse_epoch("not-a-timestamp"), None);
        assert_eq!(parse_epoch(""), None);
    }
}
