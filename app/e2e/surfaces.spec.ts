import { test, expect } from "@playwright/test";
import { gotoGrid, ribbonTab } from "./fixtures/tauri-fs";

// Advanced surfaces (real-time collaboration + AI) ship OFF by default — no nag, no
// half-built UI in the user's face — and are revealed only by an explicit Settings
// toggle. Mirrors qc-playwright FEAT scenarios.

async function openSettings(page: import("@playwright/test").Page) {
  await page.getByTitle(/Settings/).first().click();
  await expect(page.getByText("Advanced surfaces (off by default)")).toBeVisible();
}

test("collaboration + AI surfaces are hidden by default", async ({ page }) => {
  await gotoGrid(page);
  // The collaboration bar is not mounted…
  await expect(page.getByTestId("collaboration-bar")).toHaveCount(0);
  // …and the AI Formula launcher is absent from the Formula ribbon.
  await ribbonTab(page, "Formula");
  await expect(page.getByRole("button", { name: "AI Formula", exact: true })).toHaveCount(0);
});

test("enabling Real-time collaboration reveals the collaboration bar", async ({ page }) => {
  await gotoGrid(page);
  await openSettings(page);
  await page.getByRole("switch", { name: /Real-time collaboration/ }).click();
  await page.waitForTimeout(200);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);

  const bar = page.getByTestId("collaboration-bar");
  await expect(bar).toBeVisible();
  await expect(bar).toContainText(/Not connected|Connecting|Connected|Offline/);
});

test("enabling the AI assistant reveals the AI Formula launcher", async ({ page }) => {
  await gotoGrid(page);
  await openSettings(page);
  await page.getByRole("switch", { name: /AI assistant/ }).click();
  await page.waitForTimeout(200);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);

  await ribbonTab(page, "Formula");
  await expect(page.getByRole("button", { name: "AI Formula", exact: true })).toBeVisible();
});
