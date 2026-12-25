import { describe, it, expect, beforeEach } from "vitest";
import { useSheetStore } from "./sheetStore";
import { arrayFormulaEngine } from "../lib/arrayFormulas";
import { createSheet, generateSheetId } from "../lib/fileTypes";
import { markWorkbookTrusted, __resetExternalContentTrust } from "../lib/externalContentTrust";
import type { Sheet } from "../types";

// ADD-SHEET SPILL PROJECTION REGRESSION.
//
// Spill state is partitioned per sheet, and the store's `spillRanges` holds a
// projection of the ACTIVE sheet's partition only — it is what the grid draws
// and what write-protects a spilled cell. Every operation that changes the
// active sheet therefore has to re-project it: `setActiveSheet`, `deleteSheet`,
// `duplicateSheet`, `addImportedSheet` and `loadSheets` all did.
//
// `addSheet()` did not. It set `activeSheetId` to a brand-new blank sheet and
// left the PREVIOUS sheet's projection sitting in the store, so on the blank
// sheet the grid kept rendering that sheet's spill cells and kept refusing
// writes to them — cells that hold nothing at all on the sheet the user is
// looking at. Inserting a sheet from a spilling sheet is the single most
// ordinary way to hit it.

/**
 * A sheet carrying persisted spill state: an origin cell plus the cells marked
 * `spilledFrom` it — the shape `rebuildFromSheets()` consumes on load.
 */
function sheetWithSpill(name: string, origin: string, spilled: string[]): Sheet {
  const sheet = createSheet(generateSheetId(), name);
  sheet.cells.set(origin, { value: null, computedValue: 1 });
  for (const key of spilled) {
    sheet.cells.set(key, { value: null, spilledFrom: origin, computedValue: 2 });
  }
  return sheet;
}

const store = () => useSheetStore.getState();
const spillKeys = () => [...store().spillRanges.keys()].sort();
const spillCells = (source: string) =>
  [...(store().spillRanges.get(source)?.cells ?? [])].sort();

/** One sheet whose A1 spills down three rows. */
function spillingWorkbook(): Sheet {
  const spilling = sheetWithSpill("Forecast", "0,0", ["1,0", "2,0"]);
  store().loadSheets([spilling], [], 0, undefined, undefined, undefined, { trust: "trusted" });
  return spilling;
}

beforeEach(() => {
  __resetExternalContentTrust();
  markWorkbookTrusted();
});

describe("addSheet projects the NEW sheet's (empty) spill partition", () => {
  it("leaves no spill ranges on the blank sheet it just created", () => {
    spillingWorkbook();
    // Baseline: the spilling sheet really is projecting something.
    expect(spillKeys()).toEqual(["0,0"]);
    expect(spillCells("0,0")).toEqual(["1,0", "2,0"]);

    store().addSheet();

    // The blank sheet is active and holds nothing, so its projection is empty.
    expect(store().activeSheet().cells.size).toBe(0);
    expect(store().spillRanges.size).toBe(0);
  });

  it("stops write-protecting cells that are blank on the new sheet", () => {
    spillingWorkbook();
    const spillingId = store().activeSheetId;
    expect(arrayFormulaEngine.isSpilledCell(spillingId, "1,0")).toBe(true);

    store().addSheet();
    const blankId = store().activeSheetId;

    // Same coordinates, different sheet: nothing spills into them here.
    expect(arrayFormulaEngine.isSpilledCell(blankId, "1,0")).toBe(false);
    expect(arrayFormulaEngine.getSpillSource(blankId, "1,0")).toBeUndefined();
    expect(store().spillRanges.has("0,0")).toBe(false);
  });

  it("keeps the original sheet's partition intact and restores it on switch back", () => {
    const spilling = spillingWorkbook();

    store().addSheet();
    expect(store().spillRanges.size).toBe(0);

    store().setActiveSheet(spilling.id);

    // The old partition was projected away, never destroyed.
    expect(spillKeys()).toEqual(["0,0"]);
    expect(spillCells("0,0")).toEqual(["1,0", "2,0"]);
    expect(arrayFormulaEngine.isSpilledCell(spilling.id, "1,0")).toBe(true);
  });

  it("holds across repeated inserts from a spilling sheet", () => {
    const spilling = spillingWorkbook();

    store().addSheet();
    store().addSheet();
    store().addSheet();

    expect(store().sheets).toHaveLength(4);
    expect(store().spillRanges.size).toBe(0);

    store().setActiveSheet(spilling.id);
    expect(spillKeys()).toEqual(["0,0"]);
  });

  it("gives each new sheet its own partition, not a shared one", () => {
    spillingWorkbook();

    store().addSheet();
    const firstBlank = store().activeSheetId;
    store().addSheet();
    const secondBlank = store().activeSheetId;

    expect(firstBlank).not.toBe(secondBlank);
    expect(arrayFormulaEngine.getSpillRanges(firstBlank).size).toBe(0);
    expect(arrayFormulaEngine.getSpillRanges(secondBlank).size).toBe(0);
  });
});
