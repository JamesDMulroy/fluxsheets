import { describe, it, expect } from "vitest";
import { shouldAutosaveToFile, autosaveIntervalMs } from "./autosave";

// F regression: autoSave was a DEAD setting (toggled in UI, no timer/save wired). These pin
// the policy the new App.tsx timer enforces.
describe("autosave policy (F)", () => {
  it("saves only when enabled AND dirty AND a file path exists", () => {
    expect(shouldAutosaveToFile({ autoSave: true, isDirty: true, hasFilePath: true })).toBe(true);
    expect(shouldAutosaveToFile({ autoSave: false, isDirty: true, hasFilePath: true })).toBe(false);
    expect(shouldAutosaveToFile({ autoSave: true, isDirty: false, hasFilePath: true })).toBe(false);
    expect(shouldAutosaveToFile({ autoSave: true, isDirty: true, hasFilePath: false })).toBe(false);
  });

  it("clamps the interval to [5s, 3600s] and defaults bad input to 30s", () => {
    expect(autosaveIntervalMs(30)).toBe(30_000);
    expect(autosaveIntervalMs(1)).toBe(5_000);      // floor
    expect(autosaveIntervalMs(99999)).toBe(3_600_000); // ceil
    expect(autosaveIntervalMs(0)).toBe(30_000);     // default
    expect(autosaveIntervalMs(NaN)).toBe(30_000);
  });
});
