import type { ConditionalFormatRule, CellStyle, CellValue, Sheet } from "../types";
import { cellKey } from "./cellUtils";
import { evaluateFormula } from "./formulaEngine";

/** Evaluate all conditional format rules and return the effective style override for a cell */
export function getCFStyle(
  sheet: Sheet,
  row: number,
  col: number,
): Partial<CellStyle> | null {
  const rules = sheet.conditionalFormats;
  if (!rules || rules.length === 0) return null;

  // Sort by priority (lower = higher priority)
  const sorted = [...rules]
    .filter(r => r.enabled && cellInRange(row, col, r))
    .sort((a, b) => a.priority - b.priority);

  const cell = sheet.cells.get(cellKey(row, col));
  const val = cell?.computedValue ?? cell?.value ?? null;

  for (const rule of sorted) {
    if (rule.type === "colorScale" || rule.type === "dataBar" || rule.type === "iconSet") {
      // These need range-wide computation, handled separately
      continue;
    }
    if (evaluateRule(rule, val, sheet, row, col)) {
      return rule.style ?? null;
    }
  }

  return null;
}

/** Get data bar percentage for a cell (0-100) or null if no data bar rule applies */
export function getDataBar(
  sheet: Sheet,
  row: number,
  col: number,
): { percent: number; color: string } | null {
  const rules = sheet.conditionalFormats;
  if (!rules) return null;

  for (const rule of rules) {
    if (!rule.enabled || rule.type !== "dataBar" || !rule.dataBar) continue;
    if (!cellInRange(row, col, rule)) continue;

    const cell = sheet.cells.get(cellKey(row, col));
    const val = toNum(cell?.computedValue ?? cell?.value ?? null);
    if (val === null) return null;

    // Get min/max from range
    const { min, max } = getRangeMinMax(sheet, rule);
    if (min === max) return { percent: 100, color: rule.dataBar.color };
    const percent = Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100));
    return { percent, color: rule.dataBar.color };
  }

  return null;
}

/** Get color scale color for a cell, or null */
export function getColorScale(
  sheet: Sheet,
  row: number,
  col: number,
): string | null {
  const rules = sheet.conditionalFormats;
  if (!rules) return null;

  for (const rule of rules) {
    if (!rule.enabled || rule.type !== "colorScale" || !rule.colorScale) continue;
    if (!cellInRange(row, col, rule)) continue;

    const cell = sheet.cells.get(cellKey(row, col));
    const val = toNum(cell?.computedValue ?? cell?.value ?? null);
    if (val === null) return null;

    const { min, max } = getRangeMinMax(sheet, rule);
    if (min === max) return rule.colorScale.max;
    const t = (val - min) / (max - min);

    const cs = rule.colorScale;
    if (cs.mid) {
      // 3-color scale
      if (t <= 0.5) {
        return interpolateColor(cs.min, cs.mid, t * 2);
      } else {
        return interpolateColor(cs.mid, cs.max, (t - 0.5) * 2);
      }
    } else {
      return interpolateColor(cs.min, cs.max, t);
    }
  }

  return null;
}

/** Get icon for a cell based on icon set conditional formatting rule */
export function getIconSet(
  sheet: Sheet,
  row: number,
  col: number,
): string | null {
  const rules = sheet.conditionalFormats;
  if (!rules) return null;

  // Icon Set rules are no longer supported (0.3.0): a stored one loads and draws nothing.
  const ICON_SET_SUPPORTED = false as boolean;
  if (!ICON_SET_SUPPORTED) return null;

  for (const rule of rules) {
    if (!rule.enabled || rule.type !== "iconSet" || !rule.iconSet) continue;
    if (!cellInRange(row, col, rule)) continue;

    const cell = sheet.cells.get(cellKey(row, col));
    const val = toNum(cell?.computedValue ?? cell?.value ?? null);
    if (val === null) return null;

    const { min, max } = getRangeMinMax(sheet, rule);
    const range = max - min || 1;
    const pct = ((val - min) / range) * 100;

    const { icons, thresholds } = rule.iconSet;
    // thresholds are percentile boundaries ascending, icons map to bands
    // e.g. thresholds=[33,67] icons=["down","right","up"] → <33=down, 33-67=right, >67=up
    for (let i = 0; i < thresholds.length; i++) {
      if (pct < thresholds[i]) return icons[i] ?? null;
    }
    return icons[icons.length - 1] ?? null;
  }

  return null;
}

