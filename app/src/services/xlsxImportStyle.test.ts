import { describe, it, expect, vi, beforeEach } from "vitest";
import { createRequire } from "module";
import type { Sheet, CellStyle } from "../types";

// Import-side style RECONSTRUCTION proof (STATUS backlog: "XLSX import-side style
// reconstruction beyond library limits"). Unlike xlsxImport.test.ts — which mocks
// xlsx-js-style's read() to inject hostile !ref ranges — this suite drives the REAL
// read path so the styles.xml reconstruction in xlsxStyleXml.ts actually runs. We write a
// workbook with known fill/font/border/alignment cells (xlsx-js-style, real node), feed the
// bytes through importXlsx(), and assert the app's CellStyle model reconstructed each facet.
//
// The reader alone surfaces only fill (flat, onto `.s`) + numFmt (onto `.z`); font, border,
// and alignment are recovered solely by our direct styles.xml parse — this suite is what
// proves that, end to end.

const req = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const XLSX: any = req("xlsx-js-style");

const messageMock = vi.fn(async (..._args: unknown[]) => {});
const openMock = vi.fn(async (..._args: unknown[]) => "/fake/styled.xlsx");
const statMock = vi.fn(async (..._args: unknown[]) => ({ size: 4096 }));
let currentBytes = new Uint8Array(0);
const readFileMock = vi.fn(async (..._args: unknown[]) => currentBytes);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let captured: { sheets: Sheet[]; styles: CellStyle[] } | null = null;
const loadSheetsMock = vi.fn((sheets: Sheet[], styles: CellStyle[]) => {
  captured = { sheets, styles };
});

// File access goes through lib/fileAccess (Rust pickers + confined reads, the size cap checked in Rust
// before reading); refusals show the app's file notice. The mocks keep the old seams' names.
vi.mock("../lib/fileAccess", () => ({
  FILE_TOO_LARGE: "file too large",
  pickOpenFile: (...args: unknown[]) => openMock(...args),
  readBinaryFile: async (path: string, maxBytes?: number) => {
    const { size } = await statMock(path);
    if (maxBytes !== undefined && size > maxBytes) throw new Error(`file too large: ${size} bytes`);
    return readFileMock(path);
  },
}));
vi.mock("../store/appStore", () => ({
  useAppStore: { setState: (s: { fileNotice?: { message: string } }) => messageMock(s.fileNotice?.message, { title: "Import cancelled" }) },
}));
vi.mock("../store/sheetStore", () => ({
  useSheetStore: { getState: () => ({ loadSheets: loadSheetsMock }) },
}));
// NOTE: xlsx-js-style is intentionally NOT mocked here — importXlsx must use the real
// read() + bookFiles archive so the styles.xml reconstruction executes for real.

import { importXlsx } from "./xlsxService";

beforeEach(() => {
  messageMock.mockClear();
  openMock.mockClear();
  statMock.mockClear();
  readFileMock.mockClear();
  loadSheetsMock.mockClear();
  captured = null;
});

/** Write a single-sheet workbook from a manual cell map (values + nested `.s` styles). */
function writeWorkbook(cells: Record<string, { t: string; v: unknown; s?: unknown }>, ref: string): Uint8Array {
  const ws: Record<string, unknown> = { "!ref": ref, ...cells };
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Data");
  return new Uint8Array(XLSX.write(wb, { bookType: "xlsx", type: "array", cellStyles: true }));
}

/** After an import, resolve the reconstructed CellStyle for a cell at (row,col), or null. */
function styleAt(row: number, col: number): CellStyle | null {
  expect(captured).not.toBeNull();
  const sheet = captured!.sheets[0];
  const cell = sheet.cells.get(`${row},${col}`);
  if (!cell || cell.styleIndex == null) return null;
  return captured!.styles[cell.styleIndex] ?? null;
}

