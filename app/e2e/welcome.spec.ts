import { test, expect } from "@playwright/test";
import { collectConsole } from "./fixtures/tauri-fs";

// Welcome → grid entry. Pure browser mode (no Tauri runtime): the real Welcome.tsx
// and App gate drive unmodified. Each test gets a fresh context (clean localStorage).

test("welcome screen renders headline and the real CTAs", async ({ page }) => {
  const errors = collectConsole(page);
  await page.goto("/");
  await expect(page.locator(".fx-headline")).toBeVisible();
  await expect(page.getByRole("button", { name: /Open a new sheet/i })).toBeVisible();
  await expect(page.getByRole("button", { name: /Open existing/i })).toBeVisible();
  await expect(page.getByRole("button", { name: /Formula reference/i })).toBeVisible();
  expect(errors, `console errors: ${errors.join("\n")}`).toHaveLength(0);
});

test("'Open a new sheet' dismisses the welcome and lands on the grid", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Open a new sheet/i }).click();
  await expect(page.locator(".fx-headline")).toHaveCount(0);
  await expect(page.locator('[role="grid"]')).toBeVisible();
  // A real, interactive grid — not a static hero.
  expect(await page.locator('[role="gridcell"]').count()).toBeGreaterThan(50);
});

test("the ?started query param skips the welcome and shows the grid", async ({ page }) => {
  const errors = collectConsole(page);
  await page.goto("/?started");
  await expect(page.locator(".fx-headline")).toHaveCount(0);
  await expect(page.locator('[role="grid"]')).toBeVisible();
  expect(errors, `console errors: ${errors.join("\n")}`).toHaveLength(0);
});

test("a persisted onboarded flag skips the welcome on next load", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("fluxsheets-onboarded", "1"));
  await page.goto("/");
  await expect(page.locator(".fx-headline")).toHaveCount(0);
  await expect(page.locator('[role="grid"]')).toBeVisible();
});

test("first-run recent shelf shows an honest empty state (no fabricated rows)", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".fx-recent-row")).toHaveCount(0);
  await expect(page.locator(".fx-recent-empty")).toContainText(/No recent sheets yet/i);
});

test("welcome toolbar exposes the FluxSheets identity and menu affordances", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("FluxSheets").first()).toBeVisible();
  await expect(page.locator(".fx-toolbar")).toContainText("Data");
  await expect(page.locator(".fx-formula")).toBeVisible();
});
