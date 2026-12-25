import { describe, expect, it } from "vitest";
import { parseDateText } from "../dateText";

describe("parseDateText", () => {
  it("parses Microsoft's documented date examples", () => {
    expect(parseDateText("8/22/2011")).toBe(40777);
    expect(parseDateText("22-MAY-2011")).toBe(40685);
    expect(parseDateText("2011/02/23")).toBe(40597);
    expect(parseDateText("22-Aug-2011 6:35 AM")).toBeCloseTo(40777.27430555556, 9);
    expect(parseDateText("2011-08-22")).toBe(parseDateText("8/22/2011"));
  });

  it("parses documented time examples", () => {
    expect(parseDateText("2:24 AM")).toBe(0.1);
    expect(parseDateText("12:00 PM")).toBe(0.5);
  });

  it("accepts Excel's fictitious 29 Feb 1900 as serial 60, and no other 29 Feb in a non-leap year", () => {
    // Microsoft documents that Excel treats 1900 as a leap year for Lotus 1-2-3 compatibility.
    expect(parseDateText("2/29/1900")).toBe(60);
    expect(parseDateText("1900-02-29")).toBe(60);
    expect(parseDateText("2/28/1900")).toBe(59);
    expect(parseDateText("3/1/1900")).toBe(61);
    expect(parseDateText("2/29/1901")).toBeNull();
  });

  it("rejects invalid or unsupported text", () => {
    for (const text of ["2/30/2011", "13/1/2011", "25:00", "hello", ""]) {
      expect(parseDateText(text)).toBeNull();
    }
  });
});
