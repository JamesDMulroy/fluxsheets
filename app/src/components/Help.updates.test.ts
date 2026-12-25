import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

// FSD12: Help says, like the README "Updates" section, that the app never checks for
// updates by itself and where new versions are published (same wording as README "## Updates").
const help = readFileSync(new URL("./Help.tsx", import.meta.url), "utf8");

describe("Help: Updates section", () => {
  it("Help has an Updates section after Formulas with the same facts", () => {
    const at = help.indexOf('<Section title="Updates">');
    expect(at).toBeGreaterThan(help.indexOf('<Section title="Formulas">'));
    const section = help.slice(at, help.indexOf("</Section>", at));
    expect(section).toContain("FluxSheets never checks for updates by itself.");
    expect(section).toContain("https://jamesmulroy.com/git/");
    expect(section).toMatch(/workbooks and settings are kept/);
  });
  it("Help makes no network request and opens no link by itself", () => {
    expect(help).not.toMatch(/\bfetch\(|window\.open\(|openUrl\(/);
  });
});
