import { describe, it, expect } from "vitest";
import {
  colToLetter,
  letterToCol,
  cellKey,
  parseKey,
  parseA1,
  toA1,
  parseA1Range,
  selectionToA1Range,
  cellEntriesInRange,
} from "./cellUtils";
import type { Cell } from "../types";

describe("colToLetter (0-based -> letters)", () => {
  it("0 -> A", () => expect(colToLetter(0)).toBe("A"));
  it("25 -> Z", () => expect(colToLetter(25)).toBe("Z"));
  it("26 -> AA", () => expect(colToLetter(26)).toBe("AA"));
  it("27 -> AB", () => expect(colToLetter(27)).toBe("AB"));
  it("701 -> ZZ", () => expect(colToLetter(701)).toBe("ZZ"));
  it("702 -> AAA", () => expect(colToLetter(702)).toBe("AAA"));
});

describe("letterToCol (letters -> 0-based)", () => {
  it("A -> 0", () => expect(letterToCol("A")).toBe(0));
  it("Z -> 25", () => expect(letterToCol("Z")).toBe(25));
  it("AA -> 26", () => expect(letterToCol("AA")).toBe(26));
  it("AB -> 27", () => expect(letterToCol("AB")).toBe(27));
  it("ZZ -> 701", () => expect(letterToCol("ZZ")).toBe(701));
  it("AAA -> 702", () => expect(letterToCol("AAA")).toBe(702));
});

describe("colToLetter / letterToCol round-trip", () => {
  it("is identity for a sample of indices", () => {
    for (const c of [0, 1, 25, 26, 51, 100, 701, 702, 1000]) {
      expect(letterToCol(colToLetter(c))).toBe(c);
    }
  });
});

describe("cellKey / parseKey", () => {
  it("cellKey formats row,col", () => expect(cellKey(3, 7)).toBe("3,7"));
  it("parseKey round-trips", () => {
    expect(parseKey("3,7")).toEqual({ row: 3, col: 7 });
  });
  it("parseKey handles large indices", () => {
    expect(parseKey("100,260")).toEqual({ row: 100, col: 260 });
  });
});

describe("parseA1", () => {
  it("A1 -> row 0 col 0", () => {
    expect(parseA1("A1")).toEqual({ row: 0, col: 0, absRow: false, absCol: false });
  });
  it("B2 -> row 1 col 1", () => {
    expect(parseA1("B2")).toEqual({ row: 1, col: 1, absRow: false, absCol: false });
  });
  it("AA10 -> row 9 col 26", () => {
    expect(parseA1("AA10")).toEqual({ row: 9, col: 26, absRow: false, absCol: false });
  });
  it("absolute $A$1", () => {
    expect(parseA1("$A$1")).toEqual({ row: 0, col: 0, absRow: true, absCol: true });
  });
  it("mixed $A1 (abs col only)", () => {
    expect(parseA1("$A1")).toEqual({ row: 0, col: 0, absRow: false, absCol: true });
  });
  it("lowercase ref is accepted", () => {
    expect(parseA1("c3")).toEqual({ row: 2, col: 2, absRow: false, absCol: false });
  });
  it("invalid ref returns null", () => {
    expect(parseA1("notaref")).toBeNull();
  });
  it("missing row number returns null", () => {
    expect(parseA1("A")).toBeNull();
  });
});

describe("toA1", () => {
  it("0,0 -> A1", () => expect(toA1(0, 0)).toBe("A1"));
  it("1,1 -> B2", () => expect(toA1(1, 1)).toBe("B2"));
  it("9,26 -> AA10", () => expect(toA1(9, 26)).toBe("AA10"));
});

describe("parseA1 / toA1 round-trip", () => {
  it("is identity for several refs", () => {
    for (const [r, c] of [[0, 0], [1, 1], [9, 26], [99, 701]] as const) {
      const parsed = parseA1(toA1(r, c));
      expect(parsed).not.toBeNull();
      expect(parsed!.row).toBe(r);
      expect(parsed!.col).toBe(c);
    }
  });
});

describe("parseA1Range", () => {
  it("A1:B10 parses to selection", () => {
    expect(parseA1Range("A1:B10")).toEqual({
      start: { row: 0, col: 0 },
      end: { row: 9, col: 1 },
    });
  });
  it("is case-insensitive and trims", () => {
    expect(parseA1Range("  a1:c3  ")).toEqual({
      start: { row: 0, col: 0 },
      end: { row: 2, col: 2 },
    });
  });
  it("rejects a non-range string", () => {
    expect(parseA1Range("A1")).toBeNull();
  });
  it("rejects junk", () => {
    expect(parseA1Range("hello")).toBeNull();
  });
});

describe("selectionToA1Range", () => {
  it("round-trips with parseA1Range", () => {
    const sel = { start: { row: 0, col: 0 }, end: { row: 9, col: 1 } };
    expect(selectionToA1Range(sel)).toBe("A1:B10");
    expect(parseA1Range(selectionToA1Range(sel))).toEqual(sel);
  });
});

// Regression for B4: the REST get_cells endpoint ignored its `range` param and returned
// EVERY cell in the sheet. cellEntriesInRange (which get_cells now delegates to) must
// only return cells inside the requested range.
describe("cellEntriesInRange (B4 get_cells range filter)", () => {
  const c = (value: Cell["value"], formula?: string, computedValue?: Cell["value"]): Cell =>
    ({ value, ...(formula ? { formula } : {}), ...(computedValue !== undefined ? { computedValue } : {}) }) as Cell;
  const cells = new Map<string, Cell>([
    [cellKey(0, 0), c("A1")],            // A1
    [cellKey(1, 1), c(null, "=1+1", 2)], // B2 (formula)
    [cellKey(4, 4), c("E5")],            // E5 — outside A1:C3
    [cellKey(9, 0), c("A10")],           // A10 — outside
  ]);

  it("returns only cells inside the requested range", () => {
    const out = cellEntriesInRange(cells, "A1:C3");
    const refs = out.map((e) => e.ref).sort();
    expect(refs).toEqual(["A1", "B2"]);
    expect(out.find((e) => e.ref === "E5")).toBeUndefined();
  });

  it("surfaces the computed value for a formula cell", () => {
    const out = cellEntriesInRange(cells, "B2:B2");
    expect(out).toHaveLength(1);
    expect(out[0].formula).toBe("=1+1");
    expect(out[0].computedValue).toBe(2);
  });

  it("supports a single-cell ref and rejects garbage", () => {
    expect(cellEntriesInRange(cells, "A1").map((e) => e.ref)).toEqual(["A1"]);
    expect(cellEntriesInRange(cells, "")).toEqual([]);
    expect(cellEntriesInRange(cells, "not-a-range")).toEqual([]);
  });

  it("does NOT return the whole sheet for a small range (the bug)", () => {
    expect(cellEntriesInRange(cells, "A1:A1")).toHaveLength(1);
  });
});
