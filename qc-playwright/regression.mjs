/**
 * FluxSheets browser-harness regression suite (Playwright).
 *
 * Covers the 6 bugs fixed 2026-06 plus core spreadsheet behavior, all exercised
 * through the REAL app UI running as a Vite dev server (safeTauri browser mode).
 * Self-asserting: exits non-zero if any scenario fails. Run against `npm run dev`.
 *
 * Setup:  cd app && npm i -D playwright && npx playwright install chromium
 * Run:    node qc-playwright/regression.mjs            (defaults to http://localhost:1427)
 *         BASE_URL=http://localhost:1427 node qc-playwright/regression.mjs
 *
 * Each scenario reproduces a bug's repro steps and asserts the FIXED behavior.
 * Verified to FAIL on the pre-fix tree and PASS post-fix (BUG-FIX-PROTOCOL §VIII).
 */
import { chromium } from "playwright";

const BASE = process.env.BASE_URL || "http://localhost:1427";
const results = [];
let failed = 0;
function check(name, ok, detail) {
  results.push({ name, ok, detail });
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`);
}

const browser = await chromium.launch({ headless: true });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const consoleErrors = [];
const consoleWarnings = [];
page.on("console", (m) => {
  const t = m.type();
  if (t === "error") consoleErrors.push(m.text().split("\n")[0]);
  else if (t === "warning" || t === "warn") consoleWarnings.push(m.text().split("\n")[0]);
});
page.on("pageerror", (e) => consoleErrors.push("PAGEERR: " + String(e).split("\n")[0]));

const cell = (r, c) => page.locator(`[role="gridcell"][aria-rowindex="${r}"][aria-colindex="${c}"]`);
const read = async (r, c) => (await cell(r, c).innerText().catch(() => "(err)")).trim();
async function enter(r, c, text) {
  await cell(r, c).click(); await page.waitForTimeout(110);
  await page.keyboard.type(text, { delay: 15 }); await page.keyboard.press("Enter");
  await page.waitForTimeout(180);
}
async function ctxAction(r, c, label) {
  await cell(r, c).click(); await page.waitForTimeout(120);
  await cell(r, c).click({ button: "right" }); await page.waitForTimeout(300);
  await page.getByText(label, { exact: true }).first().click(); await page.waitForTimeout(350);
}
async function setField(loc, val) {
  for (let i = 0; i < 6; i++) {
    await loc.click(); await page.keyboard.press("Control+a"); await page.keyboard.press("Delete");
    await page.keyboard.type(val, { delay: 25 }); await page.waitForTimeout(150);
    if ((await loc.inputValue()) === val) return true;
  }
  return false;
}

try {
  // BUG #1 — Welcome CTA enters the app
  await page.goto(BASE + "/", { waitUntil: "networkidle", timeout: 30000 });
  await page.waitForTimeout(1500);
  await page.getByText("Open a new sheet", { exact: false }).first().click();
  await page.waitForTimeout(1500);
  const enteredApp = await page.evaluate(() => /New\s+Open\s+Save/i.test(document.body.innerText.replace(/\s+/g, " ")) || document.querySelectorAll('[role="gridcell"]').length > 50);
  check("BUG#1 welcome 'Open a new sheet' enters the grid", enteredApp);

  // Use ?started for the rest
  await page.goto(BASE + "/?started", { waitUntil: "networkidle", timeout: 30000 });
  await page.waitForTimeout(1500);

  // Core — formula compute
  await enter(1, 1, "10"); await enter(2, 1, "20"); await enter(3, 1, "=A1+A2");
  check("core formula =A1+A2 computes 30", (await read(3, 1)) === "30");

  // BUG #2 — Formula Explainer closes on Escape
  // (the command deck renders only the active tab's controls; "Formula Help" lives on the Formula tab)
  await page.getByRole("button", { name: "Formula", exact: true }).first().click(); await page.waitForTimeout(300);
  await page.getByRole("button", { name: "Formula Help", exact: true }).first().click();
  await page.waitForTimeout(400);
  const feOpen = await page.getByText(/Formula Explainer/i).first().isVisible().catch(() => false);
  await page.keyboard.press("Escape"); await page.waitForTimeout(300);
  const feClosed = !(await page.getByText(/Formula Explainer/i).first().isVisible().catch(() => false));
  check("BUG#2 Formula Explainer opens and closes on Escape", feOpen && feClosed, `open=${feOpen} closedAfterEsc=${feClosed}`);

  // BUG #3 — grid repaints after Replace All
  await page.goto(BASE + "/?started", { waitUntil: "networkidle", timeout: 30000 }); await page.waitForTimeout(1200);
  await enter(1, 1, "apple"); await enter(2, 1, "apple"); await enter(3, 1, "banana");
  await page.getByTitle(/Find & Replace/).first().click(); await page.waitForTimeout(400);
  await page.getByPlaceholder("Find...").click(); await page.keyboard.type("apple", { delay: 25 });
  await page.getByPlaceholder("Replace with...").click(); await page.keyboard.type("cherry", { delay: 25 });
  await page.getByTitle("Replace All").click(); await page.waitForTimeout(500);
  check("BUG#3 grid repaints immediately after Replace All", (await read(1, 1)) === "cherry" && (await read(2, 1)) === "cherry" && (await read(3, 1)) === "banana");

  // BUG #4 — sort is undoable
  await page.goto(BASE + "/?started", { waitUntil: "networkidle", timeout: 30000 }); await page.waitForTimeout(1200);
  await enter(1, 1, "3"); await enter(2, 1, "1"); await enter(3, 1, "2");
  await cell(1, 1).click(); await cell(3, 1).click({ modifiers: ["Shift"] }); await page.waitForTimeout(120);
  await ctxAction(1, 1, "Sort A-Z");
  const sorted = [await read(1, 1), await read(2, 1), await read(3, 1)].join(",") === "1,2,3";
  await page.keyboard.press("Control+z"); await page.waitForTimeout(400);
  const undone = [await read(1, 1), await read(2, 1), await read(3, 1)].join(",") === "3,1,2";
  check("BUG#4 sort then Ctrl+Z restores original order", sorted && undone, `sorted=${sorted} undoRestored=${undone}`);

  // BUG #5 — delete row is undoable
  await page.goto(BASE + "/?started", { waitUntil: "networkidle", timeout: 30000 }); await page.waitForTimeout(1200);
  await enter(1, 1, "a"); await enter(2, 1, "b"); await enter(3, 1, "c");
  await ctxAction(2, 1, "Delete Row");
  const afterDel = [await read(1, 1), await read(2, 1), await read(3, 1)].join(",") === "a,c,";
  await page.keyboard.press("Control+z"); await page.waitForTimeout(400);
  const restored = [await read(1, 1), await read(2, 1), await read(3, 1)].join(",") === "a,b,c";
  check("BUG#5 delete-row then Ctrl+Z restores the row", afterDel && restored, `afterDel=${afterDel} restored=${restored}`);

  // BUG #6 — conditional formatting applies + no style-conflict warning
  await page.goto(BASE + "/?started", { waitUntil: "networkidle", timeout: 30000 }); await page.waitForTimeout(1200);
  consoleWarnings.length = 0;
  await enter(1, 1, "5"); await enter(2, 1, "50"); await enter(3, 1, "150");
  await page.getByRole("button", { name: "Cond. Format", exact: true }).first().click(); await page.waitForTimeout(500);
  await setField(page.getByPlaceholder("A1:A100"), "A1:A3");
  await setField(page.getByPlaceholder("0", { exact: true }), "100");
  await page.getByRole("button", { name: "Add Rule", exact: true }).click().catch(() => {});
  await page.waitForTimeout(400); await page.keyboard.press("Escape"); await page.waitForTimeout(300);
  const a3bg = await cell(3, 1).evaluate((el) => getComputedStyle(el).backgroundColor).catch(() => "");
  const cfApplied = a3bg !== "rgba(0, 0, 0, 0)" && a3bg !== "transparent";
  const noStyleWarn = !consoleWarnings.some((w) => /shorthand|background/i.test(w));
  check("BUG#6 conditional format applies a color", cfApplied, `a3bg=${a3bg}`);
  check("BUG#6 no React shorthand/longhand style warning", noStyleWarn, consoleWarnings.filter((w) => /shorthand|background/i.test(w))[0] || "");

  // FEAT — advanced surfaces are gated OFF by default and revealed by their Settings toggle
  await page.goto(BASE + "/?started", { waitUntil: "networkidle", timeout: 30000 }); await page.waitForTimeout(1000);
  const collabVisible = () => page.getByText(/Not connected|Connecting|Connected \(|Offline \(/).count();
  const aiHidden = (await page.getByText("AI Formula", { exact: true }).count()) === 0;
  const collabHidden = (await collabVisible()) === 0;
  check("FEAT advanced surfaces hidden by default (AI + collaboration)", aiHidden && collabHidden, `ai=${aiHidden} collab=${collabHidden}`);
  await page.getByTitle(/Settings/).first().click().catch(() => {});
  await page.waitForTimeout(400);
  const hasSurfaces = (await page.getByText("Advanced surfaces (off by default)").count()) >= 1;
  await page.locator('label[role="switch"]', { hasText: "Real-time collaboration" }).first().click().catch(() => {});
  await page.waitForTimeout(250); await page.keyboard.press("Escape"); await page.waitForTimeout(400);
  const collabNowVisible = (await collabVisible()) >= 1;
  check("FEAT enabling a surface reveals it (collaboration bar)", hasSurfaces && collabNowVisible, `section=${hasSurfaces} collab=${collabNowVisible}`);

  // Global: zero uncaught console/page errors across the run
  check("zero console/page errors across all scenarios", consoleErrors.length === 0, consoleErrors.slice(0, 3).join(" | "));
} catch (e) {
  check("suite ran without throwing", false, String(e).split("\n")[0]);
}

await browser.close();
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed === 0 ? 0 : 1);
