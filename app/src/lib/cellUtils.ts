import { DEFAULT_COL_WIDTH, DEFAULT_ROW_HEIGHT, MAX_COLS } from "../types";
import type { CellKey, CellRef, Sheet, ColumnDef, RowDef, Selection, Cell, CellValue } from "../types";

/** Convert 0-based column index to letter(s): 0->A, 25->Z, 26->AA */
export function colToLetter(col: number): string {
  let s = "";
  let c = col;
  while (c >= 0) {
    s = String.fromCharCode(65 + (c % 26)) + s;
    c = Math.floor(c / 26) - 1;
  }
  return s;
}

/** Convert column letter(s) to 0-based index: A->0, Z->25, AA->26 */
export function letterToCol(letters: string): number {
  let col = 0;
  for (let i = 0; i < letters.length; i++) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return col - 1;
}

/** Make a cell key from row, col */
export function cellKey(row: number, col: number): CellKey {
  return `${row},${col}`;
}

/** Parse a cell key back to row, col */
export function parseKey(key: CellKey): CellRef {
  const i = key.indexOf(",");
  return { row: parseInt(key.substring(0, i), 10), col: parseInt(key.substring(i + 1), 10) };
}

/** Convert A1-style reference to CellRef. Returns null if invalid. */
export function parseA1(ref: string): { row: number; col: number; absRow: boolean; absCol: boolean } | null {
  const m = ref.match(/^(\$?)([A-Z]{1,3})(\$?)(\d+)$/i);
  if (!m) return null;
  const absCol = m[1] === "$";
  const col = letterToCol(m[2].toUpperCase());
  const absRow = m[3] === "$";
  const row = parseInt(m[4], 10) - 1;
  if (row < 0 || col < 0 || col >= MAX_COLS) return null;
  return { row, col, absRow, absCol };
}

/** Convert CellRef to A1 string */
export function toA1(row: number, col: number): string {
  return `${colToLetter(col)}${row + 1}`;
}

/**
 * Parse an "A1:B10" style range string into a Selection.
 * Returns null if the string is not a valid simple A1 range (no $-anchors, no sheet refs).
 *
 * Centralized helper — replaces local `parseRange` copies in ChartEditor /
 * ConditionalFormatDialog / ConditionalFormatEditor.
 */
export function parseA1Range(rangeStr: string): Selection | null {
  const m = rangeStr.trim().toUpperCase().match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/);
  if (!m) return null;
  const startCol = letterToCol(m[1]);
  const endCol = letterToCol(m[3]);
  const startRow = parseInt(m[2], 10) - 1;
  const endRow = parseInt(m[4], 10) - 1;
  if (startRow < 0 || endRow < 0 || startCol < 0 || endCol < 0) return null;
  return {
    start: { row: startRow, col: startCol },
    end: { row: endRow, col: endCol },
  };
}

/** Convert a Selection to "A1:B10" style range string. */
export function selectionToA1Range(sel: Selection): string {
  return `${colToLetter(sel.start.col)}${sel.start.row + 1}:${colToLetter(sel.end.col)}${sel.end.row + 1}`;
}

/** Get column width from sheet, falling back to default */
export function getColWidth(sheet: Sheet, col: number): number {
  return sheet.columns.get(col)?.width ?? DEFAULT_COL_WIDTH;
}

/** Get row height from sheet, falling back to default */
export function getRowHeight(sheet: Sheet, row: number): number {
  return sheet.rows.get(row)?.height ?? DEFAULT_ROW_HEIGHT;
}

// ===== Prefix-Sum Cache for O(1) rowTop / colLeft lookups =====

interface PrefixSumEntry {
  /** Cumulative row-top positions. rowSums[i] = pixel Y of row i's top edge. */
  rowSums: Float64Array;
  rowCount: number;
  /** Cumulative col-left positions. colSums[i] = pixel X of col i's left edge. */
  colSums: Float64Array;
  colCount: number;
  /** Fingerprints for invalidation */
  rowsVersion: number;
  colsVersion: number;
  hiddenRowsFingerprint: string;
}

const _prefixSumCache = new Map<string, PrefixSumEntry>();

/** Monotonic version counters bumped by invalidatePrefixSums */
const _rowVersions = new Map<string, number>();
const _colVersions = new Map<string, number>();

/** Call when row heights, column widths, or hidden rows change. Pass axis to invalidate only one. */
export function invalidatePrefixSums(sheetId: string, axis?: "row" | "col"): void {
  if (!axis || axis === "row") _rowVersions.set(sheetId, (_rowVersions.get(sheetId) ?? 0) + 1);
  if (!axis || axis === "col") _colVersions.set(sheetId, (_colVersions.get(sheetId) ?? 0) + 1);
  // Don't delete cache — it will be lazily rebuilt on next access with version check
}

/** Clear prefix sum cache entirely (file open / sheet delete) */
export function clearPrefixSums(sheetId?: string): void {
  if (sheetId) {
    _prefixSumCache.delete(sheetId);
    _rowVersions.delete(sheetId);
    _colVersions.delete(sheetId);
  } else {
    _prefixSumCache.clear();
    _rowVersions.clear();
    _colVersions.clear();
  }
}

