/**
 * FluxSheets performance baseline — BROWSER UI tier (production build).
 *
 * Serves the production Vite build via `vite preview` on a dedicated port
 * (127.0.0.1:1439, never the dev port) and drives the real UI in headless
 * Chromium: cold navigation to the welcome screen, welcome -> grid, live cell
 * editing + formula recalculation render, and the Find & Replace search UI.
 *
 * Scope honesty: these are BROWSER timings with safeTauri no-op (no Tauri
 * runtime, no disk IPC, no native XLSX serialization). They say nothing about
 * installed-Tauri cold start — that remains a documented gap.
 *
 * Wall-clock is measured from the Node side (goto/click -> selector visible),
 * so samples include Playwright IPC overhead; that overhead is constant across
 * iterations and the numbers are used comparatively, never as thresholds.
 *
 * Writes/appends JSON to PERF_BROWSER_OUT (default e2e/perf/.artifacts/
 * browser-results.json) and ALWAYS tears down the browser and preview server,
 * including on failure. Exits non-zero on any harness error (missing
 * milestone, console error, wrong rendered value) — timing values themselves
 * are recorded, never asserted.
 */
import { chromium } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const APP_DIR = resolve(HERE, "../..");
const OUT_PATH = process.env.PERF_BROWSER_OUT
  ? resolve(process.env.PERF_BROWSER_OUT)
  : resolve(HERE, ".artifacts/browser-results.json");
const PORT = Number(process.env.PERF_PREVIEW_PORT ?? 1439);
const BASE = `http://127.0.0.1:${PORT}`;
const ITERATIONS = Number(process.env.PERF_BROWSER_ITERS ?? 5);
const PREVIEW_START_TIMEOUT_MS = 60_000;
const MILESTONE_TIMEOUT_MS = 30_000;

function stats(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const pick = (q) => sorted[Math.min(sorted.length - 1, Math.floor(q * (sorted.length - 1)))];
  const r = (n) => Math.round(n * 100) / 100;
  return {
    unit: "ms",
    iterations: samples.length,
    samples: samples.map(r),
    median: r(pick(0.5)),
    p95: r(pick(0.95)),
    min: r(sorted[0]),
    max: r(sorted[sorted.length - 1]),
  };
}

async function waitForServer(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = null;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { method: "HEAD" });
      if (res.ok) return;
      lastErr = new Error(`HTTP ${res.status}`);
    } catch (e) {
      lastErr = e;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`preview server did not come up at ${url}: ${lastErr}`);
}

const cell = (page, r, c) =>
  page.locator(`[role="gridcell"][aria-rowindex="${r}"][aria-colindex="${c}"]`);

async function waitCellText(page, r, c, expected) {
  await page.waitForFunction(
    ([rr, cc, text]) => {
      const el = document.querySelector(
        `[role="gridcell"][aria-rowindex="${rr}"][aria-colindex="${cc}"]`,
      );
      return el && el.textContent && el.textContent.trim() === text;
    },
    [r, c, expected],
    { timeout: MILESTONE_TIMEOUT_MS },
  );
}

