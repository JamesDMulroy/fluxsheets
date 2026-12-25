import { describe, expect, it } from "vitest";
import { evaluateFormula } from "../formulaEngine";

describe("GF03 formula fixes", () => {
  it("returns a spreadsheet error for invalid decimal precision", () => {
    expect(evaluateFormula("FIXED(1,1.5)", () => null).value).toBe("#VALUE!");
  });

  it("rejects zero and fractional TEXTBEFORE/TEXTAFTER instance numbers", () => {
    expect(evaluateFormula("TEXTBEFORE(\"a-b\",\"-\",0)", () => null).value).toBe("#VALUE!");
    expect(evaluateFormula("TEXTAFTER(\"a-b\",\"-\",1.5)", () => null).value).toBe("#VALUE!");
  });

  it("requires NUMBERVALUE to consume the entire normalized input", () => {
    expect(evaluateFormula("NUMBERVALUE(\"12x\")", () => null).value).toBe("#VALUE!");
  });
});
