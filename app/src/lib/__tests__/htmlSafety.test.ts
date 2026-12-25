import { describe, expect, it } from 'vitest';
import { cellStyleCss, escapeHtml, safeAlign, safeBorderStyle, safeBorderWidth, safeColor, safeFontFamily, safeVAlign } from '../htmlSafety';
import { hostileSheetName, hostileStyle } from './fixtures/hostileWorkbook';

describe('HTML and print style safety', () => {
  it('escapes all HTML special characters', () => {
    expect(escapeHtml(`&<>"'`)).toBe('&amp;&lt;&gt;&quot;&#39;');
    expect(escapeHtml(null)).toBe('');
    expect(escapeHtml(undefined)).toBe('');
    expect(escapeHtml(hostileSheetName)).toContain('&lt;img');
  });

  it('accepts ordinary values and rejects hostile values', () => {
    expect(safeFontFamily('Arial')).toBe('Arial');
    expect(safeFontFamily("'Segoe UI'")).toBe("'Segoe UI'");
    for (const font of ['Segoe UI Variable', 'Source_Sans.3', 'メイリオ']) expect(safeFontFamily(font)).toBe(font);
    for (const font of ['x";color:red', 'x; color:red', 'url(javascript:alert(1))', '</style>', 'x\\41']) {
      expect(safeFontFamily(font)).toBeNull();
    }
    expect(cellStyleCss({ fontFamily: "O'Brien" } as never)).toBe("font-family: 'O\\'Brien'");
    expect(cellStyleCss({ fontFamily: 'Arial, Helvetica' } as never)).toBe("font-family: 'Arial', 'Helvetica'");
    expect(cellStyleCss({ fontFamily: "Arial, O'Brien" } as never)).toBe("font-family: 'Arial', 'O\\'Brien'");
    expect(safeColor('#1a2b3c')).toBe('#1a2b3c');
    expect(safeColor('red')).toBe('red');
    expect(safeBorderStyle('solid')).toBe('solid');
    expect(safeBorderWidth(1)).toBe(1);
    expect(safeAlign('center')).toBe('center');
    expect(safeVAlign('middle')).toBe('middle');

    expect(safeFontFamily(hostileStyle.fontFamily)).toBeNull();
    expect(safeColor(hostileStyle.textColor)).toBeNull();
    expect(safeColor(hostileStyle.bgColor)).toBeNull();
    expect(safeColor(hostileStyle.borderTop?.color)).toBeNull();
    expect(safeBorderStyle(hostileStyle.borderTop?.style)).toBeNull();
    expect(safeAlign(hostileStyle.align)).toBeNull();
    expect(safeBorderWidth(Infinity)).toBeNull();
    expect(safeBorderWidth(11)).toBeNull();
  });

  it('drops hostile style fields when building CSS', () => {
    const css = cellStyleCss(hostileStyle);
    expect(css).not.toMatch(/[<>";(]/);
  });
});
