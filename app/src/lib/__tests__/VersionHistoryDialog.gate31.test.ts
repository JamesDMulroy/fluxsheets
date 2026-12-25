import { describe, expect, it } from "vitest";
import { parseVersionSnapshots, restoreErrorMessage } from "../../components/VersionHistoryDialog";
import { shortcutModifier } from "../../components/Welcome";

describe("Version History gate 31 regressions", () => {
  it("rejects localStorage arrays with malformed snapshot entries", () => {
    expect(parseVersionSnapshots(JSON.stringify([{ id: "bad" }]))).toEqual([]);
    expect(parseVersionSnapshots(JSON.stringify([{ id: "v1", name: "Good", timestamp: 1, data: "{}", cellCount: 2, sheetCount: 1 }]))).toHaveLength(1);
  });

  it("produces a user-visible restore failure message", () => {
    expect(restoreErrorMessage(new Error("broken workbook"))).toContain("broken workbook");
  });

  it("uses Ctrl for Windows shortcut hints", () => {
    expect(shortcutModifier("Windows")).toBe("Ctrl");
    expect(shortcutModifier("MacIntel")).toBe("⌘");
    expect(shortcutModifier("Linux x86_64")).toBe("Ctrl");
  });
});
