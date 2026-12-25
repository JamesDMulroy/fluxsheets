/**
 * FluxSheets performance baseline — orchestrator.
 *
 * One command (`npm run perf:baseline`) runs the whole evidence batch:
 *   1. production Vite build (skip with --skip-build when dist/ is current)
 *   2. store/formula-engine runs  (vitest, e2e/perf/store.perf.ts)
 *   3. browser UI runs            (headless chromium vs `vite preview`)
 * then validates both JSON outputs and merges them into
 * e2e/perf/.artifacts/perf-baseline.json with machine/runtime metadata.
 *
 * Failure contract: any harness error (build failure, vitest red, browser
 * milestone missed, console error, malformed JSON) exits non-zero. Timing
 * values are recorded and printed but NEVER asserted — this machine is one
 * noisy data point, so no speculative thresholds are enforced here.
 *
 * All artifacts land in gitignored e2e/perf/.artifacts/; datasets are generated
 * at runtime. The browser run tears down its own preview server and browser.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import os from "node:os";

const HERE = dirname(fileURLToPath(import.meta.url));
const APP_DIR = resolve(HERE, "../..");
const ARTIFACTS = resolve(HERE, ".artifacts");
const STORE_OUT = resolve(ARTIFACTS, "store-results.json");
const BROWSER_OUT = resolve(ARTIFACTS, "browser-results.json");
const MERGED_OUT = resolve(ARTIFACTS, "perf-baseline.json");
const skipBuild = process.argv.includes("--skip-build");

function run(label, cmd, args, extraEnv = {}) {
  console.log(`\n[perf] === ${label} ===`);
  const r = spawnSync(cmd, args, {
    cwd: APP_DIR,
    stdio: "inherit",
    env: { ...process.env, ...extraEnv },
  });
  if (r.error) throw new Error(`${label}: failed to start: ${r.error}`);
  if (r.status !== 0) throw new Error(`${label}: exited with status ${r.status}`);
}

function loadRuns(path, runName) {
  if (!existsSync(path)) throw new Error(`missing ${runName} results at ${path}`);
  const parsed = JSON.parse(readFileSync(path, "utf8"));
  if (!parsed || !Array.isArray(parsed.runs) || parsed.runs.length === 0) {
    throw new Error(`malformed ${runName} results at ${path}: no runs[]`);
  }
  const latest = parsed.runs[parsed.runs.length - 1];
  if (latest.run !== runName) {
    throw new Error(`latest run in ${path} has run "${latest.run}", expected "${runName}"`);
  }
  return latest;
}

function summarizeBrowser(benchmarks) {
  const lines = [];
  for (const [k, v] of Object.entries(benchmarks)) {
    lines.push(`  ${k}: median ${v.median}ms p95 ${v.p95}ms (n=${v.iterations})`);
  }
  return lines;
}

function summarizeStore(results) {
  const lines = [];
  for (const run of results) {
    lines.push(`  [${run.run}] ${run.cells} cells / ${run.formulas} formulas, .fxs ${run.fxsBytes} bytes`);
    for (const [k, v] of Object.entries(run.benchmarks)) {
      lines.push(`    ${k}: median ${v.median}ms p95 ${v.p95}ms (n=${v.iterations})`);
    }
  }
  return lines;
}

function main() {
  mkdirSync(ARTIFACTS, { recursive: true });

  if (!skipBuild) {
    run("production build (vite)", process.execPath, [
      resolve(APP_DIR, "node_modules/typescript/bin/tsc"), "-b",
    ]);
    run("production build (vite)", process.execPath, [
      resolve(APP_DIR, "node_modules/vite/bin/vite.js"), "build",
    ]);
  } else if (!existsSync(resolve(APP_DIR, "dist/index.html"))) {
    throw new Error("--skip-build given but dist/index.html does not exist");
  }

  run("store/formula-engine runs (vitest)", process.execPath, [
    resolve(APP_DIR, "node_modules/vitest/vitest.mjs"), "run",
    "--config", "e2e/perf/vitest.perf.config.ts",
  ], { PERF_STORE_OUT: STORE_OUT });

  run("browser UI runs (vite preview + chromium)", process.execPath, [
    resolve(APP_DIR, "e2e/perf/browser-bench.mjs"),
  ], { PERF_BROWSER_OUT: BROWSER_OUT });

  // Validate + merge
  const store = loadRuns(STORE_OUT, "store-formula-engine");
  const browser = loadRuns(BROWSER_OUT, "browser-ui-production-preview");
  if (!Array.isArray(store.results) || store.results.length === 0) {
    throw new Error("store results contain no runs");
  }
  if (!browser.benchmarks || Object.keys(browser.benchmarks).length === 0) {
    throw new Error("browser results contain no benchmarks");
  }

  const merged = {
    generatedAt: new Date().toISOString(),
    machine: {
      platform: `${os.type()} ${os.release()} (${os.arch()})`,
      cpu: `${os.cpus()[0]?.model ?? "unknown"} x${os.cpus().length}`,
      memoryGB: Math.round((os.totalmem() / 2 ** 30) * 10) / 10,
      node: process.version,
    },
    buildMode: {
      storeRun: store.buildMode,
      browserRun: browser.buildMode,
    },
    scopeNotes: [
      "Store runs: Node/vitest against src — safeTauri no-op, no browser, no disk IPC, no native XLSX serialization.",
      "Browser runs: production vite build via vite preview + headless chromium — NOT installed-Tauri cold start.",
      "500k/1M-row dense-object budgets, installed-build timings (incl. <100ms save), real disk IPC, native XLSX serialization, and loopback REST health (<20ms) are explicit remaining gaps — not measured here.",
    ],
    store,
    browser,
  };
  writeFileSync(MERGED_OUT, JSON.stringify(merged, null, 2));

  console.log(`\n[perf] === summary (recorded, not gated) ===`);
  console.log(`[perf] machine: ${merged.machine.cpu}, ${merged.machine.memoryGB}GB, node ${merged.machine.node}`);
  console.log("[perf] browser UI runs (production preview):");
  for (const l of summarizeBrowser(browser.benchmarks)) console.log(`[perf]${l}`);
  console.log("[perf] store/formula-engine runs (node):");
  for (const l of summarizeStore(store.results)) console.log(`[perf]${l}`);
  console.log(`\n[perf] merged results -> ${MERGED_OUT}`);
}

try {
  main();
} catch (e) {
  console.error(`\n[perf] FAILED: ${e?.message ?? e}`);
  process.exit(1);
}
