import { describe, expect, it } from "vitest";
import { evaluateFormula } from "../formulaEngine";

const ev = (f: string) => evaluateFormula(f, () => null).value;
const isErr = (v: unknown) => typeof v === "string" && v.startsWith("#");

describe("LET bindings are lazy, memoized and ordered", () => {
  it("a binding is evaluated once: LET(x,RAND(),x-x)=0", () => {
    expect(ev("LET(x,RAND(),x-x)")).toBe(0);
  });

  it("later bindings see earlier ones: LET(x,2,y,x*3,y+x)=8", () => {
    expect(ev("LET(x,2,y,x*3,y+x)")).toBe(8);
  });

  it("a self-referencing binding errors without recursing", () => {
    expect(isErr(ev("LET(x,x+1,x)"))).toBe(true);
  });

  it("a binding naming a later name errors", () => {
    expect(isErr(ev("LET(a,b,b,1,a)"))).toBe(true);
  });

  it("an unused binding that would error does not change the result (unverified vs Excel)", () => {
    expect(ev("LET(x,BOGUS(),y,x+1,5)")).toBe(5);
  });

  it("array path: evaluated once (unverified vs Excel)", () => {
    expect(ev("SUM(LET(x,RAND(),x-x))")).toBe(0);
  });

  it("array path: earlier bindings visible", () => {
    expect(ev("SUM(LET(x,2,y,x*3,y+x))")).toBe(8);
  });

  it("array path: self reference errors without recursing", () => {
    expect(isErr(ev("SUM(LET(x,x+1,x))"))).toBe(true);
  });

  it("array path: later name errors", () => {
    expect(isErr(ev("SUM(LET(a,b,b,1,a))"))).toBe(true);
  });
});
