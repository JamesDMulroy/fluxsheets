import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

const src = readFileSync(join(__dirname, "..", "..", "components", "Settings.tsx"), "utf8");
const toggleStart = src.indexOf("function Toggle(");
const toggleSrc = src.slice(toggleStart);

describe("Settings switches are keyboard operable (FSD9)", () => {
  it("finds the Toggle component", () => {
    expect(toggleStart).toBeGreaterThan(-1);
  });

  it("renders the switch as a button with role=switch and aria-checked", () => {
    const m = toggleSrc.match(/<button\b[^>]*>/);
    expect(m).not.toBeNull();
    expect(m![0]).toContain('type="button"');
    expect(m![0]).toContain('role="switch"');
    expect(m![0]).toContain("aria-checked");
  });

  it("never puts role=switch on a label", () => {
    const labels = src.match(/<label\b[^>]*>/g) ?? [];
    for (const tag of labels) expect(tag).not.toContain('role="switch"');
    expect(src).not.toMatch(/<label\b[^>]*role="switch"/);
  });
});
