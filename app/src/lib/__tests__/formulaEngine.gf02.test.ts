import { describe, expect, it } from "vitest";
import { evaluateFormula } from "../formulaEngine";

describe("GF02 formula fixes", () => {
  it("SUBTOTAL supports sample variance and standard deviation codes", () => {
    expect(evaluateFormula("SUBTOTAL(10,A1:A3)", (row) => [1, 2, 3][row] ?? null).value).toBe(1);
    expect(evaluateFormula("SUBTOTAL(11,A1:A3)", (row) => [1, 2, 3][row] ?? null).value).toBe(1);
  });

  it("AGGREGATE rejects unsupported options and function codes", () => {
    expect(evaluateFormula("AGGREGATE(9,8,A1:A3)", (row) => row).value).toBe("#VALUE!");
    expect(evaluateFormula("AGGREGATE(20,0,A1:A3)", (row) => row).value).toBe("#VALUE!");
  });

  it("EDATE clamps a shifted date to the target month's final day", () => {
    expect(evaluateFormula("EDATE(DATE(2024,1,31),1)", () => null).value)
      .toBe(evaluateFormula("DATE(2024,2,29)", () => null).value);
  });

  it("DAYS counts 29 days from 31 January 2024 to the clamped EDATE result", () => {
    expect(evaluateFormula("DAYS(EDATE(DATE(2024,1,31),1),DATE(2024,1,31))", () => null).value).toBe(29);
  });
});
