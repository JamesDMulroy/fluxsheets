import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Call-site routing test for the SSRF-transport correction: importCSVFromURL
// must fetch through lib/publicFetch (→ the SSRF-hardened `fetch_public_text`
// Rust command), NOT through netFetch/tauri-plugin-http.
//
// Correction to this file's earlier premise: it asserted netFetch as the correct
// transport "because the CSP blocks arbitrary hosts". CSP was never the control
// here — plugin-http issues the request from the Rust process, entirely outside
// WebView CSP enforcement, and applies no address policy, so a pasted URL could
// reach loopback, RFC1918 and cloud-metadata endpoints. The guard now lives in
// src-tauri/src/webfetch.rs; see lib/publicFetch.test.ts for the policy itself.
//
// Plus the workbook-preservation contract (audit 20260826 D1/D2): importing a
// CSV — from disk or from a URL — is documented as importing into a NEW SHEET
// (lib/fileTypes.ts importCSVToSheet). It must never replace the workbook, and
// a failure must be reported to the caller instead of only to the console.

const fetchPublicTextMock = vi.fn();
vi.mock("../lib/publicFetch", async () => {
  // Keep the real cap constant so the body-bound test below asserts the shipped
  // limit rather than a number this file invented.
  const actual = await vi.importActual<typeof import("../lib/publicFetch")>("../lib/publicFetch");
  return {
    ...actual,
    fetchPublicText: (...args: unknown[]) => fetchPublicTextMock(...args),
  };
});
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
import { createSheet, generateSheetId } from "../lib/fileTypes";
import { MAX_PUBLIC_FETCH_BYTES } from "../lib/publicFetch";
import type { CellStyle, PivotTableConfig, Scenario, SlicerConfig } from "../types";

const STYLE: CellStyle = { bold: true };
const PIVOT = { id: "pivot-1", sourceRange: "A1:B2", rows: [], columns: [], values: [], filters: [], targetSheetId: "seed-b" } as unknown as PivotTableConfig;
const SLICER = { id: "slicer-1", selectedValues: [], allValues: [] } as unknown as SlicerConfig;
const SCENARIO = { id: "scenario-1", name: "Base", changingCells: {}, resultCells: [] } as unknown as Scenario;

/** Seed a realistic multi-sheet workbook with the state loadSheets() would wipe. */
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
    filePath: "D:/books/quarterly.fxs",
    fileName: "quarterly.fxs",
    isDirty: false,
    showImportURL: true,
    importQueries: [{ id: "q1", name: "Q1", source: { kind: "csv", path: "x.csv" }, steps: [] } as never],
  });
  return { a, b };
}

