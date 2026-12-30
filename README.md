# FluxSheets

FluxSheets is a free, offline-first desktop spreadsheet — a local Excel-class app with
no accounts, no servers, and no cloud dependency. Workbooks are saved as `.fxs` files
on your own disk; CSV and XLSX import/export are built in. Every feature is free,
including pivots, solver, scenarios, charts, macros, and optional AI analysis.

FluxSheets reads and writes only files you choose in its own Open and Save dialogs. A file
listed under recent files by an earlier version must be opened once more with Open file. A
formula that reads another workbook (IMPORTRANGE) shows `#LINK!` until you open that workbook
or choose "Allow this workbook…" once.

## Upgrading from 0.2.x to 0.3.0

- FluxSheets now reads and writes only files you choose in its own Open and Save dialogs: a file in the recent list of 0.2.x must be opened once more with Open file, and a formula that reads another workbook shows `#LINK!` until you open or allow that workbook once.
- A formula with an array constant such as `{1,2,3}` now shows `#ERROR!`. Before 0.3.0 the braces were ignored, so such a formula could show a wrong number (for example `SUMPRODUCT({1,2},{3,4})` showed 24 instead of 11). See "Not supported yet".
- Settings carry over. They now live in a new file next to the old one; the old settings file is left in place and can be deleted by hand once 0.3.0 runs. If the old file was damaged, FluxSheets starts with default settings and says so once.
- Dates are now stored as day numbers, the same way Excel stores them. A workbook saved by 0.2.x is converted when you open it; you do not have to do anything. The first time you save such a workbook, FluxSheets first keeps a copy of the old file next to it with `.bak` added to the name. It never overwrites a `.bak` that is already there.

## Not supported yet

- Array constants in formulas, such as `{1,2,3}` or `SUM({1;2;3})`. Put the values in cells and use a range instead.
- Whole-column and whole-row references, such as `A:A` or `1:1`. Use a bounded range such as `A1:A1000`.

- `INDEX` with a row or column number of 0 (a whole row or column, in Excel). Give both a row and a column number; 0 shows `#VALUE!`.
- `COUPDAYS` with basis 1 (actual/actual) uses a whole-day approximation and can differ slightly from Excel.

A formula that uses array constants or whole-column or whole-row references shows `#ERROR!` instead of a result; it never returns a number computed from them.

## Install

FluxSheets runs on Windows 10 and 11 (64-bit).

1. Open the Releases page of this repository and pick the newest release.
2. Download `FluxSheets_<version>_x64-setup.exe` (or the `.msi` if you prefer an MSI package).
3. Optional: compare the file's SHA-256 with the line for it in `SHA256SUMS.txt` from the same release. In PowerShell: `Get-FileHash .\FluxSheets_<version>_x64-setup.exe -Algorithm SHA256`.
4. Run the installer. The setup.exe installs for the current user and needs no administrator rights; the MSI installs for all users and asks for them.

The installers are not code-signed, so Windows SmartScreen may show "Windows protected your PC". Choose "More info", then "Run anyway". FluxSheets uses the Microsoft Edge WebView2 runtime, which Windows 11 already has; the installer fetches it if it is missing.

To remove FluxSheets, use "Installed apps" in Windows Settings.

## Updates

FluxSheets never checks for updates by itself. New versions are published on the Releases page and at https://jamesmulroy.com/git/. To update, download the new installer and run it; your workbooks and settings are kept.

## AI (optional)

AI is off until you choose a provider in Settings. Choose Anthropic, OpenAI, a local
model on this computer (`127.0.0.1`, no key), or a custom HTTPS OpenAI-compatible
endpoint. AI keys are kept in the system credential store (Windows Credential
Manager or macOS Keychain), never in the app's files or local storage. AI requests
are sent by the app to your chosen provider; a saved key is only sent to the host
it was saved for.

Built with Tauri 2 + React 19 + TypeScript 5.8 + Zustand, with a from-scratch formula
engine. Identifier: `com.summitflux.fluxsheets`.

## Run in development

```bash
cd app
npm install
npm run tauri dev   # dev server on port 1427
```

## Gates (run before claiming any change is done)

```bash
cd app && npm run gate        # tsc + vitest + XLSX fidelity
cd app/src-tauri && cargo test
node qc-playwright/regression.mjs   # real-UI QC (separate step; needs the dev server running on :1427)
```

`qc-playwright/` (repo root) holds the real-UI QC harness.

## Screenshots

Real renders of the live UI (Playwright, headless Chromium, fixture data — no
composited or edited images; see the full matrix and capture method linked below).

| | |
|---|---|
| ![Welcome screen](docs/screenshots/prelaunch/01-welcome.png) | ![Populated grid](docs/screenshots/prelaunch/04-grid-populated.png) |
| Welcome screen — new/open CTAs, honest empty recents list | Grid with formulas, computed results, and the Cell Lens panel |
| ![Formula ribbon](docs/screenshots/prelaunch/08-ribbon-formula.png) | ![Pivot table builder](docs/screenshots/prelaunch/17-pivot-builder.png) |
| Formula ribbon — functions, Goal Seek, sensitivity, scenarios | Pivot table builder |
| ![Conditional formatting result](docs/screenshots/prelaunch/15-conditional-format-result.png) | ![Sample workbook with AI honesty banner](docs/screenshots/prelaunch/22-demo-workbook.png) |
| Conditional formatting applied on the real grid | Sample workbook — `=AI()` cells resolved to pre-computed results, with the honesty banner explaining nothing was sent to a live AI provider |

## Documentation

- `CHANGELOG.md` — what changed in each release.
- `customer-documents/` — user-facing overview and getting-started docs.
