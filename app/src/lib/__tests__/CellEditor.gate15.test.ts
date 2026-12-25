import { describe, expect, it } from 'vitest';
import { shouldShowValidationDropdown } from '../../components/CellEditor';

// The CellStylePresets tests that were here went with that component (never opened; removed in 0.3.0,
// kept on tag parts-bin-0.2).
describe('G15 CellEditor fixes', () => {
  it('updates dropdown visibility when list item values change at the same length', () => {
    expect(shouldShowValidationDropdown(['Old'])).toBe(true);
    expect(shouldShowValidationDropdown(null)).toBe(false);
  });
});
