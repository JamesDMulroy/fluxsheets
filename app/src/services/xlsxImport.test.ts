import { describe, it, expect, vi, beforeEach } from "vitest";
import { createRequire } from "module";
import {
  MAX_XLSX_FILE_BYTES,
  MAX_XLSX_IMPORT_CELLS,
  xlsxFileSizeError,
  xlsxCellCountError,
  parseXlsxDataset,
  inspectVbaProjectFromBytes,
} from "../lib/dataImport";
import { importXlsx } from "./xlsxService";

// XLSX import DoS guards: an oversized file must be refused BEFORE it is read into
// memory, and a hostile !ref range (millions of cells) must be refused BEFORE the
// import loop iterates it. Both caps must surface a clear user-facing message and
// abort the import (return null), never hang or OOM the app.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const req = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const XLSX: any = req("xlsx-js-style");

const messageMock = vi.fn(async (..._args: unknown[]) => {});
const openMock = vi.fn(async (..._args: unknown[]) => "/fake/import.xlsx");
const statMock = vi.fn(async (..._args: unknown[]) => ({ size: 1024 }));
const readFileMock = vi.fn(async (..._args: unknown[]) => new Uint8Array(1024));
const loadSheetsMock = vi.fn();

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
// Real xlsx utils (decode_range etc.) but a controlled read() so tests can
// inject hostile !ref ranges without crafting binary workbooks.
vi.mock("xlsx", async () => {
  const { createRequire: cr } = await import("module");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const real: any = cr(import.meta.url)("xlsx");
  return { ...real, read: vi.fn(real.read), __realRead: real.read };
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const readMock = (await import("xlsx")) as any;

beforeEach(() => {
  messageMock.mockClear();
  openMock.mockClear();
  statMock.mockClear();
  statMock.mockImplementation(async () => ({ size: 1024 }));
  readFileMock.mockClear();
  loadSheetsMock.mockClear();
  readMock.read.mockReset();
  // Default to the real parser; individual tests override it.
  readMock.read.mockImplementation(readMock.__realRead);
});

describe("XLSX import size cap (64 MiB)", () => {
  it("allows files at or under the cap", () => {
    expect(xlsxFileSizeError(MAX_XLSX_FILE_BYTES)).toBeNull();
    expect(xlsxFileSizeError(1)).toBeNull();
  });

  it("returns a clear user-facing error above the cap", () => {
    const msg = xlsxFileSizeError(MAX_XLSX_FILE_BYTES + 1);
    expect(msg).toMatch(/too large to import/);
  });

  it("parseXlsxDataset throws before decoding an oversized buffer", () => {
    const big = new ArrayBuffer(MAX_XLSX_FILE_BYTES + 1);
    expect(() => parseXlsxDataset(big, "big.xlsx")).toThrow(/too large to import/);
  });

  it("inspectVbaProjectFromBytes throws before decoding oversized bytes", () => {
    const big = new Uint8Array(MAX_XLSX_FILE_BYTES + 1);
    expect(() => inspectVbaProjectFromBytes(big)).toThrow(/too large to import/);
  });

  it("parseXlsxDataset still parses a small real workbook", () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Name", "Qty"], ["a", 1]]), "S1");
    const buf = XLSX.write(wb, { bookType: "xlsx", type: "array" });
    const { dataset } = parseXlsxDataset(buf, "ok.xlsx");
    expect(dataset.headers).toEqual(["Name", "Qty"]);
    expect(dataset.rows).toEqual([["a", 1]]);
  });

  it("importXlsx refuses an oversized file BEFORE readFile, with a user-facing message", async () => {
    statMock.mockImplementation(async () => ({ size: MAX_XLSX_FILE_BYTES + 1 }));
    const fname = await importXlsx();
    expect(fname).toBeNull();
    expect(readFileMock).not.toHaveBeenCalled();
    expect(messageMock).toHaveBeenCalledWith(
      expect.stringMatching(/too large to import/),
      expect.objectContaining({ title: "Import cancelled" }),
    );
  });
});

describe("XLSX import iterated-cells cap (5M)", () => {
  it("allows totals at or under the cap", () => {
    expect(xlsxCellCountError(MAX_XLSX_IMPORT_CELLS)).toBeNull();
    expect(xlsxCellCountError(0)).toBeNull();
  });

  it("returns a clear user-facing error above the cap", () => {
    expect(xlsxCellCountError(MAX_XLSX_IMPORT_CELLS + 1)).toMatch(/too many cells to import/);
  });

  it("importXlsx refuses a hostile !ref range before iterating it", async () => {
    // A1:ZZ100000 decodes to 70.2M cells — the loop must never run.
    readMock.read.mockImplementation(() => ({
      SheetNames: ["S1"],
      Sheets: { S1: { "!ref": "A1:ZZ100000" } },
    }));
    const fname = await importXlsx();
    expect(fname).toBeNull();
    expect(loadSheetsMock).not.toHaveBeenCalled();
    expect(messageMock).toHaveBeenCalledWith(
      expect.stringMatching(/too many cells to import/),
      expect.objectContaining({ title: "Import cancelled" }),
    );
  });

  it("importXlsx still imports a small workbook under both caps", async () => {
    readMock.read.mockImplementation(() => ({
      SheetNames: ["S1"],
      Sheets: { S1: { "!ref": "A1:B2", A1: { t: "s", v: "Name" }, B2: { t: "n", v: 7 } } },
    }));
    const fname = await importXlsx();
    expect(fname).toBe("import.xlsx");
    expect(messageMock).not.toHaveBeenCalled();
    expect(loadSheetsMock).toHaveBeenCalledTimes(1);
  });
});
