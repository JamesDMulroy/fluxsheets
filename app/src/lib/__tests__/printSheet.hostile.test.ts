import { describe, expect, it, vi } from 'vitest';
import type { Sheet } from '../../types';
import { printSheet } from '../printSheet';
import { hostileSheetName, hostileStyle } from './fixtures/hostileWorkbook';

function makeHtml(name: string, style: typeof hostileStyle): string {
  const hostileWorkbook = {
    cells: new Map([['0,0', { value: 'safe cell', styleIndex: 0 }]]),
    rows: new Map(), columns: new Map(), hiddenRows: new Set(),
  } as unknown as Sheet;
  const write = vi.fn();
  vi.stubGlobal('window', { open: () => ({ document: { write, close: vi.fn() } }) });
  printSheet(hostileWorkbook, [style], name);
  return write.mock.calls[0][0] as string;
}

describe('printSheet HTML safety', () => {
  it("printSheet html escapes sheet name '<b>x</b>'", () => {
    const html = makeHtml('<b>x</b>', {});
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(html).not.toContain('<b>x</b>');
  });

  it('printSheet escapes crafted bgColor', () => {
    // printSheet's own print trigger is the one script the page is meant to have; payloads must not add others.
    const html = makeHtml(hostileSheetName, hostileStyle).replace('<script>window.onafterprint = () => window.close(); window.print();</script>', '');
    // Escaped payload text ("&lt;img src=x onerror=...") is inert; what must not appear is a real tag,
    // an event-handler attribute inside a real tag, or a CSS escape from the style value.
    for (const payload of ['<img', '<script', '<iframe', 'url(', 'position:fixed']) {
      expect(html.toLowerCase()).not.toContain(payload);
    }
    expect(html).not.toMatch(/<[a-z][^>]*\son[a-z]+\s*=/i);
    expect(html).toContain('&lt;img');
  });

  it('keeps ordinary style values', () => {
    const html = makeHtml('Ordinary', { fontFamily: 'Arial', bgColor: '#1a2b3c' });
    expect(html).toContain('Arial');
    expect(html).toContain('#1a2b3c');
  });
});
