import { describe, expect, it } from "vitest";
import { adjustFormula, evaluateFormula } from "../formulaEngine";

const empty = () => null;
const cells = (values: Record<string, number>) => (row: number, col: number) => values[`${row},${col}`] ?? null;

describe("formulaEngine gate 05", () => {
  it("handles PERCENTRANK.INC with a single-cell range", () => {
    expect(evaluateFormula("PERCENTRANK.INC(A1:A1,A1)", cells({ "0,0": 7 })).value).toBe(1);
    // Matches LibreOffice; Excel unverified.
    expect(evaluateFormula("PERCENTRANK(A1:A1,A1)", cells({ "0,0": 7 })).value).toBe(1);
    expect(evaluateFormula("PERCENTRANK.INC(A1:A1,8)", cells({ "0,0": 7 })).value).toBe("#NUM!");
  });

  it("rejects a singleton PERCENTRANK.EXC sample", () => {
    expect(evaluateFormula("PERCENTRANK.EXC(7,7)", empty).value).toBe("#NUM!");
  });

  it("returns a spreadsheet error for constant T.TEST samples", () => {
    expect(evaluateFormula("T.TEST(A1:A2,B1:B2,2,1)", cells({ "0,0": 4, "1,0": 4, "0,1": 4, "1,1": 4 })).value).toBe("#DIV/0!");
  });

  it("does not rewrite reference-shaped text in formulas", () => {
    expect(adjustFormula('="A1"&A1', 1, 1, 0, 0)).toBe('="A1"&B2');
  });
});
