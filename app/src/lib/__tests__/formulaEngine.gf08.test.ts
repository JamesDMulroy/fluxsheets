import { describe, expect, it } from "vitest";
import { evaluateFormula } from "../formulaEngine";

describe("GF08 formula regressions", () => {
  it("returns exact BETA.DIST CDF values at both endpoints", () => {
    expect(evaluateFormula("BETA.DIST(0,2,3,TRUE)", () => null).value).toBe(0);
    expect(evaluateFormula("BETA.DIST(1,2,3,TRUE)", () => null).value).toBe(1);
  });

  it("returns zero for cumulative GAMMA.DIST at x=0", () => {
    for (const alpha of [0.5, 1, 2, 5]) {
      expect(evaluateFormula(`GAMMA.DIST(0,${alpha},2,TRUE)`, () => null).value).toBe(0);
    }
  });

  it("rejects zero and negative known_y values in GROWTH", () => {
    const getCell = (row: number, col: number) => col === 0 ? (row === 0 ? 0 : 2) : null;
    expect(evaluateFormula("GROWTH(A1:A2)", getCell).value).toBe("#NUM!");
    const getNegative = (row: number, col: number) => col === 0 ? (row === 0 ? -1 : 2) : null;
    expect(evaluateFormula("GROWTH(A1:A2)", getNegative).value).toBe("#NUM!");
  });
});
