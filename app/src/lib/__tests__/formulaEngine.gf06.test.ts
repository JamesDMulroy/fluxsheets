import { describe, expect, it } from "vitest";
import { evaluateFormula } from "../formulaEngine";

describe("GF06 formula regressions", () => {
  it("BITAND supports Excel's 48-bit integer range", () => {
    expect(evaluateFormula("BITAND(281474976710655,281474976710654)", () => null).value).toBe(281474976710654);
  });

  it("FORMULATEXT returns the referenced cell's source formula", () => {
    const getCell = Object.assign(() => 12, { getFormula: (row: number, col: number) => row === 0 && col === 0 ? "=6+6" : null });
    expect(evaluateFormula("FORMULATEXT(A1)", getCell).value).toBe("=6+6");
  });

  it("LET does not evaluate an unused invalid binding", () => {
    expect(evaluateFormula("LET(x,BOGUS(),5)", () => null).value).toBe(5);
  });
});
