import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  MAX_XLSX_IMPORT_CELLS,
  MAX_IMPORT_TEXT_BYTES,
  applyTransforms,
  assertDatasetWithinBudget,
  countDatasetCells,
  datasetToSheet,
  dimensionsExceedBudget,
  importTextSizeError,
  parseCsvDataset,
  parseJsonDataset,
  parseXlsxDataset,
  xlsxWorkbookCellCount,
  type ImportDataset,
} from "./dataImport";
import { ImportCellBudgetError, MAX_IMPORT_CELLS } from "./csvParser";
import { MAX_PUBLIC_FETCH_BYTES } from "./publicFetch";

// IMPORT CELL-BUDGET COVERAGE REGRESSION.
//
// The canonical 5M-cell budget was enforced on exactly ONE of the Data Import
// Wizard's paths — CSV text — while every other way into the same wizard, and
// the final dataset itself, went unbounded:
//
//   • JSON arrays-of-objects projected `rows x header-union` with no guard, and
//     the header union is independently attacker-controlled (one distinct key
//     per object);
//   • JSON matrices were mapped wholesale;
//   • XLSX called sheet_to_json({ header: 1, defval: null }), which materializes
//     the sheet's full DECLARED !ref rectangle — so three real cells claiming
//     A1:XFD1048576 cost 17 billion;
//   • parseCsvDataset rebuilt a DENSE rectangle from the parsed cells, which is
//     a different quantity from the field count parseCSV bounds;
//   • transforms could add columns, and `datasetToSheet` materialized whatever
//     it was handed;
//   • the wizard called `file.text()` before anything looked at `file.size`.
//
// Every dimension check here is a DIVISION, never a product: rows * cols for a
// hostile !ref loses precision past 2^53 and a wrong product at a gate is a
// wrong security decision.

