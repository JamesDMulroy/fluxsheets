/**
 * Print layout engine for FluxSheets.
 *
 * Handles pagination, repeating rows/columns, manual page breaks,
 * scale-to-fit, header/footer with left/center/right sections,
 * print preview HTML generation, and PDF export via browser print API.
 */
import type {
  Sheet, CellStyle, PageSetup, HeaderFooterConfig,
  ManualPageBreaks,
} from '../types';
import { DEFAULT_PAGE_SETUP, DEFAULT_PAGE_BREAKS, PAPER_SIZES } from '../types';
import { cellKey, maxUsedRow, maxUsedCol, colToLetter, getColWidth, getRowHeight } from './cellUtils';
import { formatCellValue } from './numberFormat';
import { cellStyleCss, escapeHtml, safeCssNumber } from './htmlSafety';

// ── Constants ──────────────────────────────────────────────────

const DPI = 96; // CSS reference pixels per inch

// ── Types ──────────────────────────────────────────────────────

export interface PageCell {
  row: number;
  col: number;
  value: string;
  css: string;
  widthPx: number;
  heightPx: number;
}

export interface PrintPage {
  pageNumber: number;
  startRow: number;
  endRow: number;
  startCol: number;
  endCol: number;
  cells: PageCell[];
  repeatRowCells: PageCell[];  // cells from repeating header rows
  repeatColIndices: number[];  // column indices that repeat on every page
}

export interface PaginationResult {
  pages: PrintPage[];
  totalPages: number;
  pagesWide: number;
  pagesTall: number;
  effectiveScale: number;
  printableWidthIn: number;
  printableHeightIn: number;
}

// ── PrintEngine ────────────────────────────────────────────────

export class PrintEngine {
  private sheet: Sheet;
  private styles: CellStyle[];
  private setup: PageSetup;
  private breaks: ManualPageBreaks;
  private sheetName: string;

  constructor(
    sheet: Sheet,
    styles: CellStyle[],
    sheetName: string,
    setup?: Partial<PageSetup>,
    breaks?: ManualPageBreaks,
  ) {
    this.sheet = sheet;
    this.styles = styles;
    this.sheetName = sheetName;
    this.setup = { ...DEFAULT_PAGE_SETUP, ...(sheet.pageSetup || {}), ...(setup || {}) };
    this.breaks = breaks ?? sheet.pageBreaks ?? { ...DEFAULT_PAGE_BREAKS };
  }

  /** Resolved paper dimensions in inches */
  private get paperDims() {
    const paper = PAPER_SIZES[this.setup.paperSize] ?? PAPER_SIZES.letter;
    const w = this.setup.orientation === 'landscape' ? paper.height : paper.width;
    const h = this.setup.orientation === 'landscape' ? paper.width : paper.height;
    return { width: w, height: h };
  }

  /** Printable area in inches (minus margins, header/footer space) */
  private get printableArea() {
    const { width, height } = this.paperDims;
    const headerH = this.hasHeader() ? 0.4 : 0;
    const footerH = this.hasFooter() ? 0.4 : 0;
    return {
      width: width - this.setup.marginLeft - this.setup.marginRight,
      height: height - this.setup.marginTop - this.setup.marginBottom - headerH - footerH,
    };
  }

  /** Printable area in pixels at scale=1 */
  private get printablePx() {
    const a = this.printableArea;
    return { width: a.width * DPI, height: a.height * DPI };
  }

  private hasHeader(): boolean {
    const h = this.setup.header;
    return !!(h.left || h.center || h.right || this.setup.headerText);
  }

  private hasFooter(): boolean {
    const f = this.setup.footer;
    return !!(f.left || f.center || f.right || this.setup.footerText);
  }

