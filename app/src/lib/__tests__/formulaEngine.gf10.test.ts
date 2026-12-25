import { describe, expect, it } from "vitest";
import { serialFromParts } from "../dates";
import { evaluateFormula } from "../formulaEngine";

const excelDate = (year: number, month: number, day: number) =>
  (serialFromParts(year, month, day) as number);

describe("formulaEngine GF10", () => {
  it("counts maturity-anchored month-end coupons across leap years", () => {
    const maturity = excelDate(2024, 2, 29);
    const settlement = excelDate(2023, 8, 31);
    const result = evaluateFormula("COUPNUM(A1,A2,2)", (row, col) => {
      if (row === 0 && col === 0) return settlement;
      if (row === 1 && col === 0) return maturity;
      return null;
    });

    expect(result.value).toBe(1);
  });
});
