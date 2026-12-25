/**
 * Print current sheet as a formatted HTML table in a new window.
 * Supports configurable page setup (paper size, margins, orientation, headers/footers).
 * Optionally accepts an explicit PageSetup and print area bounds.
 */
import type { Sheet, CellStyle, PageSetup } from '../types';
import { DEFAULT_PAGE_SETUP, PAPER_SIZES } from '../types';
import { cellKey, maxUsedRow, maxUsedCol, colToLetter } from './cellUtils';
import { formatCellValue } from './numberFormat';
import { cellStyleCss, escapeHtml, safeCssNumber } from './htmlSafety';

const DEFAULT_COL_WIDTH = 80;
const DEFAULT_ROW_HEIGHT = 24;

export interface PrintArea {
  startRow: number;
  startCol: number;
  endRow: number;
  endCol: number;
}

export function printSheet(
  sheet: Sheet,
  styles: CellStyle[],
  sheetName: string,
  overrideSetup?: PageSetup,
  printArea?: PrintArea,
): void {
  const fullMaxR = maxUsedRow(sheet);
  const fullMaxC = maxUsedCol(sheet);
  if (fullMaxR === 0 && fullMaxC === 0 && sheet.cells.size === 0) return;

  // Determine bounds
  const startR = printArea?.startRow ?? 0;
  const startC = printArea?.startCol ?? 0;
  const maxR = printArea?.endRow ?? fullMaxR;
  const maxC = printArea?.endCol ?? fullMaxC;

  const ps: PageSetup = overrideSetup ?? { ...DEFAULT_PAGE_SETUP, ...(sheet.pageSetup || {}) };
  const paper = PAPER_SIZES[ps.paperSize] || PAPER_SIZES.letter;
  const pageW = ps.orientation === 'landscape' ? paper.height : paper.width;
  const pageH = ps.orientation === 'landscape' ? paper.width : paper.height;

  const mT = safeCssNumber(ps.marginTop, DEFAULT_PAGE_SETUP.marginTop);
  const mR = safeCssNumber(ps.marginRight, DEFAULT_PAGE_SETUP.marginRight);
  const mB = safeCssNumber(ps.marginBottom, DEFAULT_PAGE_SETUP.marginBottom);
  const mL = safeCssNumber(ps.marginLeft, DEFAULT_PAGE_SETUP.marginLeft);
  const showHeaders = ps.printRowColHeaders;
  const showGridlines = ps.printGridlines;
  const scale = Math.max(10, Math.min(400, ps.scaling)) / 100;

  const rows: string[] = [];

  // Header row with column letters
  if (showHeaders) {
    let headerRow = '<tr><th class="rh"></th>';
    for (let c = startC; c <= maxC; c++) {
      const w = sheet.columns.get(c)?.width ?? DEFAULT_COL_WIDTH;
      headerRow += `<th style="width:${w}px;min-width:${w}px">${colToLetter(c)}</th>`;
    }
    headerRow += '</tr>';
    rows.push(headerRow);
  }

  // Data rows
  for (let r = startR; r <= maxR; r++) {
    if (sheet.hiddenRows?.has(r)) continue;
    const h = sheet.rows.get(r)?.height ?? DEFAULT_ROW_HEIGHT;
    let tr = showHeaders
      ? `<tr><td class="rh" style="height:${h}px">${r + 1}</td>`
      : `<tr>`;
    for (let c = startC; c <= maxC; c++) {
      const cell = sheet.cells.get(cellKey(r, c));
      if (!cell) { tr += '<td></td>'; continue; }

      const val = cell.formula ? cell.computedValue : cell.value;
      const style = cell.styleIndex != null ? styles[cell.styleIndex] : undefined;

      let css = '';
      if (style) {
        if (style.bold) css += 'font-weight:bold;';
        if (style.italic) css += 'font-style:italic;';
        if (style.underline) css += 'text-decoration:underline;';
        if (style.wrap) css += 'white-space:pre-wrap;';
        const safeCss = cellStyleCss(style);
        if (safeCss) css += `${safeCss};`;
      }

      let display = '';
      if (val != null) {
        display = formatCellValue(val, style?.numberFormat);
      }

      // Escape HTML
      display = escapeHtml(display);

      tr += `<td style="${css}">${display}</td>`;
    }
    tr += '</tr>';
    rows.push(tr);
  }

  // Build header/footer text with token replacement
  const headerHtml = ps.headerText
    ? `<div class="page-header">${escHtml(ps.headerText)}</div>`
    : '';
  const footerHtml = ps.footerText
    ? `<div class="page-footer">${escHtml(ps.footerText).replace(/\{page\}/g, '<span class="page-num"></span>').replace(/\{pages\}/g, '<span class="page-total"></span>')}</div>`
    : '';

  const borderStyle = showGridlines ? '1px solid #ccc' : '1px solid transparent';
  const fitWidth = ps.fitToWidth ? 'table { width: 100% !important; }' : '';

  const html = `<!DOCTYPE html>
<html>
<head>
<title>${escapeHtml(sheetName)} — FluxSheets</title>
<style>
  @page {
    size: ${pageW}in ${pageH}in;
    margin: ${mT}in ${mR}in ${mB}in ${mL}in;
  }
  body {
    font-family: -apple-system, 'Segoe UI', Roboto, sans-serif;
    font-size: 11px;
    margin: 0;
    padding: 16px;
    transform-origin: top left;
    transform: scale(${scale});
  }
  h1 { font-size: 14px; margin: 0 0 8px; color: #333; }
  table { border-collapse: collapse; width: auto; }
  ${fitWidth}
  th, td { border: ${borderStyle}; padding: 2px 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  th { background: #f0f0f0; font-weight: 600; text-align: center; font-size: 10px; color: #666; }
  .rh { background: #f0f0f0; font-weight: 600; text-align: center; font-size: 10px; color: #666; width: 40px; min-width: 40px; }
  .page-header { font-size: 9px; color: #666; text-align: center; margin-bottom: 8px; }
  .page-footer { font-size: 9px; color: #666; text-align: center; margin-top: 8px; position: fixed; bottom: ${mB}in; left: ${mL}in; right: ${mR}in; }
  @media print {
    body { padding: 0; }
    h1 { font-size: 12pt; }
    table { font-size: 9pt; }
  }
</style>
</head>
<body>
${headerHtml}
<h1>${escapeHtml(sheetName)}</h1>
<table>${rows.join('\n')}</table>
${footerHtml}
<script>window.onafterprint = () => window.close(); window.print();</script>
</body>
</html>`;

  const win = window.open('', '_blank');
  if (win) {
    win.document.write(html);
    win.document.close();
  }
}

function escHtml(s: string): string { return escapeHtml(s); }
