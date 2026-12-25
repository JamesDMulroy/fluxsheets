import { describe, expect, it } from "vitest";
import {
  clampPrintScaling,
  getPrintableDimensions,
  isValidPrintRange,
} from "../../components/PrintDialog";

describe("PrintDialog gate 10", () => {
  it("clamps persisted scaling to the supported 10–400 range", () => {
    expect(clampPrintScaling(5)).toBe(10);
    expect(clampPrintScaling(450)).toBe(400);
  });

  it("guards printable dimensions when margins consume the page", () => {
    const dimensions = getPrintableDimensions(8.5, 11, 20, 20, 20, 20);
    expect(dimensions.width).toBeGreaterThan(0);
    expect(dimensions.height).toBeGreaterThan(0);
    expect(Number.isFinite(dimensions.width)).toBe(true);
  });

  it("rejects an invalid custom print range before printing", () => {
    expect(isValidPrintRange("not a range")).toBe(false);
    expect(isValidPrintRange("A1:Z50")).toBe(true);
  });
});