describe("XLSX import reconstructs cell styles from styles.xml", () => {
  beforeEach(() => {
    currentBytes = writeWorkbook(
      {
        A1: { t: "s", v: "fill", s: { fill: { patternType: "solid", fgColor: { rgb: "FF00FF00" } } } },
        B1: { t: "s", v: "font", s: { font: { name: "Georgia", sz: 14, bold: true, color: { rgb: "FF0000" } } } },
        C1: { t: "s", v: "border", s: { border: { bottom: { style: "thick", color: { rgb: "0000FF" } } } } },
        D1: { t: "s", v: "align", s: { alignment: { horizontal: "center" } } },
        E1: { t: "s", v: "wrap", s: { alignment: { wrapText: true } } },
      },
      "A1:E1",
    );
  });

  it("imports the styled workbook without error", async () => {
    const fname = await importXlsx();
    expect(fname).toBe("styled.xlsx");
    expect(messageMock).not.toHaveBeenCalled();
    expect(loadSheetsMock).toHaveBeenCalledTimes(1);
  });

  it("reconstructs a solid fill color into bgColor", async () => {
    await importXlsx();
    expect(styleAt(0, 0)?.bgColor?.toUpperCase()).toBe("#00FF00");
  });

  it("reconstructs font family, size, bold, and color", async () => {
    await importXlsx();
    const s = styleAt(0, 1);
    expect(s?.fontFamily).toBe("Georgia");
    expect(s?.fontSize).toBe(14);
    expect(s?.bold).toBe(true);
    expect(s?.textColor?.toUpperCase()).toBe("#FF0000");
  });

  it("reconstructs a colored cell border", async () => {
    await importXlsx();
    const b = styleAt(0, 2)?.borderBottom;
    expect(b).toBeTruthy();
    expect(b?.color?.toUpperCase()).toBe("#0000FF");
    expect(b?.width).toBe(2); // "thick" → width 2
  });

  it("reconstructs horizontal alignment", async () => {
    await importXlsx();
    expect(styleAt(0, 3)?.align).toBe("center");
  });

  it("reconstructs wrapText", async () => {
    await importXlsx();
    expect(styleAt(0, 4)?.wrap).toBe(true);
  });
});

describe("XLSX import reconstructs genuine yellow/black fills (regression)", () => {
  // The old reader-path suppressed FFFFFF00/FF000000 as noise; the authoritative styles.xml
  // parse must NOT drop a real yellow or black solid fill (data-loss fix, 2026-08-11 review).
  it("keeps a real solid yellow fill and a real solid black fill", async () => {
    currentBytes = writeWorkbook(
      {
        A1: { t: "s", v: "yellow", s: { fill: { patternType: "solid", fgColor: { rgb: "FFFFFF00" } } } },
        B1: { t: "s", v: "black", s: { fill: { patternType: "solid", fgColor: { rgb: "FF000000" } } } },
      },
      "A1:B1",
    );
    await importXlsx();
    expect(styleAt(0, 0)?.bgColor?.toUpperCase()).toBe("#FFFF00"); // yellow kept
    expect(styleAt(0, 1)?.bgColor?.toUpperCase()).toBe("#000000"); // black kept
  });
});

describe("XLSX import regression — a workbook with no styles imports cleanly", () => {
  it("imports values with no spurious reconstructed styles", async () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Name", "Qty"], ["a", 1]]), "Plain");
    currentBytes = new Uint8Array(XLSX.write(wb, { bookType: "xlsx", type: "array", cellStyles: true }));

    const fname = await importXlsx();
    expect(fname).toBe("styled.xlsx");
    expect(messageMock).not.toHaveBeenCalled();
    expect(loadSheetsMock).toHaveBeenCalledTimes(1);

    // Values survive.
    const sheet = captured!.sheets[0];
    expect(sheet.cells.get("0,0")?.value).toBe("Name");
    expect(sheet.cells.get("1,1")?.value).toBe(1);

    // No fill/font/border was invented for an unstyled workbook.
    for (const st of captured!.styles) {
      expect(st.bgColor).toBeUndefined();
      expect(st.fontFamily).toBeUndefined();
      expect(st.borderBottom).toBeUndefined();
    }
  });
});
