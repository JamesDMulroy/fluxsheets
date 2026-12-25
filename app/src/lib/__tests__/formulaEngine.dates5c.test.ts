import { describe, expect, it } from "vitest";
import { evaluateFormula } from "../formulaEngine";

describe("coupon date functions use Excel serial days", () => {
  const examples = [
    ["COUPDAYBS", 71],
    ["COUPDAYS", 181],
    ["COUPDAYSNC", 110],
    ["COUPNCD", 40678],
    ["COUPPCD", 40497],
    ["COUPNUM", 2],
  ] as const;

  it.each(examples)("returns the documented result for %s", (name, expected) => {
    expect(evaluateFormula(`${name}(DATE(2011,1,25),DATE(2011,11,15),2,1)`, () => null).value).toBe(expected);
  });
});