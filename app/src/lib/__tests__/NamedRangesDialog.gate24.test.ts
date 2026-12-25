import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// The isEditableTarget test that was here went with PrintPreview (never opened; removed in 0.3.0,
// kept on tag parts-bin-0.2).
describe('G24 fixes', () => {
  it('refreshes the list when sheets change, without a fresh-array selector', () => {
    const src = readFileSync(join(process.cwd(), 'src/components/NamedRangesDialog.tsx'), 'utf8');
    expect(src).toContain('useSheetStore(s => s.sheets)');
    expect(src).toMatch(/useMemo\(\(\) => useSheetStore\.getState\(\)\.getAllNamedRanges\(\), \[sheets\]\)/);
    expect(src).not.toMatch(/useSheetStore\(\s*(s => s\.getAllNamedRanges\(\)|selectAllNamedRanges)/);
  });
});
