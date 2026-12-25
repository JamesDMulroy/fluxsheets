/**
 * Tool implementations mapping the `MCPServer` interface
 * onto the FluxSheets REST bridge. These functions are SDK-agnostic (they take a
 * FluxClient and return plain data) so they are unit-testable without a live server or
 * the MCP transport.
 *
 * IMPORTANT active-sheet semantics: the app's REST dispatch reads/writes the ACTIVE sheet
 * (`app/src/api/bridge.ts` — get_cells / set_cells / get_stats all use `activeSheet()`),
 * and there is no named route to target a sheet by id. To honor the spec's `sheet`
 * argument we resolve it to a sheet id and switch the active sheet first (via the
 * generic set_active_sheet dispatch, which round-trips to the webview and confirms
 * success before returning). The webview processes emitted actions in order, so a
 * subsequent named-route read/write observes the switched sheet.
 */

import type { CellEntry, CellWrite, FluxClient, SheetInfo } from "./client.js";
import { colToLetter, parseCell, parseRange, toA1 } from "./a1.js";

/** Resolve a sheet name-or-id to its id and make it active if it isn't already. */
async function ensureActiveSheet(client: FluxClient, sheet?: string): Promise<SheetInfo> {
  const sheets = await client.listSheets();
  const active = await client.getActiveSheet();
  if (!sheet || sheet.trim() === "") return active;

  const wanted = sheet.trim();
  const match =
    sheets.find((s) => s.id === wanted) ??
    sheets.find((s) => s.name.toLowerCase() === wanted.toLowerCase());
  if (!match) {
    const names = sheets.map((s) => s.name).join(", ") || "(none)";
    throw new Error(`sheet "${sheet}" not found. Available sheets: ${names}`);
  }
  if (match.id !== active.id) {
    await client.setActiveSheet(match.id);
  }
  return match;
}

export async function listSheets(client: FluxClient): Promise<SheetInfo[]> {
  return client.listSheets();
}

export interface CellRangeResult {
  sheet: string;
  range: string;
  /** Dense 2D grid (row-major) of the range, matching the spec's CellValue[][]. */
  values: (string | number | boolean | null)[][];
}

/**
 * getCellRange(sheet, range): CellValue[][].
 *
 * The named route (GET /api/cells) returns a SPARSE list of populated cells
 * (`cellEntriesInRange`); we densify it into the 2D grid the spec promises using the
 * parsed range bounds. Cells with a formula report their computed value.
 */
export async function getCellRange(
  client: FluxClient,
  args: { sheet?: string; range: string },
): Promise<CellRangeResult> {
  const sheetInfo = await ensureActiveSheet(client, args.sheet);
  const bounds = parseRange(args.range);
  const entries = await client.getCells(args.range);

  const rows = bounds.endRow - bounds.startRow + 1;
  const cols = bounds.endCol - bounds.startCol + 1;
  const grid: (string | number | boolean | null)[][] = Array.from({ length: rows }, () =>
    Array.from({ length: cols }, () => null),
  );
  for (const e of entries) {
    const coord = parseCell(e.ref);
    const r = coord.row - bounds.startRow;
    const c = coord.col - bounds.startCol;
    if (r >= 0 && r < rows && c >= 0 && c < cols) {
      grid[r]![c] = normalizeValue(e.computedValue ?? e.value);
    }
  }
  return { sheet: sheetInfo.name, range: args.range, values: grid };
}

export interface ColumnSchema {
  index: number;
  column: string;
  header: string | null;
}

/**
 * getSheetSchema(sheet): ColumnSchema[].
 *
 * Derives column headers from row 1, bounded by the used-range width from get_stats.
 */
export async function getSheetSchema(
  client: FluxClient,
  args: { sheet?: string },
): Promise<{ sheet: string; rowCount: number; columns: ColumnSchema[] }> {
  const sheetInfo = await ensureActiveSheet(client, args.sheet);
  const stats = await client.getStats();
  if (stats.cellCount === 0) {
    return { sheet: sheetInfo.name, rowCount: 0, columns: [] };
  }
  const lastCol = stats.maxCol;
  const headerRange = `A1:${colToLetter(lastCol)}1`;
  const entries = await client.getCells(headerRange);
  const byCol = new Map<number, CellEntry>();
  for (const e of entries) {
    byCol.set(parseCell(e.ref).col, e);
  }
  const columns: ColumnSchema[] = [];
  for (let c = 0; c <= lastCol; c++) {
    const e = byCol.get(c);
    const raw = e ? (e.computedValue ?? e.value) : null;
    columns.push({
      index: c,
      column: colToLetter(c),
      header: raw == null || raw === "" ? null : String(raw),
    });
  }
  return { sheet: sheetInfo.name, rowCount: stats.maxRow + 1, columns };
}

export async function setCellValue(
  client: FluxClient,
  args: { sheet?: string; cell: string; value: unknown },
): Promise<{ sheet: string; cell: string; ok: true }> {
  const sheetInfo = await ensureActiveSheet(client, args.sheet);
  const coord = parseCell(args.cell);
  await client.setCells([{ row: coord.row, col: coord.col, value: stringifyValue(args.value) }]);
  return { sheet: sheetInfo.name, cell: args.cell, ok: true };
}

