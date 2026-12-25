/**
 * A1 <-> {row,col} helpers, mirroring the app's `app/src/lib/cellUtils.ts` semantics
 * (0-based row/col; column letters A=0). Pure and dependency-free so they are trivially
 * unit-testable and carry no network/filesystem surface.
 */

/** Excel's hard column ceiling (XFD). Used only for input validation. */
export const MAX_COLS = 16384;

/** Excel's hard row ceiling. Used only for input validation. */
export const MAX_ROWS = 1_048_576;

/**
 * Hard ceiling on the number of cells a single range may address. Prevents a malicious or
 * prompt-injected client from requesting e.g. "A1:Z100000000", which would otherwise densify
 * into a billions-of-cells array and OOM-crash this proxy process. (SEC review, Low/DoS finding.)
 */
export const MAX_RANGE_CELLS = 1_000_000;

/** Convert a 0-based column index to letter(s): 0->A, 25->Z, 26->AA. */
export function colToLetter(col: number): string {
  if (!Number.isInteger(col) || col < 0) {
    throw new Error(`invalid column index: ${col}`);
  }
  let s = "";
  let c = col;
  while (c >= 0) {
    s = String.fromCharCode(65 + (c % 26)) + s;
    c = Math.floor(c / 26) - 1;
  }
  return s;
}

/** Convert column letter(s) to a 0-based index: A->0, Z->25, AA->26. */
export function letterToCol(letters: string): number {
  let col = 0;
  for (let i = 0; i < letters.length; i++) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return col - 1;
}

export interface CellCoord {
  row: number;
  col: number;
}

export interface RangeCoord {
  startRow: number;
  startCol: number;
  endRow: number;
  endCol: number;
}

/**
 * Parse a single A1 cell reference ("B7") into 0-based {row,col}.
 * Throws on anything that is not a plain (non-anchored, single-sheet) A1 cell ref.
 */
export function parseCell(ref: string): CellCoord {
  const m = /^([A-Za-z]{1,3})(\d+)$/.exec(ref.trim());
  if (!m) throw new Error(`invalid cell reference: "${ref}" (expected e.g. "B7")`);
  const col = letterToCol(m[1]!.toUpperCase());
  const row = parseInt(m[2]!, 10) - 1;
  if (!Number.isSafeInteger(row) || row < 0 || row >= MAX_ROWS || col < 0 || col >= MAX_COLS) {
    throw new Error(`cell reference out of range: "${ref}"`);
  }
  return { row, col };
}

/**
 * Parse an "A1:C5" range (or a single "B2") into 0-based, normalized bounds
 * (start <= end on both axes).
 */
export function parseRange(rangeStr: string): RangeCoord {
  const trimmed = rangeStr.trim();
  const m = /^([A-Za-z]+)(\d+):([A-Za-z]+)(\d+)$/.exec(trimmed);
  if (m) {
    const c1 = letterToCol(m[1]!.toUpperCase());
    const r1 = parseInt(m[2]!, 10) - 1;
    const c2 = letterToCol(m[3]!.toUpperCase());
    const r2 = parseInt(m[4]!, 10) - 1;
    if (!Number.isSafeInteger(r1) || !Number.isSafeInteger(r2) || r1 < 0 || r2 < 0 || r1 >= MAX_ROWS || r2 >= MAX_ROWS || c1 < 0 || c2 < 0 || c1 >= MAX_COLS || c2 >= MAX_COLS) {
      throw new Error(`range out of bounds: "${rangeStr}"`);
    }
    const startRow = Math.min(r1, r2);
    const startCol = Math.min(c1, c2);
    const endRow = Math.max(r1, r2);
    const endCol = Math.max(c1, c2);
    const area = (endRow - startRow + 1) * (endCol - startCol + 1);
    if (area > MAX_RANGE_CELLS) {
      throw new Error(`range too large: "${rangeStr}" addresses ${area} cells (max ${MAX_RANGE_CELLS})`);
    }
    return { startRow, startCol, endRow, endCol };
  }
  // Single cell used as a 1x1 range.
  const single = parseCell(trimmed);
  return { startRow: single.row, startCol: single.col, endRow: single.row, endCol: single.col };
}

/** Convert 0-based {row,col} to an A1 string. */
export function toA1(row: number, col: number): string {
  return `${colToLetter(col)}${row + 1}`;
}
