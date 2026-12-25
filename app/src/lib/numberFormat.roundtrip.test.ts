import { describe, expect, it } from "vitest";
import { parseInput } from "./numberFormat";
import { parseCSV } from "./csvParser";

describe("number input round trips", () => {
  it("keeps long integers as text while retaining ordinary number parsing", () => {
    const digits400 = "1" + "0".repeat(399);
    expect(parseInput(digits400)).toBe(digits400);
    expect(parseInput("12345678901234567")).toBe("12345678901234567");
    expect(parseInput("-12345678901234567")).toBe("-12345678901234567");
    expect(parseInput("1234567890123456")).toBe(1234567890123456);
    expect(parseInput("123.45")).toBe(123.45);
    expect(parseInput("1,234.5")).toBe(1234.5);
    expect(parseInput("50%")).toBe(0.5);
    expect(parseInput("$12.50")).toBe(12.5);
    expect(parseInput("007")).toBe(7);
    expect(parseInput("0.1000")).toBe(0.1);
  });

  it("preserves long numeric fields when parsing CSV", () => {
    const digits400 = "1" + "0".repeat(399);
    const parsed = parseCSV(`${digits400},12345678901234567`);
    expect(parsed.cells.get("0,0")?.value).toBe(digits400);
    expect(parsed.cells.get("0,1")?.value).toBe("12345678901234567");
  });
});
