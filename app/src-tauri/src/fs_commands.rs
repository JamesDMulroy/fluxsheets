//! File read/write IPC for open/save of spreadsheet files.
//!
//! TRUST BOUNDARY: the renderer never names a file it may read or write on its own. Files are
//! chosen in native dialogs run from Rust (`fs_pick_open_file`, `fs_pick_save_file`); the chosen
//! file is remembered, canonical, in a Rust-owned list in app_local_data_dir (outside every
//! renderer-writable location), and the read/write commands accept exactly those files: never
//! their folders or siblings. A path string from the WebView (a recent file from an earlier
//! version, a formula, a REST call) is refused until the user picks that file once.
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

/// Upper bound on a single IMPORTRANGE read (bytes). Bounds memory so a hostile / giant
/// workbook cannot OOM the process; the read is capped at MAX+1 regardless of file size.
const MAX_IMPORT_RANGE_BYTES: u64 = 25 * 1024 * 1024; // 25 MB

/// CONFINED, size-bounded read for the IMPORTRANGE formula (SEC-02).
///
/// Unlike `read_text_spreadsheet_file` (limited to files the user picked in the native
/// dialog), this command is reachable from a *formula* — untrusted spreadsheet content — so
/// it MUST NOT read arbitrary disk paths. Confinement rules:
///   * `root` is the allowed base directory (the directory of the currently-open workbook).
///   * `path` may be absolute or relative-to-root; either way the canonicalized target must live
///     inside the canonicalized root. `..` traversal and absolute escapes canonicalize outside the
///     root and are rejected.
///   * only `.fxs` files may be read.
///   * the read is size-capped (see `MAX_IMPORT_RANGE_BYTES`).
/// Any violation returns `Err(..)` (fail closed) — the frontend maps that to a `#REF!` cell error.
/// Error for a linked workbook the user has not opened or allowed in this app.
pub const LINKED_NOT_APPROVED: &str = "linked workbook not opened";

#[tauri::command]
pub fn read_confined_spreadsheet_file(app: AppHandle, root: String, path: String) -> Result<String, String> {
    let approved = approved_files_path(&app).map(|f| load_files_file(&f)).unwrap_or_default();
    read_confined_with(root, path, |target| file_is_approved(target, &approved))
}

fn read_confined_with(root: String, path: String, is_approved: impl Fn(&Path) -> bool) -> Result<String, String> {
    // SECURITY: reject UNC / verbatim / device paths on the RAW string BEFORE any OS path
    // resolution. On Windows, `\\host\share\x.fxs` is "absolute", and `fs::canonicalize` on it
    // performs SMB/DNS resolution + an NTLM handshake against a REMOTE host — network I/O + a
    // credential-leak vector — which would run before the confinement check below. The `source`
    // here is formula-controlled, so it must never reach canonicalize. Windows treats ANY two
    // leading separators (`\\`, `//`, and mixed `\/`, `/\`) as a UNC/verbatim/device prefix,
    // so gate on "both of the first two bytes are separators". Drive-absolute (`C:\…`) and
    // relative paths are fine — they canonicalize locally and are then confined below.
    {
        let b = path.as_bytes();
        let is_sep = |c: u8| c == b'\\' || c == b'/';
        if b.len() >= 2 && is_sep(b[0]) && is_sep(b[1]) {
            return Err("path outside allowed root".to_string());
        }
    }

    let root_canon = fs::canonicalize(Path::new(&root)).map_err(|e| format!("invalid root: {e}"))?;

    // Resolve the target relative to root unless it is already absolute.
    let requested = Path::new(&path);
    let candidate: PathBuf = if requested.is_absolute() {
        requested.to_path_buf()
    } else {
        root_canon.join(requested)
    };
    // canonicalize resolves symlinks + `..`; a missing file errors here (fail closed).
    let target = fs::canonicalize(&candidate).map_err(|e| format!("not found: {e}"))?;

    // Confinement: the resolved target must be inside the resolved root.
    if !target.starts_with(&root_canon) {
        return Err("path outside allowed root".to_string());
    }

    // Only .fxs workbooks are importable.
    let is_fxs = target
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("fxs"))
        .unwrap_or(false);
    if !is_fxs {
        return Err("not an .fxs file".to_string());
    }
    // Strict: a linked workbook loads only once the user has opened or allowed that exact file.
    if !is_approved(&target) {
        return Err(LINKED_NOT_APPROVED.to_string());
    }

    // Bounded read: never buffer more than the cap + 1 byte, whatever the real file size is.
    let file = fs::File::open(&target).map_err(|e| e.to_string())?;
    let mut buf = Vec::new();
    file.take(MAX_IMPORT_RANGE_BYTES + 1)
        .read_to_end(&mut buf)
        .map_err(|e| e.to_string())?;
    if buf.len() as u64 > MAX_IMPORT_RANGE_BYTES {
        return Err("file too large".to_string());
    }
    String::from_utf8(buf).map_err(|_| "file is not valid UTF-8".to_string())
}

