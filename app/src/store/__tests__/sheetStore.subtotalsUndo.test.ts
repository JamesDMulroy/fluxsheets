import { beforeEach, describe, expect, it } from "vitest";
import { useSheetStore } from "../sheetStore";
import { createSheet } from "../../lib/fileTypes";

describe("insertSubtotals undo and redo", () => {
  const makeSheet = () => {
    const sheet = createSheet("subtotal-undo-test", "Subtotal test");
    sheet.cells.set("0,0", { value: "A" });
    sheet.cells.set("0,1", { value: 2 });
    sheet.cells.set("1,0", { value: "A" });
    sheet.cells.set("1,1", { value: 3 });
    sheet.cells.set("2,0", { value: "B" });
    sheet.cells.set("2,1", { value: 5 });
    sheet.cells.set("3,0", { value: "B" });
    sheet.cells.set("3,1", { value: 7 });
    sheet.cells.set("4,0", { value: "C" });
    sheet.cells.set("4,1", { value: 11 });
    return sheet;
  };

  let original: Map<string, { value: string | number | null; formula?: string }>;

  beforeEach(() => {
    const sheet = makeSheet();
    original = new Map([...sheet.cells].map(([key, cell]) => [key, { ...cell }])) as never;
    useSheetStore.setState({
      sheets: [sheet],
      activeSheetId: sheet.id,
      selection: { active: { row: 0, col: 0 }, ranges: [{ start: { row: 0, col: 0 }, end: { row: 4, col: 1 } }] },
    });
  });

  const expectedSubtotalLayout = () => {
    const cells = useSheetStore.getState().activeSheet().cells;
    expect(cells.get("0,0")?.value).toBe("A");
    expect(cells.get("1,1")?.value).toBe(3);
    expect(cells.get("2,0")?.value).toBe("A SUM");
    expect(cells.get("3,0")?.value).toBe("B");
    expect(cells.get("4,1")?.value).toBe(7);
    expect(cells.get("5,0")?.value).toBe("B SUM");
    // One C row (the old expectation shifted C by one row), and every subtotal really computes.
    expect(cells.get("6,0")?.value).toBe("C");
    expect(cells.get("6,1")?.value).toBe(11);
    expect(cells.get("7,0")?.value).toBe("C SUM");
    expect(cells.get("2,1")?.computedValue).toBe(5);
    expect(cells.get("5,1")?.computedValue).toBe(12);
    expect(cells.get("7,1")?.computedValue).toBe(11);
  };

  it("insertSubtotals undo restores original grid with data below several groups", () => {
    useSheetStore.getState().insertSubtotals(0, [1], "SUM");
    useSheetStore.getState().undo();
    expect(useSheetStore.getState().activeSheet().cells).toEqual(original);
  });

  it("redo reproduces the subtotal layout", () => {
    useSheetStore.getState().insertSubtotals(0, [1], "SUM");
    useSheetStore.getState().undo();
    useSheetStore.getState().redo();
    expectedSubtotalLayout();
  });
});
