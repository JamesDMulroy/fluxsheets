import { describe, expect, it } from "vitest";
import { evaluateFormula } from "../formulaEngine";

describe("XNPV and XIRR serial dates", () => {
  const values = [-10000, 2750, 4250, 3250, 2750];
  const dates = [39448, 39508, 39751, 39859, 39904];
  const getCell = (row: number, col: number) => (col === 0 ? values[row] : col === 1 ? dates[row] : null) ?? null;

  it("matches Microsoft's XNPV example", () => {
    expect(evaluateFormula("XNPV(0.09,A1:A5,B1:B5)", getCell).value).toBeCloseTo(2086.65, 2);
  });

  it("matches Microsoft's XIRR example", () => {
    expect(evaluateFormula("XIRR(A1:A5,B1:B5)", getCell).value).toBeCloseTo(0.373362535, 6);
  });
});