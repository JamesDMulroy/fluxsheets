import { describe, it, expect } from "vitest";
import { allRuleTypesSelectable, syncDefaultRange } from "../../components/ConditionalFormatEditor";
import { shouldCancelOnEscape } from "../../components/ConfirmModal";
import type { CFRuleType } from "../../types";

describe("ConditionalFormatEditor gate 19 regressions", () => {
  it("updates the default range when selection changes, preserving edits", () => {
    expect(syncDefaultRange("A1:A2", "A1:A2", "C1:C3")).toBe("C1:C3");
    expect(syncDefaultRange("B4", "A1:A2", "C1:C3")).toBe("B4");
  });

  // FSD4 (lead decision): Icon Set was never drawn and is no longer offered, so it is not a supported type.
  it("exposes all supported rule types in selectable categories", () => {
    const types: CFRuleType[] = ["greaterThan", "lessThan", "equalTo", "between", "notBetween", "textContains", "textNotContains", "textStartsWith", "textEndsWith", "colorScale", "dataBar", "duplicateValues", "uniqueValues", "aboveAverage", "belowAverage"];
    expect(allRuleTypesSelectable(types)).toBe(true);
  });

  it("does not cancel again from Escape after the modal closes", () => {
    expect(shouldCancelOnEscape(true)).toBe(true);
    expect(shouldCancelOnEscape(false)).toBe(false);
  });
});
