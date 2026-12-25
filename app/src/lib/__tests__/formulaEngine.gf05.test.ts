import { describe, expect, it } from "vitest";
import { evaluateFormula } from "../formulaEngine";

describe("GF05 formula fixes", () => {
  const evaluate = (formula: string, values: Record<string, unknown>) =>
    evaluateFormula(formula, (row, col) => (values[`${String.fromCharCode(65 + col)}${row + 1}`] ?? null) as never);

  it("DSUM ignores text values that look numeric", () => {
    const values = { A1: "Category", B1: "Amount", A2: "x", B2: "5", A3: "x", B3: 3, D1: "Category", D2: "x" };
    expect(evaluate("DSUM(A1:B3,\"Amount\",D1:D2)", values).value).toBe(3);
  });

  it("DAYS subtracts spreadsheet serial day numbers", () => {
    expect(evaluate("DAYS(45293,45292)", {}).value).toBe(1);
  });

  it("DAYS360 converts spreadsheet serials before applying 30/360", () => {
    expect(evaluate("DAYS360(45292,45322)", {}).value).toBe(30);
  });
});
