import { describe, expect, it } from "vitest";
import { evaluateFormula } from "../formulaEngine";

const ev = (f: string) => evaluateFormula(f, () => null).value;

describe("RECEIVED and INTRATE serial dates", () => {
  it("INTRATE is finite and equals the DATEVALUE-text call (unverified vs Excel)", () => {
    const a = ev('INTRATE(DATEVALUE("2008-02-15"),DATEVALUE("2008-05-15"),1000000,1014420,2)');
    const b = ev("INTRATE(39493,39583,1000000,1014420,2)");
    expect(typeof a).toBe("number");
    expect(Number.isFinite(a as number)).toBe(true);
    expect(a).toBe(b);
  });

  it("RECEIVED is finite and equals the DATEVALUE-text call (unverified vs Excel)", () => {
    const a = ev('RECEIVED(DATEVALUE("2008-02-15"),DATEVALUE("2008-05-15"),1000000,0.0575,2)');
    const b = ev("RECEIVED(39493,39583,1000000,0.0575,2)");
    expect(typeof a).toBe("number");
    expect(Number.isFinite(a as number)).toBe(true);
    expect(a).toBe(b);
  });

  it("INTRATE with an invalid date is #VALUE!", () => {
    expect(ev('INTRATE("nope",39583,1000000,1014420)')).toBe("#VALUE!");
  });

  it("RECEIVED with an invalid date is #VALUE!", () => {
    expect(ev('RECEIVED(39493,"nope",1000000,0.0575)')).toBe("#VALUE!");
  });
});
