import { useState, useRef, useMemo } from "react";
import { X, Plus, Trash2, Play, FileText, BarChart3 } from "../lib/icons";
import { useSheetStore } from "../store/sheetStore";
import { useAppStore } from "../store/appStore";
import { useDialogA11y } from "../hooks/useDialogA11y";
import { cellKey, colToLetter, letterToCol } from "../lib/cellUtils";
import type { CellKey, Scenario, ScenarioSummary } from "../types";

/** Parse a cell reference like "A1" into {row, col}. Returns null if invalid. */
function parseCellRef(ref: string): { row: number; col: number } | null {
  const m = ref.trim().toUpperCase().match(/^([A-Z]{1,3})(\d+)$/);
  if (!m) return null;
  const col = letterToCol(m[1]);
  const row = parseInt(m[2], 10) - 1;
  if (row < 0 || col < 0) return null;
  return { row, col };
}

export function validateScenarioReferencesBeforeMutation(
  resultRefs: string,
  beforeMutation: () => void,
): boolean {
  for (const ref of resultRefs.split(",").map((value) => value.trim()).filter(Boolean)) {
    if (!parseCellRef(ref)) return false;
  }
  beforeMutation();
  return true;
}

function formatRef(row: number, col: number): string {
  return `${colToLetter(col)}${row + 1}`;
}

function keyToRef(key: CellKey): string {
  const [r, c] = key.split(",");
  return formatRef(parseInt(r, 10), parseInt(c, 10));
}

type Tab = "list" | "add" | "summary";