async function runIteration(browser, index) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const consoleErrors = [];
  page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text().split("\n")[0]); });
  page.on("pageerror", (e) => consoleErrors.push(`pageerror: ${String(e).split("\n")[0]}`));

  const out = { samples: {}, gridCells: 0 };
  try {
    // 1. cold navigation -> welcome screen stable
    let t0 = performance.now();
    await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
    await page.locator(".fx-headline").waitFor({ state: "visible", timeout: MILESTONE_TIMEOUT_MS });
    out.samples.startup_nav_to_welcome = performance.now() - t0;

    // 2. welcome -> interactive grid stable
    t0 = performance.now();
    await page.getByRole("button", { name: /Open a new sheet/i }).click();
    await page.locator('[role="grid"]').first().waitFor({ state: "visible", timeout: MILESTONE_TIMEOUT_MS });
    await cell(page, 1, 1).waitFor({ state: "visible", timeout: MILESTONE_TIMEOUT_MS });
    out.samples.welcome_click_to_grid = performance.now() - t0;
    out.gridCells = await page.locator('[role="gridcell"]').count();
    if (out.gridCells < 50) throw new Error(`harness error: only ${out.gridCells} gridcells rendered`);

    // 3. plain cell edit -> rendered value
    await cell(page, 1, 1).click();
    await page.keyboard.type("7", { delay: 12 });
    t0 = performance.now();
    await page.keyboard.press("Enter");
    await waitCellText(page, 1, 1, "7");
    out.samples.cell_edit_render = performance.now() - t0;

    // 4. formula edit -> dependent recalculation rendered
    await cell(page, 2, 1).click();
    await page.keyboard.type("=A1*6", { delay: 12 });
    t0 = performance.now();
    await page.keyboard.press("Enter");
    await waitCellText(page, 2, 1, "42");
    out.samples.formula_recalc_render = performance.now() - t0;

    // 5. Find & Replace UI -> match count for a real query
    t0 = performance.now();
    await page.getByTitle(/Find & Replace/).first().click();
    await page.getByPlaceholder("Find...").click();
    await page.keyboard.type("42", { delay: 12 });
    await page.getByText(/of 1 matches/).waitFor({ state: "visible", timeout: MILESTONE_TIMEOUT_MS });
    out.samples.find_ui_search = performance.now() - t0;

    if (consoleErrors.length > 0) {
      throw new Error(`console errors during iteration: ${consoleErrors.join(" | ")}`);
    }
  } finally {
    await context.close().catch(() => {});
  }
  return out;
}

async function main() {
  console.log(`[perf] starting vite preview (production build) on ${BASE}`);
  // Spawn vite's bin JS directly so killing the child reliably stops the listener
  // (no .cmd/shell wrapper that would orphan a grandchild process).
  const preview = spawn(
    process.execPath,
    [resolve(APP_DIR, "node_modules/vite/bin/vite.js"), "preview", "--port", String(PORT), "--strictPort", "--host", "127.0.0.1"],
    { cwd: APP_DIR, stdio: ["ignore", "pipe", "pipe"] },
  );
  let previewLog = "";
  preview.stdout.on("data", (d) => { previewLog += d; });
  preview.stderr.on("data", (d) => { previewLog += d; });

  let browser = null;
  try {
    await waitForServer(`${BASE}/`, PREVIEW_START_TIMEOUT_MS);
    browser = await chromium.launch({ headless: true });

    const samples = {
      startup_nav_to_welcome: [],
      welcome_click_to_grid: [],
      cell_edit_render: [],
      formula_recalc_render: [],
      find_ui_search: [],
    };
    let gridCells = 0;
    for (let i = 0; i < ITERATIONS; i++) {
      const r = await runIteration(browser, i);
      for (const [k, v] of Object.entries(r.samples)) samples[k].push(v);
      gridCells = r.gridCells;
    }

    const benchmarks = {};
    for (const [k, v] of Object.entries(samples)) benchmarks[k] = stats(v);

    const payload = {
      tier: "browser-ui-production-preview",
      runtime: `node ${process.version} / playwright chromium (headless)`,
      buildMode: "production vite build served by vite preview (safeTauri browser no-op)",
      url: BASE,
      viewport: "1440x900",
      gridCellsRendered: gridCells,
      generatedAt: new Date().toISOString(),
      benchmarks,
    };
    mkdirSync(dirname(OUT_PATH), { recursive: true });
    let runs = [];
    if (existsSync(OUT_PATH)) {
      try { runs = JSON.parse(readFileSync(OUT_PATH, "utf8")).runs ?? []; } catch { runs = []; }
    }
    runs.push(payload);
    writeFileSync(OUT_PATH, JSON.stringify({ runs }, null, 2));
    console.log(`[perf] browser results appended to ${OUT_PATH}`);
    for (const [k, v] of Object.entries(benchmarks)) {
      console.log(`[perf]   ${k}: median ${v.median}ms p95 ${v.p95}ms (n=${v.iterations})`);
    }
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (preview.exitCode === null) {
      preview.kill("SIGTERM");
      await new Promise((r) => setTimeout(r, 500));
      if (preview.exitCode === null) preview.kill("SIGKILL");
    }
  }
}

main().catch((e) => {
  console.error(`[perf] browser benchmark FAILED: ${e?.stack ?? e}`);
  process.exit(1);
});
