import { describe, expect, it } from "vitest";
import { evaluateFormula } from "../formulaEngine";

describe("formulaEngine GF04 regressions", () => {
  it("uses the ISO Thursday for dates at the year boundary", () => {
    expect(evaluateFormula("ISOWEEKNUM(\"2021-01-01\")", () => null).value).toBe(53);
  });

  it("retains Student t tails for large degrees of freedom", () => {
    const result = evaluateFormula("T.DIST(2,101,TRUE)", () => null).value;
    expect(typeof result).toBe("number");
    expect(result as number).toBeCloseTo(0.9759, 4);
  });

  it("compares criteria according to the cell value type", () => {
    const values: Record<string, unknown> = { "0,0": "12", "1,0": 12 };
    const result = evaluateFormula("COUNTIF(A1:A2,\">10\")", (row, col) => values[`${row},${col}`] as never ?? null).value;
    expect(result).toBe(1);
  });
});