  /** Determine effective print bounds */
  private getBounds(): { startRow: number; startCol: number; endRow: number; endCol: number } {
    const area = this.setup.printArea;
    if (area) {
      return {
        startRow: Math.min(area.start.row, area.end.row),
        startCol: Math.min(area.start.col, area.end.col),
        endRow: Math.max(area.start.row, area.end.row),
        endCol: Math.max(area.start.col, area.end.col),
      };
    }
    return {
      startRow: 0,
      startCol: 0,
      endRow: maxUsedRow(this.sheet),
      endCol: maxUsedCol(this.sheet),
    };
  }

  /** Calculate effective scale considering fit-to-page settings */
  private computeScale(): number {
    const baseScale = this.setup.scaling / 100;
    const bounds = this.getBounds();
    const pa = this.printablePx;

    if (this.setup.fitToWidth && !this.setup.fitToPagesWide && !this.setup.fitToPagesTall) {
      // Simple fit-to-width
      let totalW = 0;
      for (let c = bounds.startCol; c <= bounds.endCol; c++) {
        totalW += getColWidth(this.sheet, c);
      }
      if (totalW > 0) return Math.min(baseScale, pa.width / totalW);
      return baseScale;
    }

    if (this.setup.fitToPagesWide > 0 || this.setup.fitToPagesTall > 0) {
      let totalW = 0;
      for (let c = bounds.startCol; c <= bounds.endCol; c++) {
        totalW += getColWidth(this.sheet, c);
      }
      let totalH = 0;
      for (let r = bounds.startRow; r <= bounds.endRow; r++) {
        if (this.sheet.hiddenRows?.has(r)) continue;
        totalH += getRowHeight(this.sheet, r);
      }

      let scaleW = baseScale;
      let scaleH = baseScale;
      if (this.setup.fitToPagesWide > 0 && totalW > 0) {
        scaleW = (pa.width * this.setup.fitToPagesWide) / totalW;
      }
      if (this.setup.fitToPagesTall > 0 && totalH > 0) {
        scaleH = (pa.height * this.setup.fitToPagesTall) / totalH;
      }

      if (this.setup.fitToPagesWide > 0 && this.setup.fitToPagesTall > 0) {
        return Math.min(scaleW, scaleH);
      }
      if (this.setup.fitToPagesWide > 0) return Math.min(baseScale, scaleW);
      return Math.min(baseScale, scaleH);
    }

    return baseScale;
  }

  /** Get sorted manual row breaks within print bounds */
  private getRowBreaks(startRow: number, endRow: number): number[] {
    return this.breaks.rows
      .filter(r => r > startRow && r <= endRow)
      .sort((a, b) => a - b);
  }

  /** Get sorted manual col breaks within print bounds */
  private getColBreaks(startCol: number, endCol: number): number[] {
    return this.breaks.cols
      .filter(c => c > startCol && c <= endCol)
      .sort((a, b) => a - b);
  }

  /** Compute column page bands (each band is a range of columns fitting one page width) */
  private computeColBands(startCol: number, endCol: number, scale: number): [number, number][] {
    const maxW = this.printablePx.width;
    const manualBreaks = new Set(this.getColBreaks(startCol, endCol));
    const bands: [number, number][] = [];
    let bandStart = startCol;
    let accW = 0;

    for (let c = startCol; c <= endCol; c++) {
      const cw = getColWidth(this.sheet, c) * scale;
      if (accW + cw > maxW && c > bandStart) {
        bands.push([bandStart, c - 1]);
        bandStart = c;
        accW = cw;
      } else if (manualBreaks.has(c) && c > bandStart) {
        bands.push([bandStart, c - 1]);
        bandStart = c;
        accW = cw;
      } else {
        accW += cw;
      }
    }
    if (bandStart <= endCol) {
      bands.push([bandStart, endCol]);
    }
    return bands;
  }