// ─── Approved files ──────────────────────────────────────────────

const APPROVED_FILES_FILE: &str = "approved-files.json";
/// Hard ceilings for one read (same order as the 64 MiB xlsx import guard). A caller's max_bytes can
/// only lower the binary ceiling, never raise it.
const MAX_TEXT_READ_BYTES: u64 = 64 * 1024 * 1024;
const MAX_BINARY_READ_BYTES: u64 = 64 * 1024 * 1024;

fn check_size(target: &Path, cap: u64) -> Result<(), String> {
    let len = fs::metadata(target).map_err(|e| e.to_string())?.len();
    if len > cap {
        return Err(format!("file too large: {len} bytes"));
    }
    Ok(())
}
const MAX_APPROVED_FILES: usize = 2000;

fn approved_files_path(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_local_data_dir().ok().map(|d| d.join(APPROVED_FILES_FILE))
}

/// Remembered files, oldest first (missing, unreadable or corrupt list: none).
fn load_files_file(path: &Path) -> Vec<PathBuf> {
    fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str::<Vec<String>>(&s).ok())
        .map(|v| v.into_iter().map(PathBuf::from).collect())
        .unwrap_or_default()
}

fn save_files_file(path: &Path, list: &[PathBuf]) -> Result<(), String> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| format!("Cannot save the file list: {e}"))?;
    }
    let v: Vec<String> = list.iter().map(|f| f.to_string_lossy().to_string()).collect();
    let json = serde_json::to_string_pretty(&v).map_err(|e| e.to_string())?;
    crate::app_state::write_atomic(path, json.as_bytes()).map_err(|e| format!("Cannot save the file list: {e}"))
}

/// Add `file` as the newest entry (moving it if present) and keep at most `cap`.
fn remember_file(list: &mut Vec<PathBuf>, file: PathBuf, cap: usize) {
    list.retain(|f| f != &file);
    list.push(file);
    if list.len() > cap {
        let extra = list.len() - cap;
        list.drain(0..extra);
    }
}

fn file_is_approved(resolved: &Path, files: &[PathBuf]) -> bool {
    files.iter().any(|f| f == resolved)
}

/// Canonical form of a file that may not exist yet: its existing parent canonicalized, name re-appended.
/// UNC / device paths are refused before any resolution (no SMB/NTLM traffic).
/// The Windows verbatim form `\\?\C:\x` (what fs::canonicalize returns) as the plain `C:\x`; other
/// paths unchanged. UNC and device forms (`\\?\UNC\...`, `\\.\...`, `\\host\...`) stay as they are, so
/// they stay refused.
fn simplify_local(path: &str) -> String {
    let b = path.as_bytes();
    if path.starts_with("\\\\?\\") && b.len() >= 6 && b[4].is_ascii_alphabetic() && b[5] == b':' {
        return path[4..].to_string();
    }
    path.to_string()
}

