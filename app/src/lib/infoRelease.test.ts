import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { evaluateFormula } from "./formulaEngine";
import { APP_VERSION } from "./appVersion";

// FSD11: INFO("release") and INFO("osversion") report the real app version from
// app/package.json, not a hardcoded string that goes stale at every release.
const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as { version: string };
const ev = (f: string) => evaluateFormula(f, () => null).value;

describe("INFO reads the real version", () => {
  it("APP_VERSION is package.json's version", () => {
    expect(APP_VERSION).toBe(pkg.version);
    expect(APP_VERSION).toMatch(/^\d+\.\d+\.\d+/);
  });
  it("INFO(\"release\") is the version", () => {
    expect(ev('INFO("release")')).toBe(pkg.version);
    expect(ev('INFO("RELEASE")')).toBe(pkg.version);
  });
  it("INFO(\"osversion\") names the app and version", () => {
    expect(ev('INFO("osversion")')).toBe(`FluxSheets ${pkg.version}`);
  });
  it("other INFO types are unchanged", () => {
    expect(ev('INFO("system")')).toBe("FluxSheets");
    expect(ev('INFO("nope")')).toBe("#VALUE!");
  });
  it("no hardcoded 0.2.0 left in INFO", () => {
    const src = readFileSync(new URL("./formulaEngine.ts", import.meta.url), "utf8");
    const info = src.slice(src.indexOf('case "INFO"'), src.indexOf('case "INFO"') + 600);
    expect(info).not.toMatch(/"0\.2\.\d"/);
  });
});
