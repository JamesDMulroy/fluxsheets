import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const help = readFileSync(new URL("./Help.tsx", import.meta.url), "utf8");

describe("Help: version footer", () => {
  it("imports APP_VERSION", () => {
    expect(help).toContain('import { APP_VERSION } from "../lib/appVersion";');
  });

  it("footer uses APP_VERSION", () => {
    expect(help).toContain("FluxSheets v{APP_VERSION} — SummitFlux LLC");
    expect(help).not.toContain("v0.1.0");
  });
});
