import { describe, expect, it } from "vitest";
import { serialFromParts } from "./dates";
import { loadFromJson, saveToJson } from "./fileTypes";

const styles = [{ numberFormat: "yyyy-mm-dd" }];

function jsonFor(value: number, styleIndex?: number) {
  return saveToJson([
    {
      id: "s1",
      name: "S",
      cells: new Map([["0:0", { value, ...(styleIndex === undefined ? {} : { styleIndex }) }]]),
      columns: new Map(),
      rows: new Map(),
      frozenRows: 0,
      frozenCols: 0,
      charts: new Map(),
    },
  ], styleIndex === undefined ? [] : styles, 0);
}

describe("loadFromJson legacy dates", () => {
  it("converts 0.2.x millisecond dates and reports the count", () => {
    const result = loadFromJson(jsonFor(Date.UTC(2024, 0, 15, 8, 0, 0), 0), "America/Los_Angeles");
    expect(result.sheets[0].cells.get("0:0")?.value).toBe(serialFromParts(2024, 1, 15));
    expect(result.legacyDatesMigrated).toBe(1);
  });

  it("leaves an existing serial unchanged", () => {
    const result = loadFromJson(jsonFor(45292, 0), "America/Los_Angeles");
    expect(result.sheets[0].cells.get("0:0")?.value).toBe(45292);
    expect(result.legacyDatesMigrated).toBe(0);
  });

  it("leaves a large unstyled number unchanged", () => {
    const result = loadFromJson(jsonFor(5_000_000_000));
    expect(result.sheets[0].cells.get("0:0")?.value).toBe(5_000_000_000);
    expect(result.legacyDatesMigrated).toBe(0);
  });

  it("does not migrate the converted value on a second round trip", () => {
    const first = loadFromJson(jsonFor(Date.UTC(2024, 0, 15, 8, 0, 0), 0), "America/Los_Angeles");
    const second = loadFromJson(saveToJson(first.sheets, first.styles, first.activeSheetIndex), "America/Los_Angeles");
    expect(second.sheets[0].cells.get("0:0")?.value).toBe(serialFromParts(2024, 1, 15));
    expect(second.legacyDatesMigrated).toBe(0);
  });
});
