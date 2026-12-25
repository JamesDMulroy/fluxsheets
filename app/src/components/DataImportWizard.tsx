import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, FileJson, FileSpreadsheet, Filter, Play, Save, Trash2, Upload, Wand2, X } from "../lib/icons";
import { useAppStore } from "../store/appStore";
import {
  applyTransforms,
  importTextSizeError,
  inspectVbaProjectFromWorkbook,
  parseCsvDataset,
  parseJsonDataset,
  parseXlsxDataset,
  xlsxFileSizeError,
  type ImportDataset,
  type ImportQueryDefinition,
  type ImportStep,
  type ImportTransformStep,
  type SourceType,
  type TransformType,
  type VbaProjectInspection,
} from "../lib/dataImport";

export function isWorkbookExtension(extension: string | undefined): boolean {
  return extension === "xlsx" || extension === "xlsm";
}

export function shouldClearVbaInspection(input: string): boolean {
  return input === "rawText" || input === "sourceType";
}

function buildDataset(sourceType: SourceType, rawText: string, sourceName: string): ImportDataset | null {
  if (!rawText.trim()) return null;
  const name = sourceName.trim() || "Imported Data";
  if (sourceType === "json" || sourceType === "xlsx") return parseJsonDataset(rawText, name);
  return parseCsvDataset(rawText, name);
}

/**
 * What one parse/transform stage produced: the dataset, or the message to show.
 *
 * The wizard used to express this by calling `setError()` from inside the
 * `useMemo` that did the parsing — a state update during render, which React
 * treats as a bug (it re-renders the component mid-render and, in StrictMode or
 * a concurrent re-entrant render, can drop or duplicate the update). Returning
 * the error ALONGSIDE the value keeps the parse pure: the memo computes, render
 * reads, and nothing is set while rendering.
 */