/** How many rows/cols to pre-compute. Keeps memory bounded. */
const PREFIX_ROW_LIMIT = 10_000;
const PREFIX_COL_LIMIT = 1_000;

function ensurePrefixSums(sheet: Sheet): PrefixSumEntry {
  const rv = _rowVersions.get(sheet.id) ?? 0;
  const cv = _colVersions.get(sheet.id) ?? 0;
  const hiddenFingerprint = sheet.hiddenRows ? Array.from(sheet.hiddenRows).sort((a, b) => a - b).join(",") : "";
  const cached = _prefixSumCache.get(sheet.id);

  if (cached && cached.rowsVersion === rv && cached.colsVersion === cv && cached.hiddenRowsFingerprint === hiddenFingerprint) {
    return cached;
  }

  const rowCount = PREFIX_ROW_LIMIT;
  const colCount = PREFIX_COL_LIMIT;

  const rowSums = new Float64Array(rowCount + 1);
  let y = 0;
  for (let r = 0; r < rowCount; r++) {
    rowSums[r] = y;
    if (!sheet.hiddenRows?.has(r)) {
      y += sheet.rows.get(r)?.height ?? DEFAULT_ROW_HEIGHT;
    }
  }
  rowSums[rowCount] = y;

  const colSums = new Float64Array(colCount + 1);
  let x = 0;
  for (let c = 0; c < colCount; c++) {
    colSums[c] = x;
    x += sheet.columns.get(c)?.width ?? DEFAULT_COL_WIDTH;
  }
  colSums[colCount] = x;

  const entry: PrefixSumEntry = { rowSums, rowCount, colSums, colCount, rowsVersion: rv, colsVersion: cv, hiddenRowsFingerprint: hiddenFingerprint };
  _prefixSumCache.set(sheet.id, entry);
  return entry;
}

/** Calculate total width of columns [0, count) */
export function totalWidth(sheet: Sheet, count: number): number {
  const ps = ensurePrefixSums(sheet);
  if (count <= ps.colCount) return ps.colSums[count];
  // Beyond cache — extend from cached endpoint
  let w = ps.colSums[ps.colCount];
  for (let c = ps.colCount; c < count; c++) w += getColWidth(sheet, c);
  return w;
}

/** Calculate total height of rows [0, count) */
export function totalHeight(sheet: Sheet, count: number): number {
  const ps = ensurePrefixSums(sheet);
  if (count <= ps.rowCount) return ps.rowSums[count];
  let h = ps.rowSums[ps.rowCount];
  for (let r = ps.rowCount; r < count; r++) {
    if (sheet.hiddenRows?.has(r)) continue;
    h += getRowHeight(sheet, r);
  }
  return h;
}

