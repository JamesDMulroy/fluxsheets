import { describe, expect, it } from "vitest";
import { evaluateFormula } from "../formulaEngine";

const evaluate = (formula: string) => evaluateFormula(formula, () => 1).value;

// README "Not supported yet": these must fail visibly, never return a wrong number.
describe("unsupported syntax fails instead of giving a wrong answer", () => {
  it("array constants are an error (SUMPRODUCT({1,2},{3,4}) once returned 24; Excel gives 11)", () => {
    expect(evaluate("SUMPRODUCT({1,2},{3,4})")).toBe("#ERROR!");
    expect(evaluate("SUM({1,2,3})")).toBe("#ERROR!");
  });

  it("whole-column and whole-row references are an error", () => {
    expect(evaluate("SUM(A:A)")).toBe("#ERROR!");
    expect(evaluate("SUM(1:1)")).toBe("#ERROR!");
  });

  it("braces inside a text literal are still text", () => {
    expect(evaluate('LEN("{a}")')).toBe(3);
  });
});
