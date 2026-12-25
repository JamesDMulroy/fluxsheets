import { describe, expect, it } from "vitest";
import { parseRef } from "../../components/GoToDialog";
import { HELP_DIALOG_ROLE } from "../../components/Help";

describe("Go To dialog bounds", () => {
  it("rejects references outside row and column bounds", () => {
    expect(parseRef("A1", 10, 5)).toEqual({ row: 0, col: 0 });
    expect(parseRef("A11", 10, 5)).toBeNull();
    expect(parseRef("F1", 10, 5)).toBeNull();
  });

  it("marks the Help panel with the dialog role", () => {
    expect(HELP_DIALOG_ROLE).toBe("dialog");
  });
});
