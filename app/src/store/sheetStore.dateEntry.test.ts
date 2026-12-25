import { beforeEach, describe, expect, it } from "vitest";
import { useSheetStore } from "./sheetStore";
import { createSheet, generateSheetId } from "../lib/fileTypes";
import { cellKey } from "../lib/cellUtils";
import { dateInputFormat, formatCellValue } from "../lib/numberFormat";

describe("dateInputFormat", () => {
  it("picks a format for typed dates and times", () => {
    expect(dateInputFormat("1/2/2024")).toBe("m/d/yyyy");
    expect(dateInputFormat("2024-01-02")).toBe("m/d/yyyy");
    expect(dateInputFormat("12:30")).toBe("h:mm");
    expect(dateInputFormat("12:30:15")).toBe("h:mm:ss");
    expect(dateInputFormat("1/2/2024 12:30")).toBe("m/d/yyyy h:mm");
  });

  it("returns null for anything else", () => {
    expect(dateInputFormat("42")).toBeNull();
    expect(dateInputFormat("10%")).toBeNull();
    expect(dateInputFormat("hello")).toBeNull();
  });
});

function reset() {
  const sheet = createSheet(generateSheetId(), "Sheet 1");
  useSheetStore.setState({
    sheets: [sheet],
    activeSheetId: sheet.id,
    styles: [],
    selection: { active: { row: 0, col: 0 }, ranges: [{ start: { row: 0, col: 0 }, end: { row: 0, col: 0 } }] },
  });
}

function a1() {
  const s = useSheetStore.getState();
  const cell = s.activeSheet().cells.get(cellKey(0, 0));
  const style = cell?.styleIndex != null ? s.styles[cell.styleIndex] : undefined;
  return { cell, style };
}

describe("setCellValue date entry", () => {
  beforeEach(reset);

  it("gives a typed date the m/d/yyyy format", () => {
    useSheetStore.getState().setCellValue(0, 0, "1/2/2024");
    const { cell, style } = a1();
    expect(cell?.value).toBe(45293);
    expect(style?.numberFormat).toBe("m/d/yyyy");
    expect(formatCellValue(cell!.value, style?.numberFormat)).toBe("1/2/2024");
  });

  it("keeps a number format the cell already has", () => {
    useSheetStore.getState().applyStyle({ numberFormat: "yyyy-mm-dd" });
    useSheetStore.getState().setCellValue(0, 0, "1/2/2024");
    const { cell, style } = a1();
    expect(cell?.value).toBe(45293);
    expect(style?.numberFormat).toBe("yyyy-mm-dd");
  });

  it("adds no format for a plain number", () => {
    useSheetStore.getState().setCellValue(0, 0, "42");
    const { cell, style } = a1();
    expect(cell?.value).toBe(42);
    expect(style?.numberFormat).toBeUndefined();
  });

  it("undo restores the unformatted cell", () => {
    useSheetStore.getState().setCellValue(0, 0, "1/2/2024");
    useSheetStore.getState().undo();
    expect(a1().cell).toBeUndefined();
  });
});
