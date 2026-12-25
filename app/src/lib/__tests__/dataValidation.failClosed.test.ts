import { describe, expect, it } from 'vitest';
import { validateValue } from '../dataValidation';
import type { DataValidationRule } from '../../types/index';

const customRule = (value1: string): DataValidationRule => ({
  type: 'custom',
  value1,
  allowBlank: false,
} as DataValidationRule);

describe('custom validation fails closed', () => {
  it("rejects an unsupported compound rule with a visible message", () => {
    const result = validateValue(50, customRule('VALUE>0 AND VALUE<10'));

    expect(result.valid).toBe(false);
    expect(result.message).toBe('This custom rule is not supported, so the value was not accepted.');
  });

  it('rejects malformed custom rules with a visible message', () => {
    const result = validateValue(5, customRule('VALUE>'));

    expect(result.valid).toBe(false);
    expect(result.message).toBe('This custom rule is not supported, so the value was not accepted.');
  });

  it('continues to evaluate supported comparisons', () => {
    expect(validateValue(5, customRule('VALUE>0')).valid).toBe(true);
    expect(validateValue(-1, customRule('VALUE>0')).valid).toBe(false);
  });
});