fn resolve_file(path: &str) -> Result<PathBuf, String> {
    let path = simplify_local(path);
    let path = path.as_str();
    let b = path.as_bytes();
    let is_sep = |c: u8| c == b'\\' || c == b'/';
    if b.len() >= 2 && is_sep(b[0]) && is_sep(b[1]) {
        return Err("Network and device paths are not supported".to_string());
    }
    let p = Path::new(path);
    if let Ok(c) = fs::canonicalize(p) {
        return Ok(c);
    }
    let name = p.file_name().ok_or("Invalid file path")?;
    let parent = p.parent().filter(|d| !d.as_os_str().is_empty()).ok_or("Invalid file path")?;
    let parent = fs::canonicalize(parent).map_err(|_| "The folder does not exist".to_string())?;
    Ok(parent.join(name))
}

fn not_approved(path: &Path) -> String {
    format!(
        "This file was not opened with Open file in this app ({}). Use Open file to choose it again.",
        path.display()
    )
}

/// The resolved path, if it is exactly a file the user picked.
fn approved_target(list_file: Option<PathBuf>, path: &str) -> Result<PathBuf, String> {
    let target = resolve_file(path)?;
    let files = list_file.map(|f| load_files_file(&f)).unwrap_or_default();
    if file_is_approved(&target, &files) {
        Ok(target)
    } else {
        Err(not_approved(&target))
    }
}

/// Serialises read-modify-write of the Rust-owned lists (two picks at once must not lose one).
static LIST_WRITE: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn approve_file(app: &AppHandle, file: PathBuf) -> Result<(), String> {
    let _guard = LIST_WRITE.lock().map_err(|_| "list lock poisoned".to_string())?;
    let Some(list_path) = approved_files_path(app) else { return Err("No app data folder".into()) };
    let mut list = load_files_file(&list_path);
    remember_file(&mut list, file, MAX_APPROVED_FILES);
    save_files_file(&list_path, &list)
}

#[tauri::command]
pub fn read_text_spreadsheet_file(app: AppHandle, path: String) -> Result<String, String> {
    let target = approved_target(approved_files_path(&app), &path)?;
    check_size(&target, MAX_TEXT_READ_BYTES)?;
    fs::read_to_string(target).map_err(|err| err.to_string())
}

#[tauri::command]
pub fn write_text_spreadsheet_file(app: AppHandle, path: String, contents: String) -> Result<(), String> {
    let target = approved_target(approved_files_path(&app), &path)?;
    fs::write(target, contents).map_err(|err| err.to_string())
}

#[tauri::command]
pub fn read_binary_spreadsheet_file(app: AppHandle, path: String, max_bytes: Option<u64>) -> Result<Vec<u8>, String> {
    let target = approved_target(approved_files_path(&app), &path)?;
    check_size(&target, max_bytes.unwrap_or(MAX_BINARY_READ_BYTES).min(MAX_BINARY_READ_BYTES))?;
    fs::read(target).map_err(|err| err.to_string())
}

#[tauri::command]
pub fn write_binary_spreadsheet_file(app: AppHandle, path: String, bytes: Vec<u8>) -> Result<(), String> {
    let target = approved_target(approved_files_path(&app), &path)?;
    fs::write(target, bytes).map_err(|err| err.to_string())
}

/// Keeps one untouched copy of an approved workbook as `<name>.bak` beside it, taken before a save
/// that changes how its values are stored. The renderer names only the approved file: the copy's
/// name is fixed here, and an existing `.bak` (a file, a folder or a link) is never replaced or
/// followed. Ok(true) = the copy was written now; Ok(false) = one was already there.
fn backup_once(target: &Path) -> Result<bool, String> {
    let mut name = target.file_name().ok_or("Invalid file path")?.to_os_string();
    name.push(".bak");
    let bak = target.with_file_name(name);
    if fs::symlink_metadata(&bak).is_ok() {
        return Ok(false);
    }
    check_size(target, MAX_TEXT_READ_BYTES)?;
    let bytes = fs::read(target).map_err(|err| err.to_string())?;
    let mut out = match fs::OpenOptions::new().write(true).create_new(true).open(&bak) {
        Ok(file) => file,
        Err(err) if err.kind() == std::io::ErrorKind::AlreadyExists => return Ok(false),
        Err(err) => return Err(err.to_string()),
    };
    if let Err(err) = out.write_all(&bytes).and_then(|_| out.sync_all()) {
        drop(out);
        fs::remove_file(&bak).ok(); // ours: create_new made it just now
        return Err(err.to_string());
    }
    Ok(true)
}

