import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { normalizeScaleMode, stripPageTokens } from '../../components/PrintDialog';

const src = readFileSync(resolve(__dirname, '../../components/PrintDialog.tsx'), 'utf8');

describe('FSD6 print options', () => {
  it('maps stored scale modes', () => {
    expect(normalizeScaleMode('fitRows')).toBe('custom');
    expect(normalizeScaleMode('fitPage')).toBe('fitWidth');
    expect(normalizeScaleMode('fitCols')).toBe('fitWidth');
    expect(normalizeScaleMode('custom')).toBe('custom');
  });

  it('removes page-number tokens from stored header/footer text', () => {
    expect(stripPageTokens('Page {page} of {pages}')).toBe('');
    expect(stripPageTokens('Report - {page}')).not.toMatch(/\{pages?\}/);
    expect(stripPageTokens('Report - {page}')).toContain('Report');
    expect(stripPageTokens('Plain')).toBe('Plain');
  });

  it('dialog source has the right controls', () => {
    expect(src).not.toContain('Fit All Rows');
    expect(src).not.toContain('Page Number');
    expect(src.split('Fit to page width').length - 1).toBe(1);
  });
});
