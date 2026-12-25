import * as XLSX from "xlsx";
import { parseCSV, ImportCellBudgetError, MAX_IMPORT_CELLS } from "./csvParser";
import { cellKey } from "./cellUtils";
import { createSheet, generateSheetId } from "./fileTypes";
import type { Sheet } from "../types";

export type ImportStep = "source" | "transforms" | "preview";
export type SourceType = "csv" | "json" | "xlsx";
export type TransformType =
  | "trim"
  | "removeBlankRows"
  | "uppercaseHeaders"
  | "selectColumns"
  | "renameColumns"
  | "fillEmpty"
  | "sortRows"
  | "filterRows"
  | "formulaColumn"
  | "groupBy";

export interface ImportDataset {
  sourceName: string;
  headers: string[];
  rows: (string | number | null)[][];
}

export interface ImportTransformStep {
  id: string;
  type: TransformType;
  config?: string;
}

export interface ImportQueryDefinition {
  id: string;
  name: string;
  sourceType: SourceType;
  sourceName: string;
  rawText: string;
  steps: ImportTransformStep[];
  updatedAt: string;
}

export interface VbaModuleInspection {
  name: string;
  code: string;
}

export interface VbaProjectInspection {
  hasMacros: boolean;
  moduleCount: number;
  modules: VbaModuleInspection[];
  projectText?: string;
  streamNames: string[];
}

function normalizeCell(value: unknown): string | number | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "number") return value;
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  return String(value);
}

// ── Import DoS guards ─────────────────────────────────────────────────────────
// Bound what we decode/iterate: a hostile or corrupt workbook must not exhaust
// memory (oversized file) or CPU (a !ref range spanning millions of cells).
export const MAX_XLSX_FILE_BYTES = 64 * 1024 * 1024; // 64 MiB
/**
 * One cell budget for every import path — CSV and XLSX alike. Aliased from
 * `csvParser.MAX_IMPORT_CELLS` (where the CSV split enforces it) rather than
 * redeclared, so the number and the user-facing message stay in step.
 */
export const MAX_XLSX_IMPORT_CELLS = MAX_IMPORT_CELLS;

/** User-facing message when a workbook is too large to read, else null. */
export function xlsxFileSizeError(byteLength: number): string | null {
  if (byteLength <= MAX_XLSX_FILE_BYTES) return null;
  return "This workbook is too large to import (over 64 MB).";
}

/** User-facing message when the decoded sheet ranges are too big to iterate, else null. */
export function xlsxCellCountError(totalCells: number): string | null {
  if (totalCells <= MAX_XLSX_IMPORT_CELLS) return null;
  return "This workbook has too many cells to import (over 5,000,000).";
}

/**
 * Byte ceiling for a TEXT import (CSV / TSV / JSON) taken from the file picker.
 *
 * Deliberately the same number as the URL import path's transport cap
 * (`publicFetch.MAX_PUBLIC_FETCH_BYTES`, 8 MiB), so the same body is treated
 * alike whether it arrives by URL or by upload. Kept as its own constant rather
 * than imported, so the import path does not drag the network module in; a test
 * pins the two together.
 *
 * Bytes are not cells — the cell budget below still applies afterwards. This cap
 * exists only so a 500 MB file is refused before `File.text()` decodes it into a
 * string, which no cell-level guard can undo.
 */
export const MAX_IMPORT_TEXT_BYTES = 8 * 1024 * 1024;

/** User-facing message when an uploaded text file is too large to decode, else null. */
export function importTextSizeError(byteLength: number): string | null {
  if (byteLength <= MAX_IMPORT_TEXT_BYTES) return null;
  return "This file is too large to import (over 8 MB).";
}

/**
 * Would a rows x cols rectangle exceed the import cell budget?
 *
 * DIVISION, never multiplication. The dimensions here come from untrusted input
 * (a workbook's declared `!ref`, a JSON payload's shape), and `rows * cols` for a
 * hostile range silently loses precision past 2^53 or saturates to Infinity — a
 * wrong product at this gate is a wrong security decision. Dividing the budget
 * by one dimension and comparing the other is exact for every input that reaches
 * it, and anything that is not a pair of non-negative integers is rejected
 * outright rather than coerced.
 */
