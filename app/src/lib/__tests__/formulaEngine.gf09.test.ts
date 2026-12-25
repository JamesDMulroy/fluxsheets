import { describe, expect, it } from "vitest";
import { evaluateFormula } from "../formulaEngine";

const evaluate = (formula: string) => evaluateFormula(formula, () => null).value;

describe("GF09 formula fixes", () => {
  it("returns an error for an invalid YIELD frequency", () => {
    expect(evaluate("YIELD(DATE(2024,1,1),DATE(2025,1,1),0,1,100,0)")).toBe("#NUM!");
  });

  it("steps COUPPCD backward from maturity on the coupon schedule", () => {
    // Dates are Excel serials since 0.3.0 (lead decision); 45230 is 31 Oct 2023.
    expect(evaluate("COUPPCD(DATE(2024,2,15),DATE(2024,10,31),2)")).toBe(45230);
  });

  it("uses basis conventions and rejects unsupported COUPDAYS basis", () => {
    expect(evaluate("COUPDAYS(DATE(2024,2,1),DATE(2024,10,31),2,1)")).toBe(182);
    expect(evaluate("COUPDAYS(DATE(2024,2,1),DATE(2024,10,31),2,5)")).toBe("#NUM!");
  });
});
