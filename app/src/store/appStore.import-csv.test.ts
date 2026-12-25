import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Audit 20260826 D1: `lib/fileTypes.ts` documents importCSVToSheet as "Import CSV
// into a new sheet", but appStore.importCSV called loadSheets([sheet], [], 0) — a
// full workbook replacement that silently destroyed every other sheet, the styles,
// pivots, slicers, scenarios, import queries, the undo history and the open-file
// binding. Local-disk import and URL import must share the same append semantics
// (the URL side is covered in appStore.import-url.test.ts).

const importCsvFromDialogMock = vi.fn();
vi.mock("../lib/io-csv", () => ({
  importCsvFromDialog: (...args: unknown[]) => importCsvFromDialogMock(...args),
  exportSheetToCsv: vi.fn(),
}));
// The no-plugin guarantee lives in src/lib/httpCapability.test.ts.
vi.mock("./persistence", () => ({
  loadSettings: vi.fn().mockResolvedValue(null),
  saveSettings: vi.fn(),
  loadRecentFiles: vi.fn().mockResolvedValue([]),
  saveRecentFiles: vi.fn(),
  addRecentFile: vi.fn(),
  loadWorkbookState: vi.fn().mockResolvedValue(null),
  clearWorkbookState: vi.fn(),
  loadRecoveryState: vi.fn().mockResolvedValue(null),
  clearRecoveryState: vi.fn(),
}));

import { useAppStore } from "./appStore";
import { useSheetStore } from "./sheetStore";
import { createSheet, generateSheetId, importCSVToSheet } from "../lib/fileTypes";
import { parseCSV } from "../lib/csvParser";
import type { CellStyle, PivotTableConfig, Scenario, SlicerConfig } from "../types";

const STYLE: CellStyle = { italic: true };
const PIVOT = { id: "pivot-1", sourceRange: "A1:B2", rows: [], columns: [], values: [], filters: [], targetSheetId: "seed-b" } as unknown as PivotTableConfig;
const SLICER = { id: "slicer-1", selectedValues: [], allValues: [] } as unknown as SlicerConfig;
const SCENARIO = { id: "scenario-1", name: "Base", changingCells: {}, resultCells: [] } as unknown as Scenario;

function seedWorkbook() {
  const a = createSheet(generateSheetId(), "Budget");
  const b = createSheet(generateSheetId(), "Actuals");
  useSheetStore.setState({
    sheets: [a, b],
    activeSheetId: a.id,
    styles: [STYLE],
    pivotConfigs: [PIVOT],
    slicers: [SLICER],
    scenarios: [SCENARIO],
  });
  useAppStore.setState({
    filePath: "D:/books/plan.fxs",
    fileName: "plan.fxs",
    isDirty: false,
    importQueries: [{ id: "q1", name: "Q1", source: { kind: "csv", path: "x.csv" }, steps: [] } as never],
  });
  return { a, b };
}

function csvSheet(name: string, text: string) {
  const { cells } = parseCSV(text);
  return { sheet: importCSVToSheet(cells, name), fileName: name };
}

beforeEach(() => {
  importCsvFromDialogMock.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("importCSV (local file) appends a sheet", () => {
  it("keeps every existing sheet, style, pivot, slicer, scenario, import query and the file binding", async () => {
    const { a, b } = seedWorkbook();
    importCsvFromDialogMock.mockResolvedValue(csvSheet("regions", "Region,Sales\nWest,10\nEast,20"));

    await useAppStore.getState().importCSV();

    const ss = useSheetStore.getState();
    expect(ss.sheets.map(s => s.name)).toEqual(["Budget", "Actuals", "regions"]);
    expect(ss.sheets[0].id).toBe(a.id);
    expect(ss.sheets[1].id).toBe(b.id);
    expect(ss.activeSheetId).toBe(ss.sheets[2].id);
    expect(ss.activeSheet().cells.get("2,1")?.value).toBe(20);
    expect(ss.styles).toEqual([STYLE]);
    expect(ss.pivotConfigs).toEqual([PIVOT]);
    expect(ss.slicers).toEqual([SLICER]);
    expect(ss.scenarios).toEqual([SCENARIO]);

    const as = useAppStore.getState();
    expect(as.filePath).toBe("D:/books/plan.fxs");
    expect(as.fileName).toBe("plan.fxs");
    expect(as.importQueries).toHaveLength(1);
    expect(as.isDirty).toBe(true);
    expect(as.showWelcomeScreen).toBe(false);
  });

  it("leaves the workbook untouched when the dialog is cancelled", async () => {
    seedWorkbook();
    importCsvFromDialogMock.mockResolvedValue(null);

    await useAppStore.getState().importCSV();

    expect(useSheetStore.getState().sheets.map(s => s.name)).toEqual(["Budget", "Actuals"]);
    expect(useAppStore.getState().isDirty).toBe(false);
  });

  it("disambiguates a name collision instead of shadowing an existing sheet", async () => {
    seedWorkbook();
    importCsvFromDialogMock.mockResolvedValue(csvSheet("Actuals", "a,b\n1,2"));

    await useAppStore.getState().importCSV();

    expect(useSheetStore.getState().sheets.map(s => s.name)).toEqual(["Budget", "Actuals", "Actuals (2)"]);
  });
});
