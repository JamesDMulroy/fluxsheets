import { describe, it, expect } from "vitest";
import { ArrayFormulaEngine } from "../arrayFormulas";
import { clearPrefixSums, totalHeight } from "../cellUtils";

describe("G33 verified array and prefix sum regressions", () => {
  it("detects occupied cells inside the padded width of ragged spill rows", () => {
    const engine = new ArrayFormulaEngine();
    const cells = new Map<string, any>([["1,1", { value: "occupied" }]]);
    expect(engine.checkSpillConflict("0,0", [[1, 2], [2]], cells)).toBe("1,1");
  });

  it("rebuilds row sums when a hidden row changes without changing set size", () => {
    const sheet: any = {
      id: "gate33-hidden-rows",
      rows: new Map(),
      columns: new Map(),
      hiddenRows: new Set([0]),
    };
    sheet.rows.set(0, { height: 10 });
    sheet.rows.set(1, { height: 30 });
    clearPrefixSums(sheet.id);
    const before = totalHeight(sheet, 2);
    sheet.hiddenRows.delete(0);
    sheet.hiddenRows.add(1);
    expect(totalHeight(sheet, 2)).not.toBe(before);
    expect(totalHeight(sheet, 2)).toBe(10);
    clearPrefixSums(sheet.id);
  });
});
