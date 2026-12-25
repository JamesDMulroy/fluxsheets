import { describe, expect, it } from "vitest";
import { evaluateFormula } from "../formulaEngine";

const cells = (values: Record<string, number>) => (row: number, col: number) => values[`${row},${col}`] ?? null;

describe("dotted function names parse (they never did)", () => {
  it("STDEV.S, PERCENTRANK.INC and NORM.S.DIST evaluate instead of #ERROR!", () => {
    const g = cells({ "0,0": 2, "1,0": 4, "2,0": 4, "3,0": 4, "4,0": 5, "5,0": 5, "6,0": 7, "7,0": 9 });
    expect(evaluateFormula("STDEV.S(A1:A8)", g).value).toBeCloseTo(2.138, 3);
    expect(evaluateFormula("PERCENTRANK.INC(A1:A8,9)", g).value).toBe(1);
    expect(evaluateFormula("NORM.S.DIST(0,TRUE)", g).value).toBeCloseTo(0.5, 6);
  });

  it("a dot not followed by a call is still not a function name", () => {
    expect(evaluateFormula("A1.5", cells({})).value).toMatch(/^#/);
    expect(evaluateFormula("1.5+1", cells({})).value).toBe(2.5);
  });

  it("INDEX propagates an error index and refuses positions past the range", () => {
    const g = cells({ "0,1": 10, "1,1": 20, "5,1": 99 });
    expect(evaluateFormula("INDEX(B1:B2, 2)", g).value).toBe(20);
    expect(evaluateFormula("INDEX(B1:B2, 3)", g).value).toBe("#REF!");
    expect(evaluateFormula("INDEX(B1:B2, 1/0)", g).value).toBe("#DIV/0!");
  });
});
