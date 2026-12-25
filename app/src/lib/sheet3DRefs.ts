/**
 * 3D references in the classic spreadsheet style: Sheet1:Sheet3!A1 (single cell across multiple
 * sheets) and Sheet1:Sheet3!A1:B2 (range across multiple sheets). Both sheet names
 * may be quoted with single quotes (and quotes may be mixed).
 *
 * Standalone module: no imports from elsewhere in the project so it can be used
 * by the formula engine without creating cycles.
 */

/** Parsed 3D reference. */
export interface Sheet3DRef {
  kind: "3d-cell" | "3d-range";
  /** First sheet name as written in the formula (case preserved). */
  firstSheet: string;
  /** Last sheet name as written in the formula (case preserved). */
  lastSheet: string;
  /** Original A1 portion after the `!` (e.g. "A1" or "A1:B2"). */
  ref: string;
}

const A1_CELL = /^\$?[A-Za-z]+\$?\d+$/;
const A1_RANGE = /^\$?[A-Za-z]+\$?\d+:\$?[A-Za-z]+\$?\d+$/;
const MAX_ROWS = 1_048_576;

/**
 * Reads a sheet name token from `s` starting at index `i`. Supports quoted
 * (`'Sheet 1'`) and unquoted (`Sheet1`) forms. Returns the parsed name and the
 * index immediately after the name. Returns null if no name can be parsed.
 */
function readSheetName(s: string, i: number): { name: string; next: number } | null {
  if (i >= s.length) return null;
  if (s[i] === "'") {
    const start = i + 1;
    let j = start;
    while (j < s.length && s[j] !== "'") j++;
    if (j >= s.length) return null;
    return { name: s.substring(start, j), next: j + 1 };
  }
  const start = i;
  let j = i;
  while (j < s.length && /[A-Za-z0-9_]/.test(s[j])) j++;
  if (j === start) return null;
  return { name: s.substring(start, j), next: j };
}

/**
 * Parses a 3D reference string. Returns null when `s` is not a valid 3D ref.
 *
 * Accepted forms:
 *   - `Sheet1:Sheet3!A1`
 *   - `Sheet1:Sheet3!A1:B2`
 *   - `'Sheet 1':'Sheet 3'!A1`
 *   - `'Sheet 1':Sheet3!A1:B2`  (mixed quoting allowed)
 */
export function parseSheet3DRef(s: string): Sheet3DRef | null {
  if (!s || typeof s !== "string") return null;

  const first = readSheetName(s, 0);
  if (!first) return null;
  if (s[first.next] !== ":") return null;

  const second = readSheetName(s, first.next + 1);
  if (!second) return null;
  if (s[second.next] !== "!") return null;

  const ref = s.substring(second.next + 1);
  if (!ref) return null;

  if (A1_RANGE.test(ref)) {
    return { kind: "3d-range", firstSheet: first.name, lastSheet: second.name, ref };
  }
  if (A1_CELL.test(ref)) {
    return { kind: "3d-cell", firstSheet: first.name, lastSheet: second.name, ref };
  }
  return null;
}

/**
 * Returns the contiguous list of sheet names from `firstSheet` through
 * `lastSheet` (inclusive) based on the order in `allSheetNames`. Sheet name
 * matching is case-insensitive. If either endpoint is not in `allSheetNames`,
 * returns []. If `lastSheet` appears before `firstSheet`, the slice is still
 * returned in workbook order (min index to max index).
 */
export function expandSheet3DSheets(ref: Sheet3DRef, allSheetNames: string[]): string[] {
  if (!Array.isArray(allSheetNames) || allSheetNames.length === 0) return [];
  const lcAll = allSheetNames.map(n => n.toLowerCase());
  const a = lcAll.indexOf(ref.firstSheet.toLowerCase());
  const b = lcAll.indexOf(ref.lastSheet.toLowerCase());
  if (a < 0 || b < 0) return [];
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  return allSheetNames.slice(lo, hi + 1);
}

/**
 * Parses an A1-style cell ref (e.g. `A1`, `$B$2`, `AA10`) to 0-indexed
 * `{ row, col }`. Strips `$` signs. Column letters are case-insensitive.
 * Supports up to `XFD` (the XLSX format's max column 16383). Returns null on invalid input.
 */
export function parseA1ToRowCol(a1: string): { row: number; col: number } | null {
  if (!a1 || typeof a1 !== "string") return null;
  const stripped = a1.replace(/\$/g, "");
  const m = stripped.match(/^([A-Za-z]+)(\d+)$/);
  if (!m) return null;
  const letters = m[1].toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i++) {
    const c = letters.charCodeAt(i) - 64; // A=1
    if (c < 1 || c > 26) return null;
    col = col * 26 + c;
  }
  col -= 1; // 0-indexed
  if (col > 16383) return null;
  const row = parseInt(m[2], 10) - 1;
  if (!Number.isSafeInteger(row) || row < 0 || row >= MAX_ROWS) return null;
  return { row, col };
}

/**
 * Parses an A1 range string (e.g. `A1:B2` or `$A$1:$B$2`) into 0-indexed
 * `{ start, end }`. Returns null on invalid input.
 */
export function parseA1Range(range: string): { start: { row: number; col: number }; end: { row: number; col: number } } | null {
  if (!range || typeof range !== "string") return null;
  const parts = range.split(":");
  if (parts.length !== 2) return null;
  const start = parseA1ToRowCol(parts[0]);
  const end = parseA1ToRowCol(parts[1]);
  if (!start || !end) return null;
  return { start, end };
}

/**
 * Expands a 3D reference into a flat list of cell values across all matched
 * sheets. For a 3d-cell, returns one value per sheet. For a 3d-range, returns
 * row-major flattened values for that range, concatenated across sheets.
 * Returns [] when the workbook does not contain both endpoints.
 */
export function expandSheet3DRef(
  ref: Sheet3DRef,
  allSheetNames: string[],
  getCell: (row: number, col: number, sheetName: string) => unknown
): unknown[] {
  const sheets = expandSheet3DSheets(ref, allSheetNames);
  if (sheets.length === 0) return [];

  if (ref.kind === "3d-cell") {
    const rc = parseA1ToRowCol(ref.ref);
    if (!rc) return [];
    const out: unknown[] = [];
    for (const sn of sheets) out.push(getCell(rc.row, rc.col, sn));
    return out;
  }

  const r = parseA1Range(ref.ref);
  if (!r) return [];
  const minR = Math.min(r.start.row, r.end.row);
  const maxR = Math.max(r.start.row, r.end.row);
  const minC = Math.min(r.start.col, r.end.col);
  const maxC = Math.max(r.start.col, r.end.col);
  // Parsing rejects cells beyond the format's used range, keeping expansion bounded.
  const out: unknown[] = [];
  for (const sn of sheets) {
    for (let row = minR; row <= maxR; row++) {
      for (let col = minC; col <= maxC; col++) {
        out.push(getCell(row, col, sn));
      }
    }
  }
  return out;
}
