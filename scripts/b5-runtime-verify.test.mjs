import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ownedPidsToStop, resolveConfig } from "./b5-runtime-verify.mjs";

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)));

test("resolveConfig uses environment overrides", () => {
  assert.deepEqual(resolveConfig({
    FLUXSHEETS_EXE: "custom.exe",
    FLUXSHEETS_B5_LOG: "custom.log",
  }, repoRoot), { exe: "custom.exe", log: "custom.log" });
});

test("resolveConfig defaults beneath the repository root", () => {
  const config = resolveConfig({}, repoRoot);
  assert.equal(config.exe, join(repoRoot, "app/src-tauri/target/debug/fluxsheets.exe"));
  assert.equal(config.log, join(repoRoot, ".tmp/b5-runtime-verify.log"));
  assert.doesNotMatch(config.exe, /^[A-Za-z]:/);
  assert.doesNotMatch(config.log, /^[A-Za-z]:/);
});

test("ownedPidsToStop includes only the launched PID", () => {
  assert.deepEqual(ownedPidsToStop(1234), [1234]);
  assert.deepEqual(ownedPidsToStop(undefined), []);
});

test("source has no image-wide taskkill or KboxRun", async () => {
  const source = await readFile(new URL("./b5-runtime-verify.mjs", import.meta.url), "utf8");
  assert.doesNotMatch(source, /taskkill\s+\/IM/i);
  assert.doesNotMatch(source, /KboxRun/);
});
