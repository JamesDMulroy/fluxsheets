import { describe, expect, it } from "vitest";
import { formatCellValue } from "../numberFormat";
import { applyShowValuesAsForColumn, applyOutlineLayout, insertSubtotalRows } from "../pivotEngine";

describe("G35 regressions", () => {
  it("keeps lowercase m as a month token in ordinary date formats", () => {
    // Dates are serial days since 0.3.0 (DIN1); 45292 + 14:07 is 2024-01-01 14:07, the same moment the
    // old millisecond input named. The check (lowercase m is the month) is unchanged.
    const serial = 45292 + (14 * 60 + 7) / 1440;
    expect(formatCellValue(serial, "m/d/yyyy")).toBe("1/1/2024");
    expect(formatCellValue(1234.5, "#,##0.00;[Red]-#,##0.00")).toBe("1,234.50");
    expect(formatCellValue(12345, "0.00E+00")).not.toMatch(/\d{1,2}\/\d{1,2}\//);
  });

  it("uses the combined measure total for a single-column grand percentage", () => {
    expect(applyShowValuesAsForColumn([20], 20, [20], "percentOfGrandTotal", [20, 80])).toEqual([20]);
  });

  it("does not treat a real label containing Subtotal as a generated subtotal row", () => {
    const rows = [["Subtotal North", "A", 1], ["Subtotal North", "B", 2]] as (string | number)[][];
    const withMetadata = insertSubtotalRows(rows, 2);
    expect(withMetadata.generated).toEqual(new Set([2]));
    expect(applyOutlineLayout(withMetadata.rows, 2, withMetadata.generated)).toEqual([
      ["Subtotal North", "A", 1],
      ["", "B", 2],
      ["Subtotal North Subtotal", "", 3],
    ]);
  });
});
