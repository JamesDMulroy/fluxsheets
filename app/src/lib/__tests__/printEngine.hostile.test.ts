import { describe, expect, it } from 'vitest';
import { PrintEngine } from '../printEngine';
import { createSheet } from '../fileTypes';
import { hostileSheetName, hostileStyle } from './fixtures/hostileWorkbook';

describe('PrintEngine hostile workbook HTML', () => {
  it('escapes hostile sheet names and rejects hostile style values', () => {
    // A real Sheet (the hand-made object lacked columns/rows, so the engine crashed before printing).
    const sheet = createSheet('hostile', 'Hostile');
    sheet.cells.set('0,0', { value: 'cell', styleIndex: 0 });
    const engine = new PrintEngine(sheet, [hostileStyle], hostileSheetName);
    // The engine's own print trigger is the one script the page is meant to have.
    const html = engine.generatePrintHtml().replace('<script>window.onafterprint = () => window.close(); window.print();</script>', '');

    // Escaped payload text is inert; no real tag, event-handler attribute in a tag, or CSS escape may appear.
    for (const unsafe of ['<img', '<script', '<iframe', 'url(', 'position:fixed']) {
      expect(html).not.toContain(unsafe);
    }
    expect(html).not.toMatch(/<[a-z][^>]*\son[a-z]+\s*=/i);
    expect(html).toContain('&lt;img');
  });

  it('preserves ordinary safe styles', () => {
    // A real Sheet (the hand-made object lacked columns/rows, so the engine crashed before printing).
    const sheet = createSheet('hostile', 'Hostile');
    sheet.cells.set('0,0', { value: 'cell', styleIndex: 0 });
    const engine = new PrintEngine(sheet, [{ fontFamily: 'Arial', textColor: '#1a2b3c' }], 'Sheet');
    const html = engine.generatePrintHtml();

    expect(html).toContain("font-family: 'Arial'");
    expect(html).toContain('color: #1a2b3c');
  });
});