  /** Compute row page bands */
  private computeRowBands(startRow: number, endRow: number, scale: number): [number, number][] {
    const maxH = this.printablePx.height;
    const manualBreaks = new Set(this.getRowBreaks(startRow, endRow));
    const bands: [number, number][] = [];
    let bandStart = startRow;
    let accH = 0;

    // Account for repeating rows height
    let repeatH = 0;
    if (this.setup.repeatRows) {
      const [rStart, rEnd] = this.setup.repeatRows;
      for (let r = rStart; r <= rEnd; r++) {
        if (!this.sheet.hiddenRows?.has(r)) {
          repeatH += getRowHeight(this.sheet, r) * scale;
        }
      }
    }

    for (let r = startRow; r <= endRow; r++) {
      if (this.sheet.hiddenRows?.has(r)) continue;
      const rh = getRowHeight(this.sheet, r) * scale;
      const effectiveMax = maxH - (bands.length > 0 ? repeatH : 0);

      if (accH + rh > effectiveMax && r > bandStart) {
        bands.push([bandStart, r - 1]);
        bandStart = r;
        accH = rh;
      } else if (manualBreaks.has(r) && r > bandStart) {
        bands.push([bandStart, r - 1]);
        bandStart = r;
        accH = rh;
      } else {
        accH += rh;
      }
    }
    if (bandStart <= endRow) {
      bands.push([bandStart, endRow]);
    }
    return bands;
  }

  /** Build a PageCell from sheet data */
  private buildCell(r: number, c: number, scale: number): PageCell {
    const cell = this.sheet.cells.get(cellKey(r, c));
    const val = cell ? (cell.formula ? cell.computedValue : cell.value) : null;
    const style = cell?.styleIndex != null ? this.styles[cell.styleIndex] : undefined;
    let css = '';
    if (style) {
      if (style.bold) css += 'font-weight:bold;';
      if (style.italic) css += 'font-style:italic;';
      if (style.underline) css += 'text-decoration:underline;';
      css += cellStyleCss(style);
      if (typeof style.fontSize === 'number' && Number.isFinite(style.fontSize) && style.fontSize > 0) css += `font-size:${style.fontSize * scale}px;`;
      if (style.wrap) css += 'white-space:pre-wrap;';
    }

    let display = '';
    if (val != null) {
      display = formatCellValue(val, style?.numberFormat);
    }

    return {
      row: r,
      col: c,
      value: display,
      css,
      widthPx: getColWidth(this.sheet, c) * scale,
      heightPx: getRowHeight(this.sheet, r) * scale,
    };
  }

  /** Main pagination method */
  paginate(): PaginationResult {
    const bounds = this.getBounds();
    const scale = this.computeScale();
    const colBands = this.computeColBands(bounds.startCol, bounds.endCol, scale);
    const rowBands = this.computeRowBands(bounds.startRow, bounds.endRow, scale);

    const pages: PrintPage[] = [];
    let pageNum = 1;

    for (const [rowStart, rowEnd] of rowBands) {
      for (const [colStart, colEnd] of colBands) {
        const cells: PageCell[] = [];
        for (let r = rowStart; r <= rowEnd; r++) {
          if (this.sheet.hiddenRows?.has(r)) continue;
          for (let c = colStart; c <= colEnd; c++) {
            cells.push(this.buildCell(r, c, scale));
          }
        }

        // Repeating rows
        const repeatRowCells: PageCell[] = [];
        if (this.setup.repeatRows && pageNum > 1) {
          const [rStart, rEnd] = this.setup.repeatRows;
          for (let r = rStart; r <= rEnd; r++) {
            if (this.sheet.hiddenRows?.has(r)) continue;
            for (let c = colStart; c <= colEnd; c++) {
              repeatRowCells.push(this.buildCell(r, c, scale));
            }
          }
        }

        // Repeating columns
        const repeatColIndices: number[] = [];
        if (this.setup.repeatCols) {
          const [cStart, cEnd] = this.setup.repeatCols;
          for (let c = cStart; c <= cEnd; c++) {
            if (c < colStart || c > colEnd) {
              repeatColIndices.push(c);
            }
          }
        }

        pages.push({
          pageNumber: pageNum++,
          startRow: rowStart,
          endRow: rowEnd,
          startCol: colStart,
          endCol: colEnd,
          cells,
          repeatRowCells,
          repeatColIndices,
        });
      }
    }

    return {
      pages,
      totalPages: pages.length,
      pagesWide: colBands.length,
      pagesTall: rowBands.length,
      effectiveScale: scale,
      printableWidthIn: this.printableArea.width,
      printableHeightIn: this.printableArea.height,
    };
  }

