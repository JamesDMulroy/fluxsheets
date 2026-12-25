import { describe, expect, it } from 'vitest';
import { createSolverRequestGuard } from '../../components/SolverTool';
import { getSpreadsheetColumnLabel } from '../../components/SortDialog';

describe('G28 regressions', () => {
  it('blocks solver state updates after cancellation', () => {
    const guard = createSolverRequestGuard();
    const request = guard.begin();
    guard.cancel();
    expect(guard.isCurrent(request)).toBe(false);
  });

  it('formats sort column labels using spreadsheet base 26', () => {
    expect([25, 26, 27, 51, 52].map(getSpreadsheetColumnLabel)).toEqual(['Z', 'AA', 'AB', 'AZ', 'BA']);
  });
});
