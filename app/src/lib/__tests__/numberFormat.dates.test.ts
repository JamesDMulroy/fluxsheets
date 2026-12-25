import { describe, expect, it } from "vitest";
import { formatCellValue, parseInput } from "../numberFormat";

describe("typed dates become serials", () => {
  it("parses m/d/yyyy to a serial", () => {
    expect(parseInput("8/22/2011")).toBe(40777);
  });
  it("parses yyyy-mm-dd to the same serial (no time zone shift)", () => {
    expect(parseInput("2011-08-22")).toBe(40777);
  });
  it("parses d-mmm-yyyy", () => {
    expect(parseInput("22-May-2011")).toBe(40685);
  });
  it("keeps non-dates as text", () => {
    expect(parseInput("hello")).toBe("hello");
  });
  it("parses a time of day to a fraction (unverified vs Excel)", () => {
    expect(parseInput("12:30") as number).toBeCloseTo(0.5208333333, 9);
  });
});

describe("date formats display serials", () => {
  it("formats yyyy-mm-dd", () => {
    expect(formatCellValue(40777, "yyyy-mm-dd")).toBe("2011-08-22");
  });
  it("formats h:mm from the fraction", () => {
    expect(formatCellValue(40777.5, "h:mm")).toBe("12:00");
  });
  it("shows Excel's fictitious 29 Feb 1900 for serial 60", () => {
    expect(formatCellValue(60, "yyyy-mm-dd")).toBe("1900-02-29");
  });
  it("formats weekday names from the serial (unverified vs Excel)", () => {
    expect(formatCellValue(40777, "dddd")).toBe("Monday");
  });
});
