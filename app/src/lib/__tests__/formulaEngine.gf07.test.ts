import { describe, expect, it } from "vitest";
import { evaluateFormula } from "../formulaEngine";

const getCell = (row: number, col: number) => ({ A1: 1, A2: 2, B1: 10, B2: 20 } as Record<string, number>)[`${String.fromCharCode(65 + col)}${row + 1}`] ?? null;

describe("GF07 formula fixes", () => {
  it("MAP applies a lambda to matching values from multiple arrays", () => {
    expect(evaluateFormula("MAP(A1:A2,B1:B2,LAMBDA(x,y,x+y))", getCell).value).toBe(11);
  });

  it("MAP returns a calculation error for invalid or missing lambdas", () => {
    expect(evaluateFormula("MAP(A1:A2,1)", getCell).value).toBe("#CALC!");
    expect(evaluateFormula("MAP(A1:A2)", getCell).value).toBe("#CALC!");
  });

  it("NETWORKDAYS.INTL and WORKDAY.INTL reject invalid weekend codes", () => {
    expect(evaluateFormula("NETWORKDAYS.INTL(45292,45298,8)", getCell).value).toBe("#NUM!");
    expect(evaluateFormula("WORKDAY.INTL(45292,1,8)", getCell).value).toBe("#NUM!");
  });
});