export function dimensionsExceedBudget(
  rows: number,
  cols: number,
  limit: number = MAX_XLSX_IMPORT_CELLS,
): boolean {
  if (!Number.isInteger(rows) || !Number.isInteger(cols)) return true;
  if (rows < 0 || cols < 0) return true;
  if (rows === 0 || cols === 0) return false;
  return cols > Math.floor(limit / rows);
}

/**
 * Total cells a dataset would materialize: the header row plus every row's
 * ACTUAL width. Rows can be ragged, so this sums widths instead of assuming a
 * rectangle, and abandons the sum as soon as the budget is crossed.
 */
export function countDatasetCells(
  dataset: { headers: readonly unknown[]; rows: readonly (readonly unknown[])[] },
  limit: number = MAX_XLSX_IMPORT_CELLS,
): { cells: number; overBudget: boolean } {
  let cells = dataset.headers.length;
  if (cells > limit) return { cells, overBudget: true };
  for (const row of dataset.rows) {
    cells += row.length;
    if (cells > limit) return { cells, overBudget: true };
  }
  return { cells, overBudget: false };
}

/** Throw `ImportCellBudgetError` if this dataset is over the canonical budget. */
export function assertDatasetWithinBudget(
  dataset: { headers: readonly unknown[]; rows: readonly (readonly unknown[])[] },
  limit: number = MAX_XLSX_IMPORT_CELLS,
): void {
  if (countDatasetCells(dataset, limit).overBudget) {
    throw new ImportCellBudgetError(limit, "preflight");
  }
}

/**
 * Cells every sheet in a decoded workbook CLAIMS, from its `!ref` range.
 *
 * `sheet_to_json({ header: 1, defval: null })` materializes the full declared
 * rectangle, not merely the cells that exist, so a workbook holding three cells
 * can still claim `A1:XFD1048576` and cost 17 billion. Each sheet is bounded by
 * `dimensionsExceedBudget` BEFORE its area is multiplied, so the multiplication
 * below only ever runs on a rectangle already known to fit inside the budget.
 * Returns Infinity for a sheet that on its own blows the budget. A range that is
 * not a sane positive rectangle contributes nothing: `sheet_to_json` cannot
 * materialize anything from it either.
 */
export function xlsxWorkbookCellCount(workbook: XLSX.WorkBook): number {
  let total = 0;
  for (const name of workbook.SheetNames) {
    const ref = (workbook.Sheets[name] as XLSX.WorkSheet | undefined)?.["!ref"];
    if (!ref) continue;
    let range: XLSX.Range;
    try {
      range = XLSX.utils.decode_range(ref);
    } catch {
      continue;
    }
    const rows = range.e.r - range.s.r + 1;
    const cols = range.e.c - range.s.c + 1;
    if (!Number.isInteger(rows) || !Number.isInteger(cols) || rows <= 0 || cols <= 0) continue;
    if (dimensionsExceedBudget(rows, cols)) return Number.POSITIVE_INFINITY;
    total += rows * cols;
    if (total > MAX_XLSX_IMPORT_CELLS) return total;
  }
  return total;
}

/**
 * Build the sheet the Data Import Wizard hands to the store when the user
 * finishes: header row, then one row per record.
 *
 * Extracted out of the JSX so the wizard's completion path is testable and so
 * there is exactly ONE definition of what a wizard import produces. The cells
 * are `value`-only by construction — the wizard has no formula transform — which
 * is what makes appending it (rather than replacing the workbook) safe.
 */
export function datasetToSheet(dataset: ImportDataset, limit: number = MAX_XLSX_IMPORT_CELLS): Sheet {
  // FINAL MATERIALIZATION GATE. Every upstream path — CSV, JSON, XLSX, the
  // transform chain — is bounded on its own, but this is the single point where
  // a dataset stops being plain arrays and becomes real cells in a workbook, so
  // the budget is re-checked here against the ACTUAL header and row widths
  // instead of being trusted to whoever assembled the dataset.
  assertDatasetWithinBudget(dataset, limit);
  const sheet = createSheet(generateSheetId(), dataset.sourceName || "Import");
  dataset.headers.forEach((header, col) => {
    sheet.cells.set(cellKey(0, col), { value: header });
  });
  dataset.rows.forEach((row, rowIndex) => {
    row.forEach((value, colIndex) => {
      if (value !== null && value !== "") {
        sheet.cells.set(cellKey(rowIndex + 1, colIndex), { value });
      }
    });
  });
  return sheet;
}