/** Built-in icon set presets */
export const ICON_SET_PRESETS: Record<string, { icons: string[]; thresholds: number[] }> = {
  'arrows': { icons: ['↓', '→', '↑'], thresholds: [33, 67] },
  'traffic': { icons: ['🔴', '🟡', '🟢'], thresholds: [33, 67] },
  'stars': { icons: ['☆', '★', '★★'], thresholds: [33, 67] },
  'flags': { icons: ['🚩', '⚐', '🏁'], thresholds: [33, 67] },
  'triangles': { icons: ['▼', '◆', '▲'], thresholds: [33, 67] },
};

// ─── Helpers ─────────────────────────────────────────────

function cellInRange(row: number, col: number, rule: ConditionalFormatRule): boolean {
  const r = rule.range;
  return row >= r.start.row && row <= r.end.row && col >= r.start.col && col <= r.end.col;
}

function toNum(val: CellValue): number | null {
  if (typeof val === "number") return val;
  if (typeof val === "string") {
    const n = parseFloat(val);
    return isNaN(n) ? null : n;
  }
  if (typeof val === "boolean") return val ? 1 : 0;
  return null;
}

function getRangeValues(sheet: Sheet, rule: ConditionalFormatRule): number[] {
  const nums: number[] = [];
  const r = rule.range;
  for (let row = r.start.row; row <= r.end.row; row++) {
    for (let col = r.start.col; col <= r.end.col; col++) {
      const cell = sheet.cells.get(cellKey(row, col));
      const v = toNum(cell?.computedValue ?? cell?.value ?? null);
      if (v !== null) nums.push(v);
    }
  }
  return nums;
}

function getRangeAllValues(sheet: Sheet, rule: ConditionalFormatRule): CellValue[] {
  const vals: CellValue[] = [];
  const r = rule.range;
  for (let row = r.start.row; row <= r.end.row; row++) {
    for (let col = r.start.col; col <= r.end.col; col++) {
      const cell = sheet.cells.get(cellKey(row, col));
      vals.push(cell?.computedValue ?? cell?.value ?? null);
    }
  }
  return vals;
}

