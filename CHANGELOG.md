# Changelog

## [0.3.4]

### Security
- **Dependencies:** Tauri is updated to 2.13. The Linux window libraries it brings in no longer include the old glib version that had a known advisory.

## [0.3.3]

### Security
- **Comment export:** In the CSV export of comments, text that begins with =, +, -, @ or a tab is written with a leading apostrophe, the same as cell export.
- **Print and PDF:** Page margins from a workbook are used only when they are plain numbers; anything else falls back to the default margin.
- **Cell images:** A cell image is shown only from inline image data. A workbook cannot point a cell at a web or file address.
- **Sparklines:** A sparkline colour from a workbook is used only when it is a plain colour value.
- **External content notice:** The notice now says that enabled web formulas can send values from the workbook to the sites they name.

## [0.3.2]

### Security
- **CSV export:** Text that begins with =, +, -, @ or a tab is written with a leading apostrophe, so a spreadsheet program opens it as text and not as a formula. Numbers and real formulas are unchanged.
- **Dependencies:** The JSON library is updated to a version without known advisories.

## [0.3.1]

### Security
- **Spreadsheet import:** Excel and OpenDocument files are now read with the current SheetJS parser. The older styled-writer library is used only for saving.
- **Cell links:** Ctrl-click on a cell link opens only web (http, https) and mail links. Other link types in a workbook are ignored.
- **Optional bridge:** The bridge's dependency lockfile is updated to versions without known advisories.

## [0.3.0]

### Added
- **Keyboard settings:** Settings switches can be operated from the keyboard.
- **Macro replay:** Macro replay runs every recorded step type and reports unknown steps.
- **Date criteria:** Date text in formulas and COUNTIF/SUMIF criteria is interpreted as a date serial.
- **Date formatting:** TEXT formats dates and times like the cell formatter.
- **Date validation:** Date data validation compares serial days.
- **Typed dates:** Typed dates receive date formats and date serials display correctly.
- **CSV dates:** CSV export writes dates and times as displayed values.
- **Imported formats:** CSV import and open preserve imported date number formats.
- **Version footer:** The Help footer shows the real app version.

### Changed
- **Free release:** removed licensing, the 14-day trial, Pro tier, licence REST routes, and in-app updater. Every feature is free, including solver, pivots, scenarios, charts, macros, and AI analysis. “Check for a newer version” opens the download page in the browser.
- **Dates are serial numbers:** API and MCP cell values for dates are now spreadsheet serials (45322 = 2024-01-31), not JavaScript milliseconds; `display` contains the formatted text.
- **Pivot date grouping:** Pivot date grouping reads dates through the date helpers.
- **XLSX date round trips:** XLSX round trips preserve date serials and number formats.

### Security
- **AI credentials and requests:** AI keys are stored in the OS credential store instead of WebView local storage; AI requests run from Rust. A saved key is sent only to the host it was saved for, with a one-time migration of an old key and a visible notice if migration fails.
- **Network boundaries:** pinned the http plugin scope to the local REST health probe and removed AI hosts from CSP `connect-src`. Web formulas and URL import fetch only through the SSRF-guarded Rust command.

### Fixed
- **CSV import performance:** 8 MiB imports now use slice-based parsing (previously 13 seconds).
- **Long digit strings:** preserved as exact text instead of becoming Infinity or a rounded number.
- **Leap-day dates:** Date handling accepts Excel's 29 February 1900 serial.

### Removed
- **Pivot Tabular layout:** The Pivot Tabular layout is removed when it renders the same as Compact.
- **Print options:** Print options Fit All Rows and Page Number are removed, and width-fit labels are renamed.
- **Protection options:** Unenforced protection options are removed; stored values are ignored.
- **Icon Set rules:** Icon Set conditional formatting is removed; stored icon-set rules no longer render.
- **Removed settings:** Removed settings keys are dropped while stored 0.2.2 values continue to load.
- **Marketing pages and updater:** the `site/` marketing pages and the in-app updater are removed.
- **Sparkline options:** Sparkline insert no longer offers the dropped options; the preview shows the chosen range.

### Build
- MCP server builds itself with a prepare script; `dist/` is no longer tracked.
- Updated app Vitest to 5 and MCP server Zod to 4; `npm audit` target is 0.

## [0.2.2] - 2026-04-10
### Added
- **AI anomaly detection** — new "Anomalies" tab in AI Data Tools dialog; AI scans selected range for statistical outliers, data entry errors, pattern breaks, and type inconsistencies; per-cell severity rating (low/medium/high)
- **=AI() cell formula** — `AI(prompt, [context])` formula registered in engine and formula list; returns `#GETTING_DATA` until the async AI response is cached by the cell engine; wired with `setAICellHandler` + `setAICellCache` in sheetStore
- **IMPORTDATA(url)** — formula registered; returns `#GETTING_DATA` until the Tauri HTTP bridge caches the result via `setImportDataCache`; wired with `setImportDataHandler` in sheetStore
- **IMPORTHTML(url, query, index)** — formula registered alongside IMPORTDATA; same async cache pattern

## [0.2.1] - 2026-04-10
### Fixed
- **MAP formula** — scalar context now applies LAMBDA body to each value (was returning first element unchanged)
- **REDUCE formula** — scalar context now correctly accumulates over array (was returning initial value only)
- **ISFORMULA function** — now returns correct true/false by checking actual cell formula presence via new `setFormulaChecker` hook; works in both scalar and array spill contexts
- **Conditional formatting custom formula** — `custom` CF rule type now evaluates the formula in `value1` using the formula engine (was always returning false)
- **Conditional formatting range-wide rules** — `duplicateValues`, `uniqueValues`, `top10`, `bottom10`, `aboveAverage`, `belowAverage` now compute correctly against range data (were returning false)
- **CFRuleType expanded** — added `greaterThanOrEqual`, `lessThanOrEqual`, `notEqualTo`, `isBlank`, `isNotBlank`, `isError`, `isNotError`, `top10percent`, `bottom10percent` types

## [0.2.0] - 2026-04-07
### Added
- Cell engine with 1500+ functions
- Formula engine with 300+ built-in functions
- Chart system (bar, line, pie, scatter, sparklines)
- Import/export (XLSX, CSV, JSON, PDF)
- Pivot tables with drag-and-drop fields
- Conditional formatting with color scales and data bars
- Macro recording and playback
- Build and QC artifacts
