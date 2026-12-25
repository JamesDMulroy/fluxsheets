import { useSheetStore } from "../store/sheetStore";
import { useAppStore } from "../store/appStore";
import { cellKey, toA1, maxUsedRow, maxUsedCol, cellEntriesInRange } from "../lib/cellUtils";
import { authorizeProtectionChange } from "../utils/crypto";
import { formatCellValue } from "../lib/numberFormat";
import { applyTransforms, parseCsvDataset, parseJsonDataset, inspectVbaProjectFromBytes, type ImportQueryDefinition, type ImportTransformStep } from "../lib/dataImport";
import { validateSolverRequest, SolverRequestError } from "../lib/solverOptimizer";
import type { ApiRequest, ApiResponse } from "../types";

/**
 * Marker prefix on a `solver_run` validation failure.
 *
 * The bridge protocol only carries `{ id, result }` or `{ id, error }`, and
 * api.rs maps every error to HTTP 500. A malformed request body is the CALLER'S
 * fault, so `/api/solver` looks for this exact prefix and answers 400 instead.
 * The same constant is asserted on both sides (`solver_bad_request_prefix` in
 * api.rs) so the two cannot drift.
 */
export const SOLVER_BAD_REQUEST_PREFIX = "invalid solver request: ";

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

const SHEET_PROTECTION_FLAG_KEYS = [
  "allowSelectLocked", "allowSelectUnlocked", "allowFormatCells", "allowFormatColumns",
  "allowFormatRows", "allowInsertColumns", "allowInsertRows", "allowDeleteColumns",
  "allowDeleteRows", "allowSort", "allowFilter",
] as const;

export async function initApiBridge(): Promise<() => void> {
  try {
    const { listen } = await import("@tauri-apps/api/event");

    const unlisten = await listen<string>("api-request", (event) => {
      try {
        const req = JSON.parse(event.payload) as ApiRequest;
        // B5-full: answer the parked HTTP request by invoking the `api_respond` IPC
        // command with the full ApiResponse envelope. The Rust side pops the matching
        // oneshot sender by id and resolves the awaiting HTTP handler — replacing the
        // former fire-and-forget `emit("api-response", …)` that nothing joined back.
        const answer = (response: ApiResponse) => {
          import("@tauri-apps/api/core").then(({ invoke }) => {
            invoke("api_respond", { id: response.id, response }).catch((e) => {
              console.error("api_respond failed:", e);
            });
          });
        };
        handleRequest(req)
          .then(answer)
          // If handleRequest itself rejects, answer with an error envelope rather than
          // letting the Rust side wait out its 10s timeout.
          .catch((e) => answer({ id: req.id, error: String(e) }));
      } catch (e) {
        console.error("API bridge error:", e);
      }
    });

    return unlisten;
  } catch {
    // Tauri not available (e.g., browser dev mode) — only in dev builds
    if (import.meta.env.DEV) return startHttpFallback();
    return () => {};
  }
}

function startHttpFallback(): () => void {
  // In dev mode without Tauri, set up window message handler
  const handler = (event: MessageEvent) => {
    // Only accept same-origin messages (never cross-window/cross-origin posts)
    if (event.origin !== window.location.origin) return;
    try {
      const req = event.data as ApiRequest;
      if (req && typeof req.method === "string") {
        handleRequest(req).then((response) => {
          window.postMessage({ type: "api-response", ...response }, window.location.origin);
        });
      }
    } catch {
      // ignore
    }
  };
  window.addEventListener("message", handler);
  return () => window.removeEventListener("message", handler);
}

// Exported as a test seam so regression tests can exercise the real dispatch path.
// Production behavior is unchanged; initApiBridge is the only production caller.
export async function handleRequest(req: ApiRequest): Promise<ApiResponse> {
  try {
    const result = await dispatch(req.method, req.params ?? {});
    return { id: req.id, result };
  } catch (e) {
    return { id: req.id, error: String(e) };
  }
}

