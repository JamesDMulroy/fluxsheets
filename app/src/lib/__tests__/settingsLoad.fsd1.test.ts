import { describe, expect, it } from "vitest";
import { sanitizeStoredSettings, DEFAULT_SETTINGS } from "../../store/appStore";

const REMOVED_TOP = ["defaultFontFamily", "defaultFontSize", "autoCheckUpdates"];
const REMOVED_SURFACES = ["cloudSync", "plugins", "publishing", "webConnectors"];

describe("FSD1 settings load drops removed keys", () => {
  it("loads a stored 0.2.2 object, keeping live keys and dropping removed ones", () => {
    const stored = {
      theme: "light",
      accentColor: "blue",
      gridLines: false,
      defaultFontFamily: "Arial",
      defaultFontSize: 14,
      autoCheckUpdates: true,
      autoSave: true,
      autoSaveIntervalSec: 60,
      zoom: 1.5,
      recentFiles: [{ path: "a.fsx", name: "a.fsx", lastModified: 1 }],
      surfaces: {
        realtimeCollab: false,
        cloudSync: true,
        aiAssistant: true,
        plugins: true,
        publishing: true,
        webConnectors: true,
      },
    };
    const out = sanitizeStoredSettings(stored, DEFAULT_SETTINGS) as unknown as Record<string, unknown>;
    expect(out.theme).toBe("light");
    expect(out.accentColor).toBe("blue");
    expect(out.gridLines).toBe(false);
    expect(out.autoSave).toBe(true);
    expect(out.autoSaveIntervalSec).toBe(60);
    expect(out.zoom).toBe(1.5);
    expect(out.recentFiles).toHaveLength(1);
    expect((out.surfaces as Record<string, boolean>).aiAssistant).toBe(true);
    for (const k of REMOVED_TOP) expect(out).not.toHaveProperty(k);
    for (const k of REMOVED_SURFACES) expect(out.surfaces).not.toHaveProperty(k);
  });

  it("fills missing surfaces from defaults", () => {
    const out = sanitizeStoredSettings({ theme: "light" }, DEFAULT_SETTINGS);
    expect(out.theme).toBe("light");
    expect(out.surfaces).toEqual(DEFAULT_SETTINGS.surfaces);
  });

  it("returns the defaults for non-object input", () => {
    for (const bad of [null, undefined, 5, "x", [1, 2]]) {
      expect(sanitizeStoredSettings(bad, DEFAULT_SETTINGS)).toEqual(DEFAULT_SETTINGS);
    }
  });
});
