import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The local REST API's route table must stay exactly main (fc5f62f)'s table minus the licensing routes:
// /v1/license, /v1/license/trial and /v1/pro/ai-analysis (a demo stub; AI analysis runs through the ai_query command).
// The former Pro features keep their ordinary routes, now without any tier check: /api/solver, /api/scenarios, /api/charts, /api/macros/*, /api/pivots*, and the generic /api dispatcher.
// Regenerate this list only on purpose, when a route is added or removed for a reason of its own.
const EXPECTED_ROUTES = [
  "/api",
  "/api/auto-fill",
  "/api/cells",
  "/api/charts",
  "/api/clipboard/copy",
  "/api/clipboard/paste",
  "/api/cols/autofit",
  "/api/cols/delete",
  "/api/cols/hide",
  "/api/cols/insert",
  "/api/cols/unhide",
  "/api/comments",
  "/api/conditional-formats",
  "/api/export/csv",
  "/api/file/info",
  "/api/file/new",
  "/api/file/save",
  "/api/filter",
  "/api/filter/clear",
  "/api/find",
  "/api/format-painter/apply",
  "/api/format-painter/copy",
  "/api/formula/dependents",
  "/api/formula/evaluate",
  "/api/formula/precedents",
  "/api/freeze",
  "/api/goal-seek",
  "/api/health",
  "/api/import/preview",
  "/api/import/queries",
  "/api/import/queries/delete",
  "/api/import/xlsm-inspect",
  "/api/macros/run",
  "/api/macros/start",
  "/api/macros/stop",
  "/api/named-ranges",
  "/api/named-ranges/remove",
  "/api/named-ranges/upsert",
  "/api/ods/export",
  "/api/ods/import",
  "/api/page-breaks/add",
  "/api/page-breaks/remove",
  "/api/pivots",
  "/api/pivots/delete",
  "/api/pivots/refresh",
  "/api/protection",
  "/api/protection/cell-lock",
  "/api/protection/sheet",
  "/api/protection/workbook",
  "/api/recalc",
  "/api/redo",
  "/api/rows/autofit",
  "/api/rows/delete",
  "/api/rows/hide",
  "/api/rows/insert",
  "/api/rows/unhide",
  "/api/scenarios",
  "/api/selection",
  "/api/settings",
  "/api/sheets",
  "/api/sheets/active",
  "/api/sheets/add",
  "/api/sheets/delete",
  "/api/sheets/duplicate",
  "/api/sheets/rename",
  "/api/sheets/reorder",
  "/api/sheets/tab-color",
  "/api/slicers",
  "/api/slicers/delete",
  "/api/slicers/select",
  "/api/solver",
  "/api/sort",
  "/api/state",
  "/api/stats",
  "/api/subtotals",
  "/api/subtotals/remove",
  "/api/summary",
  "/api/text-to-columns",
  "/api/track-changes/accept",
  "/api/track-changes/list",
  "/api/track-changes/reject",
  "/api/track-changes/toggle",
  "/api/undo",
  "/api/validation",
  "/health",
];

function registeredRoutes(): string[] {
  const source = readFileSync(join(process.cwd(), "src-tauri/src/api.rs"), "utf8");
  const code = source.split("#[cfg(test)]")[0];
  return [...code.matchAll(/\.route\(\s*"([^"]+)"/g)].map((m) => m[1]);
}

describe("REST route table", () => {
  it("registers exactly the expected routes, each once", () => {
    const routes = registeredRoutes();
    expect(new Set(routes).size, "a route is registered twice").toBe(routes.length);
    expect([...routes].sort()).toEqual([...EXPECTED_ROUTES].sort());
  });

  it("has no licensing or Pro route left", () => {
    for (const route of registeredRoutes()) expect(route).not.toMatch(/^\/v1\/(license|pro)/);
  });
});
