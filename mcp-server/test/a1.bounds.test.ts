import { describe, expect, it } from "vitest";
import { parseCell, parseRange } from "../src/a1";

describe("A1 row bounds", () => {
  it("accepts the last supported row", () => {
    expect(parseCell("A1048576")).toEqual({ row: 1048575, col: 0 });
  });

  it("rejects a cell above the row ceiling", () => {
    expect(() => parseCell("A1048577")).toThrow();
  });

  it("rejects unsafe or imprecise cell row integers", () => {
    expect(() => parseCell("A99999999999")).toThrow();
    expect(() => parseCell("A999999999999999999999")).toThrow();
  });

  it("rejects out-of-bounds and unsafe rows in ranges", () => {
    expect(() => parseRange("A1:A1048577")).toThrow();
    expect(() => parseRange("A1:A999999999999999999999")).toThrow();
  });
});
