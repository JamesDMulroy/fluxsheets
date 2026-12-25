import type { Cell, CellValue, Sheet } from "../types";
import { cellKey, normalizeRange } from "./cellUtils";
import type { Selection } from "../types";

/** Detect pattern and generate auto-fill values */
export function autoFill(
  sheet: Sheet,
  sourceRange: Selection,
  targetRange: Selection
): Map<string, Cell> {
  const src = normalizeRange(sourceRange);
  const tgt = normalizeRange(targetRange);
  const result = new Map<string, Cell>();

  const srcRows = src.end.row - src.start.row + 1;
  const srcCols = src.end.col - src.start.col + 1;

  // Determine fill direction
  const fillDown = tgt.end.row > src.end.row || tgt.start.row < src.start.row;
  const fillRight = tgt.end.col > src.end.col || tgt.start.col < src.start.col;

  // Collect source values per column (for vertical fill) or per row (for horizontal fill)
  if (fillDown) {
    for (let c = src.start.col; c <= src.end.col; c++) {
      const srcValues: CellValue[] = [];
      for (let r = src.start.row; r <= src.end.row; r++) {
        const cell = sheet.cells.get(cellKey(r, c));
        srcValues.push(cell?.value ?? null);
      }

      const pattern = detectPattern(srcValues);

      // Fill target rows
      for (let r = tgt.start.row; r <= tgt.end.row; r++) {
        if (r >= src.start.row && r <= src.end.row) continue; // skip source range
        const offset = r < src.start.row
          ? r - src.start.row
          : r - src.start.row;
        const value = applyPattern(pattern, srcValues, offset, srcRows);
        result.set(cellKey(r, c), { value });
      }
    }
  }

  if (fillRight) {
    for (let r = src.start.row; r <= src.end.row; r++) {
      const srcValues: CellValue[] = [];
      for (let c = src.start.col; c <= src.end.col; c++) {
        const cell = sheet.cells.get(cellKey(r, c));
        srcValues.push(cell?.value ?? null);
      }

      const pattern = detectPattern(srcValues);

      for (let c = tgt.start.col; c <= tgt.end.col; c++) {
        if (c >= src.start.col && c <= src.end.col) continue;
        const offset = c - src.start.col;
        const value = applyPattern(pattern, srcValues, offset, srcCols);
        result.set(cellKey(r, c), { value });
      }
    }
  }

  return result;
}

type Pattern = "constant" | "linear" | "repeat";

function detectPattern(values: CellValue[]): Pattern {
  if (values.length === 0) return "constant";
  if (values.length === 1) return "constant";

  // Check if all numbers with constant difference
  const allNumbers = values.every(v => typeof v === "number");
  if (allNumbers && values.length >= 2) {
    const nums = values as number[];
    const diff = nums[1] - nums[0];
    const isLinear = nums.every((v, i) => i === 0 || Math.abs(v - nums[i - 1] - diff) < 1e-10);
    if (isLinear) return "linear";
  }

  return "repeat";
}

function applyPattern(pattern: Pattern, source: CellValue[], offset: number, _srcLen: number): CellValue {
  switch (pattern) {
    case "constant":
      return source[0] ?? null;
    case "linear": {
      const nums = source as number[];
      const diff = nums.length >= 2 ? nums[1] - nums[0] : 0;
      return nums[0] + diff * offset;
    }
    case "repeat": {
      const idx = ((offset % source.length) + source.length) % source.length;
      return source[idx] ?? null;
    }
  }
}
