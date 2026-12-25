import { describe, it, expect, beforeEach } from "vitest";
import { useSheetStore } from "./sheetStore";
import { createSheet, generateSheetId } from "../lib/fileTypes";
import { datasetToSheet, type ImportDataset } from "../lib/dataImport";
import { isExternalContentTrusted, markWorkbookTrusted, __resetExternalContentTrust } from "../lib/externalContentTrust";
import type { CellStyle, PivotTableConfig, Scenario, SlicerConfig } from "../types";

// DATA IMPORT WIZARD REGRESSION.
//
// App.tsx's `onComplete` handler built a sheet from the finished dataset and
// called `loadSheets([importedSheet], [], 0)`. loadSheets REPLACES the workbook:
// finishing the wizard silently destroyed every other sheet, the style table,
// pivot configs, slicers, scenarios and the undo history — for an action whose
// entire stated effect is "import this dataset". The CSV and URL import paths
// were fixed to append; the wizard was left behind on the destructive call.
//
// This exercises the exact code path App.tsx now runs: `datasetToSheet` (the
// dataset→sheet conversion lifted out of the JSX so it is reachable from a test)
// followed by the store's append API. The JSX wiring itself — that `onComplete`
// calls these two — is not covered here; vitest runs in a `node` environment
// with no DOM renderer.

const STYLE: CellStyle = { bold: true };
const PIVOT = { id: "pivot-1", sourceRange: "A1:B2", rows: [], columns: [], values: [], filters: [] } as unknown as PivotTableConfig;
const SLICER = { id: "slicer-1", selectedValues: [], allValues: [] } as unknown as SlicerConfig;
const SCENARIO = { id: "scenario-1", name: "Base", changingCells: {}, resultCells: [] } as unknown as Scenario;

const DATASET: ImportDataset = {
  sourceName: "quarterly",
  headers: ["Region", "Sales"],
  rows: [
    ["West", 10],
    ["East", null],   // null must not create a cell
    ["North", ""],    // neither must an empty string
    ["South", 40],
  ],
};

function seedWorkbook() {
  const budget = createSheet(generateSheetId(), "Budget");
  budget.cells.set("0,0", { value: "Opening balance" });
  budget.cells.set("0,1", { value: 1234 });
  const actuals = createSheet(generateSheetId(), "Actuals");
  actuals.cells.set("3,3", { value: "keep me" });
  useSheetStore
    .getState()
    .loadSheets([budget, actuals], [STYLE], 0, [PIVOT], [SLICER], [SCENARIO], { trust: "trusted" });
  return { budget, actuals };
}

/** Exactly what App.tsx's wizard `onComplete` now does. */
function completeWizard(dataset: ImportDataset): string {
  return useSheetStore.getState().addImportedSheet(datasetToSheet(dataset));
}

beforeEach(() => {
  __resetExternalContentTrust();
  markWorkbookTrusted();
});

describe("Data Import Wizard completion appends instead of replacing", () => {
  it("keeps every existing sheet, style, pivot, slicer and scenario", () => {
    const { budget, actuals } = seedWorkbook();

    const name = completeWizard(DATASET);

    const s = useSheetStore.getState();
    expect(name).toBe("quarterly");
    expect(s.sheets.map(sh => sh.name)).toEqual(["Budget", "Actuals", "quarterly"]);
    expect(s.sheets[0].id).toBe(budget.id);
    expect(s.sheets[1].id).toBe(actuals.id);
    expect(s.styles).toEqual([STYLE]);
    expect(s.pivotConfigs).toEqual([PIVOT]);
    expect(s.slicers).toEqual([SLICER]);
    expect(s.scenarios).toEqual([SCENARIO]);
  });

  it("keeps the pre-existing sheets' cell data intact", () => {
    const { budget, actuals } = seedWorkbook();

    completeWizard(DATASET);

    const s = useSheetStore.getState();
    s.setActiveSheet(budget.id);
    expect(s.activeSheet().cells.get("0,0")?.value).toBe("Opening balance");
    expect(s.activeSheet().cells.get("0,1")?.value).toBe(1234);
    useSheetStore.getState().setActiveSheet(actuals.id);
    expect(useSheetStore.getState().activeSheet().cells.get("3,3")?.value).toBe("keep me");
  });

  it("makes the imported sheet active with the dataset written into it", () => {
    seedWorkbook();

    completeWizard(DATASET);

    const s = useSheetStore.getState();
    expect(s.activeSheet().name).toBe("quarterly");
    const cells = s.activeSheet().cells;
    expect(cells.get("0,0")?.value).toBe("Region");
    expect(cells.get("0,1")?.value).toBe("Sales");
    expect(cells.get("1,0")?.value).toBe("West");
    expect(cells.get("1,1")?.value).toBe(10);
    expect(cells.get("4,1")?.value).toBe(40);
    // Empty inputs stay empty rather than becoming blank cells.
    expect(cells.has("2,1")).toBe(false);
    expect(cells.has("3,1")).toBe(false);
  });

  it("disambiguates a name that collides with an existing sheet", () => {
    seedWorkbook();

    const name = completeWizard({ ...DATASET, sourceName: "Actuals" });

    expect(name).toBe("Actuals (2)");
    expect(useSheetStore.getState().sheets.map(sh => sh.name)).toEqual(["Budget", "Actuals", "Actuals (2)"]);
  });

  it("produces value-only cells, so the workbook's trust decision survives", () => {
    seedWorkbook();

    const sheet = datasetToSheet({ ...DATASET, rows: [['=AI("leak")', "=JS(1)"]] });
    for (const cell of sheet.cells.values()) expect(cell.formula).toBeUndefined();

    completeWizard({ ...DATASET, rows: [['=AI("leak")', "=JS(1)"]] });
    expect(isExternalContentTrusted()).toBe(true);
  });

  it("falls back to a usable sheet name when the source has none", () => {
    seedWorkbook();
    expect(completeWizard({ ...DATASET, sourceName: "" })).toBe("Import");
  });
});
