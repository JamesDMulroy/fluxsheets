/**
 * SlicerEngine — Data slicer filtering logic for FluxSheets
 *
 * Manages slicer state, unique value extraction, multi-slicer AND filtering,
 * and serialization for .fxs persistence.
 */

import type { SlicerConfig } from "../types";
import { cellKey, maxUsedRow } from "./cellUtils";
import type { Sheet } from "../types";

// ─── Types ──────────────────────────────────────────────────

export interface SlicerPosition {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SlicerCreateOptions {
  name: string;
  sourceColumn: number;
  sourceSheetId: string;
  position?: Partial<SlicerPosition>;
  accentColor?: string;
  multiSelect?: boolean;
  sortOrder?: "asc" | "desc" | "none";
}

export interface SlicerFilterResult {
  /** Set of row indices that should be hidden (do not pass the combined slicer filter) */
  hiddenRows: Set<number>;
  /** Set of row indices that are visible (pass all slicer filters) */
  visibleRows: Set<number>;
}

const NONE_SELECTED = "__fs_none__";

function hasNoSelection(slicer: SlicerConfig): boolean {
  return slicer.selectedValues.length === 1 && slicer.selectedValues[0] === NONE_SELECTED;
}

export interface SerializedSlicer {
  id: string;
  sourceColumn: number;
  sourceSheetId: string;
  label: string;
  selectedValues: string[];
  allValues: string[];
  x: number;
  y: number;
  width: number;
  height: number;
  multiSelect: boolean;
  sortOrder: "asc" | "desc" | "none";
  accentColor: string;
}

// ─── Engine ─────────────────────────────────────────────────

/**
 * Extract unique values from a column in a sheet.
 * Skips the header row (row 0) by default.
 */
export function getUniqueValues(
  sheet: Sheet,
  column: number,
  startRow: number = 1
): string[] {
  const valuesSet = new Set<string>();
  const mr = maxUsedRow(sheet);
  for (let r = startRow; r <= mr; r++) {
    const cell = sheet.cells.get(cellKey(r, column));
    if (cell) {
      const val = cell.formula ? cell.computedValue : cell.value;
      if (val != null && val !== "") {
        valuesSet.add(String(val));
      }
    }
  }
  return Array.from(valuesSet).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })
  );
}

/**
 * Create a new slicer config from options, extracting unique values from the sheet.
 */
