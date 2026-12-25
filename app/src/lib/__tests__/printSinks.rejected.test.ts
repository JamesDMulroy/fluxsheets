import { describe, expect, it, vi } from 'vitest';
import type { Cell, Sheet } from '../../types';
import { cellKey } from '../cellUtils';
import { exportToPDF } from '../pdfExport';
import { PrintEngine } from '../printEngine';
import { printSheet } from '../printSheet';
import { hostileStyle } from './fixtures/hostileWorkbook';

function captureWindow() {
  let html = '';
  vi.stubGlobal('window', {
    open: () => ({ document: { write: (value: string) => { html = value; }, close: () => {} } }),
  });
  return () => html;
}

function assertCellKept(html: string) {
  expect(html).toContain('kept-value');
  expect(html).not.toContain('evil');
  const cell = html.match(/<td style="([^"]*)">kept-value<\/td>/);
  expect(cell).not.toBeNull();
  expect(cell![1]).not.toMatch(/font-family\s*:|color\s*:/i);
}

const cell: Cell = { value: 'kept-value', styleIndex: 0 } as Cell;
const cells = new Map([[cellKey(0, 0), cell]]);
const sheet = { cells, columns: new Map(), rows: new Map() } as unknown as Sheet;

describe('print and PDF sinks preserve cells with rejected styles', () => {
  it('printEngine', () => {
    const html = new PrintEngine(sheet, [hostileStyle], 'Sheet').generatePrintHtml();
    assertCellKept(html);
  });

  it('pdfExport', async () => {
    const getHtml = captureWindow();
    await exportToPDF(cells, { styles: [hostileStyle], rowColHeaders: false, sheetName: 'Sheet' });
    assertCellKept(getHtml());
    vi.unstubAllGlobals();
  });

  it('printSheet', () => {
    const getHtml = captureWindow();
    printSheet(sheet, [hostileStyle], 'Sheet');
    assertCellKept(getHtml());
    vi.unstubAllGlobals();
  });
});
