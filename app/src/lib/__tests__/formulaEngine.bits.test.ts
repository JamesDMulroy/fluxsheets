import { describe, expect, it } from "vitest";
import { evaluateFormula } from "../formulaEngine";

const ev = (f: string) => evaluateFormula(f, () => null).value;

describe("BIT functions", () => {
  it("match the Microsoft examples", () => {
    expect(ev("BITAND(1,5)")).toBe(1);
    expect(ev("BITAND(13,25)")).toBe(9);
    expect(ev("BITOR(23,10)")).toBe(31);
    expect(ev("BITXOR(5,3)")).toBe(6);
    expect(ev("BITLSHIFT(4,2)")).toBe(16);
    expect(ev("BITRSHIFT(13,2)")).toBe(3);
  });

  it("return #NUM! for out-of-range inputs", () => {
    expect(ev("BITAND(2^48,1)")).toBe("#NUM!");
    expect(ev("BITAND(-1,1)")).toBe("#NUM!");
    expect(ev("BITAND(1.5,1)")).toBe("#NUM!");
    expect(ev("BITLSHIFT(1,54)")).toBe("#NUM!");
    expect(ev("BITLSHIFT(2^47,2)")).toBe("#NUM!");
  });

  it("return an error string for an error argument", () => {
    const v = ev("BITAND(1/0,1)");
    expect(typeof v).toBe("string");
    expect(String(v).startsWith("#")).toBe(true);
  });
});