export function ScenarioManagerDialog({ onClose }: { onClose: () => void }) {
  const settings = useAppStore((s) => s.settings);
  const scenarios = useSheetStore((s) => s.scenarios);
  const addScenario = useSheetStore((s) => s.addScenario);
  const removeScenario = useSheetStore((s) => s.removeScenario);
  const applyScenario = useSheetStore((s) => s.applyScenario);
  const runScenarioSummary = useSheetStore((s) => s.runScenarioSummary);
  const dark = settings.theme === "dark";
  const { dialogRef, dialogProps } = useDialogA11y(true);

  const [activeTab, setActiveTab] = useState<Tab>("list");

  // --- Add form state ---
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [cellEntries, setCellEntries] = useState<
    { ref: string; value: string }[]
  >([{ ref: "", value: "" }]);
  const [resultRefs, setResultRefs] = useState("");
  const [addError, setAddError] = useState<string | null>(null);

  // --- Summary state ---
  const [summaryResultRefs, setSummaryResultRefs] = useState("");
  const [summary, setSummary] = useState<ScenarioSummary | null>(null);
  const [summaryError, setSummaryError] = useState<string | null>(null);

  // --- Edit state ---
  const [editId, setEditId] = useState<string | null>(null);

  const nameRef = useRef<HTMLInputElement | null>(null);

  const bg = dark ? "#27272a" : "#ffffff";
  const fg = dark ? "#f4f4f5" : "#1e293b";
  const border = dark ? "#3f3f46" : "#e2e8f0";
  const inputBg = dark ? "#3f3f46" : "#f8fafc";
  const hoverBg = dark ? "#3f3f46" : "#f1f5f9";

  const tabStyle = (t: Tab) => ({
    padding: "6px 14px",
    fontSize: 12,
    fontWeight: activeTab === t ? 600 : 400,
    borderBottom:
      activeTab === t ? "2px solid var(--fs-accent-hover, #22b981)" : "2px solid transparent",
    color: activeTab === t ? "var(--fs-accent-hover, #22b981)" : fg,
    background: "transparent",
    cursor: "pointer" as const,
    opacity: activeTab === t ? 1 : 0.7,
  });

  const btnPrimary: React.CSSProperties = {
    background: "var(--fs-accent, #16a06d)",
    color: "var(--fs-accent-foreground, #000)",
    border: "none",
    padding: "6px 14px",
    borderRadius: 4,
    fontSize: 12,
    fontWeight: 500,
    cursor: "pointer",
  };

  const btnSecondary: React.CSSProperties = {
    background: "transparent",
    color: fg,
    border: `1px solid ${border}`,
    padding: "6px 14px",
    borderRadius: 4,
    fontSize: 12,
    cursor: "pointer",
  };

  // ---- Add / Edit handlers ----

  function addCellEntry() {
    setCellEntries((prev) => [...prev, { ref: "", value: "" }]);
  }

  function removeCellEntry(idx: number) {
    setCellEntries((prev) => prev.filter((_, i) => i !== idx));
  }

  function updateCellEntry(
    idx: number,
    field: "ref" | "value",
    val: string,
  ) {
    setCellEntries((prev) =>
      prev.map((e, i) => (i === idx ? { ...e, [field]: val } : e)),
    );
  }

  function handleAdd() {
    setAddError(null);
    if (!name.trim()) {
      setAddError("Name is required");
      return;
    }
    const changingCells: Record<CellKey, string | number> = {};
    for (const entry of cellEntries) {
      if (!entry.ref.trim()) continue;
      const parsed = parseCellRef(entry.ref);
      if (!parsed) {
        setAddError(`Invalid cell reference: ${entry.ref}`);
        return;
      }
      const key = cellKey(parsed.row, parsed.col);
      const numVal = parseFloat(entry.value);
      changingCells[key] = isNaN(numVal) ? entry.value : numVal;
    }
    if (Object.keys(changingCells).length === 0) {
      setAddError("Add at least one changing cell");
      return;
    }

    const parsedResultCells: CellKey[] = [];
    if (!validateScenarioReferencesBeforeMutation(resultRefs, () => {
      if (editId) removeScenario(editId);
    })) {
      const invalidRef = resultRefs.split(",").map((value) => value.trim()).filter(Boolean).find((ref) => !parseCellRef(ref));
      setAddError(`Invalid result cell reference: ${invalidRef}`);
      return;
    }
    for (const ref of resultRefs.split(",").map((value) => value.trim()).filter(Boolean)) {
      const parsed = parseCellRef(ref);
      if (!parsed) {
        setAddError(`Invalid result cell reference: ${ref}`);
        return;
      }
      parsedResultCells.push(cellKey(parsed.row, parsed.col));
    }

    const scenario: Scenario = {
      id: editId || `scenario_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      name: name.trim(),
      description: description.trim(),
      changingCells,
      resultCells: parsedResultCells,
      createdAt: editId
        ? (scenarios.find((s) => s.id === editId)?.createdAt ?? Date.now())
        : Date.now(),
    };
    addScenario(scenario);
    resetForm();
    setActiveTab("list");
  }

  function resetForm() {
    setName("");
    setDescription("");
    setCellEntries([{ ref: "", value: "" }]);
    setResultRefs("");
    setAddError(null);
    setEditId(null);
  }

  function startEdit(scenario: Scenario) {
    setEditId(scenario.id);
    setName(scenario.name);
    setDescription(scenario.description || "");
    const entries = Object.entries(scenario.changingCells).map(
      ([key, value]) => {
        const [r, c] = key.split(",");
        return {
          ref: formatRef(parseInt(r, 10), parseInt(c, 10)),
          value: String(value ?? ""),
        };
      },
    );
    setCellEntries(entries.length > 0 ? entries : [{ ref: "", value: "" }]);
    setResultRefs(scenario.resultCells.map((key) => keyToRef(key)).join(", "));
    setActiveTab("add");
  }

  // ---- Summary ----

  const scenarioNames = useMemo(() => {
    const map: Record<string, string> = {};
    for (const s of scenarios) {
      map[s.id] = s.name;
    }
    return map;
  }, [scenarios]);

  function handleRunSummary() {
    setSummaryError(null);
    setSummary(null);
    if (scenarios.length === 0) {
      setSummaryError("No scenarios defined");
      return;
    }
    const refs = summaryResultRefs
      .split(",")
      .map((r) => r.trim())
      .filter(Boolean);
    const effectiveRefs = refs.length > 0
      ? refs
      : Array.from(new Set(scenarios.flatMap((scenario) => scenario.resultCells.map((key) => keyToRef(key)))));
    if (effectiveRefs.length === 0) {
      setSummaryError("Enter at least one result cell or save result cells on a scenario.");
      return;
    }
    const resultKeys: CellKey[] = [];
    for (const ref of effectiveRefs) {
      const parsed = parseCellRef(ref);
      if (!parsed) {
        setSummaryError(`Invalid cell reference: ${ref}`);
        return;
      }
      resultKeys.push(cellKey(parsed.row, parsed.col));
    }
    const result = runScenarioSummary(resultKeys);
    setSummary(result);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center"
      style={{ background: "rgba(0,0,0,0.5)" }}
    >
      <div
        ref={dialogRef}
        {...dialogProps}
        aria-label="Scenario Manager"
        style={{
          width: 560,
          maxHeight: "80vh",
          background: bg,
          color: fg,
          border: `1px solid ${border}`,
          borderRadius: 10,
          display: "flex",
          flexDirection: "column",
        }}
        className="shadow-2xl"
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-4 py-3"
          style={{ borderBottom: `1px solid ${border}` }}
        >
          <div className="flex items-center gap-2">
            <BarChart3 size={16} />
            <span className="text-sm font-semibold">Scenario Manager</span>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="w-6 h-6 rounded flex items-center justify-center hover:opacity-70"
          >
            <X size={16} />
          </button>
        </div>

        {/* Tabs */}
        <div
          className="flex"
          style={{ borderBottom: `1px solid ${border}`, paddingLeft: 8 }}
        >
          <button style={tabStyle("list")} onClick={() => setActiveTab("list")}>
            <span className="flex items-center gap-1">
              <FileText size={13} /> Scenarios
            </span>
          </button>
          <button
            style={tabStyle("add")}
            onClick={() => {
              resetForm();
              setActiveTab("add");
            }}
          >
            <span className="flex items-center gap-1">
              <Plus size={13} /> {editId ? "Edit" : "Add"} Scenario
            </span>
          </button>
          <button
            style={tabStyle("summary")}
            onClick={() => setActiveTab("summary")}
          >
            <span className="flex items-center gap-1">
              <BarChart3 size={13} /> Summary Report
            </span>
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-auto px-4 py-3" style={{ minHeight: 200 }}>
          {activeTab === "list" && (
            <ScenarioList
              scenarios={scenarios}
              onApply={(id) => {
                applyScenario(id);
                onClose();
              }}
              onEdit={startEdit}
              onDelete={removeScenario}
              fg={fg}
              border={border}
              hoverBg={hoverBg}
              inputBg={inputBg}
            />
          )}

          {activeTab === "add" && (
            <AddScenarioForm
              name={name}
              setName={setName}
              description={description}
              setDescription={setDescription}
              cellEntries={cellEntries}
              resultRefs={resultRefs}
              setResultRefs={setResultRefs}
              addCellEntry={addCellEntry}
              removeCellEntry={removeCellEntry}
              updateCellEntry={updateCellEntry}
              error={addError}
              editId={editId}
              onSubmit={handleAdd}
              onCancel={() => {
                resetForm();
                setActiveTab("list");
              }}
              fg={fg}
              border={border}
              inputBg={inputBg}
              btnPrimary={btnPrimary}
              btnSecondary={btnSecondary}
              nameRef={nameRef}
            />
          )}

          {activeTab === "summary" && (
            <SummaryReport
              scenarios={scenarios}
              scenarioNames={scenarioNames}
              summaryResultRefs={summaryResultRefs}
              setSummaryResultRefs={setSummaryResultRefs}
              summary={summary}
              error={summaryError}
              onRun={handleRunSummary}
              fg={fg}
              border={border}
              inputBg={inputBg}
              btnPrimary={btnPrimary}
            />
          )}
        </div>
      </div>
    </div>
  );
}

// ---------- Sub-components ----------

function ScenarioList({
  scenarios,
  onApply,
  onEdit,
  onDelete,
  fg,
  border,
  hoverBg,
  inputBg,
}: {
  scenarios: Scenario[];
  onApply: (id: string) => void;
  onEdit: (s: Scenario) => void;
  onDelete: (id: string) => void;
  fg: string;
  border: string;
  hoverBg: string;
  inputBg: string;
}) {
  if (scenarios.length === 0) {
    return (
      <div className="text-center py-8" style={{ opacity: 0.5, fontSize: 13 }}>
        No scenarios defined. Use the "Add Scenario" tab to create one.
      </div>
    );
  }

  return (
    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
      <thead>
        <tr style={{ borderBottom: `1px solid ${border}` }}>
          <th
            style={{
              textAlign: "left",
              padding: "6px 8px",
              fontWeight: 600,
              opacity: 0.7,
            }}
          >
            Name
          </th>
          <th
            style={{
              textAlign: "left",
              padding: "6px 8px",
              fontWeight: 600,
              opacity: 0.7,
            }}
          >
            Description
          </th>
          <th
            style={{
              textAlign: "left",
              padding: "6px 8px",
              fontWeight: 600,
              opacity: 0.7,
            }}
          >
            Cells
          </th>
          <th
            style={{
              textAlign: "right",
              padding: "6px 8px",
              fontWeight: 600,
              opacity: 0.7,
            }}
          >
            Actions
          </th>
        </tr>
      </thead>
      <tbody>
        {scenarios.map((s) => (
          <tr
            key={s.id}
            style={{ borderBottom: `1px solid ${border}` }}
            onMouseEnter={(e) =>
              (e.currentTarget.style.background = hoverBg)
            }
            onMouseLeave={(e) =>
              (e.currentTarget.style.background = "transparent")
            }
          >
            <td style={{ padding: "6px 8px", fontWeight: 500 }}>{s.name}</td>
            <td
              style={{
                padding: "6px 8px",
                opacity: 0.7,
                maxWidth: 160,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {s.description || "--"}
            </td>
            <td style={{ padding: "6px 8px", opacity: 0.6 }}>
              {Object.keys(s.changingCells)
                .map((k) => keyToRef(k))
                .join(", ")}
            </td>
            <td style={{ padding: "6px 8px", textAlign: "right" }}>
              <div className="flex items-center justify-end gap-1">
                <button
                  title="Apply"
                  onClick={() => onApply(s.id)}
                  className="p-1 rounded hover:opacity-80"
                  style={{
                    background: inputBg,
                    border: `1px solid ${border}`,
                    color: fg,
                  }}
                >
                  <Play size={12} />
                </button>
                <button
                  title="Edit"
                  onClick={() => onEdit(s)}
                  className="p-1 rounded hover:opacity-80"
                  style={{
                    background: inputBg,
                    border: `1px solid ${border}`,
                    color: fg,
                  }}
                >
                  <FileText size={12} />
                </button>
                <button
                  title="Delete"
                  onClick={() => onDelete(s.id)}
                  className="p-1 rounded hover:opacity-80"
                  style={{
                    background: inputBg,
                    border: `1px solid ${border}`,
                    color: "rgb(239,68,68)",
                  }}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function AddScenarioForm({
  name,
  setName,
  description,
  setDescription,
  cellEntries,
  resultRefs,
  setResultRefs,
  addCellEntry,
  removeCellEntry,
  updateCellEntry,
  error,
  editId,
  onSubmit,
  onCancel,
  fg,
  border,
  inputBg,
  btnPrimary,
  btnSecondary,
  nameRef,
}: {
  name: string;
  setName: (v: string) => void;
  description: string;
  setDescription: (v: string) => void;
  cellEntries: { ref: string; value: string }[];
  resultRefs: string;
  setResultRefs: (value: string) => void;
  addCellEntry: () => void;
  removeCellEntry: (i: number) => void;
  updateCellEntry: (i: number, field: "ref" | "value", val: string) => void;
  error: string | null;
  editId: string | null;
  onSubmit: () => void;
  onCancel: () => void;
  fg: string;
  border: string;
  inputBg: string;
  btnPrimary: React.CSSProperties;
  btnSecondary: React.CSSProperties;
  nameRef: React.RefObject<HTMLInputElement | null>;
}) {
  const inputStyle: React.CSSProperties = {
    width: "100%",
    height: 30,
    padding: "0 8px",
    borderRadius: 4,
    fontSize: 12,
    border: `1px solid ${border}`,
    background: inputBg,
    color: fg,
    outline: "none",
  };

  return (
    <div className="space-y-3">
      <div>
        <label
          className="block mb-1"
          style={{ fontSize: 11, opacity: 0.6 }}
        >
          Scenario Name
        </label>
        <input
          ref={nameRef}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Best Case"
          style={inputStyle}
        />
      </div>
      <div>
        <label
          className="block mb-1"
          style={{ fontSize: 11, opacity: 0.6 }}
        >
          Result Cells
        </label>
        <input
          value={resultRefs}
          onChange={(e) => setResultRefs(e.target.value)}
          placeholder="Optional: B5, C10"
          style={inputStyle}
        />
      </div>
      <div>
        <label
          className="block mb-1"
          style={{ fontSize: 11, opacity: 0.6 }}
        >
          Description
        </label>
        <input
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Optional description"
          style={inputStyle}
        />
      </div>

      <div>
        <div className="flex items-center justify-between mb-1">
          <label style={{ fontSize: 11, opacity: 0.6 }}>Changing Cells</label>
          <button
            onClick={addCellEntry}
            className="flex items-center gap-1 hover:opacity-80"
            style={{
              fontSize: 11,
              color: "var(--fs-accent-hover, #22b981)",
              background: "none",
              border: "none",
              cursor: "pointer",
            }}
          >
            <Plus size={12} /> Add Cell
          </button>
        </div>
        <div className="space-y-1.5">
          {cellEntries.map((entry, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <input
                value={entry.ref}
                onChange={(e) => updateCellEntry(idx, "ref", e.target.value)}
                placeholder="Cell (e.g. A1)"
                style={{ ...inputStyle, width: 100, flexShrink: 0 }}
              />
              <input
                value={entry.value}
                onChange={(e) =>
                  updateCellEntry(idx, "value", e.target.value)
                }
                placeholder="Value"
                style={{ ...inputStyle, flex: 1 }}
              />
              {cellEntries.length > 1 && (
                <button
                  onClick={() => removeCellEntry(idx)}
                  className="p-1 rounded hover:opacity-80"
                  style={{
                    background: "none",
                    border: "none",
                    color: "rgb(239,68,68)",
                    cursor: "pointer",
                    flexShrink: 0,
                  }}
                >
                  <Trash2 size={13} />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {error && (
        <div
          className="text-xs px-2 py-1.5 rounded"
          style={{
            background: "rgba(239,68,68,0.15)",
            color: "#ef4444",
          }}
        >
          {error}
        </div>
      )}

      <div className="flex justify-end gap-2 pt-1">
        <button style={btnSecondary} onClick={onCancel}>
          Cancel
        </button>
        <button style={btnPrimary} onClick={onSubmit}>
          {editId ? "Update" : "Add"} Scenario
        </button>
      </div>
    </div>
  );
}

function SummaryReport({
  scenarios,
  scenarioNames,
  summaryResultRefs,
  setSummaryResultRefs,
  summary,
  error,
  onRun,
  fg,
  border,
  inputBg,
  btnPrimary,
}: {
  scenarios: Scenario[];
  scenarioNames: Record<string, string>;
  summaryResultRefs: string;
  setSummaryResultRefs: (v: string) => void;
  summary: ScenarioSummary | null;
  error: string | null;
  onRun: () => void;
  fg: string;
  border: string;
  inputBg: string;
  btnPrimary: React.CSSProperties;
}) {
  if (scenarios.length === 0) {
    return (
      <div className="text-center py-8" style={{ opacity: 0.5, fontSize: 13 }}>
        Add at least one scenario before running a summary report.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div>
        <label
          className="block mb-1"
          style={{ fontSize: 11, opacity: 0.6 }}
        >
          Result cells (comma-separated, e.g. B5, C10)
        </label>
        <div className="flex gap-2">
          <input
            value={summaryResultRefs}
            onChange={(e) => setSummaryResultRefs(e.target.value)}
            placeholder="B5, C10"
            style={{
              flex: 1,
              height: 30,
              padding: "0 8px",
              borderRadius: 4,
              fontSize: 12,
              border: `1px solid ${border}`,
              background: inputBg,
              color: fg,
              outline: "none",
            }}
          />
          <button style={btnPrimary} onClick={onRun}>
            Run
          </button>
        </div>
      </div>

      {error && (
        <div
          className="text-xs px-2 py-1.5 rounded"
          style={{
            background: "rgba(239,68,68,0.15)",
            color: "#ef4444",
          }}
        >
          {error}
        </div>
      )}

      {summary && (
        <div style={{ overflowX: "auto" }}>
          <table
            style={{
              width: "100%",
              borderCollapse: "collapse",
              fontSize: 12,
            }}
          >
            <thead>
              <tr style={{ borderBottom: `1px solid ${border}` }}>
                <th
                  style={{
                    textAlign: "left",
                    padding: "6px 8px",
                    fontWeight: 600,
                    opacity: 0.7,
                  }}
                >
                  Result Cell
                </th>
                {Object.keys(summary.results).map((sId) => (
                  <th
                    key={sId}
                    style={{
                      textAlign: "right",
                      padding: "6px 8px",
                      fontWeight: 600,
                      opacity: 0.7,
                    }}
                  >
                    {scenarioNames[sId] || sId}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(() => {
                // Collect all result cell keys from the summary
                const scenarioIds = Object.keys(summary.results);
                const allKeys = new Set<string>();
                for (const sId of scenarioIds) {
                  for (const key of Object.keys(summary.results[sId])) {
                    allKeys.add(key);
                  }
                }
                return Array.from(allKeys).map((rKey) => (
                  <tr
                    key={rKey}
                    style={{ borderBottom: `1px solid ${border}` }}
                  >
                    <td
                      style={{
                        padding: "6px 8px",
                        fontWeight: 500,
                        fontFamily: "monospace",
                      }}
                    >
                      {keyToRef(rKey)}
                    </td>
                    {scenarioIds.map((sId) => {
                      const val = summary.results[sId]?.[rKey];
                      return (
                        <td
                          key={sId}
                          style={{
                            padding: "6px 8px",
                            textAlign: "right",
                            fontFamily: "monospace",
                          }}
                        >
                          {val == null ? "--" : String(val)}
                        </td>
                      );
                    })}
                  </tr>
                ));
              })()}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
