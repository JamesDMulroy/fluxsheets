/**
 * Playwright config discovery — the permanent suite must not run capture specs.
 *
 * `prelaunch-screenshots.spec.ts` OVERWRITES the committed evidence bundle under
 * `docs/screenshots/prelaunch/`. The default config used to have no
 * `testIgnore`, so `npm run test:e2e` — and the hosted `e2e` CI job, which runs
 * exactly that — rewrote archived evidence every time anyone ran the tests.
 *
 * This is a vitest test, not a Playwright one, precisely so proving the split
 * never starts a browser or a dev server. It asserts the real config objects
 * against the real spec files on disk, so it fails if a pattern drifts, if a new
 * capture spec is added without wiring, or if the npm scripts stop pointing at
 * the configs they claim to.
 */
import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

import defaultConfig from "./playwright.config";
import screenshotsConfig from "./screenshots.playwright.config";

const E2E_DIR = path.dirname(fileURLToPath(import.meta.url));
const APP_DIR = path.resolve(E2E_DIR, "..");

/** Every spec file the `testDir: "."` root actually contains. */
const SPEC_FILES: string[] = fs
  .readdirSync(E2E_DIR)
  .filter((name) => name.endsWith(".spec.ts"))
  .sort();

/** Specs that generate/overwrite committed evidence and must be opt-in only. */
const CAPTURE_SPECS = ["prelaunch-screenshots.spec.ts"];

/** Apply a Playwright `testMatch`/`testIgnore` value to one file name. */
function matches(pattern: unknown, file: string): boolean {
  if (pattern instanceof RegExp) return pattern.test(file);
  if (Array.isArray(pattern)) return pattern.some((p) => matches(p, file));
  if (typeof pattern === "string") return file.includes(pattern);
  return false;
}

/** Playwright's own rule: discovered = matches testMatch and not testIgnore. */
function discovers(
  config: { testMatch?: unknown; testIgnore?: unknown },
  file: string,
): boolean {
  const included =
    config.testMatch === undefined ? true : matches(config.testMatch, file);
  const excluded =
    config.testIgnore === undefined ? false : matches(config.testIgnore, file);
  return included && !excluded;
}

describe("playwright config discovery", () => {
  it("has the capture specs it claims to have (fixture sanity)", () => {
    expect(SPEC_FILES.length).toBeGreaterThan(1);
    for (const capture of CAPTURE_SPECS) {
      expect(SPEC_FILES, `${capture} must exist for this test to mean anything`)
        .toContain(capture);
    }
  });

  it("the default suite excludes every capture spec", () => {
    for (const capture of CAPTURE_SPECS) {
      expect(
        discovers(defaultConfig, capture),
        `${capture} rewrites committed evidence and must not run in the default suite`,
      ).toBe(false);
    }
  });

  it("the default suite excludes Vitest-only test modules", () => {
    expect(discovers(defaultConfig, "config-discovery.test.ts")).toBe(false);
    expect(discovers(defaultConfig, "future-config-guard.test.ts")).toBe(false);
  });

  it("the default suite still discovers every functional spec", () => {
    const functional = SPEC_FILES.filter((f) => !CAPTURE_SPECS.includes(f));
    for (const spec of functional) {
      expect(
        discovers(defaultConfig, spec),
        `${spec} must stay in the permanent suite — the ignore pattern is over-matching`,
      ).toBe(true);
    }
    expect(functional.length).toBeGreaterThan(0);
  });

  it("the dedicated screenshots config discovers the capture spec and nothing else", () => {
    for (const spec of SPEC_FILES) {
      expect(
        discovers(screenshotsConfig, spec),
        `screenshots config discovery is wrong for ${spec}`,
      ).toBe(CAPTURE_SPECS.includes(spec));
    }
  });

  it("every spec is owned by exactly one config", () => {
    for (const spec of SPEC_FILES) {
      const owners = [
        discovers(defaultConfig, spec),
        discovers(screenshotsConfig, spec),
      ].filter(Boolean).length;
      expect(owners, `${spec} is discovered by ${owners} configs, expected 1`).toBe(1);
    }
  });

  it("a hypothetical perf spec would also stay out of the default suite", () => {
    // Guards the second half of the ignore pattern before anyone relies on it.
    expect(discovers(defaultConfig, "grid-scroll.perf.spec.ts")).toBe(false);
    expect(discovers(defaultConfig, "grid-scroll.spec.ts")).toBe(true);
  });

  it("the npm scripts point at the configs they claim to", () => {
    const scripts: Record<string, string> = JSON.parse(
      fs.readFileSync(path.join(APP_DIR, "package.json"), "utf8"),
    ).scripts;

    expect(scripts["test:e2e"]).toContain("e2e/playwright.config.ts");
    expect(scripts["test:e2e"]).not.toContain("screenshots");

    expect(
      scripts["test:screenshots"],
      "the capture harness needs an explicit script, or it is unreachable",
    ).toContain("e2e/screenshots.playwright.config.ts");

    // No other script may pull the capture config in implicitly.
    for (const [name, body] of Object.entries(scripts)) {
      if (name === "test:screenshots") continue;
      expect(
        body.includes("screenshots.playwright.config.ts"),
        `script "${name}" must not run the screenshot capture`,
      ).toBe(false);
    }
  });
});
