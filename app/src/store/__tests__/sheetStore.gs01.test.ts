import { beforeEach, describe, expect, it } from "vitest";
import { useSheetStore } from "../sheetStore";
import { createSheet } from "../../lib/fileTypes";

describe("sheet store GS01 fixes", () => {
  beforeEach(() => {
    const sheet = createSheet("gs01-test", "GS01 test");
    useSheetStore.setState({ sheets: [sheet], activeSheetId: sheet.id });
  });

  it("skips protected cells during bulk writes", () => {
    const sheet = useSheetStore.getState().activeSheet();
    sheet.protection = { enabled: true } as never;
    sheet.lockedCells = new Set(["0,0"]);
    sheet.cells.set("0,0", { value: "locked" });

    useSheetStore.getState().setMultipleCells([
      ["0,0", { value: "overwrite" }],
      ["0,1", { value: "allowed" }],
    ]);

    const cells = useSheetStore.getState().activeSheet().cells;
    expect(cells.get("0,0")?.value).toBe("locked");
    expect(cells.get("0,1")?.value).toBe("allowed");
  });

  it("uses multi-letter column names in subtotal formulas", () => {
    const sheet = useSheetStore.getState().activeSheet();
    sheet.cells.set("0,0", { value: "A" });
    sheet.cells.set("0,26", { value: 2 });
    sheet.cells.set("1,0", { value: "A" });
    sheet.cells.set("1,26", { value: 3 });
    useSheetStore.setState({
      selection: { active: { row: 0, col: 0 }, ranges: [{ start: { row: 0, col: 0 }, end: { row: 1, col: 26 } }] },
    });

    useSheetStore.getState().insertSubtotals(0, [26], "SUM");

    const subtotal = useSheetStore.getState().activeSheet().cells.get("2,26");
    expect(subtotal?.formula).toBe("SUBTOTAL(9,AA1:AA2)");
  });
});
