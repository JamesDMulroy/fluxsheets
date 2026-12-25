import type { Cell, CellStyle, CellValue } from "../types";
import { cellKey } from "./cellUtils";
import { dateInputFormat, formatCellValue, parseInput } from "./numberFormat";

/**
 * The most cells any import may materialize. Same budget the XLSX import path
 * publishes as MAX_XLSX_IMPORT_CELLS (`lib/dataImport.ts` re-exports THIS
 * constant so the two can never drift).
 *
 * The 8 MiB transport cap (MAX_PUBLIC_FETCH_BYTES) bounds BYTES, not cells, and
 * the two are not proportional: 8 MiB of nothing but delimiters is ~8.4 million
 * one-character fields, so a body well inside the wire cap could still be turned
 * into a multi-million-cell sheet. That was the whole gap — the byte cap was
 * being treated as if it also bounded materialization.
 */
export const MAX_IMPORT_CELLS = 5_000_000;

/**
 * Where a budget rejection happened.
 *
 * `preflight` — refused by a counting pass, before any per-cell array, string or
 * Map entry was allocated for the input. `materialize` — refused by the
 * belt-and-braces guard inside the materializing parser itself.
 *
 * This is observable on purpose: it is what lets a test prove the parser really
 * consults the preflight, rather than inferring it from how quickly the call
 * returned.
 */
export type ImportBudgetStage = "preflight" | "materialize";

/** Thrown when an import would materialize more than the import cell budget. */
export class ImportCellBudgetError extends Error {
  constructor(readonly limit: number, readonly stage: ImportBudgetStage = "materialize") {
    super(`This file has too many cells to import (over ${limit.toLocaleString("en-US")}).`);
    this.name = "ImportCellBudgetError";
  }
}

/** What a CSV body would materialize, measured without materializing it. */
export interface CsvStructure {
  /**
   * Fields the parser would produce. EXACT when `overBudget` is false; when it
   * is true the scan stopped early and this is `limit + 1` — the count at which
   * the answer became final.
   */
  readonly fields: number;
  /** Rows the parser would produce (same trailing-empty-row rule). Exact only when `overBudget` is false. */
  readonly rows: number;
  /** Width of the widest row. Exact only when `overBudget` is false. */
  readonly cols: number;
  /** True when the body would produce more than `limit` fields. */
  readonly overBudget: boolean;
  /** The budget this pass measured against. */
  readonly limit: number;
}

/**
 * STRUCTURAL PREFLIGHT — count what a CSV body would materialize, in O(1) space.
 *
 * The byte cap does not bound cells (8 MiB of delimiters is ~8.4 MILLION
 * one-character fields), and counting the fields only once they exist is too
 * late: the arrays and strings are already allocated by then. This pass walks
 * the text with EXACTLY the quote / newline / delimiter semantics of `csvSplit`
 * below — including its trailing-empty-row rule — but accumulates nothing except
 * a handful of integers. No array is created, no field substring is built, and
 * the scan abandons the input the moment the count passes `limit`, because
 * nothing after that point can change the answer.
 *
 * Exported so the rejection can be tested directly, and so any future import
 * path can size a CSV body before committing to it.
 */
export function countCsvStructure(
  text: string,
  delimiter?: string,
  limit: number = MAX_IMPORT_CELLS,
): CsvStructure {
  const delim = delimiter || ",";
  const n = text.length;
  // Tolerate a BOM here as well as in parseCSV, so a direct caller measures the
  // same body the parser would see.
  let i = text.charCodeAt(0) === 0xFEFF ? 1 : 0;

  let fields = 0;
  let rows = 0;
  let overBudget = false;
  // Widest row EXCLUDING the row most recently finished, which is held back in
  // lastRowFields so the trailing-empty-row rule can still drop it.
  let colsBeforeLastRow = 0;
  let lastRowFields = 0;
  let lastRowFirstFieldEmpty = false;

  while (i <= n) {
    let rowFields = 0;
    let firstFieldEmpty = false;

    while (i < n) {
      let fieldEmpty: boolean;
      if (text[i] === '"') {
        i++;
        let length = 0;
        while (i < n) {
          if (text[i] === '"') {
            if (i + 1 < n && text[i + 1] === '"') {
              length++;      // an escaped quote is one character of content
              i += 2;
            } else {
              i++;           // closing quote
              break;
            }
          } else {
            length++;
            i++;
          }
        }
        fieldEmpty = length === 0;
      } else {
        const start = i;
        while (i < n && text[i] !== delim && text[i] !== "\n" && text[i] !== "\r") i++;
        fieldEmpty = i === start;
      }

      rowFields++;
      if (rowFields === 1) firstFieldEmpty = fieldEmpty;
      fields++;
      if (fields > limit) { overBudget = true; break; }

      if (i < n && text[i] === delim) { i++; continue; }
      break;
    }

    if (overBudget) break;

    // Fold the PREVIOUS row's width in now that it can no longer be the last.
    if (rows > 0 && lastRowFields > colsBeforeLastRow) colsBeforeLastRow = lastRowFields;
    lastRowFields = rowFields;
    lastRowFirstFieldEmpty = firstFieldEmpty;
    rows++;

    if (i < n && text[i] === "\r") i++;
    if (i < n && text[i] === "\n") i++;
    if (i >= n) break;
  }

  if (overBudget) {
    return { fields, rows, cols: colsBeforeLastRow, overBudget: true, limit };
  }

  // Same trailing-empty-row removal csvSplit performs.
  const dropsTrailingRow = rows > 0 && lastRowFields === 1 && lastRowFirstFieldEmpty;
  return {
    fields: dropsTrailingRow ? fields - 1 : fields,
    rows: dropsTrailingRow ? rows - 1 : rows,
    cols: dropsTrailingRow ? colsBeforeLastRow : Math.max(colsBeforeLastRow, lastRowFields),
    overBudget: false,
    limit,
  };
}

