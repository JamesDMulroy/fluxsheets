/**
 * Array Formula Engine for FluxSheets
 *
 * Provides:
 * - ArrayFormulaEngine class for spill range tracking and management
 * - EXPAND function (missing from core engine)
 * - Array-aware XLOOKUP and XMATCH that return multi-cell results
 * - Registration helper to wire additional array functions into the core engine
 * - Spill range tracking: knows which cells are part of a spill and the source
 *
 * The core array evaluation (SORT, FILTER, UNIQUE, SEQUENCE, RANDARRAY, etc.)
 * lives in formulaEngine.ts. This module extends that with spill management
 * and the remaining array functions.
 */

import type { CellValue, Cell, Sheet } from "../types";
import { cellKey, parseKey } from "./cellUtils";

// ===== Spill Range Types =====

export interface SpillRange {
  /** Cell key of the formula that produces the array */
  source: string;
  /** All spilled cell keys (NOT including the source itself) */
  cells: string[];
  /** Dimensions of the spill (rows x cols) */
  rows: number;
  cols: number;
}

// ===== ArrayFormulaEngine =====

/** One sheet's spill bookkeeping. Never shared between sheets. */
interface SheetSpillState {
  /** Map from source cell key to its spill range info */
  ranges: Map<string, SpillRange>;
  /** Reverse index: spilled cell key -> source cell key */
  cellToSource: Map<string, string>;
}

/** Returned for a sheet with no tracked spills. Frozen so no caller can write through it. */
const NO_SPILLS: ReadonlyMap<string, SpillRange> = new Map<string, SpillRange>();

/**
 * Manages spill range tracking for dynamic array formulas.
 * Provides lookup, update, and conflict-detection APIs consumed by the store.
 *
 * State is partitioned BY SHEET ID. Cell keys ("0,0") are only unique within a
 * sheet, and A1 is the most likely place in any workbook to put a spilling
 * formula, so a single flat map keyed by coordinate made two sheets share one
 * entry: the last sheet rebuilt won, the reverse index answered `isSpilledCell`
 * about the wrong sheet, and clearing a spill on one sheet silently unprotected
 * cells on another. Every public method therefore takes the sheet it is asking
 * about — there is no "current sheet" hidden in here, because the store already
 * owns that concept.
 */
export class ArrayFormulaEngine {
  private bySheet = new Map<string, SheetSpillState>();

  /** This sheet's state, created on demand. */
  private stateFor(sheetId: string): SheetSpillState {
    let state = this.bySheet.get(sheetId);
    if (!state) {
      state = { ranges: new Map(), cellToSource: new Map() };
      this.bySheet.set(sheetId, state);
    }
    return state;
  }

  /** Get all spill ranges tracked for ONE sheet (a copy — callers may hold it as state). */
  getSpillRanges(sheetId: string): Map<string, SpillRange> {
    const state = this.bySheet.get(sheetId);
    return new Map(state ? state.ranges : NO_SPILLS);
  }

  /** Check if a cell is part of any spill range on this sheet (but not a source) */
  isSpilledCell(sheetId: string, key: string): boolean {
    return this.bySheet.get(sheetId)?.cellToSource.has(key) ?? false;
  }

  /** Get the source cell key for a spilled cell on this sheet */
  getSpillSource(sheetId: string, key: string): string | undefined {
    return this.bySheet.get(sheetId)?.cellToSource.get(key);
  }

  /** Get spill range info for a source cell on this sheet */
  getSpillRange(sheetId: string, sourceKey: string): SpillRange | undefined {
    return this.bySheet.get(sheetId)?.ranges.get(sourceKey);
  }

