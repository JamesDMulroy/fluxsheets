import { describe, it, expect } from "vitest";
import {
  countCsvStructure,
  parseCSV,
  ImportCellBudgetError,
  MAX_IMPORT_CELLS,
} from "./csvParser";

// CSV PREFLIGHT REGRESSION.
//
// The cell budget was enforced only from INSIDE the materializing split, at
// every field push. That stops the runaway, but the arrays and field strings for
// everything up to the budget — five million of them — have already been
// allocated by the time it fires. An 8 MiB delimiter flood was therefore refused
// only after building five million single-character fields and the row arrays
// holding them.
//
// `countCsvStructure` is an O(1)-space structural pass with the SAME quote /
// newline / delimiter semantics: it walks the text accumulating integers only,
// builds no array and no field substring, and abandons the input the moment the
// count passes the budget. `parseCSV` runs it first and rejects on its verdict,
// which is observable as `stage: "preflight"` on the thrown error — a structural
// fact, not an inference from how fast the call returned.

/** `columns` comma-separated empty fields on one line — the cheapest cells-per-byte payload there is. */
const delimiterHeavy = (columns: number) => ",".repeat(columns - 1);

/** What the materializing parser actually produced, for equivalence checks. */
function actual(text: string, delimiter?: string) {
  const { cells, rows, cols } = parseCSV(text, delimiter, MAX_IMPORT_CELLS);
  return { cells, rows, cols };
}

describe("countCsvStructure reports over-budget input without materializing it", () => {
  it("reports the 8 MiB delimiter flood as over budget", () => {
    // The exact payload the byte cap lets through: ~8.4M one-character fields
    // inside an 8 MiB body.
    const flood = ",".repeat(8 * 1024 * 1024);

    const structure = countCsvStructure(flood, ",", MAX_IMPORT_CELLS);

    expect(structure.overBudget).toBe(true);
    expect(structure.limit).toBe(MAX_IMPORT_CELLS);
    // The scan stopped at the budget rather than counting all ~8.4M fields.
    expect(structure.fields).toBe(MAX_IMPORT_CELLS + 1);
  });

  it("returns only integers — there is nothing per-field in its result", () => {
    const structure = countCsvStructure(delimiterHeavy(1_000_000), ",", 50);

    expect(Object.keys(structure).sort()).toEqual(["cols", "fields", "limit", "overBudget", "rows"]);
    expect(Number.isInteger(structure.fields)).toBe(true);
    expect(Number.isInteger(structure.rows)).toBe(true);
    expect(Number.isInteger(structure.cols)).toBe(true);
    expect(structure.fields).toBe(51);
  });

  it("stops at limit + 1 regardless of how much input follows", () => {
    for (const offered of [1_000, 100_000, 1_000_000]) {
      expect(countCsvStructure(delimiterHeavy(offered), ",", 20).fields).toBe(21);
    }
  });

  it("passes input that fits, and reports it exactly", () => {
    const structure = countCsvStructure("Region,Sales\nWest,10\nEast,20");

    expect(structure.overBudget).toBe(false);
    expect(structure.fields).toBe(6);
    expect(structure.rows).toBe(3);
    expect(structure.cols).toBe(2);
  });

  it("treats exactly-at-budget as allowed and one more as refused", () => {
    expect(countCsvStructure("a,b,c,d", ",", 4).overBudget).toBe(false);
    expect(countCsvStructure("a,b,c,d,e", ",", 4).overBudget).toBe(true);
  });
});

