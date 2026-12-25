import { beforeEach, describe, expect, it } from "vitest";
import { useSheetStore } from "./sheetStore";
import { createSheet, generateSheetId } from "../lib/fileTypes";
import { dateEditText, parseInput } from "../lib/numberFormat";
import type { CellStyle, CellValue } from "../types";

// DFB1: editing a date/time cell (formula bar, Enter, double-click) shows date text the
// way Excel does, not the raw serial; typing that text back gives the same serial.
const STYLES: CellStyle[] = [
  { numberFormat: "mmm d, yyyy" }, // 0 date
  { numberFormat: "h:mm" },        // 1 time
  { numberFormat: "yyyy-mm-dd hh:mm" }, // 2 date-time
  { numberFormat: "0.00" },        // 3 not a date
  { bold: true },                  // 4 no format
];

function editTextOf(value: CellValue, styleIndex?: number, formula?: string) {
  const sheet = createSheet(generateSheetId(), "Sheet 1");
  sheet.cells.set("0,0", { value, styleIndex, formula });
  useSheetStore.setState({
    sheets: [sheet],
    activeSheetId: sheet.id,
    styles: STYLES,
    isEditing: false,
    selection: { active: { row: 0, col: 0 }, ranges: [{ start: { row: 0, col: 0 }, end: { row: 0, col: 0 } }] },
  });
  useSheetStore.getState().startEditing();
  return useSheetStore.getState().editValue;
}

describe("dateEditText", () => {
  it("whole days edit as m/d/yyyy", () => {
    expect(dateEditText(45322, "mmm d, yyyy")).toBe("1/31/2024");
    expect(dateEditText(45322, "dddd")).toBe("1/31/2024");
  });
  it("times under one day edit as h:mm:ss AM/PM", () => {
    expect(dateEditText(13.5 / 24, "h:mm")).toBe("1:30:00 PM");
    expect(dateEditText(0, "h:mm")).toBe("12:00:00 AM");
  });
  it("date-times edit as both", () => {
    expect(dateEditText(45322 + 8.25 / 24, "yyyy-mm-dd hh:mm")).toBe("1/31/2024 8:15:00 AM");
  });
  it("returns null for non-date formats, no format, or non-numbers", () => {
    expect(dateEditText(45322, "0.00")).toBeNull();
    expect(dateEditText(45322, "General")).toBeNull();
    expect(dateEditText(45322, undefined)).toBeNull();
    expect(dateEditText("1/31/2024", "m/d/yyyy")).toBeNull();
    expect(dateEditText(true, "m/d/yyyy")).toBeNull();
  });
  it("typing the edit text back gives the same serial", () => {
    for (const v of [45322, 13.5 / 24, 45322 + 8.25 / 24, 1, 2958465]) {
      const text = dateEditText(v, "m/d/yyyy h:mm:ss")!;
      expect(parseInput(text) as number).toBeCloseTo(v, 9);
    }
  });
});

describe("startEditing on date cells", () => {
  beforeEach(() => useSheetStore.setState({ isEditing: false }));

  it("uses date text for date, time and date-time formats", () => {
    expect(editTextOf(45322, 0)).toBe("1/31/2024");
    expect(editTextOf(13.5 / 24, 1)).toBe("1:30:00 PM");
    expect(editTextOf(45322 + 8.25 / 24, 2)).toBe("1/31/2024 8:15:00 AM");
  });

  it("leaves other cells as before", () => {
    expect(editTextOf(45322, 3)).toBe("45322");
    expect(editTextOf(45322, 4)).toBe("45322");
    expect(editTextOf(45322)).toBe("45322");
    expect(editTextOf("text", 0)).toBe("text");
    expect(editTextOf(45322, 0, "TODAY()")).toBe("=TODAY()");
  });
});
