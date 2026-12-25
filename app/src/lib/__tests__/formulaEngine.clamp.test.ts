import { afterEach, describe, expect, it } from "vitest";
import { clampRange, evaluateFormula, setUsedAreaProvider } from "../formulaEngine";
import { usedAreaSheet } from "../../store/sheetStore";

afterEach(() => setUsedAreaProvider(null));

const grid = (cells: Record<string, string | number>) => (row: number, col: number) => cells[`${row},${col}`] ?? null;

describe("one clamp for every range walker (lead review of 2915739)", () => {
  it("full-height VLOOKUP, MATCH, HLOOKUP, COUNTIF, SUMIF and XLOOKUP read only the used area, fast and right", () => {
    setUsedAreaProvider(() => ({ maxRow: 2, maxCol: 1 }));
    const g = grid({ "0,0": "a", "0,1": 1, "1,0": "b", "1,1": 2, "2,0": "c", "2,1": 3 });
    const t0 = performance.now();
    expect(evaluateFormula('VLOOKUP("b",A1:B1048576,2,FALSE)', g).value).toBe(2);
    expect(evaluateFormula('MATCH("c",A1:A1048576,0)', g).value).toBe(3);
    expect(evaluateFormula('COUNTIF(A1:A1048576,"b")', g).value).toBe(1);
    expect(evaluateFormula('SUMIF(A1:A1048576,"c",B1:B1048576)', g).value).toBe(3);
    expect(evaluateFormula('XLOOKUP("a",A1:A1048576,B1:B1048576)', g).value).toBe(1);
    expect(evaluateFormula("HLOOKUP(1,A1:XFD1,1,FALSE)", grid({ "0,0": 1 })).value).toBe(1);
    expect(performance.now() - t0).toBeLessThan(1000);
  });

  it("a huge range with no used area fails closed instead of walking", () => {
    expect(() => clampRange({ row: 0, col: 0 }, { row: 1_048_575, col: 0 })).toThrow("#REF!");
    expect(clampRange({ row: 5, col: 2 }, { row: 0, col: 0 })).toEqual({ r1: 0, c1: 0, r2: 5, c2: 2 });
  });

  it("XMATCH over a wide range whose used area is narrower slices rows by the clamped width", () => {
    setUsedAreaProvider(() => ({ maxRow: 2, maxCol: 0 }));
    const g = grid({ "0,0": "x", "1,0": "y", "2,0": "z" });
    expect(evaluateFormula('XMATCH("z",A1:J200000)', g).value).toBe(3);
  });

  it("the used area belongs to the sheet being recalculated, not the active one; an unknown sheet is #REF!", () => {
    const sheets = [{ id: "s1", name: "Small" }, { id: "s2", name: "Big" }];
    expect(usedAreaSheet(sheets, undefined, "s2", "s1")?.name).toBe("Big");
    expect(usedAreaSheet(sheets, undefined, null, "s1")?.name).toBe("Small");
    expect(usedAreaSheet(sheets, "Big", "s1", "s1")?.name).toBe("Big");
    expect(usedAreaSheet(sheets, "Nope", "s1", "s1")).toBeUndefined();
  });
});

describe("INDEX bounds", () => {
  const g = grid({ "0,1": 10, "1,1": 20 });
  it("0, negative and non-numeric indexes are #VALUE!, never a cell outside the range", () => {
    expect(evaluateFormula("INDEX(B1:B2,0)", g).value).toBe("#VALUE!");
    expect(evaluateFormula("INDEX(B1:B2,-1)", g).value).toBe("#VALUE!");
    expect(evaluateFormula('INDEX(B1:B2,"abc")', g).value).toBe("#VALUE!");
    expect(evaluateFormula("INDEX(B1:B2,1,0)", g).value).toBe("#VALUE!");
    expect(evaluateFormula("INDEX(B1:B2,2)", g).value).toBe(20);
  });
});
