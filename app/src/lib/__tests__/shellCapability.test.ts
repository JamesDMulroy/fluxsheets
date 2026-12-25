import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Nothing in FluxSheets 0.3.0 uses the shell plugin (its only user was the
// never-opened Account/Updates panel, removed with the no-updater decision), so the permission, the
// Rust plugin and every import are gone and must stay gone.
const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");
const sources = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "__tests__" ? [] : sources(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });

describe("shell plugin removed", () => {
  it("the capability grants no shell permission", () => {
    const cap = JSON.parse(read("src-tauri/capabilities/default.json"));
    const ids = cap.permissions.map((p: unknown) => (typeof p === "string" ? p : (p as { identifier?: string }).identifier ?? ""));
    expect(ids.filter((id: string) => id.startsWith("shell:"))).toEqual([]);
  });

  it("the Rust app neither depends on nor registers tauri-plugin-shell", () => {
    expect(read("src-tauri/Cargo.toml")).not.toMatch(/^tauri-plugin-shell\s*=/m);
    expect(read("src-tauri/src/lib.rs")).not.toContain("tauri_plugin_shell");
  });

  it("no app source imports @tauri-apps/plugin-shell", () => {
    const offenders = sources(join(process.cwd(), "src")).filter((f) => readFileSync(f, "utf8").includes("@tauri-apps/plugin-shell"));
    expect(offenders).toEqual([]);
  });
});
