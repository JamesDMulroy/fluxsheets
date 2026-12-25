import { defineConfig, devices } from "@playwright/test";

// Headless, non-disruptive E2E config for FluxSheets (Tauri 2 + React 19 + TS 5.8).
// The UI is browser-runnable: safeTauri.ts no-ops the Tauri IPC layer outside the
// desktop runtime, so the genuine App.tsx / stores / Grid / dialogs all drive in a
// headless Chromium against the Vite dev server on :1427 (never steals window focus).
//
// This is the "proper" suite; the standalone qc-playwright/regression.mjs bug harness
// stays as-is. Artifacts (screenshots/traces/reports) land under e2e/.artifacts (gitignored).
export default defineConfig({
  testDir: ".",
  // Playwright's default discovery also includes `*.test.ts`. This directory
  // contains a Vitest-only config regression (`config-discovery.test.ts`), and
  // loading it under Playwright imports Vitest without a Vitest worker. Keep the
  // browser suite on its explicit `*.spec.ts` convention.
  testMatch: /\.spec\.ts$/,
  // Capture harnesses have their own configs and are EXCLUDED here. They are not
  // assertions about the app; they are evidence generators that OVERWRITE
  // committed artifacts in place, so an ordinary `npm run test:e2e` — or the
  // hosted `e2e` CI job, which runs exactly that — must never trigger one as a
  // side effect.
  //
  //  - prelaunch-screenshots: rewrites docs/screenshots/prelaunch/
  //    (e2e/screenshots.playwright.config.ts, `npm run test:screenshots`).
  //  - any *.perf.spec.ts: production-preview timing runs on their own budget
  //    (the current perf harness is `npm run perf:baseline`, e2e/perf/run.mjs);
  //    the pattern is here so adding a perf SPEC later cannot silently join the
  //    permanent suite.
  //
  // Same split as the sibling FluxSlate app. `config-discovery.test.ts` asserts
  // both halves of it.
  testIgnore: /(prelaunch-screenshots|.*\.perf)\.spec\.ts/,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  reporter: [["list"], ["json", { outputFile: ".artifacts/results.json" }]],
  outputDir: ".artifacts/test-results",
  timeout: 45_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: "http://localhost:1427",
    headless: true,
    screenshot: "on",
    trace: "retain-on-failure",
    viewport: { width: 1440, height: 900 },
  },
  webServer: {
    command: "npm run dev",
    url: "http://localhost:1427",
    reuseExistingServer: true,
    timeout: 120_000,
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
