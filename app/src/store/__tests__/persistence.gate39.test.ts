import { beforeEach, describe, expect, it } from "vitest";
import { clearWorkbookState, loadRecentFiles, loadRecoveryState, loadWorkbookSavedAt, saveWorkbookState } from "../persistence";

describe("persistence JSON validation", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("filters malformed recent-file entries", () => {
    localStorage.setItem("fluxsheets-recent", JSON.stringify([
      { path: "/valid.xlsx", name: "valid.xlsx", lastModified: 12 },
      { path: 42, name: "bad.xlsx", lastModified: 12 },
      { path: "/missing-date.xlsx", name: "missing-date.xlsx" },
    ]));

    expect(loadRecentFiles()).toEqual([
      { path: "/valid.xlsx", name: "valid.xlsx", lastModified: 12 },
    ]);
  });

  it("records when the workbook was saved, and forgets it on clear", () => {
    expect(loadWorkbookSavedAt()).toBeUndefined();
    saveWorkbookState("{}");
    expect(loadWorkbookSavedAt()).toBeGreaterThan(0);
    clearWorkbookState();
    expect(loadWorkbookSavedAt()).toBeUndefined();
  });

  it("rejects recovery state missing or mistyping required fields", () => {
    localStorage.setItem("fluxsheets-recovery", JSON.stringify({
      json: "{}",
      timestamp: "yesterday",
      fileName: "book.xlsx",
    }));

    expect(loadRecoveryState()).toBeNull();
  });
});
