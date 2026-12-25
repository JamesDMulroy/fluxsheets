import { describe, expect, it } from "vitest";
import { evaluateFormula } from "../formulaEngine";

describe("date functions use Excel serials", () => {
  const value = (formula: string) => evaluateFormula(formula, () => null).value;

  it("DATEDIF examples", () => {
    expect(value('DATEDIF(DATE(2001,1,1),DATE(2003,1,1),"Y")')).toBe(2);
    expect(value('DATEDIF(DATE(2001,6,1),DATE(2002,8,15),"D")')).toBe(440);
    expect(value('DATEDIF(DATE(2001,6,1),DATE(2002,8,15),"YD")')).toBe(75);
  });
  it("DAYS parses date text and counts whole serial days", () => {
    expect(value('DAYS("15-MAR-2021","1-FEB-2021")')).toBe(42);
  });
  it("DAYS360 example", () => {
    expect(value("DAYS360(DATE(2011,1,1),DATE(2011,12,31))")).toBe(360);
  });
  it("YEARFRAC examples", () => {
    expect(value("YEARFRAC(DATE(2012,1,1),DATE(2012,7,30))")).toBeCloseTo(0.58055556, 7);
    expect(value("YEARFRAC(DATE(2012,1,1),DATE(2012,7,30),3)")).toBeCloseTo(0.57808219, 7);
  });
  it("week number examples", () => {
    expect(value("WEEKNUM(DATE(2012,3,9))")).toBe(10);
    expect(value("WEEKNUM(DATE(2012,3,9),2)")).toBe(11);
    expect(value("ISOWEEKNUM(DATE(2012,3,9))")).toBe(10);
  });
});
