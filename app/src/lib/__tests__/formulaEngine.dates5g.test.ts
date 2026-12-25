import { describe, expect, it } from "vitest";
import { evaluateFormula } from "../formulaEngine";

const ev = (f: string) => evaluateFormula(f, () => null).value;

describe("PRICE and YIELD on serials", () => {
  it("PRICE with serial dates is finite and equals DATEVALUE text dates (unverified vs Excel)", () => {
    const a = ev("PRICE(DATE(2008,2,15),DATE(2017,11,15),0.0575,0.065,100,2)");
    const b = ev('PRICE(DATEVALUE("2008-02-15"),DATEVALUE("2017-11-15"),0.0575,0.065,100,2)');
    expect(typeof a).toBe("number");
    expect(Number.isFinite(a as number)).toBe(true);
    expect(a).toBe(b);
  });

  it("YIELD with serial dates is finite and equals DATEVALUE text dates (unverified vs Excel)", () => {
    const a = ev("YIELD(DATE(2008,2,15),DATE(2016,11,15),0.0575,95.04287,100,2)");
    const b = ev('YIELD(DATEVALUE("2008-02-15"),DATEVALUE("2016-11-15"),0.0575,95.04287,100,2)');
    expect(typeof a).toBe("number");
    expect(Number.isFinite(a as number)).toBe(true);
    expect(a).toBe(b);
  });

  it("PRICE with an invalid date gives #VALUE!", () => {
    expect(ev('PRICE("notadate",DATE(2017,11,15),0.0575,0.065,100,2)')).toBe("#VALUE!");
  });

  it("YIELD with an invalid date gives #VALUE!", () => {
    expect(ev('YIELD(DATE(2008,2,15),"notadate",0.0575,95.04287,100,2)')).toBe("#VALUE!");
  });
});
