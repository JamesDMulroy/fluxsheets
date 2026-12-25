import { describe, expect, it } from "vitest";
import { evaluateFormula } from "../formulaEngine";

const col = (values: number[]) => (row: number, c: number) => (c === 0 ? values[row] ?? null : null);

describe("GF01 (Excel behaviour wins over the review finding)", () => {
  it("MATCH treats any positive match_type as 1 and any negative as -1, like Excel", () => {
    expect(evaluateFormula("MATCH(2,A1:A3,2)", col([1, 2, 3])).value).toBe(2);
    expect(evaluateFormula("MATCH(2,A1:A3,-5)", col([3, 2, 1])).value).toBe(2);
  });

  it("COMBINA truncates fractional arguments, like Excel", () => {
    expect(evaluateFormula("COMBINA(4.5,2)", col([])).value).toBe(10);
    expect(evaluateFormula("COMBINA(4,2.9)", col([])).value).toBe(10);
  });

  it("COMBINA of huge arguments is #NUM! without looping for ages", () => {
    const t0 = performance.now();
    expect(evaluateFormula("COMBINA(1000000000,1000000000)", col([])).value).toBe("#NUM!");
    expect(performance.now() - t0).toBeLessThan(200);
  });

  it("PERCENTRANK of a single value equal to x is 1 (matches LibreOffice; Excel unverified)", () => {
    expect(evaluateFormula("PERCENTRANK(A1:A1,7)", col([7])).value).toBe(1);
  });
});
