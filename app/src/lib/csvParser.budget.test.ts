import { describe, it, expect } from "vitest";
import { parseCSV, MAX_IMPORT_CELLS, ImportCellBudgetError } from "./csvParser";
import { MAX_XLSX_IMPORT_CELLS } from "./dataImport";
import { MAX_PUBLIC_FETCH_BYTES } from "./publicFetch";

// IMPORT CELL-BUDGET REGRESSION.
//
// Both CSV import paths bounded BYTES only: the transport's 8 MiB cap
// (MAX_PUBLIC_FETCH_BYTES) plus, on the URL path, a second `text.length` check
// against the same number. Neither bounds CELLS, and the two are not
// proportional — a body made almost entirely of delimiters turns ~8 MiB into
// ~8.4 MILLION one-character fields, all of which parseCSV materialized into
// arrays and then a Map before anything looked at the size. The documented
// import budget (5M cells, previously enforced only for XLSX) was simply not
// applied to CSV.

/** `columns` comma-separated empty fields on one line — the cheapest cells-per-byte payload there is. */
const delimiterHeavy = (columns: number) => ",".repeat(columns - 1);

describe("CSV import cell budget", () => {
  it("is the same budget the XLSX path documents", () => {
    expect(MAX_IMPORT_CELLS).toBe(5_000_000);
    expect(MAX_XLSX_IMPORT_CELLS).toBe(MAX_IMPORT_CELLS);
  });

  it("is NOT implied by the byte cap: 8 MiB of delimiters exceeds it", () => {
    // The gap this test pins down. One byte per field, so the field count a
    // maximum-size body can carry is simply the byte cap.
    expect(MAX_PUBLIC_FETCH_BYTES).toBeGreaterThan(MAX_IMPORT_CELLS);
  });

  it("refuses a delimiter-heavy body that crosses the budget", () => {
    expect(() => parseCSV(delimiterHeavy(MAX_IMPORT_CELLS + 5)))
      .toThrow(ImportCellBudgetError);
  });

  it("reports the limit in a message a user can act on", () => {
    expect(() => parseCSV(delimiterHeavy(120), ",", 100))
      .toThrow(/too many cells to import \(over 100\)/);
  });

  it("aborts BEFORE materializing anything, not after", () => {
    // 1,000,000 fields offered, budget 50. This used to assert on elapsed time,
    // which only ever showed that the call returned quickly — it could not
    // distinguish "counted 50 and stopped" from "built a million and then
    // complained on a fast machine". The rejection now carries WHERE it happened,
    // so the claim is checked instead of inferred. Field-level counting is
    // covered directly in csvParser.preflight.test.ts.
    let thrown: ImportCellBudgetError | null = null;
    try {
      parseCSV(delimiterHeavy(1_000_000), ",", 50);
    } catch (err) {
      thrown = err as ImportCellBudgetError;
    }

    expect(thrown).toBeInstanceOf(ImportCellBudgetError);
    expect(thrown?.stage).toBe("preflight");
  });

  it("counts quoted fields too — quoting is not an escape hatch", () => {
    const quoted = Array.from({ length: 40 }, () => '"x"').join(",");
    expect(() => parseCSV(quoted, ",", 10)).toThrow(ImportCellBudgetError);
  });

  it("counts across rows, not just within one row", () => {
    const manyRows = Array.from({ length: 40 }, () => "a,b").join("\n");
    expect(() => parseCSV(manyRows, ",", 20)).toThrow(ImportCellBudgetError);
  });

  it("counts fields with a non-comma delimiter as well", () => {
    expect(() => parseCSV(";".repeat(80), ";", 20)).toThrow(ImportCellBudgetError);
  });

  it("still parses ordinary content, right up to the budget", () => {
    const { cells, rows, cols } = parseCSV("Region,Sales\nWest,10\nEast,20");
    expect(rows).toBe(3);
    expect(cols).toBe(2);
    expect(cells.get("1,1")?.value).toBe(10);

    // Exactly at the budget is allowed; one more is not.
    expect(() => parseCSV("a,b,c,d", ",", 4)).not.toThrow();
    expect(() => parseCSV("a,b,c,d,e", ",", 4)).toThrow(ImportCellBudgetError);
  });
});
