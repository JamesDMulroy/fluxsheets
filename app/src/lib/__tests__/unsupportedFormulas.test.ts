import { describe, it, expect } from "vitest";
import { usesUnsupportedFeature, countUnsupportedFormulas } from "../unsupportedFormulas";

describe("usesUnsupportedFeature", () => {
  it.each([
    "SUM({1,2,3})",
    "=SUM(A:A)",
    "SUM($A:$C)",
    "SUM(Sheet2!B:B)",
    "SUM('My Sheet'!B:B)",
    "SUM(1:1)",
    "SUM($2:$5)",
  ])("flags %s", (f) => {
    expect(usesUnsupportedFeature(f)).toBe(true);
  });

  it.each([
    "SUM(A1:B2)",
    "SUM(A1:A1000)",
    'LEN("{a}")',
    '"A:A"',
    "TIME(1,2,3)",
    "VLOOKUP(A1,Sheet2!A1:B9,2,0)",
  ])("accepts %s", (f) => {
    expect(usesUnsupportedFeature(f)).toBe(false);
  });
});

describe("countUnsupportedFormulas", () => {
  it("counts only the unsupported ones", () => {
    expect(countUnsupportedFormulas(["SUM(A:A)", "SUM(A1:B2)", "SUM({1,2})", 'LEN("{a}")'])).toBe(2);
    expect(countUnsupportedFormulas([])).toBe(0);
  });
});
