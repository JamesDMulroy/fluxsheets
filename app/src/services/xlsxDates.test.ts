import { describe, it, expect, vi, beforeEach } from "vitest";
import { createRequire } from "module";
import { createSheet, generateSheetId } from "../lib/fileTypes";
import type { CellStyle, Sheet } from "../types";

// DXL1: dates survive an XLSX round trip as serials WITH their number format:
// export writes the serial as a number cell carrying the cell's numFmt, and import
// reads it back as the same serial with the same numberFormat (never a JS Date / ms).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const XLSX: any = createRequire(import.meta.url)("xlsx-js-style");

let written: Uint8Array | null = null;
const loadSheetsMock = vi.fn();
let state: { sheets: Sheet[]; styles: CellStyle[] } = { sheets: [], styles: [] };

vi.mock("../lib/fileAccess", () => ({
  FILE_TOO_LARGE: "file too large",
  pickSaveFile: async () => "/fake/out.xlsx",
  pickOpenFile: async () => "/fake/out.xlsx",
  writeBinaryFile: async (_path: string, data: ArrayBuffer | Uint8Array | number[]) => {
    written = data instanceof Uint8Array ? data : new Uint8Array(data as ArrayBuffer);
  },
  readBinaryFile: async () => written!,
}));
vi.mock("../store/appStore", () => ({
  useAppStore: { setState: vi.fn(), getState: () => ({}) },
}));
vi.mock("../store/sheetStore", () => ({
  useSheetStore: { getState: () => ({ ...state, loadSheets: loadSheetsMock }) },
}));

const { exportXlsx, importXlsx } = await import("./xlsxService");

function workbook() {
  const sheet = createSheet(generateSheetId(), "Dates");
  sheet.cells.set("0,0", { value: 45322, styleIndex: 0 });              // 1/31/2024
  sheet.cells.set("1,0", { value: 45322.5, styleIndex: 1 });            // 1/31/2024 12:00
  sheet.cells.set("2,0", { value: 0.5625, styleIndex: 2 });             // 13:30
  sheet.cells.set("3,0", { value: 42 });                                // plain number
  return { sheets: [sheet], styles: [{ numberFormat: "m/d/yyyy" }, { numberFormat: "m/d/yyyy h:mm" }, { numberFormat: "h:mm" }] };
}

beforeEach(() => {
  written = null;
  loadSheetsMock.mockClear();
  state = workbook();
});

describe("XLSX dates round trip", () => {
  it("export writes serial number cells with their number format", async () => {
    await exportXlsx("dates");
    expect(written).not.toBeNull();
    const wb = XLSX.read(written, { type: "array", cellNF: true, cellDates: false });
    const ws = wb.Sheets[wb.SheetNames[0]];
    expect(ws.A1.t).toBe("n");
    expect(ws.A1.v).toBe(45322);
    expect(ws.A1.z).toBe("m/d/yyyy");
    expect(ws.A2.v).toBe(45322.5);
    expect(ws.A2.z).toBe("m/d/yyyy h:mm");
    expect(ws.A3.v).toBe(0.5625);
    expect(ws.A3.z).toBe("h:mm");
    expect(ws.A4.v).toBe(42);
  });

  it("import gives back the same serials and formats", async () => {
    await exportXlsx("dates");
    await importXlsx();
    expect(loadSheetsMock).toHaveBeenCalledTimes(1);
    const [sheets, styles] = loadSheetsMock.mock.calls[0] as [Sheet[], CellStyle[]];
    const cells = sheets[0].cells;
    const fmt = (k: string) => {
      const i = cells.get(k)?.styleIndex;
      return i != null ? styles[i]?.numberFormat : undefined;
    };
    expect(cells.get("0,0")?.value).toBe(45322);
    expect(fmt("0,0")).toBe("m/d/yyyy");
    expect(cells.get("1,0")?.value).toBe(45322.5);
    expect(fmt("1,0")).toBe("m/d/yyyy h:mm");
    expect(cells.get("2,0")?.value).toBe(0.5625);
    expect(fmt("2,0")).toBe("h:mm");
    expect(cells.get("3,0")?.value).toBe(42);
    for (const c of cells.values()) expect(typeof c.value === "number" ? Math.abs(c.value) < 2958466 : true).toBe(true);
  });
});