  /**
   * Update or create a spill range for a given source cell on one sheet.
   * Returns the list of cell keys that were affected (for dirty tracking).
   */
  updateSpillRange(sheetId: string, sourceKey: string, array: CellValue[][]): SpillRange | null {
    // Clear old spill first
    this.clearSpillRange(sheetId, sourceKey);

    if (!array || array.length === 0 || (array.length === 1 && array[0].length <= 1)) {
      return null; // Single cell or empty — no spill
    }

    const state = this.stateFor(sheetId);
    const { row: sourceRow, col: sourceCol } = parseKey(sourceKey);
    const rows = array.length;
    const cols = Math.max(...array.map(r => r.length));
    const cells: string[] = [];

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (r === 0 && c === 0) continue; // Source cell itself
        const key = cellKey(sourceRow + r, sourceCol + c);
        cells.push(key);
        state.cellToSource.set(key, sourceKey);
      }
    }

    const range: SpillRange = { source: sourceKey, cells, rows, cols };
    state.ranges.set(sourceKey, range);
    return range;
  }

  /** Clear a spill range for a given source cell on one sheet */
  clearSpillRange(sheetId: string, sourceKey: string): string[] {
    const state = this.bySheet.get(sheetId);
    const existing = state?.ranges.get(sourceKey);
    if (!state || !existing) return [];

    const cleared = [...existing.cells];
    for (const key of existing.cells) {
      state.cellToSource.delete(key);
    }
    state.ranges.delete(sourceKey);
    return cleared;
  }

  /**
   * Check if a spill would conflict with existing data.
   * Returns the first conflicting cell key, or null if no conflict.
   */
  checkSpillConflict(
    sourceKey: string,
    array: CellValue[][],
    cells: Map<string, Cell>
  ): string | null {
    if (!array || array.length === 0) return null;

    const { row: sourceRow, col: sourceCol } = parseKey(sourceKey);

    const spillWidth = Math.max(...array.map(row => row.length));
    for (let r = 0; r < array.length; r++) {
      for (let c = 0; c < spillWidth; c++) {
        if (r === 0 && c === 0) continue; // Source cell
        const key = cellKey(sourceRow + r, sourceCol + c);
        const existing = cells.get(key);
        if (existing) {
          // Allow if cell is already a spill from the same source
          if (existing.spilledFrom === sourceKey) continue;
          // Conflict if cell has a formula or non-null value
          if (existing.formula || (existing.value !== null && existing.value !== undefined && existing.value !== "")) {
            return key;
          }
        }
      }
    }
    return null;
  }

  /**
   * Apply spill results to the sheet cells map.
   * Writes computedValue to each spilled cell and sets spilledFrom.
   * Returns true on success, false if there was a #SPILL! conflict.
   */
  applySpill(
    sheetId: string,
    sourceKey: string,
    array: CellValue[][],
    cells: Map<string, Cell>
  ): boolean {
    if (!array || array.length === 0) return true;

    const { row: sourceRow, col: sourceCol } = parseKey(sourceKey);

    // Clear old spill cells
    const oldCells = this.clearSpillRange(sheetId, sourceKey);
    for (const key of oldCells) {
      const cell = cells.get(key);
      if (cell?.spilledFrom === sourceKey) {
        cells.delete(key);
      }
    }

    // Check for conflicts
    const conflict = this.checkSpillConflict(sourceKey, array, cells);
    if (conflict) {
      return false; // Caller should set #SPILL! on source
    }

    // Write spill cells
    this.updateSpillRange(sheetId, sourceKey, array);

    for (let r = 0; r < array.length; r++) {
      const row = array[r];
      for (let c = 0; c < row.length; c++) {
        if (r === 0 && c === 0) continue;
        const key = cellKey(sourceRow + r, sourceCol + c);
        let cell = cells.get(key);
        if (!cell) {
          cell = { value: null, spilledFrom: sourceKey };
          cells.set(key, cell);
        } else {
          cell.spilledFrom = sourceKey;
        }
        cell.computedValue = row[c];
        cell.value = null;
      }
    }

    return true;
  }

  /**
   * Rebuild spill tracking for a WORKBOOK (e.g. after loading a file, after a
   * full recalc, or after appending an imported sheet).
   *
   * Every sheet gets its own partition, and sheets absent from `sheets` are
   * dropped — so this doubles as the garbage collector for closed workbooks.
   */
  rebuildFromSheets(sheets: Sheet[]): void {
    this.reset();
    for (const sheet of sheets) this.rebuildFromSheet(sheet);
  }

  /**
   * Rebuild ONE sheet's spill tracking from its cells. Other sheets are
   * untouched — this is safe to call for a single sheet mid-workbook.
   */
  rebuildFromSheet(sheet: Sheet): void {
    const state: SheetSpillState = { ranges: new Map(), cellToSource: new Map() };
    this.bySheet.set(sheet.id, state);

    // Gather all spill sources
    const sources = new Map<string, string[]>();
    for (const [key, cell] of sheet.cells) {
      if (cell.spilledFrom) {
        const list = sources.get(cell.spilledFrom) ?? [];
        list.push(key);
        sources.set(cell.spilledFrom, list);
        state.cellToSource.set(key, cell.spilledFrom);
      }
    }

    // Build SpillRange objects
    for (const [sourceKey, cellKeys] of sources) {
      const { row: sr, col: sc } = parseKey(sourceKey);
      let maxRow = 0, maxCol = 0;
      for (const ck of cellKeys) {
        const { row, col } = parseKey(ck);
        maxRow = Math.max(maxRow, row - sr);
        maxCol = Math.max(maxCol, col - sc);
      }
      state.ranges.set(sourceKey, {
        source: sourceKey,
        cells: cellKeys,
        rows: maxRow + 1,
        cols: maxCol + 1,
      });
    }
  }

  /**
   * Give `toSheetId` its own deep copy of `fromSheetId`'s spill state, for a
   * sheet duplication. A shared reference would make clearing the copy's spill
   * unprotect the original's cells.
   */
  copySheetState(fromSheetId: string, toSheetId: string): void {
    const source = this.bySheet.get(fromSheetId);
    if (!source) { this.bySheet.delete(toSheetId); return; }
    const clone: SheetSpillState = {
      ranges: new Map(),
      cellToSource: new Map(source.cellToSource),
    };
    for (const [key, range] of source.ranges) {
      clone.ranges.set(key, { ...range, cells: [...range.cells] });
    }
    this.bySheet.set(toSheetId, clone);
  }

  /** Forget one sheet entirely (sheet deleted). */
  dropSheet(sheetId: string): void {
    this.bySheet.delete(sheetId);
  }

  /** Clear all tracking data, for every sheet */
  reset(): void {
    this.bySheet.clear();
  }
}

