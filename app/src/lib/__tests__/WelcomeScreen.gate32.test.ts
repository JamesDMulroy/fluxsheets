import { describe, expect, it } from "vitest";
import { shouldOpenRecentFile } from "../../components/WelcomeScreen";
import { auditCellContrast } from "../accessibilityEngine";

describe("G32 regression fixes", () => {
  it("opens a recent file only on the first click of a double-click activation", () => {
    expect(shouldOpenRecentFile(1)).toBe(true);
    expect(shouldOpenRecentFile(2)).toBe(false);
    expect(shouldOpenRecentFile(0)).toBe(true);
  });

  it("uses the normal contrast threshold for 14px text", () => {
    const issues = auditCellContrast("sheet", new Map([["A1", { textColor: "#777777", bgColor: "#ffffff", fontSize: 14 }]]), "#ffffff", "#000000");
    expect(issues[0]?.message).toContain("4.5:1 minimum for normal text");
  });
});