#[tauri::command]
pub fn backup_spreadsheet_file(app: AppHandle, path: String) -> Result<bool, String> {
    let target = approved_target(approved_files_path(&app), &path)?;
    backup_once(&target)
}

#[derive(serde::Deserialize)]
pub struct DialogFilter {
    pub name: String,
    pub extensions: Vec<String>,
}

fn with_filters(
    mut b: tauri_plugin_dialog::FileDialogBuilder<tauri::Wry>,
    filters: &Option<Vec<DialogFilter>>,
) -> tauri_plugin_dialog::FileDialogBuilder<tauri::Wry> {
    if let Some(fs) = filters {
        for f in fs {
            let exts: Vec<&str> = f.extensions.iter().map(|e| e.as_str()).collect();
            b = b.add_filter(f.name.clone(), &exts);
        }
    }
    b
}

/// Native "open" dialog run from Rust; approves and returns the chosen file (None = cancelled).
#[tauri::command]
pub async fn fs_pick_open_file(app: AppHandle, filters: Option<Vec<DialogFilter>>) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    let picker = app.clone();
    let picked = tauri::async_runtime::spawn_blocking(move || with_filters(picker.dialog().file(), &filters).blocking_pick_file())
        .await
        .map_err(|e| e.to_string())?;
    let Some(picked) = picked else { return Ok(None) };
    let path = fs::canonicalize(picked.into_path().map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    if !path.is_file() {
        return Err("The chosen item is not a file".to_string());
    }
    approve_file(&app, path.clone())?;
    Ok(Some(simplify_local(&path.to_string_lossy())))
}

