import { describe, expect, it, vi } from 'vitest';
import type { Cell, CellStyle } from '../../types';
import { exportToPDF } from '../pdfExport';
import { hostileSheetName, hostileStyle } from './fixtures/hostileWorkbook';

describe('exportToPDF HTML safety', () => {
  it('html contains no attribute breakout for crafted border.color', async () => {
    let html = '';
    const write = vi.fn((value: string) => { html = value; });
    vi.stubGlobal('window', {
      open: () => ({ document: { write, close: vi.fn() } }),
    });

    const cells = new Map<string, Cell>([['0,0', { value: 'safe', styleIndex: 0 } as Cell]]);
    await exportToPDF(cells, { sheetName: hostileSheetName, styles: [hostileStyle] });

    // The page's own print trigger is the one script it is meant to have; escaped payload text is inert.
    const own = '<script>\n  // Auto-trigger print dialog; close window after printing\n  window.onafterprint = function() { window.close(); };\n  window.print();\n</script>';
    expect(html).toContain(own);
    const page = html.replace(own, '');
    for (const payload of ['<img', '<script', '<iframe', 'url(', 'position:fixed']) {
      expect(page.toLowerCase()).not.toContain(payload);
    }
    expect(page).not.toMatch(/<[a-z][^>]*\son[a-z]+\s*=/i);

    const ordinary: CellStyle = { fontFamily: 'Arial', textColor: '#1a2b3c' };
    await exportToPDF(cells, { styles: [ordinary] });
    expect(html).toContain("font-family: 'Arial'");
    expect(html).toContain('color: #1a2b3c');
    vi.unstubAllGlobals();
  });
});
