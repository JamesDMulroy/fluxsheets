import { beforeEach, describe, expect, it } from "vitest";
import { useSheetStore } from "./sheetStore";
import { createSheet, generateSheetId } from "../lib/fileTypes";
import { formatCellValue } from "../lib/numberFormat";
import type { CellStyle } from "../types";

// DPST1: pasting plain text (system clipboard) treats each value like typed input:
// a date or time gets its serial AND the number format typing would give it, the
// cell keeps its existing style, and a number format already on the cell wins.
function reset(styles: CellStyle[] = []) {
  const sheet = createSheet(generateSheetId(), "Sheet 1");
  useSheetStore.setState({
    sheets: [sheet],
    activeSheetId: sheet.id,
    styles,
    selection: { active: { row: 0, col: 0 }, ranges: [{ start: { row: 0, col: 0 }, end: { row: 0, col: 0 } }] },
  });
  return sheet;
}

function at(key: string) {
  const s = useSheetStore.getState();
  const sheet = s.sheets.find(sh => sh.id === s.activeSheetId)!;
  const cell = sheet.cells.get(key);
  const style = cell?.styleIndex != null ? s.styles[cell.styleIndex] : undefined;
  return { cell, style, shown: formatCellValue(cell?.value ?? null, style?.numberFormat) };
}

describe("pasteFromSystem with dates", () => {
  beforeEach(() => { reset(); });

  it("gives pasted dates and times their serial and typed-input format", () => {
    useSheetStore.getState().pasteFromSystem("1/31/2024\t13:30\n2024-02-01 08:15\t42\nhello\t");
    expect(at("0,0").cell?.value).toBe(45322);
    expect(at("0,0").style?.numberFormat).toBe("m/d/yyyy");
    expect(at("0,0").shown).toBe("1/31/2024");
    expect(at("0,1").cell?.value).toBeCloseTo(13.5 / 24, 9);
    expect(at("0,1").style?.numberFormat).toBe("h:mm");
    expect(at("1,0").cell?.value).toBeCloseTo(45323 + 8.25 / 24, 9);
    expect(at("1,0").style?.numberFormat).toBe("m/d/yyyy h:mm");
    expect(at("1,1").cell?.value).toBe(42);
    expect(at("1,1").style?.numberFormat).toBeUndefined();
    expect(at("2,0").cell?.value).toBe("hello");
    expect(at("2,0").style).toBeUndefined();
  });

  it("reuses one style per format", () => {
    useSheetStore.getState().pasteFromSystem("1/31/2024\n2/1/2024\n2/2/2024");
    const idx = at("0,0").cell?.styleIndex;
    expect(idx).not.toBeUndefined();
    expect(at("1,0").cell?.styleIndex).toBe(idx);
    expect(at("2,0").cell?.styleIndex).toBe(idx);
    expect(useSheetStore.getState().styles.filter(st => st.numberFormat === "m/d/yyyy").length).toBe(1);
  });

  it("keeps the destination style and its number format", () => {
    const sheet = reset([{ bold: true }, { numberFormat: "yyyy-mm-dd" }]);
    sheet.cells.set("0,0", { value: "old", styleIndex: 0 });
    sheet.cells.set("1,0", { value: 1, styleIndex: 1 });
    sheet.cells.set("2,0", { value: 2, styleIndex: 0 });
    useSheetStore.getState().pasteFromSystem("1/31/2024\n1/31/2024\nplain");
    expect(at("0,0").style).toMatchObject({ bold: true, numberFormat: "m/d/yyyy" });
    expect(at("1,0").style?.numberFormat).toBe("yyyy-mm-dd");
    expect(at("1,0").shown).toBe("2024-01-31");
    expect(at("2,0").style).toEqual({ bold: true });
  });

  it("undo restores the cells as they were", () => {
    useSheetStore.getState().pasteFromSystem("1/31/2024");
    useSheetStore.getState().undo();
    expect(at("0,0").cell).toBeUndefined();
  });
});
