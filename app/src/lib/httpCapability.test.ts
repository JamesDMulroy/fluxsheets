import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

const repoRoot = fileURLToPath(new URL("../../..", import.meta.url));

function typescriptFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = `${directory}/${name}`;
    const stat = statSync(path);
    if (stat.isDirectory()) return typescriptFiles(path);
    // Test files name the package in their own assertions (this one included): scan app source only.
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

describe("removed HTTP plugin capability", () => {
  it("grants no http: permission", () => {
    const capability = JSON.parse(
      readFileSync(new URL("../../src-tauri/capabilities/default.json", import.meta.url), "utf8"),
    ) as { permissions: Array<string | { identifier: string }> };
    const httpPermissions = capability.permissions.filter((permission) => {
      const identifier = typeof permission === "string" ? permission : permission.identifier;
      return identifier.startsWith("http:");
    });
    expect(httpPermissions).toEqual([]);
  });

  it("has no plugin dependency and keeps reqwest on rustls", () => {
    const cargo = readFileSync(new URL("../../src-tauri/Cargo.toml", import.meta.url), "utf8");
    expect(cargo).not.toMatch(/^tauri-plugin-http\s*=/m);
    expect(cargo).toMatch(/reqwest\s*=\s*\{[^}]*default-features\s*=\s*false[^}]*rustls-tls[^}]*\}/s);
  });

  it("does not import the plugin from TypeScript source", () => {
    const src = fileURLToPath(new URL("../", import.meta.url));
    const imports = typescriptFiles(src).filter((path) =>
      readFileSync(path, "utf8").includes("@tauri-apps/plugin-http"),
    );
    expect(imports).toEqual([]);
  });
});
