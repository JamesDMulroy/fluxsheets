import { afterEach, describe, expect, it } from "vitest";
import { evaluateFormula, setUsedAreaProvider } from "../formulaEngine";

afterEach(() => setUsedAreaProvider(null));

const grid = (cells: Record<string, string | number>) => (row: number, col: number) => cells[`${row},${col}`] ?? null;

// A1:B3 = a/1, b/2, c/3 and nothing else.
const vTable = grid({ "0,0": "a", "0,1": 1, "1,0": "b", "1,1": 2, "2,0": "c", "2,1": 3 });
// Transposed: A1:C2.
const hTable = grid({ "0,0": "a", "1,0": 1, "0,1": "b", "1,1": 2, "0,2": "c", "1,2": 3 });

describe("VLOOKUP/HLOOKUP index is checked against the range as written", () => {
  it("VLOOKUP index inside the clamped area works", () => {
    setUsedAreaProvider(() => ({ maxRow: 2, maxCol: 1 }));
    expect(evaluateFormula('VLOOKUP("b",A1:XFD1048576,2,FALSE)', vTable).value).toBe(2);
  });
  it("VLOOKUP index inside the written range but past the used area returns the empty cell value, not #REF!", () => {
    setUsedAreaProvider(() => ({ maxRow: 2, maxCol: 1 }));
    const empty = evaluateFormula("E2", vTable).value;
    const v = evaluateFormula('VLOOKUP("b",A1:XFD1048576,5,FALSE)', vTable).value;
    expect(v).not.toBe("#REF!");
    expect(v).toBe(empty);
  });
  it("VLOOKUP index past the range as written is #REF!", () => {
    setUsedAreaProvider(() => ({ maxRow: 2, maxCol: 1 }));
    expect(evaluateFormula('VLOOKUP("b",A1:B3,3,FALSE)', vTable).value).toBe("#REF!");
  });
  it("HLOOKUP index inside the clamped area works", () => {
    setUsedAreaProvider(() => ({ maxRow: 1, maxCol: 2 }));
    expect(evaluateFormula('HLOOKUP("b",A1:XFD1048576,2,FALSE)', hTable).value).toBe(2);
  });
  it("HLOOKUP index inside the written range but past the used area returns the empty cell value, not #REF!", () => {
    setUsedAreaProvider(() => ({ maxRow: 1, maxCol: 2 }));
    const empty = evaluateFormula("B5", hTable).value;
    const v = evaluateFormula('HLOOKUP("b",A1:XFD1048576,5,FALSE)', hTable).value;
    expect(v).not.toBe("#REF!");
    expect(v).toBe(empty);
  });
  it("HLOOKUP index past the range as written is #REF!", () => {
    setUsedAreaProvider(() => ({ maxRow: 1, maxCol: 2 }));
    expect(evaluateFormula('HLOOKUP("b",A1:C2,3,FALSE)', hTable).value).toBe("#REF!");
  });
});