  /** Get total page count */
  getPageCount(): number {
    return this.paginate().totalPages;
  }

  /** Resolve header/footer text with tokens */
  resolveHFText(text: string, pageNum: number, totalPages: number): string {
    return text
      .replace(/\{page\}/g, String(pageNum))
      .replace(/\{pages\}/g, String(totalPages))
      .replace(/\{date\}/g, new Date().toLocaleDateString())
      .replace(/\{time\}/g, new Date().toLocaleTimeString())
      .replace(/\{sheet\}/g, this.sheetName);
  }

  /** Build header/footer HTML for a specific page */
  private buildHFHtml(config: HeaderFooterConfig, legacyText: string, pageNum: number, totalPages: number): string {
    const hasNew = config.left || config.center || config.right;
    if (!hasNew && !legacyText) return '';

    if (hasNew) {
      const l = this.resolveHFText(config.left, pageNum, totalPages);
      const c = this.resolveHFText(config.center, pageNum, totalPages);
      const r = this.resolveHFText(config.right, pageNum, totalPages);
      return `<div class="hf-bar"><span class="hf-left">${escHtml(l)}</span><span class="hf-center">${escHtml(c)}</span><span class="hf-right">${escHtml(r)}</span></div>`;
    }

    // Legacy single-string format
    return `<div class="hf-bar"><span class="hf-center">${escHtml(this.resolveHFText(legacyText, pageNum, totalPages))}</span></div>`;
  }

  /** Generate preview HTML for a single page */
  generatePageHtml(page: PrintPage, totalPages: number): string {
    const scale = this.computeScale();
    const showHeaders = this.setup.printRowColHeaders;

    const headerHtml = this.buildHFHtml(this.setup.header, this.setup.headerText, page.pageNumber, totalPages);
    const footerHtml = this.buildHFHtml(this.setup.footer, this.setup.footerText, page.pageNumber, totalPages);

    const rows: string[] = [];

    // Column header row
    if (showHeaders) {
      let hdr = '<tr><th class="rh" style="width:40px;min-width:40px"></th>';
      // Repeat cols first
      for (const ci of page.repeatColIndices) {
        const w = getColWidth(this.sheet, ci) * scale;
        hdr += `<th style="width:${w}px;min-width:${w}px">${colToLetter(ci)}</th>`;
      }
      for (let c = page.startCol; c <= page.endCol; c++) {
        const w = getColWidth(this.sheet, c) * scale;
        hdr += `<th style="width:${w}px;min-width:${w}px">${colToLetter(c)}</th>`;
      }
      hdr += '</tr>';
      rows.push(hdr);
    }

    // Build repeating rows as actual rows
    if (page.repeatRowCells.length > 0 && this.setup.repeatRows) {
      const [rStart, rEnd] = this.setup.repeatRows;
      for (let r = rStart; r <= rEnd; r++) {
        if (this.sheet.hiddenRows?.has(r)) continue;
        let tr = showHeaders ? `<tr><td class="rh">${r + 1}</td>` : '<tr>';
        for (const ci of page.repeatColIndices) {
          const pc = page.repeatRowCells.find(c => c.row === r && c.col === ci);
          tr += pc ? `<td style="${pc.css};width:${pc.widthPx}px">${escHtml(pc.value)}</td>` : '<td></td>';
        }
        const rowCells = page.repeatRowCells.filter(c => c.row === r);
        for (const pc of rowCells) {
          tr += `<td style="${pc.css};width:${pc.widthPx}px">${escHtml(pc.value)}</td>`;
        }
        tr += '</tr>';
        rows.push(tr);
      }
    }

    // Data rows
    let prevRow = -1;
    let currentTr = '';
    for (const pc of page.cells) {
      if (pc.row !== prevRow) {
        if (currentTr) {
          rows.push(currentTr + '</tr>');
        }
        currentTr = showHeaders
          ? `<tr><td class="rh" style="height:${pc.heightPx}px">${pc.row + 1}</td>`
          : '<tr>';
        prevRow = pc.row;
      }
      currentTr += `<td style="${pc.css};width:${pc.widthPx}px;height:${pc.heightPx}px">${escHtml(pc.value)}</td>`;
    }
    if (currentTr) {
      rows.push(currentTr + '</tr>');
    }

    const tableHtml = `<table style="border-collapse:collapse">${rows.join('\n')}</table>`;

    return `
      ${headerHtml}
      ${tableHtml}
      ${footerHtml}
    `;
  }

