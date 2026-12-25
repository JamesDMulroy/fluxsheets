import { describe, expect, it, beforeEach } from "vitest";
import { useSheetStore } from "../sheetStore";
import { createSheet } from "../../lib/fileTypes";

describe("cut and paste", () => {
  beforeEach(() => {
    const sheet = createSheet("cut-paste-source", "Source");
    useSheetStore.setState({
      sheets: [sheet],
      activeSheetId: sheet.id,
      selection: { active: { row: 0, col: 0 }, ranges: [{ start: { row: 0, col: 0 }, end: { row: 0, col: 0 } }] },
      internalClipboard: null,
    });
    for (let row = 0; row < 3; row++) useSheetStore.getState().setCellValue(row, 0, `value-${row + 1}`);
  });

  it("paste: overlapping same-sheet cut keeps all moved cells", () => {
    const store = useSheetStore.getState();
    store.setSelection({ active: { row: 0, col: 0 }, ranges: [{ start: { row: 0, col: 0 }, end: { row: 2, col: 0 } }] });
    store.cut();
    store.setActive(1, 0);
    store.paste();
    const sheet = useSheetStore.getState().activeSheet();
    expect([1, 2, 3].map(row => sheet.cells.get(`${row},0`)?.value)).toEqual(["value-1", "value-2", "value-3"]);
    expect(sheet.cells.has("0,0")).toBe(false);
  });

  it("undo after cross-sheet cut-paste restores source and destination", () => {
    const store = useSheetStore.getState();
    const source = store.activeSheet();
    store.setSelection({ active: { row: 0, col: 0 }, ranges: [{ start: { row: 0, col: 0 }, end: { row: 2, col: 0 } }] });
    store.cut();
    const destination = createSheet("cut-paste-destination", "Destination");
    useSheetStore.setState({ sheets: [...store.sheets, destination], activeSheetId: destination.id });
    useSheetStore.getState().paste();
    useSheetStore.getState().undo();
    expect([0, 1, 2].map(row => source.cells.get(`${row},0`)?.value)).toEqual(["value-1", "value-2", "value-3"]);
    expect([0, 1, 2].map(row => destination.cells.get(`${row},0`)?.value)).toEqual([undefined, undefined, undefined]);
  });
});
