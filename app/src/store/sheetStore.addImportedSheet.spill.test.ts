import { describe, it, expect, beforeEach } from "vitest";
import { useSheetStore } from "./sheetStore";
import { createSheet, generateSheetId } from "../lib/fileTypes";
import { markWorkbookTrusted, __resetExternalContentTrust } from "../lib/externalContentTrust";
import type { Sheet } from "../types";

// SPILL-PROTECTION REGRESSION.
//
// addImportedSheet() called `arrayFormulaEngine.rebuildFromSheet(added)` with the
// newly appended sheet only. rebuildFromSheet() CLEARS the engine-global spill
// maps before repopulating them, so that single call wiped the spill ranges of
// every sheet already in the workbook. After importing a CSV, the cells that
// SEQUENCE/UNIQUE/SORT had spilled into on the user's existing sheets stopped
// being tracked: they were no longer reported in spillRanges, so the UI stopped
// showing them as protected and edits that must be refused as #SPILL! conflicts
// went through instead. Silent data loss on an operation the user thought only
// appended a sheet.
//
// Spill state is now partitioned by sheet id and `spillRanges` projects the
// ACTIVE sheet only (see sheetStore.multiSheetSpill.test.ts), so "every prior
// sheet is still tracked" is asserted by switching to each sheet in turn.

/**
 * A sheet carrying persisted spill state: an origin cell plus the cells marked
 * `spilledFrom` it. Deliberately WITHOUT a live array formula — `spilledFrom`
 * markers are exactly the input `rebuildFromSheet()` consumes when a workbook is
 * loaded from disk, so this fixture isolates the tracking bug from the separate
 * question of what a recalc would re-spill.
 */
function sheetWithSpill(name: string, origin: string, spilled: string[]): Sheet {
  const sheet = createSheet(generateSheetId(), name);
  sheet.cells.set(origin, { value: null, computedValue: 1 });
  for (const key of spilled) {
    sheet.cells.set(key, { value: null, spilledFrom: origin, computedValue: 2 });
  }
  return sheet;
}

beforeEach(() => {
  __resetExternalContentTrust();
  markWorkbookTrusted(); // the pre-existing workbook is the user's own
});

/** The active sheet's tracked spill sources. */
const spillKeys = () => [...useSheetStore.getState().spillRanges.keys()].sort();

describe("addImportedSheet spill state", () => {
  it("keeps every prior sheet's spill protection and adds the imported sheet's", () => {
    const first = sheetWithSpill("Budget", "0,0", ["1,0", "2,0"]);
    const second = sheetWithSpill("Forecast", "0,3", ["0,4"]);
    useSheetStore
      .getState()
      .loadSheets([first, second], [], 0, undefined, undefined, undefined, { trust: "trusted" });

    expect(spillKeys()).toEqual(["0,0"]); // active sheet is Budget

    const imported = sheetWithSpill("Imported", "5,5", ["6,5"]);
    useSheetStore.getState().addImportedSheet(imported);

    // The import is active and tracked...
    expect(spillKeys()).toEqual(["5,5"]);
    expect(useSheetStore.getState().spillRanges.get("5,5")?.cells).toEqual(["6,5"]);

    // ...and every sheet that was already open kept its OWN protection. This is
    // the assertion that failed before the fix (only the import survived).
    useSheetStore.getState().setActiveSheet(first.id);
    expect(spillKeys()).toEqual(["0,0"]);
    expect(useSheetStore.getState().spillRanges.get("0,0")?.cells.sort()).toEqual(["1,0", "2,0"]);

    useSheetStore.getState().setActiveSheet(second.id);
    expect(spillKeys()).toEqual(["0,3"]);
    expect(useSheetStore.getState().spillRanges.get("0,3")?.cells).toEqual(["0,4"]);
  });

  it("still tracks prior spills when the imported sheet has none of its own", () => {
    const first = sheetWithSpill("Budget", "0,0", ["1,0", "2,0"]);
    useSheetStore
      .getState()
      .loadSheets([first], [], 0, undefined, undefined, undefined, { trust: "trusted" });

    const plain = createSheet(generateSheetId(), "Plain CSV");
    plain.cells.set("0,0", { value: "header" });
    useSheetStore.getState().addImportedSheet(plain);

    expect(spillKeys()).toEqual([]); // the plain CSV sheet has no spills

    useSheetStore.getState().setActiveSheet(first.id);
    expect(spillKeys()).toEqual(["0,0"]);
    expect(useSheetStore.getState().spillRanges.get("0,0")?.cells.sort()).toEqual(["1,0", "2,0"]);
  });

  it("appends rather than replacing, and disambiguates a colliding name", () => {
    const first = sheetWithSpill("Data", "0,0", ["1,0"]);
    useSheetStore
      .getState()
      .loadSheets([first], [], 0, undefined, undefined, undefined, { trust: "trusted" });

    const clash = createSheet(generateSheetId(), "Data");
    const name = useSheetStore.getState().addImportedSheet(clash);

    expect(name).toBe("Data (2)");
    expect(useSheetStore.getState().sheets.map(s => s.name)).toEqual(["Data", "Data (2)"]);

    useSheetStore.getState().setActiveSheet(first.id);
    expect(useSheetStore.getState().spillRanges.has("0,0")).toBe(true);
  });
});
