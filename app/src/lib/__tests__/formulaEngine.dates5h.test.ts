import { describe, expect, it } from "vitest";
import { evaluateFormula } from "../formulaEngine";

const ev = (f: string) => evaluateFormula(f, () => null).value;

describe("ACCRINT, ACCRINTM, DISC on serial dates", () => {
  it("ACCRINTM matches the Microsoft example", () => {
    expect(ev("ACCRINTM(DATE(2008,4,1),DATE(2008,6,15),0.1,1000,3)") as number).toBeCloseTo(20.54794521, 6);
  });

  it("ACCRINT is finite and equals the DATEVALUE text form (unverified vs Excel)", () => {
    const a = ev("ACCRINT(DATE(2008,3,1),DATE(2008,8,31),DATE(2008,5,1),0.1,1000,2)");
    const b = ev('ACCRINT(DATEVALUE("2008-03-01"),DATEVALUE("2008-08-31"),DATEVALUE("2008-05-01"),0.1,1000,2)');
    expect(Number.isFinite(a as number)).toBe(true);
    expect(a).toBe(b);
  });

  it("ACCRINTM equals the DATEVALUE text form (unverified vs Excel)", () => {
    const a = ev("ACCRINTM(DATE(2008,4,1),DATE(2008,6,15),0.1,1000,3)");
    const b = ev('ACCRINTM(DATEVALUE("2008-04-01"),DATEVALUE("2008-06-15"),0.1,1000,3)');
    expect(Number.isFinite(a as number)).toBe(true);
    expect(a).toBe(b);
  });

  it("DISC is finite and equals the DATEVALUE text form (unverified vs Excel)", () => {
    const a = ev("DISC(DATE(2008,1,25),DATE(2008,6,18),97.975,100,1)");
    const b = ev('DISC(DATEVALUE("2008-01-25"),DATEVALUE("2008-06-18"),97.975,100,1)');
    expect(Number.isFinite(a as number)).toBe(true);
    expect(a).toBe(b);
  });

  it("ACCRINT with an invalid date is #VALUE!", () => {
    expect(ev('ACCRINT("nope",DATE(2008,8,31),DATE(2008,5,1),0.1,1000,2)')).toBe("#VALUE!");
  });

  it("ACCRINTM with an invalid date is #VALUE!", () => {
    expect(ev('ACCRINTM("nope",DATE(2008,6,15),0.1,1000,3)')).toBe("#VALUE!");
  });

  it("DISC with an invalid date is #VALUE!", () => {
    expect(ev('DISC("nope",DATE(2008,6,18),97.975,100,1)')).toBe("#VALUE!");
  });
});