export function parseJsonDataset(rawText: string, sourceName: string): ImportDataset {
  const parsed = JSON.parse(rawText);
  if (Array.isArray(parsed) && parsed.length > 0 && typeof parsed[0] === "object" && parsed[0] !== null && !Array.isArray(parsed[0])) {
    // The header union is attacker-controlled INDEPENDENTLY of the row count — a
    // payload can put a distinct key on every object — so it is bounded while it
    // is being built, before anything is projected onto it.
    const headerSet = new Set<string>();
    for (const row of parsed) {
      for (const key of Object.keys(row as Record<string, unknown>)) {
        headerSet.add(key);
        if (headerSet.size > MAX_XLSX_IMPORT_CELLS) {
          throw new ImportCellBudgetError(MAX_XLSX_IMPORT_CELLS, "preflight");
        }
      }
    }
    const headers = [...headerSet];
    // rows x headers is exactly what the projection below allocates: every row
    // is padded to the full header width. Checked by division, never by product.
    if (dimensionsExceedBudget(parsed.length, headers.length)) {
      throw new ImportCellBudgetError(MAX_XLSX_IMPORT_CELLS, "preflight");
    }
    const rows = parsed.map((row) => headers.map((header) => normalizeCell((row as Record<string, unknown>)[header])));
    return { sourceName, headers, rows };
  }

  if (Array.isArray(parsed) && parsed.every(Array.isArray)) {
    const matrix = parsed as unknown[][];
    // Ragged by nature, so sum the real widths (with an early abort) rather than
    // assume a rectangle — tighter than a dimension product and still O(rows).
    let claimed = 0;
    for (const row of matrix) {
      claimed += row.length;
      if (claimed > MAX_XLSX_IMPORT_CELLS) {
        throw new ImportCellBudgetError(MAX_XLSX_IMPORT_CELLS, "preflight");
      }
    }
    const [headerRow, ...dataRows] = matrix;
    return {
      sourceName,
      headers: (headerRow ?? []).map((value, index) => String(value ?? `Column ${index + 1}`)),
      rows: dataRows.map((row) => row.map((value) => normalizeCell(value))),
    };
  }

  throw new Error("JSON input must be an array of objects or an array of arrays.");
}

export function parseCsvDataset(rawText: string, sourceName: string): ImportDataset {
  const parsed = parseCSV(rawText);
  const cells = parsed.cells;
  let maxRow = 0;
  let maxCol = 0;
  for (const key of cells.keys()) {
    const [row, col] = key.split(",").map(Number);
    maxRow = Math.max(maxRow, row);
    maxCol = Math.max(maxCol, col);
  }
  // parseCSV bounds the number of FIELDS; the DENSE rectangle rebuilt below is a
  // different quantity and can be far larger. 2.5M single-field rows plus one
  // 2.5M-field row is inside the field budget, yet spans a 2.5M x 2.5M
  // rectangle. Bound the rectangle before allocating it.
  if (dimensionsExceedBudget(maxRow + 1, maxCol + 1)) {
    throw new ImportCellBudgetError(MAX_XLSX_IMPORT_CELLS, "preflight");
  }
  const matrix: (string | number | null)[][] = [];
  for (let row = 0; row <= maxRow; row++) {
    const current: (string | number | null)[] = [];
    for (let col = 0; col <= maxCol; col++) {
      current.push(normalizeCell(cells.get(`${row},${col}`)?.value));
    }
    matrix.push(current);
  }
  const [headerRow, ...rows] = matrix;
  return {
    sourceName,
    headers: (headerRow ?? []).map((value, index) => String(value ?? `Column ${index + 1}`)),
    rows,
  };
}