/**
 * Parse CSV text into cells map.
 *
 * Runs {@link countCsvStructure} FIRST and throws `ImportCellBudgetError`
 * (`stage: "preflight"`) when the body is over budget, so a delimiter flood is
 * refused before a single row array, field string or Map entry exists for it.
 * `csvSplit` keeps its own in-loop guard as a second line of defence — if the
 * two ever disagree the parse still aborts at the budget rather than past it.
 */
export function parseCSV(
  text: string,
  delimiter?: string,
  maxCells: number = MAX_IMPORT_CELLS,
): { cells: Map<string, Cell>; rows: number; cols: number; formats: Map<string, string> } {
  const cells = new Map<string, Cell>();
  const formats = new Map<string, string>();
  let maxCol = 0;

  // Strip UTF-8 BOM if present
  if (text.charCodeAt(0) === 0xFEFF) {
    text = text.slice(1);
  }

  const structure = countCsvStructure(text, delimiter, maxCells);
  if (structure.overBudget) throw new ImportCellBudgetError(maxCells, "preflight");

  const rows = csvSplit(text, delimiter, maxCells);

  for (let r = 0; r < rows.length; r++) {
    const cols = rows[r];
    if (cols.length > maxCol) maxCol = cols.length;
    for (let c = 0; c < cols.length; c++) {
      const raw = cols[c];
      if (raw === "") continue;
      const value = parseInput(raw);
      const key = cellKey(r, c);
      cells.set(key, { value });
      const format = dateInputFormat(raw);
      if (format !== null) formats.set(key, format);
    }
  }

  return { cells, rows: rows.length, cols: maxCol, formats };
}

/** Split CSV respecting quoted fields, abandoning the parse at `maxCells` fields. */
function csvSplit(text: string, delimiter = ",", maxCells: number = MAX_IMPORT_CELLS): string[][] {
  const delim = delimiter || ",";
  const rows: string[][] = [];
  let i = 0;
  let fields = 0;
  const s = text;
  // Second line of defence. parseCSV has already refused an over-budget body via
  // countCsvStructure, so reaching this is only possible if the two passes ever
  // drift; counting at every push (not at the end) keeps the failure mode
  // "stops allocating at the budget" rather than "allocates everything, then
  // complains".
  const count = () => { if (++fields > maxCells) throw new ImportCellBudgetError(maxCells, "materialize"); };

  while (i <= s.length) {
    const row: string[] = [];
    while (i < s.length) {
      if (s[i] === '"') {
        // Quoted field
        i++;
        const parts: string[] = [];
        let segmentStart = i;
        let closed = false;
        while (i < s.length) {
          if (s[i] === '"') {
            if (i + 1 < s.length && s[i + 1] === '"') {
              parts.push(s.slice(segmentStart, i), '"');
              i += 2;
              segmentStart = i;
            } else {
              parts.push(s.slice(segmentStart, i));
              i++; // closing quote
              closed = true;
              break;
            }
          } else {
            i++;
          }
        }
        if (!closed) {
          parts.push(s.slice(segmentStart, i));
        }
        row.push(parts.join(""));
        count();
      } else {
        // Unquoted field
        const start = i;
        while (i < s.length && s[i] !== delim && s[i] !== "\n" && s[i] !== "\r") {
          i++;
        }
        row.push(s.slice(start, i));
        count();
      }

      if (i < s.length && s[i] === delim) {
        i++;
        continue;
      }
      break;
    }

    rows.push(row);

    // Skip line ending
    if (i < s.length && s[i] === "\r") i++;
    if (i < s.length && s[i] === "\n") i++;
    if (i >= s.length) break;
  }

  // Remove trailing empty row
  if (rows.length > 0 && rows[rows.length - 1].length === 1 && rows[rows.length - 1][0] === "") {
    rows.pop();
  }

  return rows;
}

/** Convert cells to CSV text */
export function toCSV(cells: Map<string, Cell>, maxRow: number, maxCol: number, styles: CellStyle[] = []): string {
  const lines: string[] = [];
  for (let r = 0; r <= maxRow; r++) {
    const cols: string[] = [];
    for (let c = 0; c <= maxCol; c++) {
      const cell = cells.get(cellKey(r, c));
      let val = "";
      if (cell) {
        const v = cell.formula !== undefined && (cell.value === null || cell.value === undefined)
          ? (cell.computedValue ?? null)
          : cell.value;
        const fmt = cell.styleIndex !== undefined ? styles[cell.styleIndex]?.numberFormat : undefined;
        val = fmt && typeof v === "number" && isDateTimeFormat(fmt) ? formatCellValue(v, fmt) : displayValue(v);
        // Text that a spreadsheet would read as a formula is written as plain text.
        if (typeof v === "string" && /^[=+\-@\t\r]/.test(val)) val = "'" + val;
      }
      // Quote if contains comma, newline, or quote
      if (val.includes(",") || val.includes("\n") || val.includes('"')) {
        cols.push('"' + val.replace(/"/g, '""') + '"');
      } else {
        cols.push(val);
      }
    }
    lines.push(cols.join(","));
  }
  return lines.join("\n");
}

/** True when a number format has a date or time token (y, m, d, h, s) outside quotes and brackets. */
export function isDateTimeFormat(format: string): boolean {
  const bare = format
    .replace(/"[^"]*"/g, "")
    .replace(/\[[^\]]*\]/g, "")
    .replace(/\\./g, "");
  return /[ymdhs]/i.test(bare);
}

function displayValue(v: CellValue): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  return String(v);
}