/// Native "save as" dialog run from Rust; approves and returns the chosen path (None = cancelled).
#[tauri::command]
pub async fn fs_pick_save_file(
    app: AppHandle,
    default_name: Option<String>,
    filters: Option<Vec<DialogFilter>>,
) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    let picker = app.clone();
    let picked = tauri::async_runtime::spawn_blocking(move || {
        let mut b = with_filters(picker.dialog().file(), &filters);
        if let Some(name) = default_name {
            b = b.set_file_name(name);
        }
        b.blocking_save_file()
    })
    .await
    .map_err(|e| e.to_string())?;
    let Some(picked) = picked else { return Ok(None) };
    let raw = picked.into_path().map_err(|e| e.to_string())?;
    let path = resolve_file(&raw.to_string_lossy())?;
    approve_file(&app, path.clone())?;
    Ok(Some(simplify_local(&path.to_string_lossy())))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::env;

    fn rc(root: String, path: String) -> Result<String, String> {
        read_confined_with(root, path, |_| true)
    }

    fn unique_dir(tag: &str) -> PathBuf {
        let mut d = env::temp_dir();
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        d.push(format!("fluxsheets_importrange_{tag}_{nanos}"));
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn reads_confined_fxs_inside_root() {
        let root = unique_dir("ok");
        let file = root.join("book.fxs");
        fs::write(&file, "{\"version\":1,\"sheets\":[]}").unwrap();

        // Relative-to-root path resolves and reads.
        let got = rc(
            root.to_string_lossy().to_string(),
            "book.fxs".to_string(),
        )
        .expect("confined read should succeed");
        assert!(got.contains("\"sheets\""));

        // Absolute path that is still inside root also reads.
        let got_abs = rc(
            root.to_string_lossy().to_string(),
            file.to_string_lossy().to_string(),
        )
        .expect("absolute in-root read should succeed");
        assert!(got_abs.contains("\"version\""));

        fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn rejects_traversal_outside_root() {
        // Secret file OUTSIDE the workspace root.
        let base = unique_dir("escape");
        let root = base.join("workspace");
        fs::create_dir_all(&root).unwrap();
        let secret = base.join("secret.fxs");
        fs::write(&secret, "TOP SECRET").unwrap();

        // `..` escape must be rejected — NOT read.
        let res = rc(
            root.to_string_lossy().to_string(),
            "../secret.fxs".to_string(),
        );
        assert!(res.is_err(), "traversal escape must be rejected, got: {res:?}");

        // Absolute path outside root must be rejected too.
        let res_abs = rc(
            root.to_string_lossy().to_string(),
            secret.to_string_lossy().to_string(),
        );
        assert!(res_abs.is_err(), "absolute-outside-root must be rejected");

        fs::remove_dir_all(&base).ok();
    }

    #[test]
    fn rejects_unc_paths_without_resolving_them() {
        // A UNC path must be rejected on the raw string BEFORE any canonicalize (which would
        // trigger SMB/DNS/NTLM to a remote host). Uses a non-existent root so that if the UNC
        // check did NOT short-circuit, the function would fail at root canonicalize instead —
        // either way it must return Err, and it must return promptly (no network wait).
        for unc in [
            r"\\attacker.example\share\x.fxs",
            "//attacker.example/share/x.fxs",
            r"\/attacker.example\share\x.fxs",
            r"/\attacker.example/share/x.fxs",
            r"\\?\C:\Windows\win.fxs",
            r"\\.\PhysicalDrive0",
        ] {
            let res = rc(
                r"C:\definitely\nonexistent\root".to_string(),
                unc.to_string(),
            );
            assert_eq!(
                res.err().as_deref(),
                Some("path outside allowed root"),
                "UNC/verbatim/device path must be rejected pre-resolution: {unc}"
            );
        }
    }

    #[test]
    fn rejects_non_fxs_extension() {
        let root = unique_dir("ext");
        let file = root.join("data.txt");
        fs::write(&file, "not a workbook").unwrap();
        let res = rc(
            root.to_string_lossy().to_string(),
            "data.txt".to_string(),
        );
        assert!(res.is_err(), "non-.fxs must be rejected");
        fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn rejects_oversized_file() {
        let root = unique_dir("big");
        let file = root.join("huge.fxs");
        // Write MAX + 1KB of bytes.
        let big = vec![b'a'; (MAX_IMPORT_RANGE_BYTES as usize) + 1024];
        fs::write(&file, &big).unwrap();
        let res = rc(
            root.to_string_lossy().to_string(),
            "huge.fxs".to_string(),
        );
        assert!(res.is_err(), "oversized file must be rejected");
        fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn a_linked_workbook_needs_its_own_approval() {
        let root = unique_dir("linked");
        let file = root.join("other.fxs");
        fs::write(&file, "{}").unwrap();
        let res = read_confined_with(root.to_string_lossy().to_string(), "other.fxs".to_string(), |_| false);
        assert_eq!(res.err().as_deref(), Some(LINKED_NOT_APPROVED));
        let resolved = fs::canonicalize(&file).unwrap();
        let ok = read_confined_with(root.to_string_lossy().to_string(), "other.fxs".to_string(), |t| t == resolved);
        assert!(ok.is_ok());
        fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn only_exactly_approved_files_are_reachable() {
        let dir = fs::canonicalize(unique_dir("approved")).unwrap();
        let picked = dir.join("a.fxs");
        fs::write(&picked, "x").unwrap();
        let sibling = dir.join("b.fxs");
        fs::write(&sibling, "y").unwrap();
        let list = dir.join("list.json");
        save_files_file(&list, &[fs::canonicalize(&picked).unwrap()]).unwrap();
        assert!(approved_target(Some(list.clone()), &picked.to_string_lossy()).is_ok());
        assert!(approved_target(Some(list.clone()), &sibling.to_string_lossy()).is_err(), "a sibling is not approved");
        assert!(approved_target(Some(list.clone()), &dir.to_string_lossy()).is_err(), "the folder is not approved");
        assert!(approved_target(None, &picked.to_string_lossy()).is_err(), "no list approves nothing");
        fs::write(&list, "{corrupt").unwrap();
        assert!(approved_target(Some(list), &picked.to_string_lossy()).is_err(), "a corrupt list approves nothing");
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_backup_is_written_once_and_never_replaced() {
        let dir = fs::canonicalize(unique_dir("bak")).unwrap();
        let book = dir.join("a.fxs");
        fs::write(&book, "old").unwrap();
        assert_eq!(backup_once(&book), Ok(true));
        assert_eq!(fs::read_to_string(dir.join("a.fxs.bak")).unwrap(), "old");
        fs::write(&book, "new").unwrap();
        assert_eq!(backup_once(&book), Ok(false), "the first copy stays");
        assert_eq!(fs::read_to_string(dir.join("a.fxs.bak")).unwrap(), "old");
        assert_eq!(fs::read_to_string(&book).unwrap(), "new", "the workbook is not touched");

        let other = dir.join("b.fxs");
        fs::write(&other, "x").unwrap();
        fs::create_dir(dir.join("b.fxs.bak")).unwrap();
        assert_eq!(backup_once(&other), Ok(false), "a folder with that name is left alone");
        assert!(backup_once(&dir.join("missing.fxs")).is_err(), "nothing to copy");
        assert!(!dir.join("missing.fxs.bak").exists());
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_save_target_may_not_exist_yet_but_its_folder_must() {
        let dir = fs::canonicalize(unique_dir("save")).unwrap();
        assert_eq!(resolve_file(&dir.join("new.fxs").to_string_lossy()).unwrap(), dir.join("new.fxs"));
        assert!(resolve_file(&dir.join("missing").join("new.fxs").to_string_lossy()).is_err(), "no folder creation");
        assert!(resolve_file(r"\\host\share\x.fxs").is_err(), "no network paths");
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn reads_have_a_fixed_ceiling() {
        let dir = fs::canonicalize(unique_dir("cap")).unwrap();
        let f = dir.join("a.fxs");
        fs::write(&f, vec![b'a'; 2048]).unwrap();
        assert!(check_size(&f, 4096).is_ok());
        assert_eq!(check_size(&f, 1024).err().unwrap(), "file too large: 2048 bytes");
        assert_eq!(u64::MAX.min(MAX_BINARY_READ_BYTES), MAX_BINARY_READ_BYTES, "a huge max_bytes cannot raise the ceiling");
        assert!(MAX_TEXT_READ_BYTES <= 64 * 1024 * 1024);
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn verbatim_local_paths_are_accepted_but_unc_and_device_paths_are_not() {
        assert_eq!(simplify_local("\\\\?\\C:\\Data\\a.fxs"), "C:\\Data\\a.fxs");
        assert_eq!(simplify_local("\\\\?\\UNC\\host\\share\\a.fxs"), "\\\\?\\UNC\\host\\share\\a.fxs");
        assert!(resolve_file("\\\\?\\UNC\\host\\share\\a.fxs").is_err());
        assert!(resolve_file("\\\\.\\PhysicalDrive0").is_err());
        assert!(resolve_file("\\\\host\\share\\a.fxs").is_err());
        let dir = fs::canonicalize(unique_dir("verbatim")).unwrap(); // verbatim form on Windows
        let f = dir.join("v.fxs");
        fs::write(&f, "x").unwrap();
        assert_eq!(resolve_file(&f.to_string_lossy()).unwrap(), fs::canonicalize(&f).unwrap());
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn the_list_is_capped_oldest_out() {
        let mut list = Vec::new();
        for i in 0..5 {
            remember_file(&mut list, PathBuf::from(format!("/f{i}")), 3);
        }
        assert_eq!(list, vec![PathBuf::from("/f2"), PathBuf::from("/f3"), PathBuf::from("/f4")]);
        assert_eq!(MAX_APPROVED_FILES, 2000);
    }
}
