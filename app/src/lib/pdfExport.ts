/**
 * PDF Export — generates a printable HTML table from spreadsheet data,
 * opens it in a new window, and triggers the browser print dialog (Save as PDF).
 *
 * Uses the same HTML-table + @media print approach as printSheet.ts but with
 * additional PDF-specific options: print area selection, page number tokens,
 * fit-to-page scaling, and configurable headers/footers.
 *
 * Zero external dependencies — relies entirely on window.print() and @page CSS.
 */
import type { Cell, CellStyle, PageSetup, PaperSize, PageOrientation } from '../types';
import { DEFAULT_PAGE_SETUP, PAPER_SIZES, DEFAULT_COL_WIDTH, DEFAULT_ROW_HEIGHT } from '../types';
import { cellKey, colToLetter, parseKey } from './cellUtils';
import { formatCellValue } from './numberFormat';
import { cellStyleCss, escapeHtml, safeCssNumber } from './htmlSafety';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export interface PDFExportOptions {
  /** Paper size — defaults to 'letter' */
  pageSize?: PaperSize;
  /** Page orientation — defaults to 'portrait' */
  orientation?: PageOrientation;
  /** Margins in inches */
  margins?: { top: number; bottom: number; left: number; right: number };
  /** Header text printed at the top of every page */
  headerText?: string;
  /** Footer text — supports {page} and {pages} tokens */
  footerText?: string;
  /** Show page numbers in the footer (appended if footerText is empty) */
  pageNumbers?: boolean;
  /** Scale factor as a percentage (100 = no scaling). Ignored when fitToPage is true. */
  scaling?: number;
  /** Fit content to page width */
  fitToPage?: boolean;
  /** Restrict output to a rectangular print area (0-based row/col bounds) */
  printArea?: { startRow: number; startCol: number; endRow: number; endCol: number };
  /** Show cell gridlines — defaults to true */
  gridlines?: boolean;
  /** Show row numbers and column letters — defaults to true */
  rowColHeaders?: boolean;
  /** Column widths map (col index -> px). Falls back to DEFAULT_COL_WIDTH. */
  columnWidths?: Map<number, number>;
  /** Row heights map (row index -> px). Falls back to DEFAULT_ROW_HEIGHT. */
  rowHeights?: Map<number, number>;
  /** Shared styles array (index matches Cell.styleIndex) */
  styles?: CellStyle[];
  /** Sheet name shown as the document title */
  sheetName?: string;
  /** Set of hidden row indices to skip */
  hiddenRows?: Set<number>;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Determine the bounding box of all populated cells.
 * Returns { minRow, minCol, maxRow, maxCol } or null if the map is empty.
 */
function cellBounds(cells: Map<string, Cell>): { minRow: number; minCol: number; maxRow: number; maxCol: number } | null {
  let minRow = Infinity;
  let minCol = Infinity;
  let maxRow = -1;
  let maxCol = -1;

  for (const key of cells.keys()) {
    const ref = parseKey(key);
    if (ref.row < minRow) minRow = ref.row;
    if (ref.row > maxRow) maxRow = ref.row;
    if (ref.col < minCol) minCol = ref.col;
    if (ref.col > maxCol) maxCol = ref.col;
  }

  if (maxRow === -1) return null;
  return { minRow, minCol, maxRow, maxCol };
}

function buildCellCss(style: CellStyle): string {
  const declarations = cellStyleCss(style);
  const extras: string[] = [];
  if (style.bold === true) extras.push('font-weight:bold');
  if (style.italic === true) extras.push('font-style:italic');
  if (style.underline === true) extras.push('text-decoration:underline');
  if (typeof style.fontSize === 'number' && Number.isFinite(style.fontSize) && style.fontSize >= 1 && style.fontSize <= 400) {
    extras.push(`font-size:${style.fontSize}px`);
  }
  if (style.wrap === true) extras.push('white-space:pre-wrap');
  return [declarations, ...extras].filter(Boolean).join('; ');
}

// ---------------------------------------------------------------------------
// Main export function
// ---------------------------------------------------------------------------

/**
 * Export spreadsheet cells to PDF by generating a styled HTML document in a new
 * browser window and invoking the native print dialog (which offers "Save as PDF").
 *
 * @param cells  The cell data map (keys in "row,col" format)
 * @param options  PDF/print configuration
 */
export async function exportToPDF(
  cells: Map<string, Cell>,
  options: PDFExportOptions = {},
): Promise<void> {
  // Resolve defaults
  const pageSize: PaperSize = options.pageSize ?? 'letter';
  const orientation: PageOrientation = options.orientation ?? 'portrait';
  const rawMargins = options.margins ?? {
    top: DEFAULT_PAGE_SETUP.marginTop,
    bottom: DEFAULT_PAGE_SETUP.marginBottom,
    left: DEFAULT_PAGE_SETUP.marginLeft,
    right: DEFAULT_PAGE_SETUP.marginRight,
  };
  const margins = {
    top: safeCssNumber(rawMargins.top, DEFAULT_PAGE_SETUP.marginTop),
    bottom: safeCssNumber(rawMargins.bottom, DEFAULT_PAGE_SETUP.marginBottom),
    left: safeCssNumber(rawMargins.left, DEFAULT_PAGE_SETUP.marginLeft),
    right: safeCssNumber(rawMargins.right, DEFAULT_PAGE_SETUP.marginRight),
  };
  const headerText = options.headerText ?? '';
  const rawFooterText = options.footerText ?? '';
  const pageNumbers = options.pageNumbers ?? false;
  const scaling = Math.max(10, Math.min(400, options.scaling ?? 100));
  const fitToPage = options.fitToPage ?? false;
  const gridlines = options.gridlines ?? true;
  const rowColHeaders = options.rowColHeaders ?? true;
  const styles = options.styles ?? [];
  const sheetName = options.sheetName ?? 'Sheet';
  const columnWidths = options.columnWidths ?? new Map<number, number>();
  const rowHeights = options.rowHeights ?? new Map<number, number>();
  const hiddenRows = options.hiddenRows ?? new Set<number>();

  // Determine data bounds
  const bounds = cellBounds(cells);
  if (!bounds) return; // nothing to export

  const startRow = options.printArea?.startRow ?? bounds.minRow;
  const startCol = options.printArea?.startCol ?? bounds.minCol;
  const endRow = options.printArea?.endRow ?? bounds.maxRow;
  const endCol = options.printArea?.endCol ?? bounds.maxCol;

  // Paper dimensions
  const paper = PAPER_SIZES[pageSize] ?? PAPER_SIZES.letter;
  const pageW = orientation === 'landscape' ? paper.height : paper.width;
  const pageH = orientation === 'landscape' ? paper.width : paper.height;

  // Footer: append page number if requested and no explicit token present
  let footerText = rawFooterText;
  if (pageNumbers && !footerText.includes('{page}')) {
    footerText = footerText ? `${footerText}  —  Page {page}` : 'Page {page} of {pages}';
  }

  // Build table rows
  const tableRows: string[] = [];

  // Column-header row
  if (rowColHeaders) {
    let headerRow = '<tr><th class="rh"></th>';
    for (let c = startCol; c <= endCol; c++) {
      const w = columnWidths.get(c) ?? DEFAULT_COL_WIDTH;
      headerRow += `<th style="width:${w}px;min-width:${w}px">${colToLetter(c)}</th>`;
    }
    headerRow += '</tr>';
    tableRows.push(headerRow);
  }

  // Data rows
  for (let r = startRow; r <= endRow; r++) {
    if (hiddenRows.has(r)) continue;
    const h = rowHeights.get(r) ?? DEFAULT_ROW_HEIGHT;

    let tr = rowColHeaders
      ? `<tr><td class="rh" style="height:${h}px">${r + 1}</td>`
      : '<tr>';

    for (let c = startCol; c <= endCol; c++) {
      const cell = cells.get(cellKey(r, c));
      if (!cell) {
        tr += '<td></td>';
        continue;
      }

      const val = cell.formula ? cell.computedValue : cell.value;
      const style = cell.styleIndex != null ? styles[cell.styleIndex] : undefined;

      const css = style ? buildCellCss(style) : '';

      let display = '';
      if (val != null) {
        display = formatCellValue(val, style?.numberFormat);
      }
      display = escapeHtml(display);

      tr += `<td style="${css}">${display}</td>`;
    }

    tr += '</tr>';
    tableRows.push(tr);
  }

  // Resolve scale
  const scaleValue = fitToPage ? 1 : scaling / 100;
  const fitWidthCss = fitToPage ? 'table { width: 100% !important; }' : '';
  const borderStyle = gridlines ? '1px solid #ccc' : '1px solid transparent';

  // Header / footer HTML
  const headerHtml = headerText
    ? `<div class="page-header">${escapeHtml(headerText)}</div>`
    : '';
  const footerHtml = footerText
    ? `<div class="page-footer">${escapeHtml(footerText)
        .replace(/\{page\}/g, '<span class="page-num"></span>')
        .replace(/\{pages\}/g, '<span class="page-total"></span>')}</div>`
    : '';

  // Assemble HTML document
  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>${escapeHtml(sheetName)} — FluxSheets PDF</title>
<style>
  @page {
    size: ${pageW}in ${pageH}in;
    margin: ${margins.top}in ${margins.right}in ${margins.bottom}in ${margins.left}in;
  }
  * { box-sizing: border-box; }
  body {
    font-family: -apple-system, 'Segoe UI', Roboto, sans-serif;
    font-size: 11px;
    margin: 0;
    padding: 16px;
    transform-origin: top left;
    transform: scale(${scaleValue});
    color: #222;
  }
  h1 {
    font-size: 14px;
    margin: 0 0 8px;
    color: #333;
  }
  table {
    border-collapse: collapse;
    width: auto;
    page-break-inside: auto;
  }
  ${fitWidthCss}
  tr {
    page-break-inside: avoid;
    page-break-after: auto;
  }
  th, td {
    border: ${borderStyle};
    padding: 2px 4px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  th {
    background: #f0f0f0;
    font-weight: 600;
    text-align: center;
    font-size: 10px;
    color: #666;
  }
  .rh {
    background: #f0f0f0;
    font-weight: 600;
    text-align: center;
    font-size: 10px;
    color: #666;
    width: 40px;
    min-width: 40px;
  }
  .page-header {
    font-size: 9px;
    color: #666;
    text-align: center;
    margin-bottom: 8px;
  }
  .page-footer {
    font-size: 9px;
    color: #666;
    text-align: center;
    margin-top: 8px;
    position: fixed;
    bottom: ${margins.bottom}in;
    left: ${margins.left}in;
    right: ${margins.right}in;
  }

  @media print {
    body {
      padding: 0;
    }
    h1 {
      font-size: 12pt;
    }
    table {
      font-size: 9pt;
    }
  }
</style>
</head>
<body>
${headerHtml}
<h1>${escapeHtml(sheetName)}</h1>
<table>
${tableRows.join('\n')}
</table>
${footerHtml}
<script>
  // Auto-trigger print dialog; close window after printing
  window.onafterprint = function() { window.close(); };
  window.print();
</script>
</body>
</html>`;

  const win = window.open('', '_blank');
  if (win) {
    win.document.write(html);
    win.document.close();
  }
}

// ---------------------------------------------------------------------------
// Convenience: build PDFExportOptions from a Sheet's PageSetup
// ---------------------------------------------------------------------------

/**
 * Build a PDFExportOptions object from an existing Sheet and its PageSetup,
 * with optional overrides. Useful for one-liner exports from UI code.
 */
export function optionsFromPageSetup(
  setup: PageSetup | undefined,
  overrides?: Partial<PDFExportOptions>,
): PDFExportOptions {
  const ps = setup ?? DEFAULT_PAGE_SETUP;
  return {
    pageSize: ps.paperSize,
    orientation: ps.orientation,
    margins: {
      top: ps.marginTop,
      bottom: ps.marginBottom,
      left: ps.marginLeft,
      right: ps.marginRight,
    },
    headerText: ps.headerText,
    footerText: ps.footerText,
    scaling: ps.scaling,
    fitToPage: ps.fitToWidth,
    gridlines: ps.printGridlines,
    rowColHeaders: ps.printRowColHeaders,
    ...overrides,
  };
}
