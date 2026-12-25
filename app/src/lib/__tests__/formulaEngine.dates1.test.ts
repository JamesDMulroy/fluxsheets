import { describe, expect, it } from "vitest";
import { evaluateFormula } from "../formulaEngine";

const value = (formula: string) => evaluateFormula(formula, () => null).value;

describe("Excel date serial functions", () => {
  it("DATE applies Excel year and overflow rules", () => {
    expect(value("DATE(2008,1,35)")).toBe(39482);
    expect(value("DATE(2008,-3,2)")).toBe(39327);
    expect(value("DATE(108,1,2)")).toBe(39449);
    expect(value("DATE(2024,2,29)")).toBe(45351);
    expect(value("YEAR(DATE(2008,7,5))")).toBe(2008);
  });
  it("extracts calendar and clock components", () => {
    expect(value('MONTH("15-Apr-2011")')).toBe(4);
    expect(value('DAY("15-Apr-2011")')).toBe(15);
    expect(value("HOUR(0.75)")).toBe(18);
    expect(value('HOUR("7/18/2011 7:45")')).toBe(7);
    expect(value('MINUTE("12:45:00 PM")')).toBe(45);
    expect(value('SECOND("4:48:18 PM")')).toBe(18);
  });
  it("parses date and time values", () => {
    expect(value('DATEVALUE("8/22/2011")')).toBe(40777);
    expect(value('TIMEVALUE("2:24 AM")')).toBeCloseTo(0.1);
    expect(value('DATEVALUE("nope")')).toBe("#VALUE!");
  });
  it("supports documented WEEKDAY return types", () => {
    expect(value("WEEKDAY(DATE(2008,2,14))")).toBe(5);
    expect(value("WEEKDAY(DATE(2008,2,14),2)")).toBe(4);
    expect(value("WEEKDAY(DATE(2008,2,14),3)")).toBe(3);
  });
});
