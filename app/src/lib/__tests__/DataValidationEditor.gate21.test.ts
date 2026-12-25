import { describe, expect, it } from "vitest";
import { hasRequiredValidationCriteria } from "../../components/DataValidationEditor";
import { nextErrorBoundaryRetryKey } from "../../components/ErrorBoundary";

describe("DataValidationEditor required criteria", () => {
  it("requires required value fields before adding a rule", () => {
    expect(hasRequiredValidationCriteria({ type: "list" })).toBe(false);
    expect(hasRequiredValidationCriteria({ type: "list", value1: "A, B" })).toBe(true);
    expect(hasRequiredValidationCriteria({ type: "number", operator: "between", value1: "1" })).toBe(false);
    expect(hasRequiredValidationCriteria({ type: "number", operator: "between", value1: "1", value2: "5" })).toBe(true);
    expect(hasRequiredValidationCriteria({ type: "number", operator: "equal", value1: "0" })).toBe(true);
    expect(hasRequiredValidationCriteria({ type: "custom", value1: "VALUE > 0" })).toBe(true);
  });
});

describe("ErrorBoundary retry key", () => {
  it("advances the subtree key on retry", () => {
    expect(nextErrorBoundaryRetryKey(0)).toBe(1);
    expect(nextErrorBoundaryRetryKey(4)).toBe(5);
  });
});
