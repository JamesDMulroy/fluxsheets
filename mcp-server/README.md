# fluxsheets-mcp

A stdio [Model Context Protocol](https://modelcontextprotocol.io) server that lets AI tools
(Claude Desktop, Cursor, Windsurf) read and modify the **currently open FluxSheets workbook**.

It is a thin **proxy** over FluxSheets' existing local REST bridge — not a new data layer. Every
tool call is a loopback HTTP request to `http://127.0.0.1:18428`, authenticated with the app's
per-session token. There is no external hosting, no secret beyond that token, and the server does
no shell, `eval`, or filesystem access — only loopback HTTP.

## How it works

```
AI tool  ──stdio(MCP)──▶  fluxsheets-mcp  ──loopback HTTP──▶  FluxSheets REST bridge (:18428)  ──▶  open workbook
```

The REST bridge dispatches to the **active sheet**, so tools that take a `sheet` argument switch
the active sheet first (by name or id) before reading/writing.

## 1. Enable the FluxSheets API (off by default)

The REST API is **opt-in**. Launch FluxSheets with the environment variable `FLUXSHEETS_API=1`:

- **PowerShell:** `$env:FLUXSHEETS_API = "1"; & "C:\Path\To\FluxSheets.exe"`
- **cmd:** `set FLUXSHEETS_API=1 && "C:\Path\To\FluxSheets.exe"`
- **macOS/Linux:** `FLUXSHEETS_API=1 /path/to/FluxSheets`

When it's off, the MCP server reports a clear error telling you to enable it.

## 2. Get the session token

Open FluxSheets → **Settings → API Access (Developer)** → **Show API token** → **Copy**.

- The token is a per-session 256-bit value held **in memory only** (never written to disk).
- It **changes every time the app restarts** — re-copy it after each launch.
- Anyone with this token can drive your open workbook, so treat it like a password.

## 3. Set up and run the MCP server

```bash
cd mcp-server
npm install        # or npm ci; both build dist/ automatically
npm start          # runs the built server
npm test           # vitest (mocked fetch, no live app needed)
```

## 4. Configure your AI tool

### Claude Desktop

Add to `claude_desktop_config.json`
(Windows: `%APPDATA%\Claude\claude_desktop_config.json`,
macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "fluxsheets": {
      "command": "node",
      "args": ["C:\\path\\to\\FluxSheets\\mcp-server\\dist\\index.js"],
      "env": {
        "FLUXSHEETS_API_URL": "http://127.0.0.1:18428",
        "FLUXSHEETS_API_TOKEN": "paste-the-token-from-settings-here"
      }
    }
  }
}
```

Replace C:\path\to\FluxSheets with the folder where you cloned this repository.

Cursor (`.cursor/mcp.json`) and Windsurf use the same `command` / `args` / `env` shape.

## Configuration (environment)

| Variable | Default | Meaning |
| --- | --- | --- |
| `FLUXSHEETS_API_URL` | `http://127.0.0.1:18428` | Base URL of the REST bridge. |
| `FLUXSHEETS_API_TOKEN` | *(none)* | Per-session token from Settings → API Access. |

## Tools

Maps the `MCPServer` tool interface to REST calls:

| Tool | Args | REST mapping |
| --- | --- | --- |
| `list_sheets` | – | `GET /api/sheets` |
| `get_cell_range` | `sheet?`, `range` | `GET /api/cells?range=…`, densified into a 2D grid |
| `get_sheet_schema` | `sheet?` | `GET /api/stats` + row-1 headers via `GET /api/cells` |
| `set_cell_value` | `sheet?`, `cell`, `value` | `POST /api/cells` |
| `append_row` | `sheet?`, `values` | `GET /api/stats` + `POST /api/cells` below the used range |
| `create_chart` | `sheet?`, `config` | `POST /api` (`add_chart`), confirmed round-trip |
| `run_formula` | `formula` | scratch-cell eval (write → read → clear) |

Dates and times are returned as raw Excel 1900-system serials (for example, 45322 = 31 January 2024), not milliseconds; use the `display` field of `get_cell` for formatted text.

`values` keys for `append_row` may be **column letters** (`"A"`, `"B"`) or **header names** from
row 1 (case-insensitive).

## Resources (read)

| URI | Returns |
| --- | --- |
| `fluxsheets://sheets` | The workbook's sheet list. |
| `fluxsheets://active/{range}` | A dense 2D grid for a range on the active sheet, e.g. `fluxsheets://active/A1:C10`. |

## Notes / limitations (grounded in the app source, not the spec prose)

- **`run_formula` uses a scratch cell.** `POST /api/formula/evaluate` is not backed by a
  dispatch handler in the app, so this server evaluates a formula by writing `=<formula>` to a
  cell just below the used range, reading its computed value, then clearing it. This **marks the
  workbook dirty** and runs on the active sheet.
- **`create_chart` has no chart id.** There is no `POST` chart route, so the chart is applied
  via the generic `/api` endpoint. That endpoint round-trips to the app and confirms success
  (or throws), but the app still does not hand back a chart id.
- **Sheet targeting is active-sheet-based.** The bridge operates on the active sheet, so a
  `sheet` argument causes an active-sheet switch first. With a single AI client driving the
  workbook serially this is reliable; concurrent drivers could interleave.
- The `analyzeData` / `suggestFormula` "prompts" from the spec are LLM-side operations with no
  REST backing and are intentionally **not** implemented here.
