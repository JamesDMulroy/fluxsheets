import { describe, expect, it } from "vitest";
import { useSheetStore } from "../sheetStore";

describe("refreshPivotTable", () => {
  it("keeps user cell outside pivot output on target sheet", () => {
    const source = {
      id: "source",
      name: "Source",
      cells: new Map([["0,0", { value: "Category" }], ["1,0", { value: "A" }]]),
    } as any;
    const target = {
      id: "target",
      name: "Pivot",
      cells: new Map([["20,20", { value: "my note" }]]),
    } as any;
    const config = {
      id: "pivot",
      sourceRange: { sheet: "Source", startRow: 0, startCol: 0, endRow: 1, endCol: 0 },
      targetSheetId: "target",
      // The real PivotTableConfig shape (the test used field names the type does not have).
      rows: [{ field: "Category" }],
      columns: [],
      values: [{ field: "Category", aggregation: "count" }],
      filters: [],
    } as any;

    useSheetStore.setState({ sheets: [source, target], pivotConfigs: [config] });
    useSheetStore.getState().refreshPivotTable("pivot");

    expect(target.cells.get("20,20")?.value).toBe("my note");
  });
});
