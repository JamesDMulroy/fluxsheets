import type { Cell, CellStyle, Selection, Sheet } from "../types";
import { cellKey, normalizeRange } from "./cellUtils";
import { formatCellValue } from "./numberFormat";

export interface ClipboardData {
  cells: Map<string, Cell>; // keyed by "relRow,relCol" (0-based offset from top-left)
  rows: number;
  cols: number;
  isCut: boolean;
  sourceSheetId: string;
  sourceRange: Selection;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Strip characters that could break out of a CSS value / the style="" attribute.
// CellStyle color/font values come from JSON (.fxs) so a hand-crafted file could try to
// inject e.g. `red" onmouseover="…`. Removing quotes/semicolons/angle-brackets/parens/
// backslashes keeps the generated clipboard HTML safe for any paste target.
function cssVal(s: string): string {
  return s.replace(/["'`;<>()\\]/g, "").slice(0, 64);
}

/** Map a cell style to an inline CSS string so pasted tables keep basic formatting
 * (bold/italic/underline/color/align) — the "paste keeps formatting" behavior across apps. */
function cellInlineStyle(style: CellStyle | undefined, fallbackAlign?: "left" | "center" | "right"): string {
  const parts: string[] = [];
  if (style?.bold) parts.push("font-weight:700");
  if (style?.italic) parts.push("font-style:italic");
  const deco: string[] = [];
  if (style?.underline) deco.push("underline");
  if (style?.strikethrough) deco.push("line-through");
  if (deco.length) parts.push(`text-decoration:${deco.join(" ")}`);
  if (style?.textColor) parts.push(`color:${cssVal(style.textColor)}`);
  if (style?.bgColor) parts.push(`background-color:${cssVal(style.bgColor)}`);
  const align = style?.align ?? fallbackAlign;
  // Whitelist align + validate fontSize numeric — both load verbatim from .fxs JSON, so a
  // crafted file must not inject extra CSS declarations into the style attribute.
  if (align && /^(left|center|right|justify)$/.test(align)) parts.push(`text-align:${align}`);
  if (style?.fontFamily) parts.push(`font-family:${cssVal(style.fontFamily)}`);
  if (typeof style?.fontSize === "number" && Number.isFinite(style.fontSize)) parts.push(`font-size:${style.fontSize}px`);
  return parts.length ? ` style="${parts.join(";")}"` : "";
}

/** Write both text/html (a real <table>) and text/plain (TSV) to the system clipboard,
 * so pasting into a rich editor (FluxSlate / Word / Google Docs) yields a formatted table,
 * while plain-text targets still get TSV. Falls back to TSV-only where ClipboardItem is
 * unavailable (older webviews / test env). This is the FluxSheets↔FluxSlate interop path. */
function writeSystemClipboard(html: string, tsv: string): void {
  try {
    const CI = (globalThis as unknown as { ClipboardItem?: typeof ClipboardItem }).ClipboardItem;
    if (CI && navigator.clipboard && typeof navigator.clipboard.write === "function") {
      const item = new CI({
        "text/html": new Blob([html], { type: "text/html" }),
        "text/plain": new Blob([tsv], { type: "text/plain" }),
      });
      navigator.clipboard.write([item]).catch(() => {
        navigator.clipboard.writeText(tsv).catch(() => {});
      });
      return;
    }
  } catch {
    /* fall through to plain text */
  }
  navigator.clipboard?.writeText(tsv)?.catch(() => {});
}

/** Copy selected cells to internal clipboard + system clipboard (HTML table + TSV) */
export function copyToClipboard(
  sheet: Sheet,
  range: Selection,
  styles: CellStyle[],
  isCut: boolean
): ClipboardData {
  const n = normalizeRange(range);
  const rows = n.end.row - n.start.row + 1;
  const cols = n.end.col - n.start.col + 1;
  const cells = new Map<string, Cell>();

  // Build TSV (plain-text targets) and an HTML <table> (rich targets) in one pass.
  const tsvRows: string[] = [];
  const htmlRows: string[] = [];

  for (let r = 0; r < rows; r++) {
    const tsvCols: string[] = [];
    const htmlCols: string[] = [];
    for (let c = 0; c < cols; c++) {
      const key = cellKey(n.start.row + r, n.start.col + c);
      const cell = sheet.cells.get(key);
      if (cell) {
        cells.set(cellKey(r, c), { ...cell });
        const displayVal = cell.formula
          ? (cell.computedValue ?? "")
          : cell.value;
        const style = cell.styleIndex != null ? styles[cell.styleIndex] : undefined;
        const text = formatCellValue(displayVal, style?.numberFormat);
        // Right-align numeric cells (unless an explicit align is set) so the pasted table
        // reads spreadsheet-aware — numbers/currency/percent line up on the decimal.
        const isNumeric = typeof displayVal === "number"
          || (text !== "" && /^[-+]?[$€£]?\s?\d[\d,]*(\.\d+)?\s?%?$/.test(text.trim()));
        tsvCols.push(text);
        htmlCols.push(`<td${cellInlineStyle(style, isNumeric ? "right" : undefined)}>${escapeHtml(text)}</td>`);
      } else {
        tsvCols.push("");
        htmlCols.push("<td></td>");
      }
    }
    tsvRows.push(tsvCols.join("\t"));
    htmlRows.push(`<tr>${htmlCols.join("")}</tr>`);
  }

  const tsv = tsvRows.join("\n");
  const html = `<table><tbody>${htmlRows.join("")}</tbody></table>`;
  writeSystemClipboard(html, tsv);

  return { cells, rows, cols, isCut, sourceSheetId: sheet.id, sourceRange: range };
}

/** Parse TSV from system clipboard into cell data */
export function parseTSV(text: string): { values: (string | null)[][]; rows: number; cols: number } {
  const values: (string | null)[][] = [];
  let row: (string | null)[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        field += ch;
      }
    } else if (ch === '"' && field === "") {
      quoted = true;
    } else if (ch === "\t") {
      row.push(field === "" ? null : field);
      field = "";
    } else if (ch === "\r" || ch === "\n") {
      row.push(field === "" ? null : field);
      field = "";
      values.push(row);
      row = [];
      if (ch === "\r" && text[i + 1] === "\n") i++;
    } else {
      field += ch;
    }
  }
  if (row.length || field !== "" || text.length === 0) {
    row.push(field === "" ? null : field);
    values.push(row);
  }
  // Retain the existing convention that one final line break is not an extra row.
  if (text.endsWith("\n") || text.endsWith("\r")) values.pop();
  const rows = values.length;
  const cols = Math.max(0, ...values.map(r => r.length));
  return { values, rows, cols };
}
