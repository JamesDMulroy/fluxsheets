import { describe, expect, it } from "vitest";
import { evaluateFormula } from "../formulaEngine";

const ev = (f: string) => evaluateFormula(f, () => null).value;

describe("T-bill functions on serial dates", () => {
  it("TBILLPRICE matches Microsoft's example", () => {
    expect(ev("TBILLPRICE(DATE(2008,3,31),DATE(2008,6,1),0.09)")).toBeCloseTo(98.45, 2);
  });

  it("TBILLPRICE is finite and equals the DATEVALUE text form (unverified vs Excel)", () => {
    const a = ev("TBILLPRICE(DATE(2008,3,31),DATE(2008,6,1),0.09)");
    const b = ev('TBILLPRICE(DATEVALUE("2008-03-31"),DATEVALUE("2008-06-01"),0.09)');
    expect(Number.isFinite(a as number)).toBe(true);
    expect(b).toBe(a);
  });

  it("TBILLYIELD is finite and equals the DATEVALUE text form (unverified vs Excel)", () => {
    const a = ev("TBILLYIELD(DATE(2008,3,31),DATE(2008,6,1),98.45)");
    const b = ev('TBILLYIELD(DATEVALUE("2008-03-31"),DATEVALUE("2008-06-01"),98.45)');
    expect(Number.isFinite(a as number)).toBe(true);
    expect(b).toBe(a);
  });

  it("TBILLEQ is finite and equals the DATEVALUE text form (unverified vs Excel)", () => {
    const a = ev("TBILLEQ(DATE(2008,3,31),DATE(2008,6,1),0.0914)");
    const b = ev('TBILLEQ(DATEVALUE("2008-03-31"),DATEVALUE("2008-06-01"),0.0914)');
    expect(Number.isFinite(a as number)).toBe(true);
    expect(b).toBe(a);
  });

  it("TBILLPRICE with an invalid date gives #VALUE!", () => {
    expect(ev('TBILLPRICE("abc",DATE(2008,6,1),0.09)')).toBe("#VALUE!");
  });

  it("TBILLYIELD with an invalid date gives #VALUE!", () => {
    expect(ev('TBILLYIELD(DATE(2008,3,31),"abc",98.45)')).toBe("#VALUE!");
  });

  it("TBILLEQ with an invalid date gives #VALUE!", () => {
    expect(ev('TBILLEQ("abc",DATE(2008,6,1),0.0914)')).toBe("#VALUE!");
  });
});
