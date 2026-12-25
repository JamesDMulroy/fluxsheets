import { describe, it, expect } from "vitest";
import { applyDateGrouping } from "../pivotEngine";

describe("pivot date grouping reads dates through dates.ts", () => {
  it("groups serial 45306 (2024-01-15)", () => {
    expect(applyDateGrouping(45306, "year")).toBe("2024");
    expect(applyDateGrouping(45306, "quarter")).toBe("Q1 2024");
    expect(applyDateGrouping(45306, "month")).toBe("2024-01");
    expect(applyDateGrouping(45306, "day")).toBe("2024-01-15");
  });

  it("week for 2024-01-15 (unverified vs Excel)", () => {
    // Old formula: jan1 2024 is a Monday (1); 14 days later: ceil((14 + 1 + 1) / 7) = 3
    expect(applyDateGrouping(45306, "week")).toBe("2024-W03");
  });

  it("serial 60 is the fictitious 1900-02-29", () => {
    expect(applyDateGrouping(60, "day")).toBe("1900-02-29");
  });

  it("serial 59 is 1900-02-28", () => {
    expect(applyDateGrouping(59, "day")).toBe("1900-02-28");
  });

  it("text dates group like the serial", () => {
    for (const g of ["year", "quarter", "month", "day", "week"] as const) {
      expect(applyDateGrouping("2024-01-15", g)).toBe(applyDateGrouping(45306, g));
    }
  });

  it("non-date text stays as is", () => {
    expect(applyDateGrouping("hello", "month")).toBe("hello");
  });

  it("grouping none is unchanged", () => {
    expect(applyDateGrouping(45306, "none")).toBe("45306");
    expect(applyDateGrouping("hello", "none")).toBe("hello");
    expect(applyDateGrouping(null, "none")).toBe("(blank)");
  });
});
