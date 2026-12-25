# Contributing to FluxSheets

## Dev setup

Prerequisites: Node.js + npm, and a Rust toolchain (for the Tauri backend).

```bash
cd app
npm install
npm run tauri dev   # dev server on port 1427
```

## Tests and gates

Run these before opening a pull request — they are the project's definition of done:

```bash
cd app && npm run gate        # tsc + vitest + qc-playwright real-UI + XLSX fidelity
cd app/src-tauri && cargo test
```

## Ground rules

- **Design identity is frozen.** Do not change colors, spacing, layout, component
  structure, or copy tone in the live UI. Correctness, security, and standards fixes only.
- **Offline-first.** No new network egress, no telemetry, no unreviewed dependencies.
- Read `README.md` and `CHANGELOG.md` first for the current scope and state.

## Pull requests

- Open an issue first for anything beyond a small fix.
- Keep changes minimal and scoped; match the surrounding code style.
- Describe what you changed and which gates you ran.
