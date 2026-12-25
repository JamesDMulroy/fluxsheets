# FluxSheets — browser-harness regression suite

Playwright E2E regression tests that exercise the **real app UI** running as a
Vite dev server in browser/safeTauri mode (no Tauri shell required). They guard
the 6 bugs fixed in 2026-06 plus core spreadsheet behavior.

## Setup
Playwright is already a dependency of this package — install it here, not in `app/`:
```
cd qc-playwright
npm i
npx playwright install chromium
```
The app dev server must be running on http://localhost:1427 first (see Run below).

## Run
```
# 1. start the dev server (separate terminal)
cd app && npm run dev          # serves http://localhost:1427

# 2. run the suite
node qc-playwright/regression.mjs
# or against another origin:
BASE_URL=http://localhost:1427 node qc-playwright/regression.mjs
```
Exit code 0 = all green; non-zero = at least one regression.

## What it guards (each maps to a fixed bug)
| Scenario | Bug it catches |
|---|---|
| Welcome "Open a new sheet" enters the grid | Welcome CTAs were dead (no `onStart`) |
| `=A1+A2` computes 30 | core formula engine |
| Formula Explainer opens + closes on Escape | modal was not Escape-closable |
| Grid repaints immediately after Replace All | grid subscribed to a stable ref; stale after cell mutations |
| Sort then Ctrl+Z restores original order | `sortColumn` recorded no undo entry (data corruption) |
| Delete-row then Ctrl+Z restores the row | insert/delete rows/cols + multi-sort recorded no undo (data loss) |
| Conditional format applies a color, no style warning | grid mixed `background`/`backgroundColor` shorthand |
| Zero console/page errors across all scenarios | general health gate |

Verified to FAIL on the pre-fix tree and PASS post-fix per `_docs/workflow/BUG-FIX-PROTOCOL.md` §VIII.

> Browser-harness note: file-dialog operations (Open/Save/Import/Export) require
> the Tauri runtime and are intentionally not exercised here — they no-op (caught)
> in plain-browser mode. Drive those via the desktop build or the embedded REST API.
