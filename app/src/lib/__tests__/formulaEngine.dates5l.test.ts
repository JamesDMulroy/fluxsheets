import { describe, expect, it } from "vitest";
import { evaluateFormula } from "../formulaEngine";

const ev = (f: string) => evaluateFormula(f, () => null).value;

describe("DURATION, MDURATION, ODDFPRICE on serials", () => {
  const dur = (a: string, b: string) => `(${a},${b},0.08,0.09,2,1)`;
  it("DURATION serials equal DATEVALUE text, unverified vs Excel", () => {
    const v = ev(`DURATION${dur("39448", "42370")}`);
    expect(Number.isFinite(v as number)).toBe(true);
    expect(v).toBe(ev(`DURATION${dur('DATEVALUE("2008-01-01")', 'DATEVALUE("2016-01-01")')}`));
  });
  it("MDURATION serials equal DATEVALUE text, unverified vs Excel", () => {
    const v = ev(`MDURATION${dur("39448", "42370")}`);
    expect(Number.isFinite(v as number)).toBe(true);
    expect(v).toBe(ev(`MDURATION${dur('DATEVALUE("2008-01-01")', 'DATEVALUE("2016-01-01")')}`));
  });
  it("ODDFPRICE serials equal DATEVALUE text, unverified vs Excel", () => {
    const v = ev("ODDFPRICE(39448,42370,39386,39683,0.0785,0.0625,100,2,1)");
    expect(Number.isFinite(v as number)).toBe(true);
    expect(v).toBe(ev('ODDFPRICE(DATEVALUE("2008-01-01"),DATEVALUE("2016-01-01"),DATEVALUE("2007-10-31"),DATEVALUE("2008-08-23"),0.0785,0.0625,100,2,1)'));
  });
  it("invalid dates give #VALUE!", () => {
    expect(ev('DURATION("nope",42370,0.08,0.09,2,1)')).toBe("#VALUE!");
    expect(ev('MDURATION(39448,"nope",0.08,0.09,2,1)')).toBe("#VALUE!");
    expect(ev('ODDFPRICE("nope",42370,39000,39600,0.0785,0.0625,100,2,1)')).toBe("#VALUE!");
  });
});
