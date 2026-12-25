import type { Page } from "@playwright/test";

/**
 * FluxSheets E2E fixture — browser-mode driver + optional in-memory Tauri stub.
 *
 * FluxSheets runs its real UI in a browser: `app/src/lib/safeTauri.ts` gates every
 * Tauri IPC call on `window.__TAURI_INTERNALS__`, no-opping cleanly when it is absent.
 * So by DEFAULT these specs drive the genuine App.tsx / stores / Grid / dialogs with
 * NO Tauri runtime at all — exactly how qc-playwright/regression.mjs exercises the app
 * (verified: zero console errors).
 *
 * `installTauriFs()` (mirroring FluxSlate's fixtures/tauri-fs.ts) installs a faithful
 * in-memory backend behind Tauri v2's real IPC entry point so that file dialogs
 * (open / save-as) cleanly, without ever hitting a real OS dialog. Used by the
 * file-dialog specs; the rest run in pure browser mode.
 */

export interface FsSeed {
  /** Path returned by the open/save dialog. `null` (default) = user cancelled. */
  dialogPath?: string | null;
  /** Seed files keyed by absolute path -> contents (readable via plugin:fs). */
  files?: Record<string, string>;
}

/**
 * Installs an in-memory Tauri v2 IPC stub behind `window.__TAURI_INTERNALS__.invoke`,
 * so `safeTauri.isTauri()` becomes true and the real app code path runs unmodified —
 * only the disk / dialog backend is simulated. All unknown commands
 * resolve to `null` (never throw), so no code path can crash on a missing command.
 */
export async function installTauriFs(page: Page, seed: FsSeed = {}): Promise<void> {
  await page.addInitScript((s: FsSeed) => {
    const dialogPath = s.dialogPath ?? null;
    const files = new Map<string, string>(Object.entries(s.files ?? {}));

    const handle = (cmd: string, args: Record<string, unknown> = {}): unknown => {
      // File dialogs — return the seeded path (default null = cancelled → clean no-op).
      if (cmd === "plugin:dialog|open" || cmd === "plugin:dialog|save") return dialogPath;
      // The app now picks files in Rust dialogs and reads/writes through the spreadsheet commands.
      if (cmd === "fs_pick_open_file" || cmd === "fs_pick_save_file") return dialogPath;
      if (cmd === "write_text_spreadsheet_file") {
        files.set(String(args.path ?? ""), String(args.contents ?? ""));
        return null;
      }
      if (cmd === "read_text_spreadsheet_file") return files.get(String(args.path ?? "")) ?? "";
      // Filesystem plugin (only reached when a dialog returns a real path).
      if (cmd === "plugin:fs|write_text_file") {
        const p = String((args.path as { path?: string })?.path ?? args.path ?? "");
        files.set(p, String(args.data ?? ""));
        return null;
      }
      if (cmd === "plugin:fs|read_text_file") {
        const p = String((args.path as { path?: string })?.path ?? args.path ?? "");
        return files.get(p) ?? "";
      }
      // Event system — resolve listen()/emit() cleanly.
      if (cmd === "plugin:event|listen") return nextListenerId++;
      if (cmd === "plugin:event|unlisten") return null;
      // Everything else (store plugin, window controls, api bridge) → benign no-op.
      return null;
    };

    let nextCbId = 1;
    let nextListenerId = 1;
    const callbacks = new Map<number, (...a: unknown[]) => void>();

    (window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = {
      invoke: (cmd: string, args?: Record<string, unknown>) => {
        try { return Promise.resolve(handle(cmd, args ?? {})); }
        catch (e) { return Promise.reject(e); }
      },
      transformCallback: (cb: (...a: unknown[]) => void) => {
        const id = nextCbId++;
        callbacks.set(id, cb);
        return id;
      },
      unregisterListener: (_event?: string, id?: number) => {
        if (typeof id === "number") callbacks.delete(id);
      },
    };
    (window as unknown as { __TAURI_EVENT_PLUGIN_INTERNALS__: unknown }).__TAURI_EVENT_PLUGIN_INTERNALS__ = {
      unregisterListener: (_event?: string, id?: number) => {
        if (typeof id === "number") callbacks.delete(id);
      },
    };
  }, seed);
}

// ── Shared browser-mode helpers (mirror qc-playwright/regression.mjs) ─────────────

/** Collect console.error + pageerror text for zero-error assertions. */
export function collectConsole(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text().split("\n")[0]); });
  page.on("pageerror", (e) => errors.push(`pageerror: ${String(e).split("\n")[0]}`));
  return errors;
}

/** A grid cell locator by 1-based row/col (matches SheetGrid's aria-rowindex/colindex). */
export function cell(page: Page, r: number, c: number) {
  return page.locator(`[role="gridcell"][aria-rowindex="${r}"][aria-colindex="${c}"]`);
}

/** Read a cell's rendered text. */
export async function readCell(page: Page, r: number, c: number): Promise<string> {
  return (await cell(page, r, c).innerText().catch(() => "")).trim();
}

/** Type a value/formula into a cell and commit with Enter. */
export async function enterCell(page: Page, r: number, c: number, text: string): Promise<void> {
  await cell(page, r, c).click();
  await page.waitForTimeout(90);
  await page.keyboard.type(text, { delay: 12 });
  await page.keyboard.press("Enter");
  await page.waitForTimeout(140);
}

/** Right-click a cell and invoke a context-menu item by exact label. */
export async function contextAction(page: Page, r: number, c: number, label: string): Promise<void> {
  await cell(page, r, c).click();
  await page.waitForTimeout(100);
  await cell(page, r, c).click({ button: "right" });
  await page.waitForTimeout(250);
  await page.getByText(label, { exact: true }).first().click();
  await page.waitForTimeout(300);
}

/** Land directly in the grid (skip the Welcome screen) and wait for it to render. */
export async function gotoGrid(page: Page): Promise<void> {
  await page.goto("/?started", { waitUntil: "networkidle" });
  await page.locator('[role="grid"]').first().waitFor();
  await page.waitForTimeout(400);
}

/** Click a command-deck ribbon tab by label (File / Data / Formula / Table / Audit / …). */
export async function ribbonTab(page: Page, label: string): Promise<void> {
  await page.getByRole("button", { name: label, exact: true }).first().click();
  await page.waitForTimeout(200);
}