interface DatasetResult {
  dataset: ImportDataset | null;
  error: string | null;
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function defaultConfig(type: TransformType): string {
  switch (type) {
    case "selectColumns": return "Sales, Qty";
    case "renameColumns": return "Sales:Revenue, Qty:Units";
    case "fillEmpty": return "0";
    case "sortRows": return "Sales:desc";
    case "filterRows": return "Region:contains:West";
    case "formulaColumn": return "Total:Sales * Qty";
    case "groupBy": return "Region,Category|Sales|sum";
    default: return "";
  }
}

export function DataImportWizard({
  onComplete,
  onCancel,
}: {
  onComplete: (dataset: ImportDataset) => void;
  onCancel: () => void;
}) {
  const importQueries = useAppStore(s => s.importQueries);
  const upsertImportQuery = useAppStore(s => s.upsertImportQuery);
  const deleteImportQuery = useAppStore(s => s.deleteImportQuery);

  const [step, setStep] = useState<ImportStep>("source");
  const [sourceType, setSourceType] = useState<SourceType>("csv");
  const [sourceName, setSourceName] = useState("Imported Data");
  const [rawText, setRawText] = useState("Region,Category,Sales,Qty\nWest,Hardware,1200,8\nEast,Software,980,5\nWest,Software,,4\nSouth,Hardware,640,3");
  const [steps, setSteps] = useState<ImportTransformStep[]>([
    { id: "trim", type: "trim" },
    { id: "removeBlankRows", type: "removeBlankRows" },
  ]);
  const [queryName, setQueryName] = useState("West Sales Cleanup");
  const [vbaInspection, setVbaInspection] = useState<VbaProjectInspection | null>(null);
  /**
   * Errors raised by an ACTION rather than by the parse — saving a query with no
   * name, or a rejected upload. Parse/transform errors are derived below, never
   * stored, so nothing in this component sets state while rendering.
   */
  const [actionError, setActionError] = useState<string | null>(null);

  const baseResult = useMemo<DatasetResult>(() => {
    try {
      return { dataset: buildDataset(sourceType, rawText, sourceName), error: null };
    } catch (err) {
      return { dataset: null, error: messageOf(err) };
    }
  }, [rawText, sourceName, sourceType]);

  const previewResult = useMemo<DatasetResult>(() => {
    if (!baseResult.dataset) return { dataset: null, error: null };
    try {
      return { dataset: applyTransforms(baseResult.dataset, steps), error: null };
    } catch (err) {
      return { dataset: null, error: messageOf(err) };
    }
  }, [baseResult.dataset, steps]);

  const previewDataset = previewResult.dataset;
  // Same precedence the old single `error` state produced by last-write-wins: the
  // source parse reports first (the transform stage bails out without a message
  // when it has no dataset), and an action the user just took outranks both.
  const error = actionError ?? baseResult.error ?? previewResult.error;

  // The clear half of the old in-render `setError(null)`, moved out of render.
  // Editing any input the preview derives from retires a stale action error,
  // exactly as re-running the parse memo used to.
  useEffect(() => { setActionError(null); }, [rawText, sourceName, sourceType, steps]);

  const canContinue = step === "source" ? !!previewDataset : true;
  const inputClass = "w-full rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm";

  const addStep = (type: TransformType) => {
    setSteps((current) => [...current, { id: `${type}-${Date.now()}`, type, config: defaultConfig(type) || undefined }]);
  };

  const updateStepConfig = (id: string, config: string) => {
    setSteps((current) => current.map((entry) => (entry.id === id ? { ...entry, config } : entry)));
  };

  const loadQuery = (query: ImportQueryDefinition) => {
    setQueryName(query.name);
    setSourceType(query.sourceType);
    setSourceName(query.sourceName);
    setRawText(query.rawText);
    setSteps(query.steps.map((entry) => ({ ...entry })));
    setStep("transforms");
  };

  const handleSaveQuery = () => {
    if (!queryName.trim()) {
      setActionError("Query name is required to save a replayable pipeline.");
      return;
    }
    upsertImportQuery({
      id: queryName.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-"),
      name: queryName.trim(),
      sourceType,
      sourceName,
      rawText,
      steps,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleUpload = async (file: File | null) => {
    if (!file) return;
    const extension = file.name.split(".").pop()?.toLowerCase();
    const isWorkbook = isWorkbookExtension(extension);
    const baseName = file.name.replace(/\.[^.]+$/, "");

    // Bound the RAW BYTES before decoding. `File.text()` / `File.arrayBuffer()`
    // allocate the entire body first, so every cell-level budget downstream is
    // already too late to prevent it; `File.size` is free and available here.
    // Workbooks keep their own, larger cap (they are compressed on disk).
    const sizeError = isWorkbook ? xlsxFileSizeError(file.size) : importTextSizeError(file.size);
    if (sizeError) {
      setActionError(sizeError);
      return;
    }

    // Decode and parse to completion BEFORE committing any state, so a rejected
    // upload leaves the form exactly as it was — and so the failure path writes
    // only `actionError`, which the clear-effect above therefore cannot retire.
    let next: { sourceType: SourceType; rawText: string; vba: VbaProjectInspection | null };
    try {
      if (isWorkbook) {
        const { dataset, workbook } = parseXlsxDataset(await file.arrayBuffer(), baseName);
        next = {
          sourceType: "xlsx",
          rawText: JSON.stringify([dataset.headers, ...dataset.rows], null, 2),
          vba: extension === "xlsm" ? inspectVbaProjectFromWorkbook(workbook) : null,
        };
      } else if (extension === "json") {
        next = { sourceType: "json", rawText: await file.text(), vba: null };
      } else {
        next = { sourceType: "csv", rawText: await file.text(), vba: null };
      }
    } catch (err) {
      // parseXlsxDataset rejects an oversized file and an over-budget !ref range.
      // Before this, that rejection was an unhandled promise rejection and the
      // user saw nothing at all.
      setActionError(messageOf(err));
      return;
    }

    setActionError(null);
    setSourceName(baseName);
    setVbaInspection(next.vba);
    setSourceType(next.sourceType);
    setRawText(next.rawText);
  };

  const transformHelp: Record<TransformType, string> = {
    trim: "Trim whitespace from headers and text cells.",
    removeBlankRows: "Drop rows where every cell is blank.",
    uppercaseHeaders: "Normalize headers to uppercase labels.",
    selectColumns: "Keep only the named columns, in the order provided.",
    renameColumns: "Rename columns with comma-separated from:to mappings.",
    fillEmpty: "Replace null/blank cells with a fixed fallback value.",
    sortRows: "Sort rows by a column using `Column:asc` or `Column:desc`.",
    filterRows: "Filter rows using `Column:operator:value` like `Region:contains:West`.",
    formulaColumn: "Append a derived column using `NewColumn:Sales * Qty` or `concat(...)`.",
    groupBy: "Aggregate to a summary table using `Region,Category|Sales|sum`.",
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
      <div className="flex h-[760px] w-[1120px] flex-col overflow-hidden rounded-xl border border-zinc-300 bg-white shadow-2xl dark:border-zinc-700 dark:bg-zinc-950">
        <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-4 dark:border-zinc-800">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Wand2 size={16} className="text-[var(--fs-accent)]" />
              Power Query / Data Import
            </div>
            <div className="mt-1 text-xs text-zinc-600 dark:text-zinc-400">Record, save, and replay import cleanup pipelines before loading rows into a sheet.</div>
          </div>
          <button onClick={onCancel} className="rounded p-1 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800">
            <X size={16} />
          </button>
        </div>

        <div className="grid grid-cols-[260px_1fr] flex-1 overflow-hidden">
          <aside className="border-r border-zinc-200 p-4 dark:border-zinc-800">
            <div className="mb-5 space-y-3">
              {(["source", "transforms", "preview"] as ImportStep[]).map((item, index) => (
                <div key={item} className={`rounded-lg border px-3 py-3 text-sm ${step === item ? "border-[var(--fs-accent)] bg-[var(--fs-accent-glow)]/20 dark:bg-[var(--fs-accent)]/10" : "border-zinc-200 dark:border-zinc-800"}`}>
                  <div className="text-xs uppercase tracking-wide text-zinc-600 dark:text-zinc-400">Step {index + 1}</div>
                  <div className="mt-1 font-medium capitalize">{item}</div>
                </div>
              ))}
            </div>

            <div className="rounded-xl border border-zinc-200 p-3 dark:border-zinc-800">
              <div className="mb-2 flex items-center justify-between">
                <div className="text-xs font-semibold uppercase tracking-wide text-zinc-600 dark:text-zinc-400">Saved Queries</div>
                <button onClick={handleSaveQuery} className="inline-flex items-center gap-1 rounded border px-2 py-1 text-xs">
                  <Save size={12} />
                  Save
                </button>
              </div>
              <input value={queryName} onChange={(e) => setQueryName(e.target.value)} className={`${inputClass} mb-3`} placeholder="Query name" />
              <div className="max-h-[360px] space-y-2 overflow-y-auto pr-1">
                {importQueries.length === 0 ? (
                  <div className="rounded border border-dashed px-3 py-4 text-xs text-zinc-500">No saved pipelines yet.</div>
                ) : importQueries.map((query) => (
                  <div key={query.id} className="rounded-lg border border-zinc-200 p-3 text-xs dark:border-zinc-800">
                    <div className="font-medium">{query.name}</div>
                    <div className="mt-1 text-zinc-600 dark:text-zinc-400">{query.steps.length} steps · {query.sourceType.toUpperCase()}</div>
                    <div className="mt-2 flex gap-2">
                      <button onClick={() => loadQuery(query)} className="inline-flex items-center gap-1 rounded border px-2 py-1">
                        <Play size={11} />
                        Replay
                      </button>
                      <button onClick={() => deleteImportQuery(query.id)} className="inline-flex items-center gap-1 rounded border px-2 py-1 text-red-500">
                        <Trash2 size={11} />
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </aside>

          <div className="flex flex-1 flex-col overflow-hidden">
            <div className="flex-1 overflow-y-auto p-5">
              {step === "source" && (
                <div className="space-y-5">
                  <div className="grid grid-cols-3 gap-3">
                    {[
                      { id: "csv", label: "CSV / TSV", icon: FileSpreadsheet },
                      { id: "json", label: "JSON", icon: FileJson },
                      { id: "xlsx", label: "XLSX Upload", icon: Upload },
                    ].map((option) => {
                      const Icon = option.icon;
                      const active = sourceType === option.id;
                      return (
                        <button
                          key={option.id}
                          type="button"
                          onClick={() => { setVbaInspection(null); setSourceType(option.id as SourceType); }}
                          className={`rounded-xl border p-4 text-left ${active ? "border-[var(--fs-accent)] bg-[var(--fs-accent-glow)]/20 dark:bg-[var(--fs-accent)]/10" : "border-zinc-200 dark:border-zinc-800"}`}
                        >
                          <Icon size={20} className="mb-3 text-[var(--fs-accent)]" />
                          <div className="font-medium">{option.label}</div>
                        </button>
                      );
                    })}
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Query name</label>
                      <input value={sourceName} onChange={(e) => setSourceName(e.target.value)} className={inputClass} />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Upload file</label>
                      <input type="file" accept=".csv,.tsv,.json,.xlsx,.xlsm" onChange={(e) => void handleUpload(e.target.files?.[0] ?? null)} className={inputClass} />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-zinc-600 dark:text-zinc-400">
                      {sourceType === "json" || sourceType === "xlsx" ? "JSON payload / workbook matrix" : "Delimited text or pasted table"}
                    </label>
                    <textarea
                      value={rawText}
                      onChange={(e) => { setVbaInspection(null); setRawText(e.target.value); }}
                      className="h-72 w-full rounded border border-zinc-300 bg-white px-3 py-2 font-mono text-xs dark:border-zinc-700 dark:bg-zinc-900"
                    />
                  </div>

                  {vbaInspection?.hasMacros && (
                    <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-500/40 dark:bg-amber-500/10">
                      <div className="text-sm font-semibold text-amber-900 dark:text-amber-200">VBA project detected</div>
                      <div className="mt-1 text-xs text-amber-800 dark:text-amber-300">{vbaInspection.moduleCount} modules extracted for read-only inspection.</div>
                      <div className="mt-3 grid max-h-56 gap-3 overflow-y-auto">
                        {vbaInspection.modules.map((module) => (
                          <div key={module.name} className="rounded border border-amber-200 bg-white p-3 dark:border-amber-500/30 dark:bg-zinc-950">
                            <div className="mb-2 text-xs font-semibold">{module.name}</div>
                            <pre className="max-h-36 overflow-auto whitespace-pre-wrap text-[11px] text-zinc-700 dark:text-zinc-300">{module.code}</pre>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {step === "transforms" && (
                <div className="space-y-5">
                  <div className="flex flex-wrap gap-2">
                    {([
                      ["trim", "Trim text"],
                      ["removeBlankRows", "Remove blank rows"],
                      ["uppercaseHeaders", "Uppercase headers"],
                      ["selectColumns", "Keep columns"],
                      ["renameColumns", "Rename columns"],
                      ["fillEmpty", "Fill blanks"],
                      ["sortRows", "Sort rows"],
                      ["filterRows", "Filter rows"],
                      ["formulaColumn", "Formula column"],
                      ["groupBy", "Group by"],
                    ] as [TransformType, string][]).map(([type, label]) => (
                      <button key={type} onClick={() => addStep(type)} className="rounded-full border px-3 py-1 text-xs">
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="space-y-3">
                    {steps.map((transform, index) => (
                      <div key={transform.id} className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
                        <div className="mb-3 flex items-center justify-between">
                          <div className="flex items-center gap-2 text-sm font-medium">
                            <Filter size={14} className="text-[var(--fs-accent)]" />
                            {index + 1}. {transform.type}
                          </div>
                          <button
                            type="button"
                            onClick={() => setSteps((current) => current.filter((entry) => entry.id !== transform.id))}
                            className="text-xs text-red-500"
                          >
                            Remove
                          </button>
                        </div>
                        {defaultConfig(transform.type) !== "" && (
                          <input
                            value={transform.config ?? ""}
                            onChange={(e) => updateStepConfig(transform.id, e.target.value)}
                            placeholder={defaultConfig(transform.type)}
                            className={inputClass}
                          />
                        )}
                        <div className="mt-2 text-xs text-zinc-600 dark:text-zinc-400">{transformHelp[transform.type]}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {step === "preview" && previewDataset && (
                <div className="space-y-4">
                  <div className="grid grid-cols-4 gap-4">
                    <div className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
                      <div className="text-xs text-zinc-600 dark:text-zinc-400">Columns</div>
                      <div className="mt-1 text-2xl font-semibold">{previewDataset.headers.length}</div>
                    </div>
                    <div className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
                      <div className="text-xs text-zinc-600 dark:text-zinc-400">Rows</div>
                      <div className="mt-1 text-2xl font-semibold">{previewDataset.rows.length}</div>
                    </div>
                    <div className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
                      <div className="text-xs text-zinc-600 dark:text-zinc-400">Transform steps</div>
                      <div className="mt-1 text-2xl font-semibold">{steps.length}</div>
                    </div>
                    <div className="rounded-xl border border-zinc-200 p-4 dark:border-zinc-800">
                      <div className="text-xs text-zinc-600 dark:text-zinc-400">Saved query</div>
                      <div className="mt-1 truncate text-sm font-semibold">{queryName || "Unsaved"}</div>
                    </div>
                  </div>

                  <div className="overflow-auto rounded-xl border border-zinc-200 dark:border-zinc-800">
                    <table className="min-w-full text-sm">
                      <thead className="bg-zinc-50 dark:bg-zinc-900">
                        <tr>
                          {previewDataset.headers.map((header) => (
                            <th key={header} className="border-b border-zinc-200 px-3 py-2 text-left font-medium dark:border-zinc-800">
                              {header}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {previewDataset.rows.slice(0, 20).map((row, index) => (
                          <tr key={index}>
                            {row.map((value, col) => (
                              <td key={`${index}-${col}`} className="border-b border-zinc-100 px-3 py-2 text-zinc-700 dark:border-zinc-900 dark:text-zinc-300">
                                {value === null ? "" : String(value)}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {error && (
                <div className="mt-4 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-600 dark:border-red-500/30 dark:bg-red-500/10">
                  {error}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between border-t border-zinc-200 px-5 py-4 dark:border-zinc-800">
              <button onClick={onCancel} className="rounded border px-4 py-2 text-sm">Cancel</button>
              <div className="flex items-center gap-2">
                <button onClick={handleSaveQuery} className="rounded border px-4 py-2 text-sm">Save query</button>
                {step !== "source" && (
                  <button
                    onClick={() => setStep(step === "preview" ? "transforms" : "source")}
                    className="rounded border px-4 py-2 text-sm"
                  >
                    Back
                  </button>
                )}
                {step !== "preview" && (
                  <button
                    onClick={() => setStep(step === "source" ? "transforms" : "preview")}
                    disabled={!canContinue}
                    className="rounded bg-[var(--fs-accent)] px-4 py-2 text-sm font-medium text-[var(--fs-accent-foreground)] disabled:opacity-50"
                  >
                    Next
                  </button>
                )}
                {step === "preview" && previewDataset && (
                  <button
                    onClick={() => onComplete(previewDataset)}
                    className="inline-flex items-center gap-2 rounded bg-emerald-600 px-4 py-2 text-sm font-medium text-white"
                  >
                    <CheckCircle2 size={14} />
                    Load to sheet
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
