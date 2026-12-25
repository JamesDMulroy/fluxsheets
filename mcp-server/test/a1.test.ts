import { describe, expect, it } from "vitest";
import { colToLetter, letterToCol, parseCell, parseRange, toA1 } from "../src/a1.js";

describe("a1 helpers", () => {
  it("colToLetter / letterToCol round-trip", () => {
    for (const c of [0, 1, 25, 26, 27, 51, 52, 701, 702]) {
      expect(letterToCol(colToLetter(c))).toBe(c);
    }
    expect(colToLetter(0)).toBe("A");
    expect(colToLetter(25)).toBe("Z");
    expect(colToLetter(26)).toBe("AA");
    expect(letterToCol("A")).toBe(0);
    expect(letterToCol("AA")).toBe(26);
  });

  it("parseCell parses A1 to 0-based row/col", () => {
    expect(parseCell("A1")).toEqual({ row: 0, col: 0 });
    expect(parseCell("B7")).toEqual({ row: 6, col: 1 });
    expect(parseCell("aa10")).toEqual({ row: 9, col: 26 });
  });

  it("parseCell rejects garbage", () => {
    expect(() => parseCell("A")).toThrow();
    expect(() => parseCell("1")).toThrow();
    expect(() => parseCell("A1:B2")).toThrow();
    expect(() => parseCell("$A$1")).toThrow();
  });

  it("parseRange normalizes and parses single cells", () => {
    expect(parseRange("A1:C5")).toEqual({ startRow: 0, startCol: 0, endRow: 4, endCol: 2 });
    // Reversed bounds get normalized.
    expect(parseRange("C5:A1")).toEqual({ startRow: 0, startCol: 0, endRow: 4, endCol: 2 });
    expect(parseRange("B2")).toEqual({ startRow: 1, startCol: 1, endRow: 1, endCol: 1 });
  });

  it("toA1 inverts parseCell", () => {
    expect(toA1(6, 1)).toBe("B7");
    expect(toA1(0, 26)).toBe("AA1");
  });

  it("parseRange rejects ranges above the cell-area cap (DoS guard)", () => {
    // Past the sheet's rows the bounds check rejects first (the old expectation named the wrong check).
    expect(() => parseRange("A1:Z100000000")).toThrow(/range out of bounds/);
    // Inside the sheet but over the 1e6-cell cap: the area check rejects it instead of densifying it.
    expect(() => parseRange("A1:Z100000")).toThrow(/range too large/);
    // A range exactly at the 1e6 cap is accepted (1000 rows x 1000 cols).
    expect(() => parseRange("A1:ALL1000")).not.toThrow();
  });
});
