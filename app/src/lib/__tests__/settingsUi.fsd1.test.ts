import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

const src = readFileSync(join(__dirname, "..", "..", "components", "Settings.tsx"), "utf8");

describe("Settings has no dead controls (FSD1)", () => {
  it.each([
    "Cloud sync",
    "Plugins & macros",
    "Publish to web",
    "Web data connectors",
    "Default Font",
  ])("does not contain %s", label => {
    expect(src).not.toContain(label);
  });

  it("does not offer default font selects", () => {
    expect(src).not.toContain("defaultFontFamily");
    expect(src).not.toContain("defaultFontSize");
  });

  it("keeps the AI assistant switch", () => {
    expect(src).toContain("AI assistant");
    expect(src).toContain("Real-time collaboration");
  });
});
