import { describe, expect, it } from "vitest";
import { migrateLegacyDates } from "../legacyDates";
import { serialFromParts } from "../dates";
import type { Cell, Sheet } from "../../types";

const sheet = (cell: Cell): Sheet => ({
  id: "s1", name: "S", cells: new Map([["0:0", cell]]), columns: new Map(), rows: new Map(),
  frozenRows: 0, frozenCols: 0, charts: new Map(),
});

describe("migrateLegacyDates", () => {
  it("converts legacy milliseconds using the requested zone", () => {
    const ms = Date.UTC(2024, 0, 15, 8);
    const sheets = [sheet({ value: ms, styleIndex: 0 })];
    expect(migrateLegacyDates(sheets, [{ numberFormat: "yyyy-mm-dd" }], "America/Los_Angeles")).toBe(1);
    expect(sheets[0].cells.get("0:0")?.value).toBe(serialFromParts(2024, 1, 15));
    const brisbane = [sheet({ value: ms, styleIndex: 0 })];
    expect(migrateLegacyDates(brisbane, [{ numberFormat: "yyyy-mm-dd" }], "Australia/Brisbane")).toBe(1);
    expect(brisbane[0].cells.get("0:0")?.value).toBe(serialFromParts(2024, 1, 15, 18));
  });

  it("converts negative dates and rejects invalid candidates", () => {
    const ms = Date.UTC(1965, 5, 1, 12);
    const cases = [
      sheet({ value: ms, styleIndex: 0 }), sheet({ value: 1_700_000_000_000, styleIndex: 1 }),
      sheet({ value: 1_700_000_000_000 }), sheet({ value: 45292, styleIndex: 0 }), sheet({ value: "date", styleIndex: 0 }),
      sheet({ value: ms, styleIndex: 0, formula: "=A1" }), sheet({ value: Date.UTC(1850, 0, 1), styleIndex: 0 }),
    ];
    expect(migrateLegacyDates(cases, [{ numberFormat: "yyyy-mm-dd" }, { numberFormat: "#,##0" }], "UTC")).toBe(1);
    expect(cases[0].cells.get("0:0")?.value).toBe(serialFromParts(1965, 6, 1, 12));
  });

  it("is idempotent and totals conversions across sheets", () => {
    const sheets = [sheet({ value: Date.UTC(2024, 0, 15), styleIndex: 0 }), sheet({ value: Date.UTC(2024, 0, 16), styleIndex: 0 })];
    const styles = [{ numberFormat: "yyyy-mm-dd" }];
    expect(migrateLegacyDates(sheets, styles, "UTC")).toBe(2);
    expect(migrateLegacyDates(sheets, styles, "UTC")).toBe(0);
  });
});
