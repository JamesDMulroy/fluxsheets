import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const readComponent = (name: string) =>
  readFileSync(`src/components/${name}`, "utf8");

describe("free release component source checks", () => {
  it("keeps Solver, Scenarios, Pivot Table, Chart, and Macros unlocked", () => {
    const source = readComponent("Toolbar.tsx");
    for (const label of ["Solver", "Scenarios", "Pivot Table", "Chart", "Macros"]) {
      const control = source.match(new RegExp(
        String.raw`\{\s*label\s*:\s*["']${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["'][\s\S]*?\}`,
      ));
      expect(control, `control object for ${label} is defined`).not.toBeNull();
      expect(control?.[0], `${label} has no locked or disabled property`).not.toMatch(/\b(?:locked|disabled)\s*:/);
    }
    expect(source).not.toMatch(/pro-lock-mark|ProLockMark|start a free trial|useEntitlements|lib\/Gate/i);
  });

  it("uses AiKeyField and loaded AI config without an API key input", () => {
    const source = readComponent("AIDataAnalysisDialog.tsx");
    expect(source).toMatch(/import\s*\{[^}]*\bAiKeyField\b[^}]*\}\s*from\s*["'][^"']*AiKeyField["']/);
    expect(source).toMatch(/<AiKeyField\b/);
    expect(source).toMatch(/import\s*\{[^}]*\bloadAiConfig\b[^}]*\}\s*from\s*["'][^"']*aiConfig["']/);
    expect(source).toMatch(/loadAiConfig\s*\(/);
    expect(source).not.toMatch(/const\s*\[\s*\w*(?:apiKey|key)\w*\s*,/i);
    expect(source).not.toMatch(/\bsetApiKey\b/i);
    expect(source).not.toMatch(/<input\b[^>]*\bapiKey\b[^>]*>/i);
    expect(source).toMatch(/analyzeData\s*\([\s\S]*?\bconfig\s*!?/);
  });
});
