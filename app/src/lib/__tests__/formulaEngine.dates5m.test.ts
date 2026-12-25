import { describe, expect, it } from "vitest";
import { evaluateFormula } from "../formulaEngine";

const ev = (f: string) => evaluateFormula(f, () => null).value;

describe("ODDFYIELD, ODDLPRICE, ODDLYIELD on serials", () => {
  const dv = (t: string) => `DATEVALUE("${t}")`;
  const s = dv("2008-02-15"), m = dv("2012-02-15"), i = dv("2007-11-11"), f = dv("2008-05-15");
  const tail = "0.0575,84.5,100,2";
  const tailP = "0.0575,0.065,100,2";

  it("ODDFYIELD is finite and equals text dates (unverified vs Excel)", () => {
    const v = ev(`ODDFYIELD(${s},${m},${i},${f},${tail})`);
    expect(Number.isFinite(v as number)).toBe(true);
    expect(ev(`ODDFYIELD("2008-02-15","2012-02-15","2007-11-11","2008-05-15",${tail})`)).toBe(v);
  });
  it("ODDLPRICE is finite and equals text dates (unverified vs Excel)", () => {
    const v = ev(`ODDLPRICE(${s},${m},${i},${f},${tailP})`);
    expect(Number.isFinite(v as number)).toBe(true);
    expect(ev(`ODDLPRICE("2008-02-15","2012-02-15","2007-11-11","2008-05-15",${tailP})`)).toBe(v);
  });
  it("ODDLYIELD is finite and equals text dates (unverified vs Excel)", () => {
    const v = ev(`ODDLYIELD(${s},${m},${i},${f},${tail})`);
    expect(Number.isFinite(v as number)).toBe(true);
    expect(ev(`ODDLYIELD("2008-02-15","2012-02-15","2007-11-11","2008-05-15",${tail})`)).toBe(v);
  });
  it("ODDFYIELD invalid date gives #VALUE!", () => {
    expect(ev(`ODDFYIELD("nope",${m},${i},${f},${tail})`)).toBe("#VALUE!");
  });
  it("ODDLPRICE invalid date gives #VALUE!", () => {
    expect(ev(`ODDLPRICE(${s},"nope",${i},${f},${tailP})`)).toBe("#VALUE!");
  });
  it("ODDLYIELD invalid date gives #VALUE!", () => {
    expect(ev(`ODDLYIELD("nope",${m},${i},${f},${tail})`)).toBe("#VALUE!");
  });
});