function evaluateRule(rule: ConditionalFormatRule, val: CellValue, sheet?: Sheet, row?: number, col?: number): boolean {
  const num = toNum(val);
  const str = val != null ? String(val).toLowerCase() : "";
  const v1 = rule.value1;
  const v2 = rule.value2;

  switch (rule.type) {
    case "greaterThan":
      return num !== null && v1 !== undefined && num > Number(v1);
    case "lessThan":
      return num !== null && v1 !== undefined && num < Number(v1);
    case "greaterThanOrEqual":
      return num !== null && v1 !== undefined && num >= Number(v1);
    case "lessThanOrEqual":
      return num !== null && v1 !== undefined && num <= Number(v1);
    case "notEqualTo":
      return num !== null ? num !== Number(v1) : str !== String(v1 ?? "").toLowerCase();
    case "equalTo":
      return num !== null ? num === Number(v1) : str === String(v1 ?? "").toLowerCase();
    case "between":
      return num !== null && v1 !== undefined && v2 !== undefined && num >= Number(v1) && num <= Number(v2);
    case "notBetween":
      return num !== null && v1 !== undefined && v2 !== undefined && (num < Number(v1) || num > Number(v2));
    case "textContains":
      return str.includes(String(v1 ?? "").toLowerCase());
    case "textNotContains":
      return !str.includes(String(v1 ?? "").toLowerCase());
    case "textStartsWith":
      return str.startsWith(String(v1 ?? "").toLowerCase());
    case "textEndsWith":
      return str.endsWith(String(v1 ?? "").toLowerCase());
    case "isBlank":
      return val === null || val === "" || val === undefined;
    case "isNotBlank":
      return val !== null && val !== "" && val !== undefined;
    case "isError":
      return typeof val === "string" && val.startsWith("#");
    case "isNotError":
      return !(typeof val === "string" && val.startsWith("#"));
    case "duplicateValues": {
      if (!sheet) return false;
      const allVals = getRangeAllValues(sheet, rule);
      const strVal = String(val ?? "").toLowerCase();
      let count = 0;
      for (const v of allVals) { if (String(v ?? "").toLowerCase() === strVal) count++; }
      return count > 1;
    }
    case "uniqueValues": {
      if (!sheet) return false;
      const allVals = getRangeAllValues(sheet, rule);
      const strVal = String(val ?? "").toLowerCase();
      let count = 0;
      for (const v of allVals) { if (String(v ?? "").toLowerCase() === strVal) count++; }
      return count === 1;
    }
    case "top10": {
      if (!sheet || num === null) return false;
      const nums = getRangeValues(sheet, rule);
      nums.sort((a, b) => b - a);
      const n = Math.min(Math.floor(Number(v1 ?? 10)), nums.length);
      return n > 0 && num >= (nums[n - 1] ?? -Infinity);
    }
    case "bottom10": {
      if (!sheet || num === null) return false;
      const nums = getRangeValues(sheet, rule);
      nums.sort((a, b) => a - b);
      const n = Math.min(Math.floor(Number(v1 ?? 10)), nums.length);
      return n > 0 && num <= (nums[n - 1] ?? Infinity);
    }
    case "top10percent": {
      if (!sheet || num === null) return false;
      const nums = getRangeValues(sheet, rule);
      nums.sort((a, b) => b - a);
      const n = Math.max(1, Math.round(nums.length * Number(v1 ?? 10) / 100));
      return n > 0 && num >= (nums[n - 1] ?? -Infinity);
    }
    case "bottom10percent": {
      if (!sheet || num === null) return false;
      const nums = getRangeValues(sheet, rule);
      nums.sort((a, b) => a - b);
      const n = Math.max(1, Math.round(nums.length * Number(v1 ?? 10) / 100));
      return n > 0 && num <= (nums[n - 1] ?? Infinity);
    }
    case "aboveAverage": {
      if (!sheet || num === null) return false;
      const nums = getRangeValues(sheet, rule);
      if (nums.length === 0) return false;
      const avg = nums.reduce((a, b) => a + b, 0) / nums.length;
      return num > avg;
    }
    case "belowAverage": {
      if (!sheet || num === null) return false;
      const nums = getRangeValues(sheet, rule);
      if (nums.length === 0) return false;
      const avg = nums.reduce((a, b) => a + b, 0) / nums.length;
      return num < avg;
    }
    case "custom": {
      // Evaluate custom formula stored in value1 (without leading =)
      const formula = String(v1 ?? "").trim();
      if (!formula || !sheet) return false;
      try {
        const getCell = (r: number, c: number): CellValue => {
          const cell = sheet.cells.get(cellKey(r, c));
          if (!cell) return null;
          return cell.computedValue ?? cell.value ?? null;
        };
        // Strip leading = if present
        const rawFormula = formula.startsWith("=") ? formula.slice(1) : formula;
        const result = evaluateFormula(rawFormula, getCell);
        const v = result.value;
        if (typeof v === "boolean") return v;
        if (typeof v === "number") return v !== 0;
        if (typeof v === "string" && v.startsWith("#")) return false;
        return Boolean(v);
      } catch {
        return false;
      }
    }
    default:
      return false;
  }
}

function getRangeMinMax(sheet: Sheet, rule: ConditionalFormatRule): { min: number; max: number } {
  let min = Infinity;
  let max = -Infinity;
  const r = rule.range;
  for (let row = r.start.row; row <= r.end.row; row++) {
    for (let col = r.start.col; col <= r.end.col; col++) {
      const cell = sheet.cells.get(cellKey(row, col));
      const v = toNum(cell?.computedValue ?? cell?.value ?? null);
      if (v !== null) {
        if (v < min) min = v;
        if (v > max) max = v;
      }
    }
  }
  if (!isFinite(min)) min = 0;
  if (!isFinite(max)) max = 0;
  return { min, max };
}

function parseHex(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  return [
    parseInt(h.substring(0, 2), 16),
    parseInt(h.substring(2, 4), 16),
    parseInt(h.substring(4, 6), 16),
  ];
}

function interpolateColor(c1: string, c2: string, t: number): string {
  const [r1, g1, b1] = parseHex(c1);
  const [r2, g2, b2] = parseHex(c2);
  const r = Math.round(r1 + (r2 - r1) * t);
  const g = Math.round(g1 + (g2 - g1) * t);
  const b = Math.round(b1 + (b2 - b1) * t);
  return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`;
}