beforeEach(() => {
  fetchPublicTextMock.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("importCSVFromURL routes through the SSRF-hardened transport", () => {
  it("fetches the URL via fetchPublicText and imports the parsed sheet", async () => {
    fetchPublicTextMock.mockResolvedValue("Region,Sales\nWest,10\nEast,20");

    const res = await useAppStore.getState().importCSVFromURL("https://example.com/quarterly.csv");

    expect(res).toEqual({ ok: true, sheetName: "quarterly" });
    expect(fetchPublicTextMock).toHaveBeenCalledTimes(1);
    expect(fetchPublicTextMock).toHaveBeenCalledWith("https://example.com/quarterly.csv");
    const sheet = useSheetStore.getState().activeSheet();
    expect(sheet.name).toBe("quarterly");
    expect(sheet.cells.get("0,0")?.value).toBe("Region");
    expect(sheet.cells.get("2,1")?.value).toBe(20);
  });

  it("preserves HTTP error behavior (non-OK response does not import)", async () => {
    const before = useSheetStore.getState().activeSheet().id;
    // fetchPublicText rejects on any non-2xx — no body ever reaches the parser.
    fetchPublicTextMock.mockRejectedValue(new Error("HTTP 404: Not Found"));

    const res = await useAppStore.getState().importCSVFromURL("https://example.com/missing.csv");

    expect(fetchPublicTextMock).toHaveBeenCalledTimes(1);
    expect(useSheetStore.getState().activeSheet().id).toBe(before);
    expect(res.ok).toBe(false);
  });
});

describe("importCSVFromURL appends instead of replacing the workbook", () => {
  it("keeps every existing sheet, style, pivot, slicer, scenario, import query and the file binding", async () => {
    const { a, b } = seedWorkbook();
    fetchPublicTextMock.mockResolvedValue("Region,Sales\nWest,10");

    const res = await useAppStore.getState().importCSVFromURL("https://example.com/feed.csv");

    expect(res).toEqual({ ok: true, sheetName: "feed" });
    const ss = useSheetStore.getState();
    expect(ss.sheets.map(s => s.name)).toEqual(["Budget", "Actuals", "feed"]);
    expect(ss.sheets[0].id).toBe(a.id);
    expect(ss.sheets[1].id).toBe(b.id);
    expect(ss.activeSheetId).toBe(ss.sheets[2].id);
    expect(ss.styles).toEqual([STYLE]);
    expect(ss.pivotConfigs).toEqual([PIVOT]);
    expect(ss.slicers).toEqual([SLICER]);
    expect(ss.scenarios).toEqual([SCENARIO]);

    const as = useAppStore.getState();
    expect(as.filePath).toBe("D:/books/quarterly.fxs");
    expect(as.fileName).toBe("quarterly.fxs");
    expect(as.importQueries).toHaveLength(1);
    expect(as.isDirty).toBe(true);
    expect(as.showImportURL).toBe(false);
  });

  it("disambiguates a name collision instead of shadowing an existing sheet", async () => {
    seedWorkbook();
    fetchPublicTextMock.mockResolvedValue("a,b\n1,2");

    await useAppStore.getState().importCSVFromURL("https://example.com/Budget.csv");

    const names = useSheetStore.getState().sheets.map(s => s.name);
    expect(names).toEqual(["Budget", "Actuals", "Budget (2)"]);
  });
});

describe("importCSVFromURL reports failures to the caller", () => {
  it("returns a typed error and leaves the workbook and the dialog untouched on a transport rejection", async () => {
    seedWorkbook();
    fetchPublicTextMock.mockRejectedValue(new Error(
      'Refusing "169.254.169.254" — import URLs may not target private or otherwise non-public addresses',
    ));

    const res = await useAppStore.getState().importCSVFromURL("http://169.254.169.254/latest/meta-data");

    expect(res.ok).toBe(false);
    if (res.ok) throw new Error("unreachable");
    expect(res.error).toMatch(/non-public/i);
    expect(useSheetStore.getState().sheets.map(s => s.name)).toEqual(["Budget", "Actuals"]);
    expect(useAppStore.getState().showImportURL).toBe(true);
    expect(useAppStore.getState().isDirty).toBe(false);
  });

  it("returns the HTTP status text for a non-OK response", async () => {
    seedWorkbook();
    fetchPublicTextMock.mockRejectedValue(new Error("HTTP 404: Not Found"));

    const res = await useAppStore.getState().importCSVFromURL("https://example.com/missing.csv");

    expect(res.ok).toBe(false);
    if (res.ok) throw new Error("unreachable");
    expect(res.error).toMatch(/404/);
    expect(useSheetStore.getState().sheets).toHaveLength(2);
    expect(useAppStore.getState().showImportURL).toBe(true);
  });

  // Audit 20260826 D4: the explicit import handed whatever came back straight to
  // parseCSV. The transport caps the transfer, but the parse step had no bound of
  // its own, so a body that arrives just under the wire cap — or through a
  // transport path that returns an already-buffered string — could still be
  // expanded into a multi-million-cell sheet. Bound it, and say why.
  it("refuses an oversized body before parsing, with a message that names the limit", async () => {
    seedWorkbook();
    fetchPublicTextMock.mockResolvedValue("x".repeat(MAX_PUBLIC_FETCH_BYTES + 1));

    const res = await useAppStore.getState().importCSVFromURL("https://example.com/huge.csv");

    expect(res.ok).toBe(false);
    if (res.ok) throw new Error("unreachable");
    expect(res.error).toMatch(/too large/i);
    expect(res.error).toContain("8 MiB");
    expect(useSheetStore.getState().sheets.map(s => s.name)).toEqual(["Budget", "Actuals"]);
    expect(useAppStore.getState().isDirty).toBe(false);
  });

  it("accepts a body exactly at the limit", async () => {
    seedWorkbook();
    fetchPublicTextMock.mockResolvedValue("a,b\n".padEnd(MAX_PUBLIC_FETCH_BYTES, "1"));

    const res = await useAppStore.getState().importCSVFromURL("https://example.com/edge.csv");

    expect(res.ok).toBe(true);
  });
});