export function parseXlsxDataset(buffer: ArrayBuffer, sourceName: string): { dataset: ImportDataset; workbook: XLSX.WorkBook } {
  const sizeError = xlsxFileSizeError(buffer.byteLength);
  if (sizeError) throw new Error(sizeError);
  const workbook = XLSX.read(buffer, { type: "array", bookVBA: true });
  // DoS guard: sheet_to_json({ header: 1, defval: null }) builds the sheet's FULL
  // declared !ref rectangle, padding every gap with null — so a workbook holding
  // three real cells while claiming A1:XFD1048576 materializes 17 billion of
  // them. Decode and bound the claimed ranges here, before that call runs.
  const cellError = xlsxCellCountError(xlsxWorkbookCellCount(workbook));
  if (cellError) throw new Error(cellError);
  const firstSheet = workbook.SheetNames[0];
  const rows = XLSX.utils.sheet_to_json<(string | number | null)[]>(workbook.Sheets[firstSheet], { header: 1, defval: null });
  const [headerRow, ...dataRows] = rows;
  return {
    workbook,
    dataset: {
      sourceName,
      headers: (headerRow ?? []).map((value, index) => String(value ?? `Column ${index + 1}`)),
      rows: dataRows.map((row) => row.map((value) => normalizeCell(value))),
    },
  };
}

function parseSortConfig(config: string | undefined): { column: string; direction: "asc" | "desc" } | null {
  const [columnRaw, directionRaw] = (config ?? "").split(":").map((value) => value.trim());
  if (!columnRaw) return null;
  return {
    column: columnRaw,
    direction: directionRaw?.toLowerCase() === "desc" ? "desc" : "asc",
  };
}

function parseFilterConfig(config: string | undefined): { column: string; operator: string; value: string } | null {
  const [columnRaw, operatorRaw, ...valueParts] = (config ?? "").split(":");
  const column = columnRaw?.trim();
  const operator = operatorRaw?.trim();
  const value = valueParts.join(":").trim();
  if (!column || !operator) return null;
  return { column, operator, value };
}

function parseFormulaColumnConfig(config: string | undefined): { columnName: string; expression: string } | null {
  const [columnRaw, ...expressionParts] = (config ?? "").split(":");
  const columnName = columnRaw?.trim();
  const expression = expressionParts.join(":").trim();
  if (!columnName || !expression) return null;
  return { columnName, expression };
}

function parseGroupByConfig(config: string | undefined): { keys: string[]; valueColumn: string; aggregator: string } | null {
  const [keysRaw, valueColumnRaw, aggregatorRaw] = (config ?? "").split("|").map((value) => value.trim());
  const keys = keysRaw?.split(",").map((value) => value.trim()).filter(Boolean) ?? [];
  if (keys.length === 0 || !valueColumnRaw) return null;
  return {
    keys,
    valueColumn: valueColumnRaw,
    aggregator: (aggregatorRaw || "sum").toLowerCase(),
  };
}

function compareValues(a: string | number | null, b: string | number | null): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
}

function matchesFilter(cell: string | number | null, operator: string, rawValue: string): boolean {
  const compareNumber = Number(rawValue);
  const asNumber = typeof cell === "number" ? cell : Number(cell);
  const value = Number.isFinite(compareNumber) && Number.isFinite(asNumber) ? compareNumber : rawValue;
  const current = Number.isFinite(compareNumber) && Number.isFinite(asNumber) ? asNumber : String(cell ?? "");
  switch (operator.toLowerCase()) {
    case "=":
    case "eq":
      return current === value;
    case "!=":
    case "<>":
    case "neq":
      return current !== value;
    case ">":
      return Number(current) > Number(value);
    case ">=":
      return Number(current) >= Number(value);
    case "<":
      return Number(current) < Number(value);
    case "<=":
      return Number(current) <= Number(value);
    case "contains":
      return String(current).toLowerCase().includes(String(value).toLowerCase());
    case "startswith":
      return String(current).toLowerCase().startsWith(String(value).toLowerCase());
    case "endswith":
      return String(current).toLowerCase().endsWith(String(value).toLowerCase());
    default:
      return false;
  }
}

