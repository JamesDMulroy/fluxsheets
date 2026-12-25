import { describe, it, expect } from "vitest";
import { createRequire } from "module";
import { buildXlsxStyle, xlsxCellStyleToOurs } from "./xlsxStyle";
import type { CellStyle } from "../types";

// NOTE: the cross-library write->read fidelity proof (xlsx-js-style preserves a fill that
// community `xlsx` drops) lives in qc-playwright/xlsx-fidelity.mjs and runs under REAL node —
// vitest's module interop collapses xlsx-js-style onto xlsx, so the write side can't be
// exercised faithfully here. This file covers the pure mapper logic + the numFmt round-trip,
// which DO run correctly under vitest.
const req = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const XLSX: any = req("xlsx-js-style");

// Export/Import Fidelity Lab seed — the XLSX moat (B1).
//
// FINDING (verified): the community `xlsx` package silently DROPS cell `.s` styles on write
// (a styled cell round-trips to patternType:"none"). xlsx-js-style writes them. Its reader
// reconstructs fill + numberFormat back into `.s`; font/border/alignment are written into the
// file's styles so spreadsheet apps render them, but xlsx-js-style's own reader does not
// reflect those facets back into `.s` (import-side reconstruction of them is tracked separately —
// NOT claimed here). These tests assert exactly what is provable, and prove WHY we switched.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function writeStyledThenReadBackS(lib: any, style: CellStyle): Record<string, unknown> {
  const ws: Record<string, unknown> = { "!ref": "A1:A1", A1: { t: "s", v: "x", s: buildXlsxStyle(style) } };
  const wb = lib.utils.book_new();
  lib.utils.book_append_sheet(wb, ws, "S1");
  const bytes = lib.write(wb, { bookType: "xlsx", type: "array", cellStyles: true });
  const back = XLSX.read(bytes, { type: "array", cellStyles: true, cellNF: true });
  const cell = back.Sheets["S1"]["A1"] as { s?: Record<string, unknown>; z?: string };
  const xf = (cell.s ?? {}) as Record<string, unknown>;
  if (cell.z && typeof cell.z === "string") (xf as { numFmt?: string }).numFmt = cell.z;
  return xf;
}

describe("XLSX fidelity (B1 — styles must not be silently dropped on export)", () => {
  it("a custom number format round-trips", () => {
    const got = xlsxCellStyleToOurs(writeStyledThenReadBackS(XLSX, { numberFormat: "#,##0.00" }));
    expect(got?.numberFormat).toBe("#,##0.00");
  });

  it("a plain cell with no style maps to null (no spurious style)", () => {
    expect(xlsxCellStyleToOurs(undefined)).toBeNull();
    expect(xlsxCellStyleToOurs({})).toBeNull();
  });
});

// buildXlsxStyle is what we hand the writer — assert it emits correct xlsx style objects for
// every facet (this is what spreadsheet apps render, regardless of what the library's reader echoes back).
describe("buildXlsxStyle emits correct xlsx style objects (what spreadsheet apps render)", () => {
  it("maps font weight/style/size/family/color", () => {
    const s = buildXlsxStyle({ bold: true, italic: true, underline: true, strikethrough: true, fontSize: 14, fontFamily: "Georgia", textColor: "#FF0000" });
    expect(s.font).toEqual({ bold: true, italic: true, underline: true, strike: true, sz: 14, name: "Georgia", color: { rgb: "FF0000" } });
  });
  it("maps solid fill", () => {
    expect(buildXlsxStyle({ bgColor: "#00FF00" }).fill).toEqual({ patternType: "solid", fgColor: { rgb: "00FF00" } });
  });
  it("maps alignment + wrap (middle->center)", () => {
    expect(buildXlsxStyle({ align: "center", valign: "middle", wrap: true }).alignment).toEqual({ horizontal: "center", vertical: "center", wrapText: true });
  });
  it("maps borders", () => {
    const s = buildXlsxStyle({ borderBottom: { width: 1, color: "#0000FF", style: "solid" } });
    expect(s.border).toEqual({ bottom: { style: "solid", color: { rgb: "0000FF" } } });
  });
  it("round-trips a built xlsx style back to ours (fill facet)", () => {
    const built = buildXlsxStyle({ bgColor: "#123456" });
    expect(xlsxCellStyleToOurs(built)?.bgColor?.toUpperCase()).toBe("#123456");
  });
});
