import { describe, expect, it } from "vitest";
import { evaluateFormula } from "../formulaEngine";

const ev = (f: string) => evaluateFormula(f, () => null).value;

describe("TEXT formats numbers, dates and times", () => {
  it("currency with thousands separator", () => {
    expect(ev('TEXT(1234.567,"$#,##0.00")')).toBe("$1,234.57");
  });
  it("percent", () => {
    expect(ev('TEXT(0.285,"0.0%")')).toBe("28.5%");
  });
  it("MM/DD/YY on DATE", () => {
    expect(ev('TEXT(DATE(2012,3,14),"MM/DD/YY")')).toBe("03/14/12");
  });
  it("dddd gives the weekday name", () => {
    expect(ev('TEXT(DATE(2012,3,14),"dddd")')).toBe("Wednesday");
  });
  it("H:MM AM/PM on TIME", () => {
    expect(ev('TEXT(TIME(13,29,0),"H:MM AM/PM")')).toBe("1:29 PM");
  });
  it("serial number with yyyy-mm-dd (unverified vs Excel)", () => {
    expect(ev('TEXT(40777,"yyyy-mm-dd")')).toBe("2011-08-22");
  });
  it("date text first argument is treated as its serial (unverified vs Excel)", () => {
    expect(ev('TEXT("2012-03-14","yyyy-mm-dd")')).toBe("2012-03-14");
  });
});