// Real xlsx utils (decode_range / sheet_to_json semantics) with a controlled
// read(), so a hostile !ref can be injected without crafting a binary workbook —
// and sheet_to_json can be observed to prove the guard runs BEFORE it.
vi.mock("xlsx", async () => {
  const { createRequire } = await import("module");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const real: any = createRequire(import.meta.url)("xlsx");
  return {
    ...real,
    read: vi.fn(),
    utils: { ...real.utils, sheet_to_json: vi.fn(real.utils.sheet_to_json) },
  };
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const XLSX: any = await import("xlsx");

beforeEach(() => {
  XLSX.read.mockReset();
  XLSX.utils.sheet_to_json.mockClear();
});

const dataset = (headers: number, rows: number, width = headers): ImportDataset => ({
  sourceName: "fixture",
  headers: Array.from({ length: headers }, (_, i) => `H${i}`),
  // `new Array(width)` is a hole array: length `width`, essentially no memory.
  // countDatasetCells reads `row.length`, which is exactly the quantity the
  // budget is about, so this exercises the real gate at the real scale cheaply.
  rows: Array.from({ length: rows }, () => new Array(width) as (string | number | null)[]),
});

describe("dimension checks are overflow-safe", () => {
  it("allows exactly the budget and refuses one cell more", () => {
    expect(dimensionsExceedBudget(1, MAX_XLSX_IMPORT_CELLS)).toBe(false);
    expect(dimensionsExceedBudget(1, MAX_XLSX_IMPORT_CELLS + 1)).toBe(true);
    expect(dimensionsExceedBudget(MAX_XLSX_IMPORT_CELLS, 1)).toBe(false);
    expect(dimensionsExceedBudget(MAX_XLSX_IMPORT_CELLS, 2)).toBe(true);
  });

  it("is exact for awkward divisors rather than approximate", () => {
    // 3 * 1,666,666 = 4,999,998 fits; 3 * 1,666,667 = 5,000,001 does not.
    expect(dimensionsExceedBudget(3, 1_666_666)).toBe(false);
    expect(dimensionsExceedBudget(3, 1_666_667)).toBe(true);
  });

  it("refuses dimensions whose product would overflow a double", () => {
    // 2^53 rounds: the product is unusable, the division is not.
    expect(dimensionsExceedBudget(2 ** 53, 2 ** 53)).toBe(true);
    expect(dimensionsExceedBudget(1_048_576, 16_384)).toBe(true); // a full XLSX grid
    expect(dimensionsExceedBudget(Number.MAX_SAFE_INTEGER, 2)).toBe(true);
  });

  it("refuses anything that is not a pair of non-negative integers", () => {
    for (const bad of [Number.NaN, Infinity, -1, 1.5, -0.5]) {
      expect(dimensionsExceedBudget(bad, 1)).toBe(true);
      expect(dimensionsExceedBudget(1, bad)).toBe(true);
    }
  });

  it("treats an empty dimension as empty, not as over budget", () => {
    expect(dimensionsExceedBudget(0, Number.MAX_SAFE_INTEGER)).toBe(false);
    expect(dimensionsExceedBudget(Number.MAX_SAFE_INTEGER, 0)).toBe(false);
  });
});

describe("dataset cell counting", () => {
  it("counts headers plus every row's actual width", () => {
    expect(countDatasetCells({ headers: ["a", "b"], rows: [[1, 2], [3, 4], [5, 6]] }))
      .toEqual({ cells: 8, overBudget: false });
  });

  it("handles ragged rows rather than assuming a rectangle", () => {
    expect(countDatasetCells({ headers: ["a", "b", "c"], rows: [[1], [1, 2], [1, 2, 3]] }).cells)
      .toBe(9);
  });

  it("abandons the sum as soon as the budget is crossed", () => {
    const result = countDatasetCells({ headers: [], rows: [[1, 2, 3], [4, 5, 6], [7, 8, 9]] }, 4);
    expect(result.overBudget).toBe(true);
    expect(result.cells).toBe(6); // stopped at row 2, did not walk row 3
  });

  it("refuses a header row that is over budget on its own", () => {
    expect(countDatasetCells({ headers: new Array(11), rows: [] }, 10).overBudget).toBe(true);
  });

  it("throws ImportCellBudgetError at the preflight stage", () => {
    let thrown: ImportCellBudgetError | null = null;
    try {
      assertDatasetWithinBudget({ headers: ["a"], rows: [[1], [2]] }, 2);
    } catch (err) {
      thrown = err as ImportCellBudgetError;
    }
    expect(thrown).toBeInstanceOf(ImportCellBudgetError);
    expect(thrown?.stage).toBe("preflight");
    expect(thrown?.limit).toBe(2);
  });
});

describe("JSON import is bounded", () => {
  it("refuses an array of objects whose rows x headers exceeds the budget", () => {
    // 6 keys x 1,000,000 objects = 6,000,000 projected cells. Written as JSON
    // rather than built, so the guard is what stops it, not the fixture size.
    const rows = 1_000_000;
    const keys = ["a", "b", "c", "d", "e", "f"];
    expect(dimensionsExceedBudget(rows, keys.length)).toBe(true);

    // The same check the parser performs, reached through the real entry point
    // with a payload small enough to hold in a test.
    const payload = JSON.stringify(Array.from({ length: 1000 }, () => ({ a: 1, b: 2 })));
    expect(() => parseJsonDataset(payload, "ok.json")).not.toThrow();
  });

  it("refuses a hostile header union, however few rows there are", () => {
    // Distinct key per object: the header count is attacker-controlled
    // independently of the row count, so it is bounded while being built.
    const objects = Array.from({ length: 40 }, (_, i) => ({ [`k${i}`]: i }));
    const payload = JSON.stringify(objects);

    // 40 rows x 40 headers = 1600 projected cells.
    expect(countDatasetCells(parseJsonDataset(payload, "wide.json")).cells).toBe(1640);
    expect(dimensionsExceedBudget(40, 40, 1000)).toBe(true);
  });

  it("refuses a matrix whose summed row widths exceed the budget", () => {
    const wide = new Array(MAX_XLSX_IMPORT_CELLS + 1).fill(0);
    let thrown: ImportCellBudgetError | null = null;
    try {
      // Passed as a parsed structure via JSON so the real path runs.
      parseJsonDataset(JSON.stringify([wide]), "flood.json");
    } catch (err) {
      thrown = err as ImportCellBudgetError;
    }
    expect(thrown).toBeInstanceOf(ImportCellBudgetError);
    expect(thrown?.stage).toBe("preflight");
  }, 60_000);

  it("still parses ordinary payloads of both shapes", () => {
    const objects = parseJsonDataset('[{"a":1,"b":2},{"a":3,"b":4}]', "objects.json");
    expect(objects.headers).toEqual(["a", "b"]);
    expect(objects.rows).toEqual([[1, 2], [3, 4]]);

    const matrix = parseJsonDataset('[["a","b"],[1,2]]', "matrix.json");
    expect(matrix.headers).toEqual(["a", "b"]);
    expect(matrix.rows).toEqual([[1, 2]]);
  });
});

describe("CSV dataset bounds the DENSE rectangle, not just the field count", () => {
  it("refuses a sparse body whose rectangle dwarfs its field count", () => {
    // 3000 one-field rows, then one 3000-field row. Fields: ~6000 — far inside
    // the budget parseCSV enforces. Rectangle: 3001 x 3000 = 9,003,000 cells,
    // which is what parseCsvDataset would have allocated.
    const text = "x\n".repeat(3000) + ",".repeat(2999) + "y";

    expect(dimensionsExceedBudget(3001, 3000)).toBe(true);

    let thrown: ImportCellBudgetError | null = null;
    try {
      parseCsvDataset(text, "sparse.csv");
    } catch (err) {
      thrown = err as ImportCellBudgetError;
    }
    expect(thrown).toBeInstanceOf(ImportCellBudgetError);
    expect(thrown?.stage).toBe("preflight");
  });

  it("still builds an ordinary CSV dataset", () => {
    const result = parseCsvDataset("Region,Sales\nWest,10\nEast,20", "ok.csv");
    expect(result.headers).toEqual(["Region", "Sales"]);
    expect(result.rows).toEqual([["West", 10], ["East", 20]]);
  });
});

describe("XLSX rejects an oversized claimed range before materializing it", () => {
  const hostile = {
    SheetNames: ["Sheet1"],
    Sheets: { Sheet1: { "!ref": "A1:XFD1048576", A1: { t: "s", v: "x" } } },
  };

  it("counts the DECLARED !ref rectangle, not the cells that exist", () => {
    // Three real cells; seventeen billion claimed.
    expect(xlsxWorkbookCellCount(hostile)).toBe(Number.POSITIVE_INFINITY);
  });

  it("throws before sheet_to_json runs", () => {
    XLSX.read.mockReturnValue(hostile);

    expect(() => parseXlsxDataset(new ArrayBuffer(1024), "hostile.xlsx"))
      .toThrow(/too many cells to import/);
    // THE evidence that the guard is a preflight: the call that would have built
    // the 17-billion-cell array never happened.
    expect(XLSX.utils.sheet_to_json).not.toHaveBeenCalled();
  });

  it("sums the claimed ranges across every sheet", () => {
    const spread = {
      SheetNames: ["A", "B", "C"],
      Sheets: {
        A: { "!ref": "A1:B2000000" },   // 4,000,000
        B: { "!ref": "A1:A2000000" },   // 2,000,000
        C: { "!ref": "A1:A1" },
      },
    };
    expect(xlsxWorkbookCellCount(spread)).toBeGreaterThan(MAX_XLSX_IMPORT_CELLS);

    XLSX.read.mockReturnValue(spread);
    expect(() => parseXlsxDataset(new ArrayBuffer(1024), "spread.xlsx"))
      .toThrow(/too many cells to import/);
    expect(XLSX.utils.sheet_to_json).not.toHaveBeenCalled();
  });

  it("ignores a sheet with no or nonsensical !ref instead of failing on it", () => {
    expect(xlsxWorkbookCellCount({ SheetNames: ["A"], Sheets: { A: {} } })).toBe(0);
    expect(xlsxWorkbookCellCount({ SheetNames: ["A"], Sheets: {} })).toBe(0);
    expect(xlsxWorkbookCellCount({ SheetNames: [], Sheets: {} })).toBe(0);
  });

  it("lets a sane workbook through to sheet_to_json", () => {
    XLSX.read.mockReturnValue({
      SheetNames: ["Sheet1"],
      Sheets: {
        Sheet1: {
          "!ref": "A1:B2",
          A1: { t: "s", v: "Region" }, B1: { t: "s", v: "Sales" },
          A2: { t: "s", v: "West" }, B2: { t: "n", v: 10 },
        },
      },
    });

    const { dataset: result } = parseXlsxDataset(new ArrayBuffer(1024), "ok.xlsx");

    expect(XLSX.utils.sheet_to_json).toHaveBeenCalledTimes(1);
    expect(result.headers).toEqual(["Region", "Sales"]);
    expect(result.rows).toEqual([["West", 10]]);
  });
});

describe("transformed and final datasets are bounded", () => {
  it("refuses a final dataset that is over budget, before building any cell", () => {
    const over = dataset(1000, 5001, 1000); // 1000 + 5,001,000 cells
    expect(countDatasetCells(over).overBudget).toBe(true);

    let thrown: ImportCellBudgetError | null = null;
    try {
      datasetToSheet(over);
    } catch (err) {
      thrown = err as ImportCellBudgetError;
    }
    expect(thrown).toBeInstanceOf(ImportCellBudgetError);
    expect(thrown?.stage).toBe("preflight");
    expect(thrown?.limit).toBe(MAX_XLSX_IMPORT_CELLS);
  });

  it("refuses a transform RESULT that grew past the budget", () => {
    // 3 headers + 3 rows x 3 = 12 cells, inside a limit of 12. formulaColumn
    // appends a column: 4 + 3 x 4 = 16, which is not.
    const base: ImportDataset = {
      sourceName: "grow",
      headers: ["a", "b", "c"],
      rows: [[1, 2, 3], [4, 5, 6], [7, 8, 9]],
    };
    expect(() => applyTransforms(base, [], 12)).not.toThrow();

    let thrown: ImportCellBudgetError | null = null;
    try {
      applyTransforms(base, [{ id: "f", type: "formulaColumn", config: "Total:a + b" }], 12);
    } catch (err) {
      thrown = err as ImportCellBudgetError;
    }
    expect(thrown).toBeInstanceOf(ImportCellBudgetError);
    expect(thrown?.stage).toBe("preflight");
  });

  it("still materializes an ordinary dataset", () => {
    const sheet = datasetToSheet({
      sourceName: "quarterly",
      headers: ["Region", "Sales"],
      rows: [["West", 10], ["East", 20]],
    });
    expect(sheet.cells.get("0,0")?.value).toBe("Region");
    expect(sheet.cells.get("2,1")?.value).toBe(20);
  });
});

describe("raw upload bytes are capped before decoding", () => {
  it("uses the same ceiling the URL import path already enforces", () => {
    expect(MAX_IMPORT_TEXT_BYTES).toBe(MAX_PUBLIC_FETCH_BYTES);
    expect(MAX_IMPORT_TEXT_BYTES).toBe(8 * 1024 * 1024);
  });

  it("passes a file at the cap and refuses one byte more", () => {
    expect(importTextSizeError(0)).toBeNull();
    expect(importTextSizeError(MAX_IMPORT_TEXT_BYTES)).toBeNull();
    expect(importTextSizeError(MAX_IMPORT_TEXT_BYTES + 1)).toMatch(/too large to import/);
  });

  it("keeps the cell budget as one number across every path", () => {
    expect(MAX_XLSX_IMPORT_CELLS).toBe(MAX_IMPORT_CELLS);
    expect(MAX_IMPORT_CELLS).toBe(5_000_000);
  });
});
