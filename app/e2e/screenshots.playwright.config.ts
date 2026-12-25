import { defineConfig, devices } from "@playwright/test";

// Dedicated config for the prelaunch screenshot capture
// (docs/screenshots/prelaunch/).
//
// Kept OUT of the functional suite because the spec OVERWRITES the committed
// evidence bundle in place: an ordinary `npm run test:e2e` — and the hosted
// `e2e` CI job, which runs exactly that — must never rewrite archived evidence
// as a side effect of running tests. Same isolation the sibling FluxSlate app
// applies to its screenshot and perf harnesses.
//
// Uses the same dev server as the functional suite so the captures match the UI
// the a11y/functional specs assert against. Run it explicitly:
//     npm run test:screenshots
export default defineConfig({
  testDir: ".",
  testMatch: /prelaunch-screenshots\.spec\.ts/,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  reporter: [["list"]],
  outputDir: ".artifacts/screenshots-test-results",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: "http://localhost:1427",
    headless: true,
    // The spec writes its own curated PNGs; per-test artifacts would only add
    // noise to the evidence directory.
    screenshot: "off",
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