async function dispatch(method: string, params: Record<string, unknown>): Promise<unknown> {
  const ss = useSheetStore.getState();
  const as = useAppStore.getState();

  switch (method) {
    // ===== Sheet Info =====
    case "get_sheets": {
      return ss.sheets.map(s => ({ id: s.id, name: s.name }));
    }
    case "get_active_sheet": {
      const sheet = ss.activeSheet();
      return { id: sheet.id, name: sheet.name };
    }
    case "set_active_sheet": {
      ss.setActiveSheet(params.id as string);
      return { ok: true };
    }
    case "add_sheet": {
      ss.addSheet();
      return { ok: true };
    }

    // ===== Cell Operations =====
    case "get_cell": {
      const row = params.row as number;
      const col = params.col as number;
      const sheet = ss.activeSheet();
      const cell = sheet.cells.get(cellKey(row, col));
      if (!cell) return { value: null, formula: null, display: "" };
      const style = cell.styleIndex != null ? ss.styles[cell.styleIndex] : undefined;
      const val = cell.formula ? cell.computedValue : cell.value;
      return {
        value: cell.value,
        formula: cell.formula ?? null,
        computedValue: cell.computedValue ?? null,
        display: formatCellValue(val ?? null, style?.numberFormat),
        ref: toA1(row, col),
      };
    }
    case "set_cell": {
      const row = params.row as number;
      const col = params.col as number;
      const value = params.value as string;
      ss.setCellValue(row, col, value);
      as.setDirty(true);
      return { ok: true };
    }
    case "get_range": {
      const r1 = params.startRow as number;
      const c1 = params.startCol as number;
      const r2 = params.endRow as number;
      const c2 = params.endCol as number;
      const MAX_ROWS = 1_048_576;
      const MAX_COLS = 16_384;
      if (![r1, r2].every(r => Number.isInteger(r) && r >= 0 && r < MAX_ROWS)
        || ![c1, c2].every(c => Number.isInteger(c) && c >= 0 && c < MAX_COLS)
        || r1 > r2 || c1 > c2 || (r2 - r1 + 1) * (c2 - c1 + 1) > 1_000_000) {
        throw new Error("Invalid range coordinates or range too large");
      }
      const sheet = ss.activeSheet();
      const data: (string | number | boolean | null)[][] = [];
      for (let r = r1; r <= r2; r++) {
        const row: (string | number | boolean | null)[] = [];
        for (let c = c1; c <= c2; c++) {
          const cell = sheet.cells.get(cellKey(r, c));
          row.push(cell ? (cell.formula ? cell.computedValue ?? null : cell.value) : null);
        }
        data.push(row);
      }
      return data;
    }

    // ===== Selection =====
    case "get_selection": {
      const { active, ranges } = ss.selection;
      return { active: toA1(active.row, active.col), ranges: ranges.map(r => ({
        start: toA1(r.start.row, r.start.col),
        end: toA1(r.end.row, r.end.col),
      }))};
    }
    case "set_selection": {
      ss.setActive(params.row as number, params.col as number);
      return { ok: true };
    }

    // ===== File =====
    case "get_file_info": {
      return { filePath: as.filePath, fileName: as.fileName, isDirty: as.isDirty };
    }
    case "save": {
      // Await the real save and only report success after it actually completed.
      // Cancellation or write/dialog failure throws so handleRequest answers with
      // the ApiResponse error envelope ({ id, error } → api.rs HTTP 500) instead of
      // a false { ok: true }. saveFile itself never rejects (SaveResult contract).
      const result = await as.saveFile();
      if (!result.ok) throw new Error(result.error);
      return { ok: true };
    }

    // ===== Formula Intelligence =====
    case "explain_formula": {
      const { explainFormula } = requireLikeFormulaExplainer();
      const formula = typeof params.formula === "string" ? params.formula : String(ss.activeSheet().cells.get(cellKey(ss.selection.active.row, ss.selection.active.col))?.formula ?? "");
      return explainFormula(formula);
    }

    // ===== Sheet Stats =====
    case "get_stats": {
      const sheet = ss.activeSheet();
      return {
        maxRow: maxUsedRow(sheet),
        maxCol: maxUsedCol(sheet),
        cellCount: sheet.cells.size,
        sheetCount: ss.sheets.length,
      };
    }

    // ===== Settings =====
    case "get_settings": {
      return as.settings;
    }
    case "set_theme": {
      as.updateSettings({ theme: params.theme as "dark" | "light" });
      return { ok: true };
    }

    // ===== Formatting =====
    case "set_style": {
      ss.applyStyle(params.style as Record<string, unknown>);
      as.setDirty(true);
      return { ok: true };
    }
    case "clear_format": {
      ss.clearFormat();
      as.setDirty(true);
      return { ok: true };
    }
    case "merge_cells": {
      ss.mergeCells();
      as.setDirty(true);
      return { ok: true };
    }
    case "unmerge_cells": {
      ss.unmergeCells();
      as.setDirty(true);
      return { ok: true };
    }

    // ===== Structure =====
    case "insert_rows": {
      ss.insertRows(params.at as number, params.count as number ?? 1);
      as.setDirty(true);
      return { ok: true };
    }
    case "delete_rows": {
      ss.deleteRows(params.from as number, params.count as number ?? 1);
      as.setDirty(true);
      return { ok: true };
    }
    case "insert_cols": {
      ss.insertCols(params.at as number, params.count as number ?? 1);
      as.setDirty(true);
      return { ok: true };
    }
    case "delete_cols": {
      ss.deleteCols(params.from as number, params.count as number ?? 1);
      as.setDirty(true);
      return { ok: true };
    }
    case "resize_col": {
      ss.resizeCol(params.col as number, params.width as number);
      return { ok: true };
    }
    case "resize_row": {
      ss.resizeRow(params.row as number, params.height as number);
      return { ok: true };
    }

    // ===== Sort & Filter =====
    case "sort_column": {
      ss.sortColumn(params.col as number, params.ascending as boolean ?? true);
      as.setDirty(true);
      return { ok: true };
    }
    case "multi_sort": {
      ss.multiSort(params.levels as { col: number; ascending: boolean }[]);
      as.setDirty(true);
      return { ok: true };
    }
    case "toggle_filter": {
      ss.toggleFilter(params.col as number);
      return { ok: true };
    }
    case "clear_filter": {
      ss.clearFilter();
      return { ok: true };
    }

    // ===== Clipboard =====
    case "copy": {
      ss.copy();
      return { ok: true };
    }
    case "cut": {
      ss.cut();
      as.setDirty(true);
      return { ok: true };
    }
    case "paste": {
      ss.paste();
      as.setDirty(true);
      return { ok: true };
    }
    case "paste_values": {
      ss.pasteValuesOnly();
      as.setDirty(true);
      return { ok: true };
    }

    // ===== Undo/Redo =====
    case "undo": {
      ss.undo();
      as.setDirty(true);
      return { ok: true };
    }
    case "redo": {
      ss.redo();
      as.setDirty(true);
      return { ok: true };
    }
    case "can_undo": {
      return { canUndo: ss.canUndo(), canRedo: ss.canRedo() };
    }

    // ===== Charts =====
    case "get_charts": {
      const sheet = ss.activeSheet();
      const charts: Record<string, unknown>[] = [];
      for (const [chartId, chart] of sheet.charts) {
        charts.push({ ...chart, id: chartId });
      }
      return charts;
    }
    case "add_chart": {
      ss.addChart(params.chart as import("../types").ChartDefinition);
      as.setDirty(true);
      return { ok: true };
    }
    case "delete_chart": {
      ss.deleteChart(params.chartId as string);
      as.setDirty(true);
      return { ok: true };
    }

    // ===== Named Ranges =====
    case "get_named_ranges": {
      return ss.getAllNamedRanges();
    }
    case "define_named_range": {
      ss.defineNamedRange(
        params.name as string,
        params.range as import("../types").Selection,
        params.sheetId as string | undefined,
        params.comment as string | undefined,
        params.formula as string | undefined,
      );
      return { ok: true };
    }
    case "update_named_range": {
      ss.updateNamedRange(
        params.name as string,
        params.range as import("../types").Selection,
        params.comment as string | undefined,
        params.formula as string | undefined,
      );
      return { ok: true };
    }
    case "remove_named_range": {
      ss.removeNamedRange(params.name as string);
      return { ok: true };
    }
    case "get_import_queries": {
      return as.importQueries;
    }
    case "save_import_query": {
      as.upsertImportQuery(params.query as ImportQueryDefinition);
      return { ok: true };
    }
    case "delete_import_query": {
      as.deleteImportQuery(params.id as string);
      return { ok: true };
    }
    case "preview_import_pipeline": {
      const sourceType = (params.sourceType as "csv" | "json" | "xlsx") ?? "csv";
      const sourceName = (params.sourceName as string) ?? "Imported Data";
      const rawText = (params.rawText as string) ?? "";
      const steps = (params.steps as ImportTransformStep[]) ?? [];
      const dataset = sourceType === "json" || sourceType === "xlsx"
        ? parseJsonDataset(rawText, sourceName)
        : parseCsvDataset(rawText, sourceName);
      return applyTransforms(dataset, steps);
    }
    case "inspect_vba_project": {
      const base64 = params.base64 as string;
      const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
      return inspectVbaProjectFromBytes(bytes);
    }

    // ===== Comments =====
    case "set_comment": {
      ss.setCellComment(params.row as number, params.col as number, params.comment as string);
      as.setDirty(true);
      return { ok: true };
    }
    case "remove_comment": {
      ss.removeCellComment(params.row as number, params.col as number);
      as.setDirty(true);
      return { ok: true };
    }

    // ===== Freeze Panes =====
    case "set_frozen_rows": {
      ss.setFrozenRows(params.count as number);
      return { ok: true };
    }
    case "set_frozen_cols": {
      ss.setFrozenCols(params.count as number);
      return { ok: true };
    }

    // ===== Sheet Operations =====
    case "rename_sheet": {
      ss.renameSheet(params.id as string, params.name as string);
      return { ok: true };
    }
    case "duplicate_sheet": {
      ss.duplicateSheet(params.id as string);
      return { ok: true };
    }
    case "delete_sheet": {
      ss.deleteSheet(params.id as string);
      return { ok: true };
    }

    // ===== Hyperlinks & Images =====
    case "set_hyperlink": {
      ss.setCellHyperlink(params.row as number, params.col as number, params.url as string);
      as.setDirty(true);
      return { ok: true };
    }
    case "set_image": {
      ss.setCellImage(params.row as number, params.col as number, params.imageUrl as string);
      as.setDirty(true);
      return { ok: true };
    }

    // ===== Goal Seek =====
    case "goal_seek": {
      const result = ss.goalSeek(
        params.targetRow as number,
        params.targetCol as number,
        params.inputRow as number,
        params.inputCol as number,
        params.targetValue as number,
        {
          method: params.method as import("../lib/goalSeek").SolverMethod | undefined,
          tolerance: params.tolerance as number | undefined,
          maxIterations: params.maxIterations as number | undefined,
          lowerBound: params.lowerBound as number | undefined,
          upperBound: params.upperBound as number | undefined,
          initialGuess: params.initialGuess as number | undefined,
        },
      );
      return result;
    }

    // ===== Conditional Formatting =====
    case "get_conditional_formats": {
      const sheet = ss.activeSheet();
      return sheet.conditionalFormats ?? [];
    }
    case "add_conditional_format": {
      ss.addConditionalFormat(params.rule as import("../types").ConditionalFormatRule);
      as.setDirty(true);
      return { ok: true };
    }

    // ===== Data Validation =====
    case "get_validation_rules": {
      const sheet = ss.activeSheet();
      return sheet.validationRules ?? [];
    }
    case "add_validation_rule": {
      ss.addValidationRule(params.rule as import("../types").DataValidationRule);
      as.setDirty(true);
      return { ok: true };
    }

    // ===== Pivot Tables =====
    case "get_pivot_configs": {
      return ss.pivotConfigs;
    }

    // ===== Export =====
    case "export_csv": {
      // Await the real export and only report success after it actually completed.
      // Cancellation or write/dialog failure throws so handleRequest answers with
      // the ApiResponse error envelope ({ id, error } → api.rs HTTP 500) instead of
      // a false { ok: true }. exportCSV itself never rejects (SaveResult contract).
      const result = await as.exportCSV();
      if (!result.ok) throw new Error(result.error);
      return { ok: true };
    }
    case "new_file": {
      as.newFile();
      return { ok: true };
    }

    // ===== Summary =====
    case "get_selection_summary": {
      return ss.selectionSummary();
    }

    // ===== Find & Replace =====
    case "find": {
      ss.setFindText(params.text as string);
      return { count: ss.findResults.length };
    }
    case "find_next": {
      ss.findNext();
      return { ok: true };
    }
    case "replace_all": {
      ss.setFindText(params.find as string);
      ss.setReplaceText(params.replace as string);
      ss.replaceAll();
      return { ok: true };
    }

    // ===== Solver =====
    case "solver_run": {
      // Constrained optimization against the active sheet. This route is gated
      // on the paid "solver" entitlement in api.rs, so it used to be the worst
      // kind of defect: a caller paid the gate and got an unconditional failure.
      //
      // The optimizer itself is the pure library in lib/solverOptimizer.ts — the
      // same one the SolverTool dialog uses, so the API and the UI cannot drift.
      // `solverRun` snapshots and restores the variable cells around the search,
      // so a rejected or infeasible request leaves the workbook untouched.
      //
      // Invalid input throws a SolverRequestError whose message is prefixed
      // below; api.rs maps that prefix to HTTP 400 rather than 500, because a
      // malformed body is the caller's error, not the server's.
      let request;
      try {
        request = validateSolverRequest(params);
      } catch (e) {
        const detail = e instanceof Error ? e.message : String(e);
        throw new Error(`${SOLVER_BAD_REQUEST_PREFIX}${detail}`);
      }
      let result;
      try {
        // Awaited: the search yields the thread between slices so this route
        // cannot pin the UI for the length of a solve. The route still answers
        // only when the solve is finished, and the solve still stops itself at
        // the work and time limits in `SOLVER_LIMITS` / `SOLVER_WORK_POLICY`, so
        // a caller is never held indefinitely.
        result = await ss.solverRun(request);
      } catch (e) {
        // solverRun performs the store-level validation the pure library cannot
        // (e.g. a variable cell locked by sheet protection, or another solve
        // already running). A SolverRequestError from it is still the CALLER'S
        // fault, so tag it with the same prefix api.rs maps to HTTP 400 —
        // otherwise it would drift into a 500. A genuine internal failure is NOT
        // a SolverRequestError and stays a 500.
        if (e instanceof SolverRequestError) {
          throw new Error(`${SOLVER_BAD_REQUEST_PREFIX}${e.message}`);
        }
        throw e;
      }
      // A feasible, uncancelled solve writes the variable cells; anything else
      // changed nothing, so it must not mark the file dirty. Mirrors the same
      // condition in `solverRun`, which is what actually decides.
      if (result.feasible && !result.cancelled) as.setDirty(true);
      return result;
    }

    // ===== Scenarios =====
    case "get_scenarios": {
      return ss.scenarios;
    }
    case "add_scenario": {
      ss.addScenario(params.scenario as import("../types").Scenario);
      return { ok: true };
    }
    case "apply_scenario": {
      ss.applyScenario(params.id as string);
      return { ok: true };
    }

    // ===== Protection =====
    case "get_protection": {
      const sheet = ss.activeSheet();
      return sheet.protection ?? { enabled: false };
    }
    case "set_protection": {
      const incoming = params.protection as import("../types").SheetProtection;
      const current = ss.activeSheet().protection;
      // Once a sheet is password-protected, ANY change to its protection via the REST
      // surface (disable, re-key the password, OR relax permissions) requires the current
      // password. Gating only the disable path left a bypass: an enable/overwrite with a
      // blank or different passwordHash could strip the password or loosen every permission
      // without knowing it (fresh-witness finding). The local Protect dialog sets protection
      // through the store directly and is unaffected.
      // Throw, don't return { ok:false }: handleRequest only builds its { id, error }
      // envelope from a THROWN error, and api.rs only maps that envelope to a non-2xx
      // status. Returning the refusal as a result answered HTTP 200 "success" for a
      // rejected credential — same shape the solver_run fix above corrects.
      if (!(await authorizeProtectionChange(current, params.password as string | undefined))) {
        throw new Error("Incorrect password");
      }
      ss.setSheetProtection(ss.activeSheetId, incoming);
      return { ok: true };
    }
    case "protection:sheet": {
      // REST alias for get_protection/set_protection (routed via POST /api/protection/sheet):
      // omit `protection` to read the active sheet's current state, include it to set.
      if (params.protection === undefined) {
        const sheet = ss.activeSheet();
        return sheet.protection ?? { enabled: false };
      }
      const incoming = params.protection;
      if (!isPlainObject(incoming) || typeof incoming.enabled !== "boolean") {
        throw new Error("protection:sheet requires a 'protection' object with a boolean 'enabled' field");
      }
      if (incoming.passwordHash !== undefined && typeof incoming.passwordHash !== "string") {
        throw new Error("protection:sheet 'protection.passwordHash' must be a string when provided");
      }
      for (const key of SHEET_PROTECTION_FLAG_KEYS) {
        if (incoming[key] !== undefined && typeof incoming[key] !== "boolean") {
          throw new Error(`protection:sheet 'protection.${key}' must be a boolean when provided`);
        }
      }
      const current = ss.activeSheet().protection;
      // Same reauth rule as set_protection: once password-protected, ANY change (disable,
      // re-key, or relax permissions) requires the current password. Thrown, so the
      // refusal reaches the caller as an error envelope / non-2xx — never a 200.
      if (!(await authorizeProtectionChange(current, params.password as string | undefined))) {
        throw new Error("Incorrect password");
      }
      ss.setSheetProtection(ss.activeSheetId, incoming as unknown as import("../types").SheetProtection);
      return { ok: true };
    }
    case "protection:cell_lock": {
      const row = params.row;
      const col = params.col;
      if (typeof row !== "number" || typeof col !== "number" || !Number.isInteger(row) || !Number.isInteger(col) || row < 0 || col < 0) {
        throw new Error("protection:cell_lock requires non-negative integer 'row' and 'col'");
      }
      if (params.locked !== undefined && typeof params.locked !== "boolean") {
        throw new Error("protection:cell_lock 'locked' must be a boolean when provided");
      }
      const currentlyLocked = ss.activeSheet().cells.get(cellKey(row, col))?.locked !== false;
      const willChange = params.locked === undefined || params.locked !== currentlyLocked;
      if (willChange) {
        // Same reauth rule as set_protection/protection:sheet: any actual mutation to a
        // password-protected sheet's protection state requires the current password. An
        // explicit no-op request (locked already matches the requested state) causes no
        // mutation, so it may proceed without reauth.
        const current = ss.activeSheet().protection;
        if (!(await authorizeProtectionChange(current, params.password as string | undefined))) {
          throw new Error("Incorrect password");
        }
        // toggleCellLock flips the cell's `locked` flag; only flip when no explicit target
        // was requested, or the current state doesn't already match it.
        ss.toggleCellLock(row, col);
      }
      const locked = ss.activeSheet().cells.get(cellKey(row, col))?.locked !== false;
      return { ok: true, locked };
    }
    // ===== Workbook Protection (stub — not yet implemented in store) =====
    case "protection:workbook": {
      // Unimplemented is a FAILURE, not a 200 with { ok:false }: POST
      // /api/protection/workbook must not tell an automation client that the
      // workbook was protected when nothing happened.
      throw new Error("Workbook-level protection not yet implemented");
    }

    // ===== Slicers =====
    case "get_slicers": {
      return ss.slicers;
    }
    case "add_slicer": {
      ss.addSlicer(params.slicer as import("../types").SlicerConfig);
      return { ok: true };
    }
    case "remove_slicer": {
      ss.removeSlicer(params.id as string);
      return { ok: true };
    }

    // ===== Macros =====
    case "start_macro_recording": {
      as.startMacroRecording();
      return { ok: true };
    }
    case "stop_macro_recording": {
      const steps = as.stopMacroRecording();
      return { ok: true, steps };
    }
    case "run_macro": {
      // Re-dispatch recorded macro steps
      const macroSteps = params.steps as { action: string; params: Record<string, unknown> }[];
      if (macroSteps) {
        for (const step of macroSteps) {
          dispatch(step.action === "setCellValue" ? "set_cell" : step.action, step.params);
        }
      }
      return { ok: true };
    }

    // ===== Hyperlinks =====
    case "remove_hyperlink": {
      ss.removeCellHyperlink(params.row as number, params.col as number);
      as.setDirty(true);
      return { ok: true };
    }

    // ===== Images =====
    case "remove_image": {
      ss.removeCellImage(params.row as number, params.col as number);
      as.setDirty(true);
      return { ok: true };
    }

    // ===== Print =====
    case "set_print_settings": {
      ss.setPrintSettings(params.settings as Partial<import("../types").PageSetup>);
      return { ok: true };
    }

    // ===== Format =====
    case "paste_format": {
      ss.pasteFormatOnly();
      as.setDirty(true);
      return { ok: true };
    }
    case "paste_transposed": {
      ss.pasteTransposed();
      as.setDirty(true);
      return { ok: true };
    }
    case "remove_duplicates": {
      const result = ss.removeDuplicates(params.columns as number[] | undefined);
      as.setDirty(true);
      return result;
    }

    // ===== Settings =====
    case "update_settings": {
      as.updateSettings(params.settings as Partial<import("../types").AppSettings>);
      return { ok: true };
    }

    // ===== Auto-fit =====
    case "auto_fit_col": {
      ss.autoFitCol(params.col as number);
      return { ok: true };
    }
    case "auto_fit_row": {
      ss.autoFitRow(params.row as number);
      return { ok: true };
    }

    // ===== Hide / Unhide =====
    case "hide_rows": {
      ss.hideRows(params.rows as number[]);
      return { ok: true };
    }
    case "unhide_rows": {
      ss.unhideRows(params.rows as number[]);
      return { ok: true };
    }
    case "hide_cols": {
      ss.hideCols(params.cols as number[]);
      return { ok: true };
    }
    case "unhide_cols": {
      ss.unhideCols(params.cols as number[]);
      return { ok: true };
    }
    case "hide_sheet": {
      ss.hideSheet(params.id as string);
      return { ok: true };
    }
    case "unhide_sheet": {
      ss.unhideSheet(params.id as string);
      return { ok: true };
    }

    // ===== Format Painter =====
    case "copy_format_painter": {
      ss.copyFormatPainter();
      return { ok: true };
    }
    case "apply_format_painter": {
      ss.applyFormatPainter();
      as.setDirty(true);
      return { ok: true };
    }

    // ===== Subtotals =====
    case "insert_subtotals": {
      ss.insertSubtotals(
        params.groupByCol as number,
        params.subtotalCols as number[],
        params.fn as 'SUM' | 'AVERAGE' | 'COUNT' | 'MAX' | 'MIN',
      );
      as.setDirty(true);
      return { ok: true };
    }
    case "remove_subtotals": {
      ss.removeSubtotals();
      as.setDirty(true);
      return { ok: true };
    }

    // ===== Text to Columns =====
    case "text_to_columns": {
      ss.textToColumns(params.delimiter as string);
      as.setDirty(true);
      return { ok: true };
    }

    // ===== Auto-fill =====
    case "auto_fill": {
      const target = params.targetRange as import("../types").Selection;
      ss.autoFillTo(target);
      as.setDirty(true);
      return { ok: true };
    }

    // ===== Sheet Tab Color =====
    case "set_tab_color": {
      ss.setSheetTabColor(params.id as string, params.color as string | undefined);
      return { ok: true };
    }

    // ===== Sheet Reorder =====
    case "reorder_sheet": {
      ss.reorderSheet(params.from as number, params.to as number);
      return { ok: true };
    }

    // ===== Multi-sort =====
    case "multi_sort_advanced": {
      ss.multiSort(params.levels as { col: number; ascending: boolean }[]);
      as.setDirty(true);
      return { ok: true };
    }

    // ===== Spill / Dynamic Arrays =====
    case "get_spill_range": {
      return ss.getSpillRange(params.key as string) ?? null;
    }

    // ===== Formula Auditing =====
    case "trace_precedents": {
      return ss.tracePrecedents(params.row as number, params.col as number);
    }
    case "trace_dependents": {
      return ss.traceDependents(params.row as number, params.col as number);
    }

    // ===== Page Breaks =====
    case "add_page_break": {
      ss.addPageBreak(params.type as 'row' | 'col', params.index as number);
      return { ok: true };
    }
    case "remove_page_break": {
      ss.removePageBreak(params.type as 'row' | 'col', params.index as number);
      return { ok: true };
    }

    // ===== Recalc =====
    case "recalc_all": {
      ss.recalcAll();
      return { ok: true };
    }

    // ===== Slicer Updates =====
    case "update_slicer_selection": {
      ss.updateSlicerSelection(params.id as string, params.selectedValues as string[]);
      return { ok: true };
    }

    // ===== Pivot Table Refresh =====
    case "refresh_pivot": {
      ss.refreshPivotTable(params.id as string);
      return { ok: true };
    }
    case "delete_pivot": {
      ss.deletePivotTable(params.id as string, params.deleteSheet as boolean | undefined);
      return { ok: true };
    }

    // ===== API aliases (api.rs uses different method names) =====
    case "list_sheets": {
      return ss.sheets.map(s => ({ id: s.id, name: s.name }));
    }
    case "get_state": {
      const sheet = ss.activeSheet();
      return {
        activeSheetId: ss.activeSheetId,
        sheetCount: ss.sheets.length,
        sheets: ss.sheets.map(s => ({ id: s.id, name: s.name })),
        cellCount: sheet.cells.size,
        selectedCell: toA1(ss.selection.active.row, ss.selection.active.col),
      };
    }
    case "get_cells": {
      // Range query: api.rs sends { range: "A1:C5" }. Honors the requested range
      // (previously returned ALL cells regardless of range — see cellEntriesInRange).
      const rangeStr = params.range as string;
      return cellEntriesInRange(ss.activeSheet().cells, rangeStr);
    }
    case "set_cells": {
      const cells = params.cells as { row: number; col: number; value: unknown }[];
      if (!Array.isArray(cells) || !cells.every(c => isPlainObject(c)
        && Number.isInteger(c.row) && (c.row as number) >= 0 && (c.row as number) < 1_048_576
        && Number.isInteger(c.col) && (c.col as number) >= 0 && (c.col as number) < 16_384
        && (typeof c.value === "string" || typeof c.value === "number" || typeof c.value === "boolean" || c.value === null))) {
        throw new Error("Invalid cells");
      }
      for (const c of cells) ss.setCellValue(c.row, c.col, c.value as string);
      as.setDirty(true);
      return { ok: true };
    }
    case "apply_filter": {
      // api.rs sends { col, values } - use toggle_filter as basis
      if (params.col !== undefined) {
        ss.toggleFilter(params.col as number);
        if (params.values && ss.setFilterValues) {
          ss.setFilterValues(new Set(params.values as string[]));
        }
      }
      return { ok: true };
    }

    // ===== Conditional Format / Validation removal =====
    case "remove_conditional_format": {
      ss.deleteConditionalFormat(params.ruleId as string);
      as.setDirty(true);
      return { ok: true };
    }
    case "remove_validation_rule": {
      ss.deleteValidationRule(params.index as number);
      as.setDirty(true);
      return { ok: true };
    }
    case "delete_scenario": {
      ss.removeScenario(params.id as string);
      return { ok: true };
    }

    // ===== Track Changes (stub — not yet implemented in store) =====
    case "track_changes:toggle": {
      return { ok: false, error: "Track changes not yet implemented" };
    }
    case "track_changes:list": {
      return [];
    }
    case "track_changes:accept": {
      return { ok: false, error: "Track changes not yet implemented" };
    }
    case "track_changes:reject": {
      return { ok: false, error: "Track changes not yet implemented" };
    }

    // ===== ODS Import/Export (stub — not yet implemented in store) =====
    case "ods:import": {
      return { ok: false, error: "ODS import not yet implemented" };
    }
    case "ods:export": {
      return { ok: false, error: "ODS export not yet implemented" };
    }

    default:
      throw new Error(`Unknown method: ${method}`);
  }
}


function requireLikeFormulaExplainer() { return { explainFormula: (formula: string) => { const mod = (window as any).__fx_formula_explainer__; if (mod?.explainFormula) return mod.explainFormula(formula); throw new Error("Formula explainer not loaded"); } }; }
