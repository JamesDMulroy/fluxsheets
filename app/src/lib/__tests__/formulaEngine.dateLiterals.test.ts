import { describe, expect, it } from "vitest";
import type { CellValue } from "../../types";
import { evaluateFormula } from "../formulaEngine";

const dates = [45291, 45292, 45293];
const getCell = (row: number, col: number): CellValue => (col === 0 && row < 3 ? dates[row] : null);
const ev = (f: string) => evaluateFormula(f, getCell).value;

describe("date text in formulas and criteria (unverified vs Excel)", () => {
  it("unverified vs Excel: ISO text + 1 is a serial", () => {
    expect(ev('"2024-01-01"+1')).toBe(45293);
  });
  it("unverified vs Excel: m/d/yyyy text * 1 is a serial", () => {
    expect(ev('"1/2/2024"*1')).toBe(45293);
  });
  it("unverified vs Excel: COUNTIF with < date criterion", () => {
    expect(ev('COUNTIF(A1:A3,"<1/1/2024")')).toBe(1);
  });
  it("unverified vs Excel: COUNTIF with >= ISO date criterion", () => {
    expect(ev('COUNTIF(A1:A3,">=2024-01-01")')).toBe(2);
  });
  it("unverified vs Excel: COUNTIF with bare date criterion", () => {
    expect(ev('COUNTIF(A1:A3,"1/2/2024")')).toBe(1);
  });
  it("unverified vs Excel: SUMIF with > date criterion", () => {
    expect(ev('SUMIF(A1:A3,">12/31/2023",A1:A3)')).toBe(90585);
  });
  it("unverified vs Excel: plain numeric criteria unchanged", () => {
    expect(ev('COUNTIF(A1:A3,">5")')).toBe(3);
    expect(ev('COUNTIF(A1:A3,"45292")')).toBe(1);
  });
  it("unverified vs Excel: text criteria unchanged", () => {
    expect(ev('COUNTIF(A1:A3,"=abc")')).toBe(0);
    expect(ev('COUNTIF(A1:A3,"a*")')).toBe(0);
  });
});
