import { describe, expect, it } from "vitest";
import { buildPivotTable } from "../pivotEngine";

const data = [
  ["Region", "City", "Sales"],
  ["East", "NYC", 10],
  ["East", "BOS", 20],
  ["West", "SF", 30],
];

function build(layoutMode: string) {
  return buildPivotTable(data, {
    rows: [{ field: "Region" }, { field: "City" }],
    columns: [],
    values: [{ field: "Sales", aggregation: "sum" }],
    filters: [],
    layoutMode,
  } as unknown as Parameters<typeof buildPivotTable>[1]);
}

describe("pivot Tabular vs Compact (FSD10)", () => {
  it("tabular output differs from compact, so Tabular is a real layout", () => {
    const tabular = build("tabular");
    const compact = build("compact");
    expect(tabular.headers).not.toEqual(compact.headers);
    expect(tabular.rowFieldCount).toBe(2);
    expect(compact.rowFieldCount).toBe(1);
    expect(tabular.headers.slice(0, 2)).toEqual(["Region", "City"]);
    expect(compact.headers[0]).toBe("Row Labels");
  });
});
