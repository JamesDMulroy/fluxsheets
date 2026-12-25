import { describe, expect, it } from "vitest";
import { isValidGroupingRange } from "../../components/GroupingPanel";

describe("GroupingPanel range validation (gate 07)", () => {
  it("rejects reversed ranges for row ungroup", () => {
    expect(isValidGroupingRange(4, 2, 100)).toBe(false);
  });

  it("rejects reversed ranges for column ungroup", () => {
    expect(isValidGroupingRange(8, 3, 26)).toBe(false);
  });

  it("rejects Group ranges whose end exceeds active sheet bounds", () => {
    expect(isValidGroupingRange(0, 10, 10)).toBe(false);
  });
});