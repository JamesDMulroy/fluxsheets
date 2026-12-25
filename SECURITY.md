# Security

## Supported Versions

Security fixes are applied to the current release line:

- **0.3.x** — supported

## Reporting a Vulnerability

FluxSheets is maintained by a single maintainer. To report a vulnerability, contact
the maintainer **privately** — open a draft/security advisory in this repository if
the platform supports it, otherwise email <https://jamesmulroy.com>. Please do **not** open a public issue for security reports.

We follow coordinated disclosure: we will acknowledge your report, work with you to
confirm the issue, develop a fix, and credit you in the release notes if you wish.

## Threat Model (local desktop app)

FluxSheets is an offline-first local app; there are no servers, accounts, or cloud
surfaces. The meaningful attack classes are:

1. **Malicious workbook/import files.** A crafted `.fxs`, CSV, or XLSX file is parsed
   by the app. Formula injection (cell values that evaluate unexpectedly when a file
   is opened or exported) falls in this class.
2. **Sheet-protection bypass.** Password-protected sheets must not be modifiable
   without the password — through the dialog, the store, or the REST
   `set_protection` route. This class was hardened on 2026-06-29 (salted PBKDF2
   verifier gating all three paths; see CHANGELOG).
3. **Loopback REST API abuse.** The optional local API is off by default,
   localhost-only, and gated by a 256-bit CSPRNG token with a strict CSP and scoped
   CORS. Bugs that let a local process or web content call it without the token are
   security issues.
4. **Egress from optional AI features.** AI-assist features must make no network
   requests unless explicitly enabled and configured.

Reports in any of these classes are treated as priorities.

## Dependency advisories

`cargo audit` on `app/src-tauri/Cargo.lock` found 0 vulnerabilities in 510 crates on 2026-11-27.
It lists three warnings, none of which is in the Windows build. `cargo tree --target x86_64-pc-windows-msvc -i chrono`, `-i proc-macro-error`, and `-i glib` each print nothing. These dependencies come in only through the Linux WebView stack (GTK) that Tauri uses on Linux.

- `chrono` is unmaintained (RUSTSEC-2026-0543).
- `proc-macro-error` is unmaintained (RUSTSEC-2024-0370).
- `glib` is unsound (RUSTSEC-2024-0429).

There is no ignore list. The audit runs in full and these warnings are reviewed at each release.
`npm audit` for the app and the MCP server found 0 vulnerabilities.
