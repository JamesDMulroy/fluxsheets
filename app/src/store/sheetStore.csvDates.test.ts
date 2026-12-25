import { beforeEach, describe, expect, it } from "vitest";
import { useSheetStore } from "./sheetStore";
import { createSheet, generateSheetId, importCSVToSheet } from "../lib/fileTypes";
import { formatCellValue } from "../lib/numberFormat";
import type { Cell } from "../types";

// DCSV1b: addImportedSheet(sheet, formats?) gives imported date cells their number format,
// reusing the workbook's style table (one style per distinct format, existing ones reused).
function reset(styles = [] as { numberFormat?: string; bold?: boolean }[]) {
  const sheet = createSheet(generateSheetId(), "Sheet 1");
  useSheetStore.setState({
    sheets: [sheet],
    activeSheetId: sheet.id,
    styles,
    selection: { active: { row: 0, col: 0 }, ranges: [{ start: { row: 0, col: 0 }, end: { row: 0, col: 0 } }] },
  });
}

function imported() {
  const cells = new Map<string, Cell>([
    ["0,0", { value: "when" }], ["1,0", { value: 45293 }], ["2,0", { value: 45322 }],
    ["1,1", { value: 0.5208333333333334 }], ["1,2", { value: 42 }],
  ]);
  const formats = new Map([["1,0", "m/d/yyyy"], ["2,0", "m/d/yyyy"], ["1,1", "h:mm"], ["9,9", "m/d/yyyy"]]);
  return { sheet: importCSVToSheet(cells, "data"), formats };
}

function styleOf(key: string) {
  const s = useSheetStore.getState();
  const sheet = s.sheets.find(sh => sh.id === s.activeSheetId)!;
  const cell = sheet.cells.get(key);
  return { cell, style: cell?.styleIndex != null ? s.styles[cell.styleIndex] : undefined };
}

describe("addImportedSheet with date formats", () => {
  beforeEach(() => reset());

  it("styles the date and time cells and leaves the others alone", () => {
    const { sheet, formats } = imported();
    useSheetStore.getState().addImportedSheet(sheet, formats);
    expect(styleOf("1,0").style?.numberFormat).toBe("m/d/yyyy");
    expect(styleOf("2,0").style?.numberFormat).toBe("m/d/yyyy");
    expect(styleOf("1,1").style?.numberFormat).toBe("h:mm");
    expect(styleOf("0,0").cell?.styleIndex).toBeUndefined();
    expect(styleOf("1,2").cell?.styleIndex).toBeUndefined();
    expect(formatCellValue(styleOf("1,0").cell!.value, styleOf("1,0").style?.numberFormat)).toBe("1/2/2024");
    // one style per distinct format; a key with no cell creates nothing
    expect(useSheetStore.getState().styles.length).toBe(2);
    expect(useSheetStore.getState().sheets.find(sh => sh.name === "data")!.cells.has("9,9")).toBe(false);
  });

  it("reuses a matching style already in the workbook and keeps existing styles", () => {
    reset([{ bold: true }, { numberFormat: "m/d/yyyy" }]);
    const { sheet, formats } = imported();
    useSheetStore.getState().addImportedSheet(sheet, formats);
    const styles = useSheetStore.getState().styles;
    expect(styles[0]).toEqual({ bold: true });
    expect(styleOf("1,0").cell?.styleIndex).toBe(1);
    expect(styles.length).toBe(3);
  });

  it("without formats behaves as before", () => {
    const { sheet } = imported();
    useSheetStore.getState().addImportedSheet(sheet);
    expect(useSheetStore.getState().styles.length).toBe(0);
    expect(styleOf("1,0").cell?.styleIndex).toBeUndefined();
  });
});
