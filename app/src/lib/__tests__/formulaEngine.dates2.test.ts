import { afterEach, describe, expect, it, vi } from "vitest";
import { evaluateFormula } from "../formulaEngine";

describe("date and time serial functions", () => {
  afterEach(() => vi.useRealTimers());

  it("returns Excel TIME fractions and wraps after 24 hours", () => {
    expect(evaluateFormula("TIME(12,0,0)", () => null).value).toBe(0.5);
    expect(evaluateFormula("TIME(16,48,10)", () => null).value).toBeCloseTo(0.700115741, 8);
    expect(evaluateFormula("TIME(27,0,0)", () => null).value).toBe(0.125);
  });

  it("returns TODAY and NOW as local Excel serials", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2024, 1, 29, 15, 0, 0));
    const today = evaluateFormula("TODAY()", () => null).value;
    expect(today).toBe(45351);
    expect(Number.isInteger(today)).toBe(true);
    expect(evaluateFormula("NOW()", () => null).value).toBeCloseTo(45351.625, 8);
  });
});