function evaluateFormulaExpression(expression: string, row: Record<string, string | number | null>): string | number | null {
  const trimmed = expression.trim();
  if (!trimmed) return null;
  const arithmetic = trimmed.match(/^\s*([A-Za-z0-9_ ]+)\s*([+\-*/])\s*([A-Za-z0-9_. -]+)\s*$/);
  if (arithmetic) {
    const leftRaw = arithmetic[1].trim();
    const operator = arithmetic[2];
    const rightRaw = arithmetic[3].trim();
    const left = row[leftRaw] ?? Number(leftRaw);
    const right = row[rightRaw] ?? Number(rightRaw);
    const leftNum = Number(left);
    const rightNum = Number(right);
    if (!Number.isFinite(leftNum) || !Number.isFinite(rightNum)) return `${left ?? ""}${operator}${right ?? ""}`;
    switch (operator) {
      case "+": return leftNum + rightNum;
      case "-": return leftNum - rightNum;
      case "*": return leftNum * rightNum;
      case "/": return rightNum === 0 ? null : leftNum / rightNum;
    }
  }
  const concat = trimmed.match(/^concat\((.+)\)$/i);
  if (concat) {
    const parts = concat[1].split(",").map((part) => part.trim()).filter(Boolean);
    return parts.map((part) => {
      if ((part.startsWith("\"") && part.endsWith("\"")) || (part.startsWith("'") && part.endsWith("'"))) {
        return part.slice(1, -1);
      }
      return row[part] ?? part;
    }).join("");
  }
  if (trimmed in row) return row[trimmed] ?? null;
  if (!Number.isNaN(Number(trimmed))) return Number(trimmed);
  return trimmed;
}

export function applyTransforms(
  dataset: ImportDataset,
  steps: ImportTransformStep[],
  limit: number = MAX_XLSX_IMPORT_CELLS,
): ImportDataset {
  let next: ImportDataset = {
    sourceName: dataset.sourceName,
    headers: [...dataset.headers],
    rows: dataset.rows.map((row) => [...row]),
  };

  for (const step of steps) {
    switch (step.type) {
      case "trim":
        next = {
          ...next,
          headers: next.headers.map((header) => header.trim()),
          rows: next.rows.map((row) => row.map((value) => (typeof value === "string" ? value.trim() : value))),
        };
        break;
      case "removeBlankRows":
        next = {
          ...next,
          rows: next.rows.filter((row) => row.some((value) => value !== null && String(value).trim() !== "")),
        };
        break;
      case "uppercaseHeaders":
        next = {
          ...next,
          headers: next.headers.map((header) => header.toUpperCase()),
        };
        break;
      case "selectColumns": {
        const requested = (step.config ?? "")
          .split(",")
          .map((value) => value.trim())
          .filter(Boolean);
        if (requested.length === 0) break;
        const indexes = requested
          .map((name) => next.headers.findIndex((header) => header.toLowerCase() === name.toLowerCase()))
          .filter((index) => index >= 0);
        if (indexes.length === 0) break;
        next = {
          ...next,
          headers: indexes.map((index) => next.headers[index]),
          rows: next.rows.map((row) => indexes.map((index) => row[index] ?? null)),
        };
        break;
      }
      case "renameColumns": {
        const mappings = new Map<string, string>();
        for (const entry of (step.config ?? "").split(",")) {
          const [from, to] = entry.split(":").map((value) => value.trim());
          if (from && to) mappings.set(from.toLowerCase(), to);
        }
        if (mappings.size === 0) break;
        next = {
          ...next,
          headers: next.headers.map((header) => mappings.get(header.toLowerCase()) ?? header),
        };
        break;
      }
      case "fillEmpty": {
        const fillValue = step.config?.trim() ?? "";
        next = {
          ...next,
          rows: next.rows.map((row) => row.map((value) => (value === null || value === "" ? fillValue : value))),
        };
        break;
      }
      case "sortRows": {
        const parsed = parseSortConfig(step.config);
        if (!parsed) break;
        const columnIndex = next.headers.findIndex((header) => header.toLowerCase() === parsed.column.toLowerCase());
        if (columnIndex < 0) break;
        const rows = [...next.rows].sort((a, b) => compareValues(a[columnIndex] ?? null, b[columnIndex] ?? null));
        if (parsed.direction === "desc") rows.reverse();
        next = { ...next, rows };
        break;
      }
      case "filterRows": {
        const parsed = parseFilterConfig(step.config);
        if (!parsed) break;
        const columnIndex = next.headers.findIndex((header) => header.toLowerCase() === parsed.column.toLowerCase());
        if (columnIndex < 0) break;
        next = {
          ...next,
          rows: next.rows.filter((row) => matchesFilter(row[columnIndex] ?? null, parsed.operator, parsed.value)),
        };
        break;
      }
      case "formulaColumn": {
        const parsed = parseFormulaColumnConfig(step.config);
        if (!parsed) break;
        const headers = [...next.headers, parsed.columnName];
        const rows = next.rows.map((row) => {
          const rowMap = Object.fromEntries(next.headers.map((header, index) => [header, row[index] ?? null]));
          return [...row, evaluateFormulaExpression(parsed.expression, rowMap)];
        });
        next = { ...next, headers, rows };
        break;
      }
      case "groupBy": {
        const parsed = parseGroupByConfig(step.config);
        if (!parsed) break;
        const keyIndexes = parsed.keys
          .map((key) => next.headers.findIndex((header) => header.toLowerCase() === key.toLowerCase()))
          .filter((index) => index >= 0);
        const valueIndex = next.headers.findIndex((header) => header.toLowerCase() === parsed.valueColumn.toLowerCase());
        if (keyIndexes.length === 0 || valueIndex < 0) break;
        const groups = new Map<string, { keys: (string | number | null)[]; count: number; sum: number; min: number; max: number }>();
        for (const row of next.rows) {
          const keyValues = keyIndexes.map((index) => row[index] ?? null);
          const groupKey = JSON.stringify(keyValues);
          const entry = groups.get(groupKey) ?? { keys: keyValues, count: 0, sum: 0, min: Number.POSITIVE_INFINITY, max: Number.NEGATIVE_INFINITY };
          const numeric = Number(row[valueIndex]);
          if (Number.isFinite(numeric)) {
            entry.count++;
            entry.sum += numeric;
            entry.min = Math.min(entry.min, numeric);
            entry.max = Math.max(entry.max, numeric);
          }
          groups.set(groupKey, entry);
        }
        const rows = Array.from(groups.values()).map((group) => {
          let aggregate = 0;
          switch (parsed.aggregator) {
            case "count":
              aggregate = group.count;
              break;
            case "average":
            case "avg":
              aggregate = group.count > 0 ? group.sum / group.count : 0;
              break;
            case "max":
              aggregate = group.count > 0 ? group.max : 0;
              break;
            case "min":
              aggregate = group.count > 0 ? group.min : 0;
              break;
            default:
              aggregate = group.sum;
              break;
          }
          return [...group.keys, aggregate];
        });
        next = {
          sourceName: next.sourceName,
          headers: [...parsed.keys, `${parsed.aggregator.toUpperCase()}_${parsed.valueColumn}`],
          rows,
        };
        break;
      }
    }
  }

  // Transforms can ADD cells — `formulaColumn` appends a column per step — so the
  // budget is re-checked against the RESULT rather than inferred from the input
  // that was already checked.
  assertDatasetWithinBudget(next, limit);
  return next;
}