// ===== Singleton instance =====

export const arrayFormulaEngine = new ArrayFormulaEngine();

// ===== Additional Array Functions =====
// These supplement the functions already in formulaEngine.ts's evalArrayBuiltin.

function toNumber(v: CellValue): number {
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (typeof v === "string") {
    const n = parseFloat(v);
    return isNaN(n) ? 0 : n;
  }
  return 0;
}

function toStr(v: CellValue): string {
  if (v === null || v === undefined) return "";
  return String(v);
}

/**
 * EXPAND(array, rows, cols, [pad_with])
 * Expand an array to the specified dimensions, padding with pad_with (default #N/A).
 */
export function evalExpand(
  data: CellValue[][],
  targetRows: number,
  targetCols: number,
  padWith: CellValue = "#N/A"
): CellValue[][] {
  if (data.length === 0) return [];
  const srcRows = data.length;
  const srcCols = Math.max(...data.map(r => r.length));
  const rows = Math.max(srcRows, targetRows);
  const cols = Math.max(srcCols, targetCols);

  const result: CellValue[][] = [];
  for (let r = 0; r < rows; r++) {
    const row: CellValue[] = [];
    for (let c = 0; c < cols; c++) {
      if (r < srcRows && c < (data[r]?.length ?? 0)) {
        row.push(data[r][c]);
      } else {
        row.push(padWith);
      }
    }
    result.push(row);
  }
  return result;
}

/**
 * Array-aware XLOOKUP: returns multiple columns from the return array.
 * XLOOKUP(lookup_value, lookup_array, return_array, [if_not_found], [match_mode], [search_mode])
 *
 * When return_array has multiple columns, returns a 1-row x N-col array (or N-row x 1-col).
 */
export function evalXLOOKUPArray(
  lookupValue: CellValue,
  lookupArray: CellValue[][],
  returnArray: CellValue[][],
  ifNotFound: CellValue = "#N/A",
  matchMode: number = 0,
  searchMode: number = 1
): CellValue[][] {
  // Determine orientation: vertical (column vector) or horizontal (row vector)
  const isVertical = lookupArray.length > 1;
  const lookupVals: CellValue[] = isVertical
    ? lookupArray.map(r => r[0] ?? null)
    : lookupArray[0] ?? [];

  const count = lookupVals.length;

  // Search direction
  let startIdx: number, endIdx: number, step: number;
  if (searchMode === -1) {
    // Reverse
    startIdx = count - 1; endIdx = -1; step = -1;
  } else if (searchMode === 2) {
    // Binary search ascending — fallback to linear
    startIdx = 0; endIdx = count; step = 1;
  } else if (searchMode === -2) {
    // Binary search descending — fallback to linear reverse
    startIdx = count - 1; endIdx = -1; step = -1;
  } else {
    startIdx = 0; endIdx = count; step = 1;
  }

  let foundIdx = -1;

  for (let i = startIdx; i !== endIdx; i += step) {
    const v = lookupVals[i];
    if (matchMode === 0) {
      // Exact match
      if (v === lookupValue || toStr(v).toLowerCase() === toStr(lookupValue).toLowerCase()) {
        foundIdx = i;
        break;
      }
    } else if (matchMode === 2) {
      // Wildcard
      const pattern = toStr(lookupValue)
        .replace(/[.+^${}()|[\]\\]/g, "\\$&")
        .replace(/\*/g, ".*")
        .replace(/\?/g, ".");
      if (new RegExp(`^${pattern}$`, "i").test(toStr(v))) {
        foundIdx = i;
        break;
      }
    } else if (matchMode === -1) {
      // Exact or next smaller
      if (v === lookupValue || toNumber(v) === toNumber(lookupValue)) {
        foundIdx = i;
        break;
      }
    } else if (matchMode === 1) {
      // Exact or next larger
      if (v === lookupValue || toNumber(v) === toNumber(lookupValue)) {
        foundIdx = i;
        break;
      }
    }
  }

  // Approximate fallbacks
  if (foundIdx === -1 && matchMode === -1) {
    let bestIdx = -1, bestVal = -Infinity;
    for (let i = 0; i < count; i++) {
      const n = toNumber(lookupVals[i]);
      if (n <= toNumber(lookupValue) && n > bestVal) { bestVal = n; bestIdx = i; }
    }
    foundIdx = bestIdx;
  }
  if (foundIdx === -1 && matchMode === 1) {
    let bestIdx = -1, bestVal = Infinity;
    for (let i = 0; i < count; i++) {
      const n = toNumber(lookupVals[i]);
      if (n >= toNumber(lookupValue) && n < bestVal) { bestVal = n; bestIdx = i; }
    }
    foundIdx = bestIdx;
  }

  if (foundIdx === -1) {
    return [[ifNotFound]];
  }

  // Return the matching row/column from the return array
  if (isVertical) {
    // Return the row at foundIdx
    const row = returnArray[foundIdx];
    return row ? [row] : [[ifNotFound]];
  } else {
    // Horizontal: return column at foundIdx from each row
    return returnArray.map(r => [r[foundIdx] ?? null]);
  }
}

