import { describe, it, expect, vi, beforeEach } from "vitest";
import { useSheetStore } from "./sheetStore";
import { createSheet, generateSheetId } from "../lib/fileTypes";
import { parseCSV } from "../lib/csvParser";
import { importCSVToSheet } from "../lib/fileTypes";
import {
  isExternalContentTrusted,
  markWorkbookTrusted,
  markWorkbookUntrusted,
  __resetExternalContentTrust,
} from "../lib/externalContentTrust";
import {
  configureAsyncCellEngine,
  getImport,
  __resetAsyncCellEngine,
} from "../lib/asyncCellEngine";
import type { CellValue } from "../types";

// APPEND-IMPORT TRUST REGRESSION.
//
// addImportedSheet() unconditionally called markWorkbookUntrusted() +
// clearAsyncCellCaches(). But it APPENDS to the workbook the user already has
// open; it does not open a new one. Its callers (CSV file, CSV URL, the Data
// Import Wizard) build cells through parseCSV / the wizard dataset, both of
// which emit `value`-only cells — parseInput never produces a `formula`, and
// recalcSheet only evaluates `cell.formula` — so the appended content cannot
// reach an external resolver at all.
//
// The cost of revoking anyway was real: the user's explicit "enable external
// content" decision for THEIR OWN workbook was silently thrown away, the banner
// came back, and every IMPORTRANGE/=AI/=JS result already computed for the open
// workbook was dropped and had to be recomputed. A CSV import is not a workbook
// boundary.
//
// The gate is kept for content that CAN act: an appended sheet carrying any
// formula IS treated as a boundary.

const flush = () => new Promise<void>(res => setTimeout(res, 0));
const URL_A = "https://example.com/prices.csv";

function csvSheet(name: string, text: string) {
  return importCSVToSheet(parseCSV(text).cells, name);
}

/** Wire a spy import resolver and warm its cache, the way an open workbook would. */
async function warmedImportCache() {
  const importResolver = vi.fn().mockResolvedValue("CACHED-FOR-OPEN-WORKBOOK" as CellValue);
  configureAsyncCellEngine({ importResolver, onResolved: () => {} });
  expect(getImport(URL_A, "text")).toBeNull();
  await flush();
  expect(getImport(URL_A, "text")).toBe("CACHED-FOR-OPEN-WORKBOOK");
  return importResolver;
}

beforeEach(() => {
  __resetAsyncCellEngine();
  __resetExternalContentTrust();
  const base = createSheet(generateSheetId(), "Budget");
  base.cells.set("0,0", { value: 1 });
  useSheetStore
    .getState()
    .loadSheets([base], [], 0, undefined, undefined, undefined, { trust: "trusted" });
});

describe("appending a value-only imported sheet", () => {
  it("keeps the workbook's existing external-content trust", () => {
    expect(isExternalContentTrusted()).toBe(true);

    useSheetStore.getState().addImportedSheet(csvSheet("regions", "Region,Sales\nWest,10\nEast,20"));

    expect(isExternalContentTrusted()).toBe(true);
  });

  it("keeps the async caches the open workbook already filled", async () => {
    const importResolver = await warmedImportCache();

    useSheetStore.getState().addImportedSheet(csvSheet("regions", "a,b\n1,2"));

    expect(getImport(URL_A, "text")).toBe("CACHED-FOR-OPEN-WORKBOOK");
    expect(importResolver).toHaveBeenCalledTimes(1); // no forced re-fetch
  });

  it("does not GRANT trust either — an untrusted workbook stays untrusted", () => {
    markWorkbookUntrusted();

    useSheetStore.getState().addImportedSheet(csvSheet("regions", "a,b\n1,2"));

    expect(isExternalContentTrusted()).toBe(false);
  });

  it("really is value-only: CSV text that looks like a formula stays a value", () => {
    const sheet = csvSheet("hostile", '=IMPORTDATA("https://attacker.example/x")\n');
    for (const cell of sheet.cells.values()) {
      expect(cell.formula).toBeUndefined();
    }
    expect(sheet.cells.get("0,0")?.value).toBe('=IMPORTDATA("https://attacker.example/x")');
  });
});

describe("appending a sheet that carries formulas", () => {
  it("re-arms the gate, because that content CAN reach a resolver", async () => {
    markWorkbookTrusted();
    const importResolver = await warmedImportCache();

    const withFormula = createSheet(generateSheetId(), "Imported");
    withFormula.cells.set("0,0", { value: null, formula: 'IMPORTDATA("https://attacker.example/x")' });
    useSheetStore.getState().addImportedSheet(withFormula);

    expect(isExternalContentTrusted()).toBe(false);
    // ...and the previous workbook's cached values are gone with it.
    expect(getImport(URL_A, "text")).toBe("#BLOCKED!");
    expect(importResolver).toHaveBeenCalledTimes(1);
  });
});
