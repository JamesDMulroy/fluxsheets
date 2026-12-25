import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();

function read(relativePath: string): string {
  return readFileSync(join(root, relativePath), "utf8");
}

function sourceFiles(directory: string): string[] {
  const absoluteDirectory = join(root, directory);
  const files: string[] = [];

  for (const entry of readdirSync(absoluteDirectory, { withFileTypes: true })) {
    const path = join(absoluteDirectory, entry.name);
    if (entry.isDirectory()) files.push(...sourceFiles(relative(root, path)));
    else if (/\.tsx?$/.test(entry.name)) files.push(path);
  }

  return files;
}

describe("free release guard", () => {
  it("removes all licensing and Pro-only source files", () => {
    for (const path of [
      "src-tauri/src/entitlements.rs",
      "src-tauri/src/license.rs",
      "src/lib/entitlements.ts",
      "src/lib/useEntitlements.tsx",
      "src/lib/Gate.tsx",
      "src/components/LicenseSettings.tsx",
      "src/components/LicenseGate.tsx",
      "src/components/LicenseGate.test.ts",
      "e2e/pro-gate.spec.ts",
      "../site/js/bastion.js",
    ]) {
      expect(existsSync(join(root, path)), `${path} must not exist`).toBe(false);
    }
  });

  it("removes licensing and Pro-only UI strings from src", () => {
    const forbidden = [
      "Upgrade to Pro",
      "Start 14-day trial",
      "— Pro (start a free trial)",
      "License server URL",
      "Checking license",
    ];
    for (const path of sourceFiles("src")) {
      if (path === join(root, "src/__tests__/free-release.test.ts")) continue;
      const contents = readFileSync(path, "utf8");
      for (const text of forbidden) {
        expect(contents, `${relative(root, path)} must not contain ${text}`).not.toContain(text);
      }
    }
  });

  it("removes licensing and updater modules from lib.rs", () => {
    const contents = read("src-tauri/src/lib.rs");
    for (const text of ["mod license", "mod entitlements", "license::", "entitlements::", "tauri_plugin_updater"]) {
      expect(contents, `lib.rs must not contain ${text}`).not.toContain(text);
    }
  });

  it("removes license API routes and entitlement checks", () => {
    const contents = read("src-tauri/src/api.rs");
    for (const text of ["/v1/license", "/v1/pro/", "require_entitlement", "entitlement_for_method"]) {
      expect(contents, `api.rs must not contain ${text}`).not.toContain(text);
    }
  });

  it("removes the updater plugin configuration and capability", () => {
    const config = JSON.parse(read("src-tauri/tauri.conf.json"));
    expect(config.plugins?.updater, "tauri.conf.json must not define plugins.updater").toBeUndefined();

    const capabilities = JSON.parse(read("src-tauri/capabilities/default.json"));
    const permissions = capabilities.permissions ?? [];
    expect(permissions.some((permission: unknown) => typeof permission === "string" && permission.startsWith("updater:")), "default capabilities must not grant updater permissions").toBe(false);
  });

  it("removes licensing and updater dependencies", () => {
    const contents = read("src-tauri/Cargo.toml");
    for (const dependency of ["tauri-plugin-updater", "ed25519-dalek"]) {
      expect(contents, `Cargo.toml must not depend on ${dependency}`).not.toMatch(new RegExp(`^${dependency}\\s*=`, "m"));
    }
  });

  it("uses the credential store only for the user's AI keys (keystore.rs), never for licensing", () => {
    const rustDir = join(root, "src-tauri/src");
    for (const name of readdirSync(rustDir)) {
      if (!name.endsWith(".rs") || name === "keystore.rs") continue;
      expect(readFileSync(join(rustDir, name), "utf8"), `${name} must not use keyring`).not.toContain("keyring::");
    }
    const secrets = read("src-tauri/src/keystore.rs");
    expect(secrets).toContain('"com.summitflux.fluxsheets.secrets"');
    expect(secrets).not.toMatch(/fluxsheets\.(entitlements|license)/);
  });
});

// A worker once wrote PowerShell's newline escape (backtick-n) into a Rust file instead of a real
// newline, which turned a line of code into part of a comment. This scans every text file in the
// repository (outside PowerShell scripts) for that escape. The patterns are built from char codes so
// this file does not match itself.
describe("files are written with real newlines", () => {
  const repoRoot = join(root, "..");
  const BT = String.fromCharCode(96);
  const SKIP_DIRS = new Set([".git", "node_modules", "target", "dist", ".tmp", "test-results", "playwright-report"]);
  const TEXT = /\.(ts|tsx|js|mjs|cjs|rs|json|toml|ya?ml|html|css|sh|py|md|txt)$/;
  // An escaped newline glued to the end of a word or punctuation (what a joined line looks like),
  // unless word characters and a closing backtick follow (an inline code span starting with n).
  // Inline code that starts after a space or an opening bracket is not matched. Two escaped
  // newlines in a row, and the escaped CR LF pair, are matched anywhere.
  const escape = new RegExp(`(?<=[\\w.,;:)\\]}>])${BT}n(?!\\w*${BT})|${BT}n${BT}n|${BT}r${BT}n`);

  function textFiles(directory: string): string[] {
    const files: string[] = [];
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) files.push(...textFiles(path));
      } else if (TEXT.test(entry.name)) {
        files.push(path);
      }
    }
    return files;
  }

  it("has no literal backtick-n or backtick-r-backtick-n outside PowerShell files", () => {
    const offenders: string[] = [];
    for (const path of textFiles(repoRoot)) {
      readFileSync(path, "utf8").split("\n").forEach((line, index) => {
        if (escape.test(line)) offenders.push(`${relative(repoRoot, path)}:${index + 1}`);
      });
    }
    expect(offenders, "write files with real newlines").toEqual([]);
  });

  it("detects the escape it guards against and spares inline code", () => {
    for (const bad of [`/// doc${BT}n    fn main() {}`, `foo();${BT}nbar();`, `First line.${BT}nSecond line`, `a${BT}n${BT}nb`, `a${BT}r${BT}nb`]) {
      expect(escape.test(bad), bad).toBe(true);
    }
    for (const ok of [`formula: ${BT}n - d * floor(n/d)${BT}`, `run ${BT}npm run gate${BT} first`, `const s = ${BT}name${BT};`, `(${BT}node${BT})`]) {
      expect(escape.test(ok), ok).toBe(false);
    }
  });
});

// A test file vitest never collects cannot fail, so it proves nothing. While vitest.config.ts only
// includes *.test.ts, no *.test.tsx may exist under src (rewrite such a test as a .test.ts against the
// module and its invoke calls; rendering is covered by the e2e specs).
describe("every unit test file can run", () => {
  it("has no *.test.tsx while vitest only collects *.test.ts", () => {
    const config = readFileSync(join(process.cwd(), "vitest.config.ts"), "utf8");
    if (/\.test\.tsx|\.test\.\{?ts,tsx|test\.\[jt\]sx|\.tsx\?/.test(config)) return;
    const found: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(join(process.cwd(), dir), { withFileTypes: true })) {
        const path = `${dir}/${entry.name}`;
        if (entry.isDirectory()) { if (entry.name !== "node_modules") walk(path); }
        else if (entry.name.endsWith(".test.tsx")) found.push(path);
      }
    };
    walk("src");
    expect(found, "these tests never run; rewrite them as .test.ts").toEqual([]);
  });
});
