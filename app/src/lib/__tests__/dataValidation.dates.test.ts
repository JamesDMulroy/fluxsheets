import { describe, expect, it } from 'vitest';
import { validateValue } from '../dataValidation';
import type { CellValue, DataValidationRule } from '../../types/index';

const rule = (operator: string, value1: string, value2?: string): DataValidationRule => ({
  type: 'date',
  operator,
  value1,
  value2,
  allowBlank: false,
} as DataValidationRule);

const ok = (v: CellValue, r: DataValidationRule) => validateValue(v, r).valid;

describe('date validation compares serial days (unverified vs Excel)', () => {
  const between = rule('between', '2024-01-01', '2024-12-31');

  it('between: serial and text values (unverified vs Excel)', () => {
    expect(ok(45292, between)).toBe(true);
    expect(ok(45291, between)).toBe(false);
    expect(ok('6/15/2024', between)).toBe(true);
    expect(ok('hello', between)).toBe(false);
  });

  it('equal compares whole days (unverified vs Excel)', () => {
    const eq = rule('equal', '1/2/2024');
    expect(ok(45293.75, eq)).toBe(true);
    expect(ok(45294, eq)).toBe(false);
  });

  it('numeric-string bound is a serial (unverified vs Excel)', () => {
    expect(ok(45293, rule('greaterThan', '45292'))).toBe(true);
  });

  it('serial 60 is 1900-02-29 (unverified vs Excel)', () => {
    expect(ok(60, rule('lessOrEqual', '1900-02-29'))).toBe(true);
  });

  it('an unreadable bound fails the value (unverified vs Excel)', () => {
    expect(ok(45292, rule('greaterThan', 'not a date'))).toBe(false);
    expect(ok(45292, rule('between', 'not a date', '2024-12-31'))).toBe(false);
  });
});