  /** Generate full print-ready HTML document (all pages with page breaks) */
  generatePrintHtml(): string {
    const pagination = this.paginate();
    const { width: pageW, height: pageH } = this.paperDims;
    const ps = this.setup;
    const borderCss = ps.printGridlines ? '1px solid #ccc' : '1px solid transparent';

    const pageHtmls = pagination.pages.map(page =>
      `<div class="print-page">${this.generatePageHtml(page, pagination.totalPages)}</div>`
    );

    return `<!DOCTYPE html>
<html>
<head>
<title>${escapeHtml(this.sheetName)} - FluxSheets Print</title>
<style>
  @page {
    size: ${pageW}in ${pageH}in;
    margin: ${safeCssNumber(ps.marginTop)}in ${safeCssNumber(ps.marginRight)}in ${safeCssNumber(ps.marginBottom)}in ${safeCssNumber(ps.marginLeft)}in;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: -apple-system, 'Segoe UI', Roboto, sans-serif;
    font-size: 11px;
    color: #333;
  }
  .print-page {
    page-break-after: always;
    padding: 0;
    overflow: hidden;
    ${ps.centerHorizontally ? 'display:flex; flex-direction:column; align-items:center;' : ''}
  }
  .print-page:last-child { page-break-after: auto; }
  table { border-collapse: collapse; }
  th, td {
    border: ${borderCss};
    padding: 2px 4px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: 11px;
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
  .hf-bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 9px;
    color: #666;
    padding: 4px 0;
    min-height: 20px;
  }
  .hf-left { text-align: left; flex: 1; }
  .hf-center { text-align: center; flex: 1; }
  .hf-right { text-align: right; flex: 1; }
  @media print {
    .print-page { padding: 0; }
  }
</style>
</head>
<body>
${pageHtmls.join('\n')}
<script>window.onafterprint = () => window.close(); window.print();</script>
</body>
</html>`;
  }

  /** Open print preview in a new window and trigger browser print */
  print(): void {
    const html = this.generatePrintHtml();
    const win = window.open('', '_blank');
    if (win) {
      win.document.write(html);
      win.document.close();
    }
  }

  /** Export to PDF using browser print dialog (same as print, user selects "Save as PDF") */
  exportPdf(): void {
    this.print();
  }

  /** Compute automatic page break positions for display in the grid */
  computeAutoBreaks(): { rowBreaks: number[]; colBreaks: number[] } {
    const bounds = this.getBounds();
    const scale = this.computeScale();
    const colBands = this.computeColBands(bounds.startCol, bounds.endCol, scale);
    const rowBands = this.computeRowBands(bounds.startRow, bounds.endRow, scale);

    const rowBreaks: number[] = [];
    for (let i = 1; i < rowBands.length; i++) {
      rowBreaks.push(rowBands[i][0]);
    }

    const colBreaks: number[] = [];
    for (let i = 1; i < colBands.length; i++) {
      colBreaks.push(colBands[i][0]);
    }

    return { rowBreaks, colBreaks };
  }
}

function escHtml(s: string): string {
  return escapeHtml(s);
}