/**
 * Array-aware XMATCH: returns match position.
 * XMATCH(lookup_value, lookup_array, [match_mode], [search_mode])
 * Returns a 1x1 array with the 1-based position.
 */
export function evalXMATCHArray(
  lookupValue: CellValue,
  lookupArray: CellValue[][],
  matchMode: number = 0,
  searchMode: number = 1
): CellValue[][] {
  const isVertical = lookupArray.length > 1;
  const vals: CellValue[] = isVertical
    ? lookupArray.map(r => r[0] ?? null)
    : lookupArray[0] ?? [];

  const count = vals.length;
  let startIdx: number, endIdx: number, step: number;
  if (searchMode === -1) {
    startIdx = count - 1; endIdx = -1; step = -1;
  } else {
    startIdx = 0; endIdx = count; step = 1;
  }

  for (let i = startIdx; i !== endIdx; i += step) {
    const v = vals[i];
    if (matchMode === 0) {
      if (v === lookupValue || toStr(v).toLowerCase() === toStr(lookupValue).toLowerCase()) return [[i + 1]];
    } else if (matchMode === 2) {
      const pattern = toStr(lookupValue)
        .replace(/[.+^${}()|[\]\\]/g, "\\$&")
        .replace(/\*/g, ".*")
        .replace(/\?/g, ".");
      if (new RegExp(`^${pattern}$`, "i").test(toStr(v))) return [[i + 1]];
    } else {
      if (v === lookupValue || toNumber(v) === toNumber(lookupValue)) return [[i + 1]];
    }
  }

  // Approximate fallbacks
  if (matchMode === -1) {
    let bestIdx = -1, bestVal = -Infinity;
    for (let i = 0; i < count; i++) {
      const n = toNumber(vals[i]);
      if (n <= toNumber(lookupValue) && n > bestVal) { bestVal = n; bestIdx = i; }
    }
    if (bestIdx >= 0) return [[bestIdx + 1]];
  }
  if (matchMode === 1) {
    let bestIdx = -1, bestVal = Infinity;
    for (let i = 0; i < count; i++) {
      const n = toNumber(vals[i]);
      if (n >= toNumber(lookupValue) && n < bestVal) { bestVal = n; bestIdx = i; }
    }
    if (bestIdx >= 0) return [[bestIdx + 1]];
  }

  return [["#N/A"]];
}

// ===== Registration =====

/**
 * Names of all array functions supported by FluxSheets.
 * This is the canonical list used to detect when a formula returns an array.
 * Includes functions implemented in formulaEngine.ts and those added here.
 */
export const ALL_ARRAY_FUNCTION_NAMES = new Set([
  // Core (in formulaEngine.ts evalArrayBuiltin)
  "SORT", "SORTBY", "FILTER", "UNIQUE", "SEQUENCE",
  "FLATTEN", "TRANSPOSE", "QUERY",
  "LET", "LAMBDA", "MAP", "REDUCE", "SCAN",
  "MAKEARRAY", "BYROW", "BYCOL",
  "TEXTSPLIT", "RANDARRAY",
  "TAKE", "DROP", "VSTACK", "HSTACK",
  "WRAPROWS", "WRAPCOLS", "TOCOL", "TOROW",
  "CHOOSECOLS", "CHOOSEROWS",
  // Extended (in this module)
  "EXPAND",
  "XLOOKUP", // Array-aware version
  "XMATCH",  // Array-aware version
  "ARRAYFORMULA", // spill-array compatibility
]);
