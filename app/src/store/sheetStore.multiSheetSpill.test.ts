import { describe, it, expect, beforeEach } from "vitest";
import { useSheetStore } from "./sheetStore";
import { createSheet, generateSheetId } from "../lib/fileTypes";
import { markWorkbookTrusted, __resetExternalContentTrust } from "../lib/externalContentTrust";
import type { Sheet } from "../types";

// MULTI-SHEET SPILL COLLISION REGRESSION.
//
// Spill bookkeeping lived in ONE engine-global pair of maps keyed by cell
// coordinate alone ("0,0"), with no sheet in the key. Every real workbook has
// the same coordinates on every sheet, so two sheets that each spill from A1 —
// the single most likely place to put a SEQUENCE/UNIQUE/SORT — collided:
//
//   • rebuildFromSheets() wrote `spillRanges.set("0,0", …)` once per sheet, so
//     the LAST sheet processed silently overwrote every earlier sheet's range;
//   • the reverse index merged both sheets' spilled cells, so isSpilledCell()
//     answered "yes" on Sheet1 for a cell only Sheet2 spills into (and the
//     converse after a rebuild), mis-reporting protection in both directions;
//   • clearing or re-spilling A1 on one sheet mutated the entry the OTHER
//     sheet's cells pointed at.
//
// Spill state is now per sheet, keyed by sheet id, and the store's `spillRanges`
// (what the grid renders) exposes the ACTIVE sheet only.

/**
 * A sheet carrying persisted spill state: an origin cell plus the cells marked
 * `spilledFrom` it — exactly the shape `rebuildFromSheets()` consumes when a
 * workbook is loaded from disk.
 */
function sheetWithSpill(name: string, origin: string, spilled: string[]): Sheet {
  const sheet = createSheet(generateSheetId(), name);
  sheet.cells.set(origin, { value: null, computedValue: 1 });
  for (const key of spilled) {
    sheet.cells.set(key, { value: null, spilledFrom: origin, computedValue: 2 });
  }
  return sheet;
}

/** Two sheets whose spill sources are BOTH A1, spilling in different directions. */
function twoCollidingSheets() {
  const down = sheetWithSpill("Down", "0,0", ["1,0", "2,0"]);   // A1 spills 3 rows
  const across = sheetWithSpill("Across", "0,0", ["0,1"]);       // A1 spills 2 cols
  useSheetStore
    .getState()
    .loadSheets([down, across], [], 0, undefined, undefined, undefined, { trust: "trusted" });
  return { down, across };
}

const spillKeys = () => [...useSheetStore.getState().spillRanges.keys()].sort();
const spillCells = (source: string) =>
  [...(useSheetStore.getState().spillRanges.get(source)?.cells ?? [])].sort();

beforeEach(() => {
  __resetExternalContentTrust();
  markWorkbookTrusted();
});

