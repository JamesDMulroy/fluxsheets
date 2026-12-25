import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const conf = JSON.parse(readFileSync(join(process.cwd(), "src-tauri/tauri.conf.json"), "utf8"));
const csp: string = conf.app.security.csp;
const directive = (name: string) => (csp.split(";").map((d) => d.trim()).find((d) => d.startsWith(`${name} `)) ?? "").split(/\s+/).slice(1);

describe("FluxSheets WebView CSP", () => {
  it("loads images only from the app, data: and blob: (no remote images, IMAGE(), cell pictures or remote CSS)", () => {
    expect(directive("img-src")).toEqual(["'self'", "data:", "blob:"]);
    expect(directive("style-src")).not.toContain("https:");
  });

  it("cannot reach the local REST API or any localhost port from the WebView", () => {
    const connect = directive("connect-src");
    expect(connect).toEqual(["'self'", "ipc:", "http://ipc.localhost"]);
    expect(connect.some((s) => /127\.0\.0\.1|\/\/localhost/.test(s))).toBe(false);
  });
});