export function createSlicer(
  sheet: Sheet,
  options: SlicerCreateOptions
): SlicerConfig {
  const allValues = getUniqueValues(sheet, options.sourceColumn);
  const pos = options.position ?? {};
  return {
    id: `slicer-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    sourceColumn: options.sourceColumn,
    sourceSheetId: options.sourceSheetId,
    label: options.name,
    selectedValues: [], // empty = all selected
    allValues,
    x: pos.x ?? 40,
    y: pos.y ?? 40,
    width: pos.width ?? 220,
    height: pos.height ?? 300,
    multiSelect: options.multiSelect ?? true,
    sortOrder: options.sortOrder ?? "asc",
    accentColor: options.accentColor ?? "#16a06d",
  };
}

/**
 * Toggle a single value's selection state in a slicer.
 * Returns the new selectedValues array.
 *
 * Convention: empty selectedValues = all selected.
 */
export function toggleValue(slicer: SlicerConfig, value: string): string[] {
  // If currently "all selected" (empty array), expand to all minus the toggled value
  if (slicer.selectedValues.length === 0) {
    return slicer.allValues.filter((v) => v !== value);
  }

  const isSelected = slicer.selectedValues.includes(value);
  if (isSelected) {
    const next = slicer.selectedValues.filter((v) => v !== value);
    // If removing this makes it empty, that would mean nothing selected — keep at least the removal
    return next;
  } else {
    const next = [...slicer.selectedValues, value];
    // If all values are now selected, collapse back to empty (= all selected)
    if (next.length >= slicer.allValues.length) {
      return [];
    }
    return next;
  }
}

/**
 * Select all values (convention: empty array = all selected).
 */
export function selectAll(): string[] {
  return [];
}

/**
 * Clear all selections (select none — keep the first value if available to avoid empty result).
 * Returns an array with no items, meaning nothing passes the filter.
 */
export function clearAll(_slicer: SlicerConfig): string[] {
  // Return a single-item sentinel — an impossible empty string if no values exist.
  // Actually, selectedValues with items that match nothing will filter everything out.
  // We use a special convention: a non-empty array with no matching values.
  // Simplest: return ["__NONE__"] sentinel that won't match any real value.
  // Better approach: return empty selectedValues but flag somehow...
  // Actually the cleanest: return an array with a single empty string that won't match data.
  // Let's use the convention that a selectedValues with length > 0 but containing no actual values
  // from allValues means "nothing selected."
  return [NONE_SELECTED];
}

/**
 * Set multiple specific values as selected.
 */
export function multiSelect(
  _slicer: SlicerConfig,
  values: string[]
): string[] {
  return [...values];
}

/**
 * Check if a specific value is selected in a slicer.
 * Empty selectedValues = all selected.
 */
export function isValueSelected(
  slicer: SlicerConfig,
  value: string
): boolean {
  if (slicer.selectedValues.length === 0) return true;
  if (hasNoSelection(slicer)) return false;
  return slicer.selectedValues.includes(value);
}

/**
 * Check if all values are selected (selectedValues is empty or matches allValues).
 */
export function isAllSelected(slicer: SlicerConfig): boolean {
  return (
    slicer.selectedValues.length === 0 ||
    slicer.selectedValues.length === slicer.allValues.length
  );
}

/**
 * Compute filtered row indices from multiple slicers (AND logic).
 * Returns the set of rows that should be HIDDEN.
 *
 * Only considers slicers that:
 *  - belong to the given sheet
 *  - have active filtering (selectedValues is non-empty, i.e., not "all selected")
 */
export function getFilteredRowIndices(
  slicers: SlicerConfig[],
  sheet: Sheet,
  sheetId: string
): Set<number> {
  const activeSlicers = slicers.filter(
    (s) => s.sourceSheetId === sheetId && s.selectedValues.length > 0
  );

  if (activeSlicers.length === 0) {
    return new Set<number>(); // no filtering, nothing hidden
  }

  const mr = maxUsedRow(sheet);
  const hidden = new Set<number>();

  for (let r = 1; r <= mr; r++) {
    // Row must pass ALL slicer filters (AND logic)
    let passes = true;
    for (const slicer of activeSlicers) {
      if (hasNoSelection(slicer)) {
        passes = false;
        break;
      }
      const cell = sheet.cells.get(cellKey(r, slicer.sourceColumn));
      const val = cell?.formula ? cell.computedValue : cell?.value;
      const str = val != null && val !== "" ? String(val) : "";
      if (!slicer.selectedValues.includes(str)) {
        passes = false;
        break;
      }
    }
    if (!passes) {
      hidden.add(r);
    }
  }

  return hidden;
}

/**
 * Refresh a slicer's allValues from the current sheet data.
 */
export function refreshValues(
  slicer: SlicerConfig,
  sheet: Sheet
): SlicerConfig {
  const allValues = getUniqueValues(sheet, slicer.sourceColumn);
  // Prune selectedValues to only include values that still exist
  const validSelected = slicer.selectedValues.filter((v) =>
    allValues.includes(v)
  );
  return {
    ...slicer,
    allValues,
    selectedValues:
      validSelected.length === slicer.selectedValues.length
        ? slicer.selectedValues
        : validSelected,
  };
}

// ─── Serialization ──────────────────────────────────────────

export function slicersToJSON(slicers: SlicerConfig[]): SerializedSlicer[] {
  return slicers.map((s) => ({
    id: s.id,
    sourceColumn: s.sourceColumn,
    sourceSheetId: s.sourceSheetId,
    label: s.label,
    selectedValues: [...s.selectedValues],
    allValues: [...s.allValues],
    x: s.x,
    y: s.y,
    width: s.width,
    height: s.height,
    multiSelect: s.multiSelect,
    sortOrder: s.sortOrder,
    accentColor: s.accentColor,
  }));
}

export function slicersFromJSON(data: SerializedSlicer[]): SlicerConfig[] {
  if (!Array.isArray(data)) return [];
  return data.map((d) => ({
    id: d.id,
    sourceColumn: d.sourceColumn,
    sourceSheetId: d.sourceSheetId,
    label: d.label,
    selectedValues: d.selectedValues ?? [],
    allValues: d.allValues ?? [],
    x: d.x ?? 40,
    y: d.y ?? 40,
    width: d.width ?? 220,
    height: d.height ?? 300,
    multiSelect: d.multiSelect ?? true,
    sortOrder: d.sortOrder ?? "asc",
    accentColor: d.accentColor ?? "#16a06d",
  }));
}