describe("spill state is per sheet, not per coordinate", () => {
  it("exposes only the ACTIVE sheet's ranges when both sheets spill from A1", () => {
    twoCollidingSheets();

    // Active sheet is "Down": its own 3-row spill, not the other sheet's.
    expect(spillKeys()).toEqual(["0,0"]);
    expect(spillCells("0,0")).toEqual(["1,0", "2,0"]);
  });

  it("swaps the reported ranges and the protection answers on a sheet switch", () => {
    const { down, across } = twoCollidingSheets();
    const store = () => useSheetStore.getState();

    expect(store().isSpilledCell("2,0")).toBe(true);   // Down's third row
    expect(store().isSpilledCell("0,1")).toBe(false);  // belongs to Across only

    store().setActiveSheet(across.id);

    expect(spillCells("0,0")).toEqual(["0,1"]);
    expect(store().isSpilledCell("0,1")).toBe(true);
    expect(store().isSpilledCell("2,0")).toBe(false);  // Down's cell is not protected here
    expect(store().getSpillRange("0,0")?.cells).toEqual(["0,1"]);

    store().setActiveSheet(down.id);

    expect(spillCells("0,0")).toEqual(["1,0", "2,0"]);
    expect(store().getSpillRange("0,0")?.rows).toBe(3);
  });

  it("re-spilling A1 on one sheet leaves the other sheet's A1 spill intact", () => {
    const { down, across } = twoCollidingSheets();
    const store = () => useSheetStore.getState();

    store().setActiveSheet(across.id);
    store().updateSpillRange("0,0", [[1, 2, 3, 4]]); // Across now spills 4 columns

    expect(spillCells("0,0")).toEqual(["0,1", "0,2", "0,3"]);

    store().setActiveSheet(down.id);
    expect(spillCells("0,0")).toEqual(["1,0", "2,0"]);
    expect(store().isSpilledCell("0,3")).toBe(false);
  });

  it("clearing A1's spill on one sheet leaves the other sheet's A1 spill intact", () => {
    const { down, across } = twoCollidingSheets();
    const store = () => useSheetStore.getState();

    store().setActiveSheet(across.id);
    store().clearSpillRange("0,0");
    expect(spillKeys()).toEqual([]);
    expect(store().isSpilledCell("0,1")).toBe(false);

    store().setActiveSheet(down.id);
    expect(spillCells("0,0")).toEqual(["1,0", "2,0"]);
    expect(store().isSpilledCell("1,0")).toBe(true);
  });

  it("deleting a sheet drops only that sheet's spill state", () => {
    const { down, across } = twoCollidingSheets();
    const store = () => useSheetStore.getState();

    store().deleteSheet(across.id);

    expect(store().sheets.map(s => s.name)).toEqual(["Down"]);
    expect(store().activeSheetId).toBe(down.id);
    expect(spillCells("0,0")).toEqual(["1,0", "2,0"]);
    expect(store().isSpilledCell("0,1")).toBe(false); // the deleted sheet's cell
  });

  it("duplicating a sheet gives the copy its own independent spill state", () => {
    const { down } = twoCollidingSheets();
    const store = () => useSheetStore.getState();

    store().duplicateSheet(down.id);
    const clone = store().sheets.find(s => s.name === "Down (Copy)")!;
    expect(store().activeSheetId).toBe(clone.id);
    expect(spillCells("0,0")).toEqual(["1,0", "2,0"]); // the copy is tracked too

    store().clearSpillRange("0,0");
    expect(spillKeys()).toEqual([]);

    store().setActiveSheet(down.id);
    expect(spillCells("0,0")).toEqual(["1,0", "2,0"]); // original untouched
  });

  it("keeps every sheet's own state through an append-import", () => {
    const { down, across } = twoCollidingSheets();
    const store = () => useSheetStore.getState();

    const imported = sheetWithSpill("Imported", "0,0", ["1,0", "1,1"]);
    store().addImportedSheet(imported);

    // Active sheet is the import: its ranges, and only its ranges.
    expect(spillCells("0,0")).toEqual(["1,0", "1,1"]);

    store().setActiveSheet(across.id);
    expect(spillCells("0,0")).toEqual(["0,1"]);

    store().setActiveSheet(down.id);
    expect(spillCells("0,0")).toEqual(["1,0", "2,0"]);
  });

  it("keeps every sheet's own state through a full recalc", () => {
    const { down, across } = twoCollidingSheets();
    const store = () => useSheetStore.getState();

    store().recalcAll();

    expect(spillCells("0,0")).toEqual(["1,0", "2,0"]);
    store().setActiveSheet(across.id);
    expect(spillCells("0,0")).toEqual(["0,1"]);
  });

  it("keeps sheets with DIFFERENT spill sources separated too", () => {
    const a = sheetWithSpill("A", "0,0", ["1,0"]);
    const b = sheetWithSpill("B", "5,5", ["6,5"]);
    useSheetStore
      .getState()
      .loadSheets([a, b], [], 0, undefined, undefined, undefined, { trust: "trusted" });

    expect(spillKeys()).toEqual(["0,0"]);
    expect(useSheetStore.getState().isSpilledCell("6,5")).toBe(false);

    useSheetStore.getState().setActiveSheet(b.id);
    expect(spillKeys()).toEqual(["5,5"]);
    expect(useSheetStore.getState().isSpilledCell("1,0")).toBe(false);
  });
});
