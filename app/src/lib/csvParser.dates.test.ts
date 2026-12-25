import { describe, expect, it } from "vitest";
import { parseCSV } from "./csvParser";
import { formatCellValue } from "./numberFormat";

// DCSV1a: CSV import reads dates as serial numbers (parseInput) and reports, per cell, the
// number format a typed date would get (dateInputFormat), so the importer can style them.
describe("parseCSV date formats", () => {
  it("returns a format for every date or time cell and none for other cells", () => {
    const { cells, formats } = parseCSV("when,qty,at\n1/2/2024,42,12:30\n2024-01-31,10%,1/2/2024 12:30\nhello,,x");
    expect(cells.get("0,0")?.value).toBe("when");
    expect(cells.get("1,0")?.value).toBe(45293);
    expect(formats.get("1,0")).toBe("m/d/yyyy");
    expect(formats.get("2,0")).toBe("m/d/yyyy");
    expect(formats.get("1,2")).toBe("h:mm");
    expect(formats.get("2,2")).toBe("m/d/yyyy h:mm");
    for (const k of ["0,0", "0,1", "1,1", "2,1", "3,0", "3,2"]) expect(formats.has(k)).toBe(false);
    expect(formats.size).toBe(4);
  });

  it("the reported format shows the date as typed", () => {
    const { cells, formats } = parseCSV("1/2/2024");
    expect(formatCellValue(cells.get("0,0")!.value, formats.get("0,0"))).toBe("1/2/2024");
  });

  it("an empty or date-free CSV gives an empty map", () => {
    expect(parseCSV("").formats.size).toBe(0);
    expect(parseCSV("a,b\n1,2").formats.size).toBe(0);
  });

  it("honours a custom delimiter", () => {
    const { formats } = parseCSV("1/2/2024;3", ";");
    expect(formats.get("0,0")).toBe("m/d/yyyy");
    expect(formats.size).toBe(1);
  });
});
