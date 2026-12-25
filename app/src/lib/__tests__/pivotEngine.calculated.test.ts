import { describe, expect, it } from "vitest";
import { buildPivotTable } from "../pivotEngine";

describe("buildPivotTable calculated fields", () => {
  it("calculated field with column fields aligns values to headers", () => {
    const result = buildPivotTable(
      [
        ["Region", "Quarter", "Sales", "Cost"],
        ["East", "Q1", 10, 4],
        ["East", "Q2", 20, 5],
        ["West", "Q1", 30, 10],
      ],
      {
        rows: [{ field: "Region" }],
        columns: [{ field: "Quarter" }],
        values: [
          { field: "Sales", aggregation: "sum" },
          { field: "Cost", aggregation: "sum" },
        ],
        filters: [],
        calculatedValues: [{ name: "Profit", formula: "Sales - Cost" }],
      } as unknown as Parameters<typeof buildPivotTable>[1],
    );

    expect(result.headers).toEqual([
      "Region",
      "Q1 - Sales (sum)", "Q1 - Cost (sum)", "Q1 - Profit",
      "Q2 - Sales (sum)", "Q2 - Cost (sum)", "Q2 - Profit",
    ]);
    expect(result.rows[0]).toHaveLength(result.headers.length);
    expect(result.rows[0]).toEqual(["East", 10, 4, 6, 20, 5, 15]);
    expect(result.rows[1]).toEqual(["West", 30, 10, 20, 0, 0, 0]);
  });
});
