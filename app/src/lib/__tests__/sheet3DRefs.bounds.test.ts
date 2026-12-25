import { describe, expect, it } from "vitest";
import { expandSheet3DRef, parseA1ToRowCol, parseSheet3DRef } from "../sheet3DRefs";

describe("3D reference bounds", () => {
  it("parseA1ToRowCol rejects A99999999 and non-safe integers", () => {
    expect(parseA1ToRowCol("A99999999")).toBeNull();
    expect(parseA1ToRowCol("A9007199254740993")).toBeNull();
    expect(parseA1ToRowCol("A1048576")).toEqual({ row: 1_048_575, col: 0 });
  });

  it("expandSheet3DRef huge range is bounded", () => {
    const ref = parseSheet3DRef("Sheet1:Sheet3!A1:A99999999");
    expect(ref).not.toBeNull();
    const getCell = () => {
      throw new Error("invalid range should not read cells");
    };
    const start = Date.now();
    expect(expandSheet3DRef(ref!, ["Sheet1", "Sheet2", "Sheet3"], getCell)).toEqual([]);
    expect(Date.now() - start).toBeLessThan(200);
  });

  it("expands a normal 3D range across sheets", () => {
    const ref = parseSheet3DRef("Sheet1:Sheet2!A1:B2");
    expect(ref).not.toBeNull();
    const values = expandSheet3DRef(ref!, ["Sheet1", "Sheet2"], (row, col, sheet) => `${sheet}:${row},${col}`);
    expect(values).toEqual([
      "Sheet1:0,0", "Sheet1:0,1", "Sheet1:1,0", "Sheet1:1,1",
      "Sheet2:0,0", "Sheet2:0,1", "Sheet2:1,0", "Sheet2:1,1",
    ]);
  });
});