/**
 * appendRow(sheet, values): writes a new row below the used range.
 *
 * `values` keys may be either a column letter ("A", "B") OR a header name from row 1
 * (matched case-insensitively). The new row index is (maxUsedRow + 1); an empty sheet
 * appends at row 1. Implemented via get_stats + set_cells because no append primitive
 * exists on the REST surface.
 */
export async function appendRow(
  client: FluxClient,
  args: { sheet?: string; values: Record<string, unknown> },
): Promise<{ sheet: string; row: number; written: number }> {
  const sheetInfo = await ensureActiveSheet(client, args.sheet);
  const stats = await client.getStats();
  const targetRow = stats.cellCount === 0 ? 0 : stats.maxRow + 1;

  // Build a header-name -> column-index map from row 1 for name-keyed values.
  const headerRange = `A1:${colToLetter(Math.max(stats.maxCol, 0))}1`;
  const headerEntries = stats.cellCount === 0 ? [] : await client.getCells(headerRange);
  const headerToCol = new Map<string, number>();
  for (const e of headerEntries) {
    const raw = e.computedValue ?? e.value;
    if (raw != null && raw !== "") headerToCol.set(String(raw).toLowerCase(), parseCell(e.ref).col);
  }

  const writes: CellWrite[] = [];
  for (const [key, val] of Object.entries(args.values)) {
    const col = resolveColumn(key, headerToCol);
    writes.push({ row: targetRow, col, value: stringifyValue(val) });
  }
  if (writes.length === 0) {
    throw new Error("appendRow: `values` is empty");
  }
  await client.setCells(writes);
  return { sheet: sheetInfo.name, row: targetRow + 1, written: writes.length };
}

/**
 * createChart(sheet, config): dispatches add_chart and confirms the frontend applied it.
 *
 * NOTE: no named POST route exists for charts (only a GET /api/charts), so this goes
 * through the generic /api dispatch. That dispatch round-trips to the webview and throws
 * unless the frontend replies with its `{ok:true}` success shape (`app/src/api/bridge.ts`
 * `add_chart` case), so a returned `ok: true` here is evidence-backed. The bridge still
 * does not hand back a chart id, so none is invented.
 */
export async function createChart(
  client: FluxClient,
  args: { sheet?: string; config: unknown },
): Promise<{ sheet: string; ok: true; note: string }> {
  if (args.config == null || typeof args.config !== "object") {
    throw new Error("createChart: `config` must be a chart-definition object");
  }
  const sheetInfo = await ensureActiveSheet(client, args.sheet);
  await client.addChart(args.config);
  return {
    sheet: sheetInfo.name,
    ok: true,
    note: "Chart creation was confirmed by FluxSheets. The REST bridge does not return a chart id.",
  };
}

/**
 * runFormula(formula): evaluates a formula and returns its value.
 *
 * The POST /api/formula/evaluate route emits `evaluate_formula`, which the webview's
 * dispatch() does NOT implement (it throws "Unknown method"), so it cannot be used.
 * Instead we evaluate via a SCRATCH CELL on the active sheet, chosen safely beyond the
 * used range: write "=<formula>", read back the computed value, then clear the cell.
 * setCellValue recalculates synchronously in the app, so the read observes the result.
 *
 * Side effects: this touches the active sheet and marks the workbook dirty (the write +
 * clear). It does not target a specific sheet argument by design (formulas may reference
 * any sheet by name).
 */
export async function runFormula(
  client: FluxClient,
  args: { formula: string },
): Promise<{ formula: string; value: string | number | boolean | null }> {
  const raw = args.formula.trim();
  if (raw === "") throw new Error("runFormula: `formula` is empty");
  const formula = raw.startsWith("=") ? raw : `=${raw}`;

  const stats = await client.getStats();
  // A cell strictly below the used range is guaranteed empty (maxUsedRow scans all cells).
  const scratchRow = Math.max(stats.maxRow + 2, 1);
  const scratchCol = 0;
  const scratchA1 = toA1(scratchRow, scratchCol);

  await client.setCells([{ row: scratchRow, col: scratchCol, value: formula }]);
  try {
    const entries = await client.getCells(scratchA1);
    const entry = entries.find((e) => e.ref === scratchA1) ?? entries[0];
    const value = entry ? normalizeValue(entry.computedValue ?? entry.value) : null;
    return { formula, value };
  } finally {
    // Always restore the scratch cell, even if the read failed.
    await client.setCells([{ row: scratchRow, col: scratchCol, value: "" }]);
  }
}

// ── helpers ──────────────────────────────────────────────────────────────────
function resolveColumn(key: string, headerToCol: Map<string, number>): number {
  const trimmed = key.trim();
  // Prefer a header-name match; fall back to treating the key as a column letter.
  const byHeader = headerToCol.get(trimmed.toLowerCase());
  if (byHeader !== undefined) return byHeader;
  if (/^[A-Za-z]{1,3}$/.test(trimmed)) {
    const coord = parseCell(`${trimmed}1`);
    return coord.col;
  }
  throw new Error(
    `appendRow: cannot resolve column "${key}" — use a column letter (e.g. "A") or an ` +
      `existing header name from row 1`,
  );
}

function stringifyValue(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

function normalizeValue(value: unknown): string | number | boolean | null {
  if (value == null) return null;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  return String(value);
}
