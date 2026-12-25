import { test, expect } from "@playwright/test";
import { enterCell, gotoGrid, installTauriFs, readCell } from "./fixtures/tauri-fs";

test("opens, edits, saves and reopens a workbook with the network blocked", async ({ page }) => {
  const aborted: string[] = [];
  const workbookPath = "/offline-workbook.fxs";

  await page.context().route("**/*", (r) => {
    const url = new URL(r.request().url());
    if (["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) return r.continue();
    aborted.push(r.request().url());
    return r.abort();
  });

  await installTauriFs(page, { dialogPath: workbookPath });
  // Keep the filesystem contents across document reloads while still exercising
  // the fixture's dialog and filesystem IPC paths.
  await page.addInitScript(() => {
    const w = window as unknown as { __TAURI_INTERNALS__?: { invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> } };
    const original = w.__TAURI_INTERNALS__?.invoke;
    if (!original) return;
    w.__TAURI_INTERNALS__!.invoke = (cmd, args) => {
      const pathValue = args?.path as { path?: string } | string | undefined;
      const path = typeof pathValue === "string" ? pathValue : pathValue?.path ?? "";
      if (cmd === "plugin:fs|write_text_file" || cmd.endsWith("write_text_spreadsheet_file")) {
        const contents = args?.data ?? args?.contents ?? args?.content ?? args?.text ?? "";
        localStorage.setItem(`offline:${path}`, typeof contents === "string" ? contents : JSON.stringify(contents));
      }
      if (cmd === "plugin:fs|read_text_file" || cmd.endsWith("read_text_spreadsheet_file")) {
        const saved = localStorage.getItem(`offline:${path}`);
        if (saved !== null) return Promise.resolve(saved);
      }
      if (cmd.endsWith("write_binary_spreadsheet_file")) {
        localStorage.setItem(`offline:${path}`, JSON.stringify(args ?? {}));
      }
      if (cmd.endsWith("read_binary_spreadsheet_file")) {
        const saved = localStorage.getItem(`offline:${path}`);
        if (saved !== null) return Promise.resolve(JSON.parse(saved));
      }
      return original(cmd, args);
    };
  });

  await gotoGrid(page);
  await enterCell(page, 1, 1, "2");
  await enterCell(page, 2, 1, "3");
  await enterCell(page, 3, 1, "=A1+A2");
  expect(await readCell(page, 3, 1)).toBe("5");

  await page.keyboard.press("Control+s");
  await page.waitForTimeout(300);
  await page.reload({ waitUntil: "networkidle" });
  await gotoGrid(page);
  await page.keyboard.press("Control+o");
  await page.waitForTimeout(300);

  expect(await readCell(page, 1, 1)).toBe("2");
  expect(await readCell(page, 2, 1)).toBe("3");
  expect(await readCell(page, 3, 1)).toBe("5");
  expect(aborted).toEqual([]);
});