export function previewImportDataset(sourceType: SourceType, rawText: string, sourceName: string, steps: ImportTransformStep[]): ImportDataset {
  const baseDataset = sourceType === "json"
    ? parseJsonDataset(rawText, sourceName)
    : parseCsvDataset(rawText, sourceName);
  return applyTransforms(baseDataset, steps);
}

function toUint8Array(content: unknown): Uint8Array | null {
  if (!content) return null;
  if (content instanceof Uint8Array) return content;
  if (content instanceof ArrayBuffer) return new Uint8Array(content);
  if (Array.isArray(content)) return Uint8Array.from(content as number[]);
  return null;
}

const MAX_VBA_CHUNK_OUTPUT = 4096;
const MAX_VBA_TOTAL_OUTPUT = 4 * 1024 * 1024;
const VBA_INSPECTION_ERROR = "This workbook's macro project is malformed or too large to inspect.";

export function decompressVbaStream(input: Uint8Array): string | null {
  const start = input.indexOf(0x01);
  if (start < 0) return null;
  try {
      const out: number[] = [];
      let pos = start + 1;
      while (pos + 1 < input.length) {
        const header = input[pos] | (input[pos + 1] << 8);
        pos += 2;
        const chunkSize = (header & 0x0fff) + 3;
        const chunkEnd = Math.min(input.length, pos + chunkSize - 2);
        const compressed = (header & 0x8000) !== 0;
        const chunkStart = out.length;
        const checkOutput = (added: number): void => {
          if (out.length - chunkStart + added > MAX_VBA_CHUNK_OUTPUT || out.length + added > MAX_VBA_TOTAL_OUTPUT) {
            throw new Error(VBA_INSPECTION_ERROR);
          }
        };
        if (!compressed) {
          while (pos < chunkEnd) {
            checkOutput(1);
            out.push(input[pos++]);
          }
          continue;
        }
        while (pos < chunkEnd) {
          const flagByte = input[pos++];
          for (let bit = 0; bit < 8 && pos < chunkEnd; bit++) {
            if ((flagByte & (1 << bit)) === 0) {
              checkOutput(1);
              out.push(input[pos++]);
              continue;
            }
            if (pos + 1 >= chunkEnd) break;
            const token = input[pos] | (input[pos + 1] << 8);
            pos += 2;
            const difference = Math.max(out.length - chunkStart, 1);
            const bitCount = Math.max(4, Math.ceil(Math.log2(difference)));
            const lengthMask = 0xffff >> bitCount;
            const offset = (token >> (16 - bitCount)) + 1;
            const length = (token & lengthMask) + 3;
            const copyStart = out.length - offset;
            checkOutput(length);
            for (let i = 0; i < length; i++) {
              const sourceIndex = copyStart + i;
              // A back-reference outside the chunk is a malformed stream: fail closed (a hostile file must not
              // look like "no macros").
              if (sourceIndex < chunkStart || sourceIndex >= out.length) throw new Error(VBA_INSPECTION_ERROR);
              out.push(out[sourceIndex]);
            }
          }
        }
      }
      const text = new TextDecoder("latin1").decode(Uint8Array.from(out));
      if (text.includes("Attribute VB_Name") || text.includes("Sub ") || text.includes("Function ")) {
        return text.replace(/\u0000/g, "");
      }
  } catch (error) {
    if (error instanceof Error && error.message === VBA_INSPECTION_ERROR) throw error;
    throw new Error(VBA_INSPECTION_ERROR);
  }
  return null;
}

