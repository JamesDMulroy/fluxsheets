import { describe, it, expect } from "vitest";
import { evaluateFormula } from "../formulaEngine";

// Other: A1:A3 = a,b,c ; B1:B2 = 10,20 ; row 1 = a,b,c (HLOOKUP) with row 2 = 10,20,30.
// Main (undefined sheetName) holds different values in the same cells.
const sheets: Record<string, Record<string, string | number>> = {
  Other: { "0,0": "a", "1,0": "b", "2,0": "c", "0,1": 10, "1,1": 20, "2,1": 30, "0,2": "x" },
  Main: { "0,0": "z", "1,0": "y", "2,0": "x", "0,1": 1, "1,1": 2, "2,1": 3, "0,2": "q" },
};
const getCell = (row: number, col: number, sheetName?: string) =>
  (sheets[sheetName ?? "Main"] ?? {})[`${row},${col}`] ?? null;

const ev = (f: string) => evaluateFormula(f, getCell).value;

describe("sheet-qualified ranges in lookup functions", () => {
  it("INDEX(Other!B1:B2,2) reads Other", () => {
    expect(ev("INDEX(Other!B1:B2,2)")).toBe(20);
  });
  it("MATCH exact on Other!A1:A3 reads Other", () => {
    expect(ev('MATCH("c",Other!A1:A3,0)')).toBe(3);
  });
  it("MATCH approximate on Other!B1:B3 reads Other", () => {
    expect(ev("MATCH(25,Other!B1:B3,1)")).toBe(2);
  });
  it("VLOOKUP exact reads Other", () => {
    expect(ev('VLOOKUP("b",Other!A1:B3,2,FALSE)')).toBe(20);
  });
  it("VLOOKUP approximate reads Other", () => {
    expect(ev("VLOOKUP(25,Other!B1:B3,1,TRUE)")).toBe(20);
  });
  it("HLOOKUP exact reads Other", () => {
    // Other row 1 = a, 10, x ; row 2 = b, 20, empty
    expect(ev("HLOOKUP(10,Other!A1:C2,2,FALSE)")).toBe(20);
  });
  it("XLOOKUP reads Other", () => {
    expect(ev('XLOOKUP("b",Other!A1:A3,Other!B1:B3)')).toBe(20);
  });
});
