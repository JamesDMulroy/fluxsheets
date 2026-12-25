import { describe, expect, it } from 'vitest';
import { availableRowFields, isCalculatedFormulaValid, removeFilterDraft } from '../../components/PivotTableDialog';

describe('PivotTableDialog gate 09 fixes', () => {
  it('Add Row only offers fields not already selected', () => {
    expect(availableRowFields(['Region', 'Sales'], [{ field: 'Region', sortOrder: 'asc' }])).toEqual(['Sales']);
  });

  it('rejects a calculated field with an empty formula', () => {
    expect(isCalculatedFormulaValid([{ name: 'Calc 1', formula: '   ' }])).toBe(false);
  });

  it('keeps filter drafts associated with stable filter identities after deletion', () => {
    expect(removeFilterDraft({ first: 'A', second: 'B', third: 'C' }, 'second')).toEqual({ first: 'A', third: 'C' });
  });
});