describe("the preflight counts exactly what the parser materializes", () => {
  // If these two ever disagree, the budget is enforced against a body that is
  // not the one being built. Every awkward corner of the format is pinned here.
  const fixtures: { name: string; text: string; delimiter?: string }[] = [
    { name: "empty input", text: "" },
    { name: "single field", text: "a" },
    { name: "single row", text: "a,b,c" },
    { name: "trailing newline", text: "a,b\n" },
    { name: "trailing CRLF", text: "a,b\r\n" },
    { name: "blank line in the middle", text: "a,b\n\nc,d" },
    { name: "trailing blank line", text: "a,b\n\n" },
    { name: "ragged rows", text: "a,b,c\nd\ne,f" },
    { name: "empty fields", text: "a,,c\n,,\nx,y,z" },
    { name: "leading empty field", text: ",a\n,b" },
    { name: "quoted fields", text: '"a","b"\n"c","d"' },
    { name: "quoted empty field", text: '"",""\na,b' },
    { name: "quoted delimiter", text: '"a,b",c' },
    { name: "quoted newline", text: '"line1\nline2",c\nd,e' },
    { name: "escaped quotes", text: '"say ""hi""",c' },
    { name: "quoted CRLF inside a field", text: '"a\r\nb",c' },
    { name: "unterminated quote", text: '"abc' },
    { name: "quote mid-field", text: 'a"b,c' },
    { name: "CR-only line endings", text: "a,b\rc,d" },
    { name: "only newlines", text: "\n\n\n" },
    { name: "only delimiters", text: ",,," },
    { name: "BOM prefix", text: "﻿a,b\nc,d" },
    { name: "semicolon delimiter", text: "a;b\nc;d", delimiter: ";" },
    { name: "tab delimiter", text: "a\tb\nc\td", delimiter: "\t" },
    { name: "semicolon body with commas in it", text: "a,1;b,2", delimiter: ";" },
  ];

  for (const { name, text, delimiter } of fixtures) {
    it(`agrees with the parser on: ${name}`, () => {
      const structure = countCsvStructure(text, delimiter);
      const parsed = actual(text, delimiter);

      expect(structure.overBudget).toBe(false);
      expect(structure.rows).toBe(parsed.rows);
      expect(structure.cols).toBe(parsed.cols);
      // `cells` holds only the non-empty fields, so the field count is the upper
      // bound the budget is actually about — never smaller than what was stored.
      expect(structure.fields).toBeGreaterThanOrEqual(parsed.cells.size);
    });
  }

  it("counts every field, including the empty ones cells never stores", () => {
    // 3 rows x 3 fields; only 5 are non-empty, but 9 were materialized.
    const structure = countCsvStructure("a,,c\n,,\nx,y,z");

    expect(structure.fields).toBe(9);
    expect(structure.rows).toBe(3);
    expect(structure.cols).toBe(3);
    expect(actual("a,,c\n,,\nx,y,z").cells.size).toBe(5);
  });
});

describe("parseCSV rejects on the preflight, before it allocates", () => {
  it("refuses the delimiter flood at the preflight stage", () => {
    let thrown: ImportCellBudgetError | null = null;
    try {
      parseCSV(delimiterHeavy(MAX_IMPORT_CELLS + 5));
    } catch (err) {
      thrown = err as ImportCellBudgetError;
    }

    expect(thrown).toBeInstanceOf(ImportCellBudgetError);
    // THE assertion that distinguishes "rejected by the counting pass" from
    // "rejected after five million fields were built". No timing involved.
    expect(thrown?.stage).toBe("preflight");
    expect(thrown?.limit).toBe(MAX_IMPORT_CELLS);
  });

  it("rejects at the preflight for every shape that used to reach the split", () => {
    const cases: [string, string | undefined, number][] = [
      [delimiterHeavy(1_000_000), ",", 50],
      [Array.from({ length: 40 }, () => '"x"').join(","), ",", 10],
      [Array.from({ length: 40 }, () => "a,b").join("\n"), ",", 20],
      [";".repeat(80), ";", 20],
    ];

    for (const [text, delimiter, limit] of cases) {
      let thrown: ImportCellBudgetError | null = null;
      try {
        parseCSV(text, delimiter, limit);
      } catch (err) {
        thrown = err as ImportCellBudgetError;
      }
      expect(thrown).toBeInstanceOf(ImportCellBudgetError);
      expect(thrown?.stage).toBe("preflight");
    }
  });

  it("keeps the message a user can act on", () => {
    expect(() => parseCSV(delimiterHeavy(120), ",", 100))
      .toThrow(/too many cells to import \(over 100\)/);
  });

  it("still parses everything the preflight passes", () => {
    const { cells, rows, cols } = parseCSV("Region,Sales\nWest,10\nEast,20");

    expect(rows).toBe(3);
    expect(cols).toBe(2);
    expect(cells.get("1,1")?.value).toBe(10);
    expect(() => parseCSV("a,b,c,d", ",", 4)).not.toThrow();
  });
});