export function inspectVbaProjectFromWorkbook(workbook: XLSX.WorkBook): VbaProjectInspection {
  const raw = (workbook as XLSX.WorkBook & { vbaraw?: unknown }).vbaraw;
  if (!raw) {
    return { hasMacros: false, moduleCount: 0, modules: [], streamNames: [] };
  }
  const cfb = (XLSX as unknown as { CFB: { read: (data: unknown, options: { type: string }) => { FullPaths?: string[]; FileIndex?: { name: string; content?: unknown }[] } } }).CFB.read(
    raw,
    { type: raw instanceof Uint8Array || raw instanceof ArrayBuffer ? "buffer" : "binary" },
  );
  const streams = cfb.FullPaths ?? [];
  const modules: VbaModuleInspection[] = [];
  let projectText = "";
  for (const entry of cfb.FileIndex ?? []) {
    const path = entry.name || "";
    if (!path) continue;
    const bytes = toUint8Array(entry.content);
    if (path.toUpperCase() === "PROJECT" && bytes) {
      projectText = new TextDecoder("latin1").decode(bytes).replace(/\u0000/g, "");
      continue;
    }
    const upper = path.toUpperCase();
    if (!upper.includes("VBA") || upper.endsWith("DIR") || upper.includes("__SRP_") || upper.endsWith("_VBA_PROJECT")) continue;
    if (!bytes) continue;
    let code: string | null;
    try {
      code = decompressVbaStream(bytes);
    } catch {
      throw new Error(VBA_INSPECTION_ERROR);
    }
    if (!code) continue;
    modules.push({
      name: path.split("/").pop() || path,
      code,
    });
  }
  return {
    hasMacros: modules.length > 0,
    moduleCount: modules.length,
    modules,
    projectText,
    streamNames: streams,
  };
}

export function inspectVbaProjectFromBytes(bytes: Uint8Array): VbaProjectInspection {
  const sizeError = xlsxFileSizeError(bytes.byteLength);
  if (sizeError) throw new Error(sizeError);
  const workbook = XLSX.read(bytes, { type: "array", bookVBA: true });
  return inspectVbaProjectFromWorkbook(workbook);
}