/** Binary search: find first row whose cumulative top >= scrollTop */
export function findFirstVisibleRow(sheet: Sheet, scrollTop: number, maxRows: number): number {
  const ps = ensurePrefixSums(sheet);
  const limit = Math.min(maxRows, ps.rowCount);
  // Binary search on prefix sums
  let lo = 0, hi = limit, pos = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (ps.rowSums[mid] <= scrollTop) {
      pos = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  // If beyond cached range, fall back to linear from cache boundary
  if (pos >= ps.rowCount && maxRows > ps.rowCount) {
    let h = ps.rowSums[ps.rowCount];
    for (let r = ps.rowCount; r < maxRows; r++) {
      if (sheet.hiddenRows?.has(r)) continue;
      h += getRowHeight(sheet, r);
      if (h > scrollTop) { pos = r; break; }
    }
  }
  // Skip hidden rows
  while (pos < maxRows && sheet.hiddenRows?.has(pos)) pos++;
  return pos;
}

/** Binary search: find first column whose cumulative left >= scrollLeft */
export function findFirstVisibleCol(sheet: Sheet, scrollLeft: number, maxCols: number): number {
  const ps = ensurePrefixSums(sheet);
  const limit = Math.min(maxCols, ps.colCount);
  let lo = 0, hi = limit, pos = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (ps.colSums[mid] <= scrollLeft) {
      pos = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (pos >= ps.colCount && maxCols > ps.colCount) {
    let w = ps.colSums[ps.colCount];
    for (let c = ps.colCount; c < maxCols; c++) {
      w += getColWidth(sheet, c);
      if (w > scrollLeft) { pos = c; break; }
    }
  }
  return pos;
}

/** Get the pixel offset (top) of a given row */
export function rowTop(sheet: Sheet, row: number): number {
  const ps = ensurePrefixSums(sheet);
  if (row <= ps.rowCount) return ps.rowSums[row];
  // Beyond cache — extend
  let y = ps.rowSums[ps.rowCount];
  for (let r = ps.rowCount; r < row; r++) {
    if (sheet.hiddenRows?.has(r)) continue;
    y += getRowHeight(sheet, r);
  }
  return y;
}

/** Get the pixel offset (left) of a given column */
export function colLeft(sheet: Sheet, col: number): number {
  const ps = ensurePrefixSums(sheet);
  if (col <= ps.colCount) return ps.colSums[col];
  let x = ps.colSums[ps.colCount];
  for (let c = ps.colCount; c < col; c++) x += getColWidth(sheet, c);
  return x;
}

/** Normalize a selection so start <= end */
export function normalizeRange(s: { start: CellRef; end: CellRef }): { start: CellRef; end: CellRef } {
  return {
    start: {
      row: Math.min(s.start.row, s.end.row),
      col: Math.min(s.start.col, s.end.col),
    },
    end: {
      row: Math.max(s.start.row, s.end.row),
      col: Math.max(s.start.col, s.end.col),
    },
  };
}

/** Check if a cell ref is within a normalized range */
export function inRange(ref: CellRef, range: { start: CellRef; end: CellRef }): boolean {
  const n = normalizeRange(range);
  return ref.row >= n.start.row && ref.row <= n.end.row && ref.col >= n.start.col && ref.col <= n.end.col;
}

/** Clone a Map of columns/rows */
export function cloneDefs<T>(m: Map<number, T>): Map<number, T> {
  return new Map(Array.from(m.entries()).map(([k, v]) => [k, { ...v }]));
}

/** Clone a Map<string, Cell> */
export function cloneCells(cells: Map<string, { value: unknown; formula?: string; styleIndex?: number; computedValue?: unknown }>): Map<string, { value: unknown; formula?: string; styleIndex?: number; computedValue?: unknown }> {
  return new Map(Array.from(cells.entries()).map(([k, v]) => [k, { ...v }]));
}

/** Get max used row in sheet */
export function maxUsedRow(sheet: Sheet): number {
  let max = 0;
  for (const key of sheet.cells.keys()) {
    const r = parseInt(key, 10);
    if (r > max) max = r;
  }
  return max;
}

/** Get max used col in sheet */
export function maxUsedCol(sheet: Sheet): number {
  let max = 0;
  for (const key of sheet.cells.keys()) {
    const i = key.indexOf(",");
    const c = parseInt(key.substring(i + 1), 10);
    if (c > max) max = c;
  }
  return max;
}

/** Determine how many visible columns fit in viewport width from given starting column */
export function visibleColCount(sheet: Sheet, startCol: number, viewportWidth: number, _maxCols: number): number {
  let w = 0;
  let count = 0;
  for (let c = startCol; w < viewportWidth && c < _maxCols; c++) {
    w += getColWidth(sheet, c);
    count++;
  }
  return count + 3; // +3 overscan
}

/** Determine how many visible rows fit in viewport height from given starting row */
export function visibleRowCount(sheet: Sheet, startRow: number, viewportHeight: number, maxRows: number): number {
  let h = 0;
  let count = 0;
  for (let r = startRow; h < viewportHeight && r < maxRows; r++) {
    if (sheet.hiddenRows?.has(r)) continue;
    h += getRowHeight(sheet, r);
    count++;
  }
  return count + 5; // +5 overscan
}

/** Serialize Map<number, T> to Record<string, T> */
export function mapToRecord<T>(m: Map<number, T>): Record<string, T> {
  const r: Record<string, T> = {};
  for (const [k, v] of m) r[String(k)] = v;
  return r;
}

/** Deserialize Record<string, T> to Map<number, T> */
export function recordToMap<T>(r: Record<string, T>): Map<number, T> {
  const m = new Map<number, T>();
  for (const [k, v] of Object.entries(r)) m.set(Number(k), v);
  return m;
}

export interface CellEntry {
  ref: string;
  value: CellValue;
  formula: string | null;
  computedValue: CellValue | null;
}

/**
 * Return the populated cells whose position falls inside an A1 range string
 * ("A1:C5" or a single "B2"). Used by the REST get_cells endpoint, which previously
 * ignored its range argument and returned every cell in the sheet. Returns [] for an
 * unparseable range. Pure — no store/Tauri dependency, so it's unit-testable.
 */
export function cellEntriesInRange(cells: Map<CellKey, Cell>, rangeStr: string): CellEntry[] {
  if (!rangeStr) return [];
  const sel = parseA1Range(rangeStr);
  let range: { start: CellRef; end: CellRef } | null = null;
  if (sel) {
    range = normalizeRange({ start: sel.start, end: sel.end });
  } else {
    const single = parseA1(rangeStr.trim());
    if (single) range = { start: { row: single.row, col: single.col }, end: { row: single.row, col: single.col } };
  }
  if (!range) return [];
  const out: CellEntry[] = [];
  cells.forEach((cell, key) => {
    const ref = parseKey(key);
    if (!inRange(ref, range!)) return;
    const computed = cell.formula ? (cell.computedValue ?? null) : null;
    out.push({
      ref: toA1(ref.row, ref.col),
      value: cell.value,
      formula: cell.formula ?? null,
      computedValue: cell.formula ? computed : (cell.value ?? null),
    });
  });
  return out;
}

export function createColumnDef(width: number): ColumnDef {
  return { width };
}

export function createRowDef(height: number): RowDef {
  return { height };
}
