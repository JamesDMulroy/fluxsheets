import { describe, expect, it } from "vitest";
import { evaluateFormula } from "../formulaEngine";

describe("nested XMATCH", () => {
  it("nested XMATCH with search_mode -1 returns last duplicate", () => {
    const values: Record<string, string | number> = { A1: "x", A2: "y", A3: "x", B1: 10, B2: 20, B3: 30 };
    const result = evaluateFormula("INDEX(B1:B3, XMATCH(\"x\", A1:A3, 0, -1))", (row, col) => values[`${String.fromCharCode(65 + col)}${row + 1}`] ?? null);
    expect(result.value).toBe(30);
  });

  it("XMATCH match_mode 3 returns #VALUE!", () => {
    const result = evaluateFormula("INDEX(B1:B1, XMATCH(\"x\", A1:A1, 3))", (row, col) => col === 0 ? "x" : 42);
    expect(result.value).toBe("#VALUE!");
  });
});
