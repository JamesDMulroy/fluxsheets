import { useState, useEffect, useRef, useCallback } from "react";
import {
  X, Play, Square, Circle, Trash2, FileText, Code,
  Download, Upload, Pause, Copy, ChevronDown, ChevronRight,
  AlertCircle, Check, Settings,
} from "../lib/icons";
import { useAppStore } from "../store/appStore";
import type { Macro, MacroStep, PlaybackSpeed } from "../lib/macroEngine";
import {
  loadMacros,
  saveMacros,
  createMacro,
  macroToScript,
  scriptToSteps,
  ACTION_LABELS,
  exportMacroJson,
  importMacroJson,
  exportLibraryJson,
  importLibraryJson,
  getPlaybackDelay,
} from "../lib/macroEngine";
import { useSheetStore } from "../store/sheetStore";
import { useConfirm } from "./ConfirmModal";
import { useDialogA11y } from "../hooks/useDialogA11y";

interface Props {
  onClose: () => void;
}

type Tab = "library" | "record" | "script";

const SPEED_OPTIONS: { label: string; value: PlaybackSpeed }[] = [
  { label: "Instant", value: 0 },
  { label: "4x", value: 5 },
  { label: "2x", value: 2 },
  { label: "Normal", value: 1 },
  { label: "0.5x", value: 0.5 },
  { label: "0.25x", value: 0.25 },
];

export default function MacroDialog({ onClose }: Props) {
  const [tab, setTab] = useState<Tab>("library");
  const [macros, setMacros] = useState<Macro[]>([]);
  const [recording, setRecording] = useState(false);
  const [recordedSteps, setRecordedSteps] = useState<MacroStep[]>([]);
  const [macroName, setMacroName] = useState("");
  const [macroDescription, setMacroDescription] = useState("");
  const [scriptText, setScriptText] = useState(
    "# FluxSheets Macro Script\n# Actions: setCellValue, applyStyle, sortColumn, insertRows, deleteRows, etc.\n# Format: action key=value key=value\n\n"
  );
  const { modal: confirmModal, showConfirm } = useConfirm();
  const [running, setRunning] = useState(false);
  const [runLog, setRunLog] = useState<string[]>([]);
  const [speed, setSpeed] = useState<PlaybackSpeed>(1);
  const [expandedMacro, setExpandedMacro] = useState<string | null>(null);
  const [editingName, setEditingName] = useState<string | null>(null);
  const [editNameValue, setEditNameValue] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [showSpeedMenu, setShowSpeedMenu] = useState(false);
  const [currentStepIndex, setCurrentStepIndex] = useState(-1);
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  const abortRef = useRef(false);
  const importInputRef = useRef<HTMLInputElement>(null);

  const macroRecording = useAppStore(s => s.macroRecording);
  const macroSteps = useAppStore(s => s.macroSteps);
  const startRecording = useAppStore(s => s.startMacroRecording);
  const stopRecording = useAppStore(s => s.stopMacroRecording);

  useEffect(() => {
    setMacros(loadMacros());
  }, []);

  useEffect(() => {
    setRecording(macroRecording);
    setRecordedSteps(macroSteps);
  }, [macroRecording, macroSteps]);

  const handleStartRecord = () => {
    startRecording();
    setTab("record");
  };

  const handleStopRecord = () => {
    const steps = stopRecording();
    setRecordedSteps(steps);
    setRecording(false);
  };

  const handleSaveMacro = () => {
    if (!macroName.trim() || recordedSteps.length === 0) return;
    const macro = createMacro(macroName.trim(), recordedSteps, macroDescription.trim());
    const updated = [...macros, macro];
    setMacros(updated);
    saveMacros(updated);
    setRecordedSteps([]);
    setMacroName("");
    setMacroDescription("");
    setTab("library");
  };

  const handleDelete = async (id: string) => {
    if (!(await showConfirm('Permanently delete this macro? This cannot be undone.', { title: 'Delete Macro', confirmLabel: 'Delete' }))) return;
    const updated = macros.filter(m => m.id !== id);
    setMacros(updated);
    saveMacros(updated);
  };

  const handleDuplicate = (macro: Macro) => {
    const copy = createMacro(`${macro.name} (Copy)`, [...macro.steps], macro.description);
    const updated = [...macros, copy];
    setMacros(updated);
    saveMacros(updated);
  };

  const handleRename = (id: string) => {
    if (!editNameValue.trim() || hasMacroNameCollision(macros, id, editNameValue)) return;
    const updated = macros.map(m =>
      m.id === id ? { ...m, name: editNameValue.trim(), updatedAt: Date.now() } : m
    );
    setMacros(updated);
    saveMacros(updated);
    setEditingName(null);
  };

  const handleRun = useCallback(async (macro: Macro) => {
    setRunning(true);
    setPaused(false);
    pausedRef.current = false;
    abortRef.current = false;
    setRunLog([`Running "${macro.name}" (${macro.steps.length} steps)...`]);
    setCurrentStepIndex(0);
    try {
      await executeMacroSteps(
        macro.steps,
        speed,
        (msg) => setRunLog(prev => [...prev, msg]),
        (idx) => setCurrentStepIndex(idx),
        pausedRef,
        abortRef,
      );
      if (abortRef.current) {
        setRunLog(prev => [...prev, "Aborted."]);
      } else {
        setRunLog(prev => [...prev, "Completed successfully."]);
      }
      // Update last run time
      const updated = macros.map(m =>
        m.id === macro.id ? { ...m, updatedAt: Date.now() } : m
      );
      setMacros(updated);
      saveMacros(updated);
    } catch (e) {
      setRunLog(prev => [...prev, `Error: ${e}`]);
    }
    setRunning(false);
    setCurrentStepIndex(-1);
  }, [macros, speed]);

  const handlePauseResume = () => {
    pausedRef.current = !pausedRef.current;
    setPaused(pausedRef.current);
  };

  const handleAbort = () => {
    abortRef.current = true;
    pausedRef.current = false;
    setPaused(false);
  };

  const handleRunScript = async () => {
    const steps = scriptToSteps(scriptText);
    if (steps.length === 0) return;
    setRunning(true);
    abortRef.current = false;
    pausedRef.current = false;
    setRunLog([`Running script (${steps.length} steps)...`]);
    try {
      await executeMacroSteps(
        steps,
        speed,
        (msg) => setRunLog(prev => [...prev, msg]),
        (idx) => setCurrentStepIndex(idx),
        pausedRef,
        abortRef,
      );
      setRunLog(prev => [...prev, "Done."]);
    } catch (e) {
      setRunLog(prev => [...prev, `Error: ${e}`]);
    }
    setRunning(false);
    setCurrentStepIndex(-1);
  };

  const handleExportScript = (macro: Macro) => {
    setScriptText(macroToScript(macro));
    setTab("script");
  };

  const handleExportJson = (macro: Macro) => {
    const json = exportMacroJson(macro);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${macro.name.replace(/[^a-zA-Z0-9_-]/g, "_")}.fxmacro.json`;
    a.click();
    deferObjectUrlRevocation(() => URL.revokeObjectURL(url));
  };

  const handleExportAll = () => {
    const json = exportLibraryJson(macros);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "fluxsheets_macros.json";
    a.click();
    deferObjectUrlRevocation(() => URL.revokeObjectURL(url));
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = reader.result as string;
      // Try single macro first, then library
      const single = importMacroJson(text);
      if (single) {
        const updated = [...macros, single];
        setMacros(updated);
        saveMacros(updated);
        setRunLog(prev => [...prev, `Imported macro: "${single.name}"`]);
        return;
      }
      const lib = importLibraryJson(text);
      if (lib.length > 0 && validateImportedMacros(lib, macros)) {
        const updated = [...macros, ...lib];
        setMacros(updated);
        saveMacros(updated);
        setRunLog(prev => [...prev, `Imported ${lib.length} macros`]);
        return;
      }
      setRunLog(prev => [...prev, "Import failed: Invalid macro file"]);
    };
    reader.readAsText(file);
    // Reset input
    e.target.value = "";
  };

  const handleDeleteStep = (macroId: string, stepIndex: number) => {
    const updated = macros.map(m => {
      if (m.id !== macroId) return m;
      const steps = m.steps.filter((_, i) => i !== stepIndex);
      return { ...m, steps, updatedAt: Date.now() };
    });
    setMacros(updated);
    saveMacros(updated);
  };

  const filteredMacros = searchQuery
    ? macros.filter(m =>
        m.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        m.description.toLowerCase().includes(searchQuery.toLowerCase())
      )
    : macros;

  const tabBtn = (t: Tab, label: string, icon: React.ReactNode) => (
    <button
      onClick={() => setTab(t)}
      style={{
        flex: 1,
        padding: "6px 0",
        border: "none",
        borderBottom: tab === t ? "2px solid var(--fs-accent)" : "2px solid transparent",
        background: "transparent",
        color: tab === t ? "var(--fs-text)" : "var(--fs-text-muted)",
        cursor: "pointer",
        fontSize: 11,
        fontWeight: 600,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 4,
      }}
    >
      {icon} {label}
    </button>
  );

  const actionLabel = (step: MacroStep) => {
    const base = ACTION_LABELS[step.action] ?? step.action;
    const parts: string[] = [base];
    if (step.params.row !== undefined && step.params.col !== undefined) {
      parts.push(`@ ${String.fromCharCode(65 + Number(step.params.col))}${Number(step.params.row) + 1}`);
    }
    if (step.params.value !== undefined) {
      const v = String(step.params.value);
      parts.push(`= ${v.length > 20 ? v.slice(0, 20) + "..." : v}`);
    }
    if (step.params.at !== undefined) {
      parts.push(`at row ${Number(step.params.at) + 1}`);
    }
    if (step.params.count !== undefined) {
      parts.push(`(${step.params.count})`);
    }
    return parts.join(" ");
  };

  const { dialogRef, dialogProps } = useDialogA11y(true);

  return (
    <>
    <div
      className="fixed inset-0 z-50 flex items-center justify-center"
      style={{ background: "rgba(0,0,0,0.5)" }}
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        {...dialogProps}
        aria-label="Macro Manager"
        className="rounded-xl shadow-2xl"
        style={{
          background: "var(--fs-bg-secondary)",
          border: "1px solid var(--fs-border)",
          width: 540,
          maxHeight: "85vh",
          display: "flex",
          flexDirection: "column",
        }}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-4 py-3"
          style={{ borderBottom: "1px solid var(--fs-border)" }}
        >
          <div className="flex items-center gap-2">
            <span style={{ fontSize: 13, fontWeight: 600, color: "var(--fs-text)" }}>
              Macro Manager
            </span>
            {recording && (
              <span style={{
                fontSize: 10,
                fontWeight: 600,
                color: "#ef4444",
                background: "rgba(239,68,68,0.1)",
                padding: "1px 6px",
                borderRadius: 4,
              }}>
                REC
              </span>
            )}
            {running && (
              <span style={{
                fontSize: 10,
                fontWeight: 600,
                color: "#10b981",
                background: "rgba(16,185,129,0.1)",
                padding: "1px 6px",
                borderRadius: 4,
              }}>
                {paused ? "PAUSED" : "RUNNING"}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1">
            {/* Speed selector */}
            <div style={{ position: "relative" }}>
              <button
                onClick={() => setShowSpeedMenu(!showSpeedMenu)}
                style={{
                  background: "none",
                  border: "1px solid var(--fs-border)",
                  borderRadius: 4,
                  color: "var(--fs-text-muted)",
                  cursor: "pointer",
                  padding: "2px 6px",
                  fontSize: 10,
                  display: "flex",
                  alignItems: "center",
                  gap: 2,
                }}
                title="Playback speed"
              >
                <Settings size={10} />
                {SPEED_OPTIONS.find(o => o.value === speed)?.label ?? "Normal"}
                <ChevronDown size={10} />
              </button>
              {showSpeedMenu && (
                <div
                  style={{
                    position: "absolute",
                    top: "100%",
                    right: 0,
                    marginTop: 2,
                    background: "var(--fs-bg-secondary)",
                    border: "1px solid var(--fs-border)",
                    borderRadius: 6,
                    zIndex: 100,
                    overflow: "hidden",
                    minWidth: 100,
                  }}
                >
                  {SPEED_OPTIONS.map(opt => (
                    <button
                      key={opt.value}
                      onClick={() => { setSpeed(opt.value); setShowSpeedMenu(false); }}
                      style={{
                        display: "block",
                        width: "100%",
                        padding: "4px 10px",
                        border: "none",
                        background: speed === opt.value ? "var(--fs-accent)" : "transparent",
                        color: speed === opt.value ? "var(--fs-accent-foreground)" : "var(--fs-text)",
                        cursor: "pointer",
                        fontSize: 11,
                        textAlign: "left",
                      }}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <button
              onClick={onClose}
              aria-label="Close"
              style={{ background: "none", border: "none", color: "var(--fs-text-muted)", cursor: "pointer", padding: 4 }}
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div style={{ display: "flex", borderBottom: "1px solid var(--fs-border)" }}>
          {tabBtn("library", `Library (${macros.length})`, <FileText size={12} />)}
          {tabBtn("record", recording ? "Recording..." : "Record", <Circle size={12} style={recording ? { color: "#ef4444" } : {}} />)}
          {tabBtn("script", "Script", <Code size={12} />)}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4" style={{ maxHeight: 450 }}>

          {/* ===== LIBRARY TAB ===== */}
          {tab === "library" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {/* Toolbar: search + import/export */}
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Search macros..."
                  style={{
                    flex: 1,
                    padding: "5px 8px",
                    borderRadius: 4,
                    border: "1px solid var(--fs-border)",
                    background: "var(--fs-bg)",
                    color: "var(--fs-text)",
                    fontSize: 11,
                    outline: "none",
                  }}
                />
                <input
                  ref={importInputRef}
                  type="file"
                  accept=".json,.fxmacro.json"
                  onChange={handleImportFile}
                  style={{ display: "none" }}
                />
                <button
                  onClick={() => importInputRef.current?.click()}
                  title="Import macro(s)"
                  style={iconBtnStyle}
                >
                  <Upload size={13} />
                </button>
                <button
                  onClick={handleExportAll}
                  title="Export all macros"
                  disabled={macros.length === 0}
                  style={{ ...iconBtnStyle, opacity: macros.length === 0 ? 0.4 : 1 }}
                >
                  <Download size={13} />
                </button>
              </div>

              {filteredMacros.length === 0 ? (
                <div style={{ fontSize: 12, color: "var(--fs-text-muted)", textAlign: "center", padding: 24 }}>
                  {searchQuery
                    ? "No macros match your search."
                    : "No macros yet. Record one or write a script."}
                </div>
              ) : (
                filteredMacros.map(m => {
                  const isExpanded = expandedMacro === m.id;
                  return (
                    <div
                      key={m.id}
                      style={{
                        borderRadius: 6,
                        border: "1px solid var(--fs-border)",
                        background: "var(--fs-bg)",
                        overflow: "hidden",
                      }}
                    >
                      {/* Macro header */}
                      <div
                        style={{
                          padding: "8px 10px",
                          display: "flex",
                          alignItems: "center",
                          gap: 6,
                        }}
                      >
                        <button
                          onClick={() => setExpandedMacro(isExpanded ? null : m.id)}
                          style={{ background: "none", border: "none", color: "var(--fs-text-muted)", cursor: "pointer", padding: 0 }}
                        >
                          {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                        </button>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          {editingName === m.id ? (
                            <div className="flex items-center gap-2">
                              <input
                                value={editNameValue}
                                onChange={e => setEditNameValue(e.target.value)}
                                onKeyDown={e => { if (e.key === "Enter") handleRename(m.id); if (e.key === "Escape") setEditingName(null); }}
                                autoFocus
                                style={{
                                  flex: 1,
                                  padding: "2px 6px",
                                  borderRadius: 3,
                                  border: "1px solid var(--fs-accent)",
                                  background: "var(--fs-bg-secondary)",
                                  color: "var(--fs-text)",
                                  fontSize: 12,
                                  outline: "none",
                                }}
                              />
                              <button
                                onClick={() => handleRename(m.id)}
                                style={{ background: "none", border: "none", color: "#10b981", cursor: "pointer", padding: 2 }}
                              >
                                <Check size={12} />
                              </button>
                            </div>
                          ) : (
                            <>
                              <div
                                style={{ fontSize: 12, fontWeight: 600, color: "var(--fs-text)", cursor: "pointer" }}
                                onDoubleClick={() => { setEditingName(m.id); setEditNameValue(m.name); }}
                                title="Double-click to rename"
                              >
                                {m.name}
                              </div>
                              <div style={{ fontSize: 10, color: "var(--fs-text-muted)" }}>
                                {m.steps.length} steps &middot; {new Date(m.createdAt).toLocaleDateString()}
                                {m.description && ` \u2014 ${m.description.length > 40 ? m.description.slice(0, 40) + "..." : m.description}`}
                              </div>
                            </>
                          )}
                        </div>
                        {/* Action buttons */}
                        <button
                          onClick={() => handleRun(m)}
                          disabled={running}
                          title="Run macro"
                          style={{ ...iconBtnStyle, color: "#10b981", opacity: running ? 0.4 : 1 }}
                        >
                          <Play size={13} />
                        </button>
                        <button
                          onClick={() => handleDuplicate(m)}
                          title="Duplicate"
                          style={iconBtnStyle}
                        >
                          <Copy size={13} />
                        </button>
                        <button
                          onClick={() => handleExportJson(m)}
                          title="Export as JSON"
                          style={iconBtnStyle}
                        >
                          <Download size={13} />
                        </button>
                        <button
                          onClick={() => handleExportScript(m)}
                          title="Edit as script"
                          style={iconBtnStyle}
                        >
                          <Code size={13} />
                        </button>
                        <button
                          onClick={() => handleDelete(m.id)}
                          title="Delete"
                          style={{ ...iconBtnStyle, color: "#ef4444" }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>

                      {/* Expanded: step list */}
                      {isExpanded && (
                        <div
                          style={{
                            borderTop: "1px solid var(--fs-border)",
                            padding: "6px 10px",
                            maxHeight: 200,
                            overflowY: "auto",
                          }}
                        >
                          {m.steps.length === 0 ? (
                            <div style={{ fontSize: 11, color: "var(--fs-text-muted)", fontStyle: "italic" }}>
                              No steps recorded
                            </div>
                          ) : (
                            m.steps.map((step, i) => (
                              <div
                                key={step.id}
                                style={{
                                  fontSize: 11,
                                  color: currentStepIndex === i && running
                                    ? "var(--fs-accent)"
                                    : "var(--fs-text-secondary)",
                                  padding: "2px 4px",
                                  background: i % 2 === 0 ? "var(--fs-bg-secondary)" : "transparent",
                                  borderRadius: 3,
                                  fontFamily: "monospace",
                                  display: "flex",
                                  alignItems: "center",
                                  gap: 4,
                                }}
                              >
                                <span style={{ minWidth: 20, color: "var(--fs-text-muted)", fontSize: 10 }}>
                                  {i + 1}.
                                </span>
                                <span style={{ flex: 1 }}>{actionLabel(step)}</span>
                                <button
                                  onClick={() => handleDeleteStep(m.id, i)}
                                  style={{
                                    background: "none",
                                    border: "none",
                                    color: "var(--fs-text-muted)",
                                    cursor: "pointer",
                                    padding: 1,
                                    opacity: 0.5,
                                  }}
                                  title="Remove step"
                                >
                                  <X size={10} />
                                </button>
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* ===== RECORD TAB ===== */}
          {tab === "record" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {!recording && recordedSteps.length === 0 && (
                <button
                  onClick={handleStartRecord}
                  style={{
                    padding: "10px 16px",
                    borderRadius: 6,
                    border: "none",
                    background: "#ef4444",
                    color: "#fff",
                    cursor: "pointer",
                    fontSize: 12,
                    fontWeight: 600,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 6,
                  }}
                >
                  <Circle size={12} fill="#fff" /> Start Recording
                </button>
              )}

              {recording && (
                <>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <div style={{ width: 8, height: 8, borderRadius: 4, background: "#ef4444", animation: "pulse 1s infinite" }} />
                    <span style={{ fontSize: 12, color: "#ef4444", fontWeight: 600 }}>
                      Recording... ({recordedSteps.length} steps captured)
                    </span>
                  </div>
                  <p style={{ fontSize: 11, color: "var(--fs-text-muted)" }}>
                    Perform actions in the spreadsheet. They will be recorded as macro steps.
                  </p>
                  <button
                    onClick={handleStopRecord}
                    style={{
                      padding: "8px 16px",
                      borderRadius: 6,
                      border: "1px solid var(--fs-border)",
                      background: "transparent",
                      color: "var(--fs-text)",
                      cursor: "pointer",
                      fontSize: 12,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 6,
                    }}
                  >
                    <Square size={12} /> Stop Recording
                  </button>
                </>
              )}

              {/* Live step preview during recording */}
              {recording && recordedSteps.length > 0 && (
                <div style={{ maxHeight: 160, overflowY: "auto", display: "flex", flexDirection: "column", gap: 2 }}>
                  {recordedSteps.map((step, i) => (
                    <div
                      key={step.id}
                      style={{
                        fontSize: 11,
                        color: "var(--fs-text-secondary)",
                        padding: "3px 6px",
                        background: i % 2 === 0 ? "var(--fs-bg)" : "transparent",
                        borderRadius: 3,
                        fontFamily: "monospace",
                      }}
                    >
                      {i + 1}. {actionLabel(step)}
                    </div>
                  ))}
                </div>
              )}

              {/* After recording stopped: save form */}
              {!recording && recordedSteps.length > 0 && (
                <>
                  <div style={{ fontSize: 11, fontWeight: 600, color: "var(--fs-text)" }}>
                    Recorded Steps ({recordedSteps.length})
                  </div>
                  <div style={{ maxHeight: 160, overflowY: "auto", display: "flex", flexDirection: "column", gap: 2 }}>
                    {recordedSteps.map((step, i) => (
                      <div
                        key={step.id}
                        style={{
                          fontSize: 11,
                          color: "var(--fs-text-secondary)",
                          padding: "3px 6px",
                          background: i % 2 === 0 ? "var(--fs-bg)" : "transparent",
                          borderRadius: 3,
                          fontFamily: "monospace",
                        }}
                      >
                        {i + 1}. {actionLabel(step)}
                      </div>
                    ))}
                  </div>

                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    <input
                      type="text"
                      value={macroName}
                      onChange={e => setMacroName(e.target.value)}
                      placeholder="Macro name..."
                      style={inputStyle}
                    />
                    <input
                      type="text"
                      value={macroDescription}
                      onChange={e => setMacroDescription(e.target.value)}
                      placeholder="Description (optional)..."
                      style={inputStyle}
                    />
                    <div className="flex gap-2">
                      <button
                        onClick={() => { setRecordedSteps([]); setMacroName(""); setMacroDescription(""); }}
                        style={{
                          padding: "6px 16px",
                          borderRadius: 4,
                          border: "1px solid var(--fs-border)",
                          background: "transparent",
                          color: "var(--fs-text-secondary)",
                          cursor: "pointer",
                          fontSize: 12,
                        }}
                      >
                        Discard
                      </button>
                      <button
                        onClick={handleSaveMacro}
                        disabled={!macroName.trim()}
                        style={{
                          padding: "6px 16px",
                          borderRadius: 4,
                          border: "none",
                          background: macroName.trim() ? "var(--fs-accent)" : "var(--fs-border)",
                          color: macroName.trim() ? "var(--fs-accent-foreground)" : "var(--fs-text-muted)",
                          cursor: macroName.trim() ? "pointer" : "default",
                          fontSize: 12,
                          fontWeight: 600,
                        }}
                      >
                        Save Macro
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* ===== SCRIPT TAB ===== */}
          {tab === "script" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <textarea
                value={scriptText}
                onChange={e => setScriptText(e.target.value)}
                spellCheck={false}
                style={{
                  width: "100%",
                  height: 220,
                  padding: 8,
                  borderRadius: 6,
                  border: "1px solid var(--fs-border)",
                  background: "var(--fs-bg)",
                  color: "var(--fs-text)",
                  fontSize: 11,
                  fontFamily: "monospace",
                  resize: "vertical",
                  outline: "none",
                  lineHeight: 1.5,
                }}
              />
              <div className="flex items-center gap-2">
                <button
                  onClick={handleRunScript}
                  disabled={running}
                  style={{
                    padding: "8px 16px",
                    borderRadius: 6,
                    border: "none",
                    background: "var(--fs-accent)",
                    color: "var(--fs-accent-foreground)",
                    cursor: running ? "default" : "pointer",
                    fontSize: 12,
                    fontWeight: 600,
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    opacity: running ? 0.6 : 1,
                  }}
                >
                  <Play size={12} /> Run Script
                </button>
                <span style={{ fontSize: 10, color: "var(--fs-text-muted)" }}>
                  Speed: {SPEED_OPTIONS.find(o => o.value === speed)?.label ?? "Normal"}
                </span>
              </div>
            </div>
          )}

          {/* Playback controls (shown when running) */}
          {running && (
            <div
              style={{
                marginTop: 8,
                padding: "6px 10px",
                borderRadius: 6,
                background: "rgba(16,185,129,0.08)",
                border: "1px solid rgba(16,185,129,0.2)",
                display: "flex",
                alignItems: "center",
                gap: 8,
              }}
            >
              <button onClick={handlePauseResume} style={iconBtnStyle} title={paused ? "Resume" : "Pause"}>
                {paused ? <Play size={14} /> : <Pause size={14} />}
              </button>
              <button onClick={handleAbort} style={{ ...iconBtnStyle, color: "#ef4444" }} title="Abort">
                <Square size={14} />
              </button>
              <span style={{ fontSize: 11, color: "var(--fs-text)", flex: 1 }}>
                Step {currentStepIndex + 1}{paused ? " (paused)" : ""}
              </span>
            </div>
          )}

          {/* Run log */}
          {runLog.length > 0 && (
            <div style={{
              marginTop: 8,
              padding: 8,
              borderRadius: 6,
              background: "var(--fs-bg)",
              maxHeight: 120,
              overflowY: "auto",
              border: "1px solid var(--fs-border)",
            }}>
              <div className="flex items-center justify-between" style={{ marginBottom: 4 }}>
                <span style={{ fontSize: 10, fontWeight: 600, color: "var(--fs-text-muted)" }}>Execution Log</span>
                <button
                  onClick={() => setRunLog([])}
                  style={{ background: "none", border: "none", color: "var(--fs-text-muted)", cursor: "pointer", fontSize: 10 }}
                >
                  Clear
                </button>
              </div>
              {runLog.map((msg, i) => (
                <div
                  key={i}
                  style={{
                    fontSize: 10,
                    color: msg.startsWith("Error") || msg.startsWith("Aborted")
                      ? "#ef4444"
                      : msg.startsWith("Completed") || msg.startsWith("Done")
                      ? "#10b981"
                      : "var(--fs-text-muted)",
                    fontFamily: "monospace",
                    lineHeight: 1.4,
                  }}
                >
                  {msg.startsWith("Error") && <AlertCircle size={10} style={{ display: "inline", marginRight: 3 }} />}
                  {msg.startsWith("Completed") && <Check size={10} style={{ display: "inline", marginRight: 3 }} />}
                  {msg}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          className="flex justify-between items-center px-4 py-3"
          style={{ borderTop: "1px solid var(--fs-border)" }}
        >
          <span style={{ fontSize: 10, color: "var(--fs-text-muted)" }}>
            {macros.length} macro{macros.length !== 1 ? "s" : ""} in library
          </span>
          <button
            onClick={onClose}
            style={{
              padding: "6px 16px",
              borderRadius: 4,
              border: "1px solid var(--fs-border)",
              background: "transparent",
              color: "var(--fs-text-secondary)",
              cursor: "pointer",
              fontSize: 12,
            }}
          >
            Close
          </button>
        </div>
      </div>
    </div>
    {confirmModal}
    </>
  );
}


export function hasMacroNameCollision(macros: Array<{ id: string; name: string }>, id: string, name: string): boolean {
  const normalized = name.trim().toLocaleLowerCase();
  return macros.some(macro => macro.id !== id && macro.name.trim().toLocaleLowerCase() === normalized);
}

export function validateMacroStepParams(step: { action: string; params: Record<string, unknown> }): boolean {
  const numberKeys: Record<string, string[]> = {
    setCellValue: ["row", "col"], setCellFormula: ["row", "col"], insertRows: ["at", "count"],
    deleteRows: ["from", "count"], insertCols: ["at", "count"], deleteCols: ["from", "count"],
    sortColumn: ["col"], setFrozenRows: ["count"], setFrozenCols: ["count"], setActive: ["row", "col"],
    resizeCol: ["col", "width"], resizeRow: ["row", "height"], setCellComment: ["row", "col"],
    removeCellComment: ["row", "col"], setCellHyperlink: ["row", "col"], removeCellHyperlink: ["row", "col"],
    setCellImage: ["row", "col"], removeCellImage: ["row", "col"],
  };
  const keys = numberKeys[step.action];
  if (!keys) return true;
  return !!step.params && keys.every(key => typeof step.params[key] === "number" && Number.isFinite(step.params[key] as number));
}

export function validateImportedMacros(imported: Array<{ id: string; name: string; steps?: unknown }>, existing: Array<{ id: string; name: string }>): boolean {
  if (!Array.isArray(imported) || imported.some(m => !m || typeof m.id !== "string" || !m.id || typeof m.name !== "string" || !m.name.trim() || !Array.isArray(m.steps))) return false;
  const names = new Set(existing.map(m => m.name.trim().toLocaleLowerCase()));
  const ids = new Set(existing.map(m => m.id));
  for (const macro of imported) {
    const name = macro.name.trim().toLocaleLowerCase();
    if (names.has(name) || ids.has(macro.id)) return false;
    names.add(name); ids.add(macro.id);
  }
  return true;
}

export function deferObjectUrlRevocation(revoke: () => void, schedule: (callback: () => void) => unknown = callback => setTimeout(callback, 0)): void {
  schedule(revoke);
}

export async function runMacroSteps<T>(steps: T[], execute: (step: T) => void | Promise<void>, log: (message: string) => void): Promise<"completed" | "failed"> {
  for (let i = 0; i < steps.length; i++) {
    try { await execute(steps[i]); }
    catch (error) { log(`Step ${i + 1} failed: ${error instanceof Error ? error.message : String(error)}`); return "failed"; }
  }
  return "completed";
}
// ── Shared styles ──

const iconBtnStyle: React.CSSProperties = {
  background: "none",
  border: "none",
  color: "var(--fs-text-muted)",
  cursor: "pointer",
  padding: 4,
  borderRadius: 4,
  display: "flex",
  alignItems: "center",
};

const inputStyle: React.CSSProperties = {
  padding: "6px 8px",
  borderRadius: 4,
  border: "1px solid var(--fs-border)",
  background: "var(--fs-bg)",
  color: "var(--fs-text)",
  fontSize: 12,
  outline: "none",
  width: "100%",
};

// ── Execution engine ──

async function executeMacroSteps(
  steps: MacroStep[],
  speed: PlaybackSpeed,
  log: (msg: string) => void,
  onStep: (index: number) => void,
  pausedRef: React.MutableRefObject<boolean>,
  abortRef: React.MutableRefObject<boolean>,
): Promise<void> {
  const ss = useSheetStore.getState;
  const app = useAppStore.getState;
  const delay = getPlaybackDelay(speed);

  for (let i = 0; i < steps.length; i++) {
    // Check abort
    if (abortRef.current) return;

    // Check pause
    while (pausedRef.current && !abortRef.current) {
      await new Promise(r => setTimeout(r, 100));
    }
    if (abortRef.current) return;

    const step = steps[i];
    const label = ACTION_LABELS[step.action] ?? step.action;
    log(`Step ${i + 1}/${steps.length}: ${label}`);
    onStep(i);

    const s = ss();
    if (!validateMacroStepParams(step as { action: string; params: Record<string, unknown> })) {
      log(`  Step ${i + 1} has invalid parameters. Playback stopped.`);
      return;
    }
    try {
      const problem = executeStep(s, step);
      if (problem) {
        log(`  ${problem}. Playback stopped.`);
        return;
      }
    } catch (e) {
      log(`  Error in step ${i + 1}: ${e}. Playback stopped.`);
      return;
    }

    app().setDirty(true);

    if (delay > 0) {
      await new Promise(r => setTimeout(r, delay));
    }
  }
}

/** Execute a single macro step against the sheet store. Returns an error message when the step cannot be replayed, else null. */
export function executeStep(
  s: ReturnType<typeof useSheetStore.getState>,
  step: MacroStep,
): string | null {
  switch (step.action) {
    case "setCellValue":
      s.setCellValue(
        step.params.row as number,
        step.params.col as number,
        step.params.value as string,
      );
      break;
    case "setCellFormula":
      s.setCellFormula(
        step.params.row as number,
        step.params.col as number,
        step.params.formula as string,
      );
      break;
    case "applyStyle":
      s.applyStyle(step.params.style as Record<string, unknown>);
      break;
    case "insertRows":
      s.insertRows(step.params.at as number, step.params.count as number);
      break;
    case "deleteRows":
      s.deleteRows(step.params.from as number, step.params.count as number);
      break;
    case "insertCols":
      s.insertCols(step.params.at as number, step.params.count as number);
      break;
    case "deleteCols":
      s.deleteCols(step.params.from as number, step.params.count as number);
      break;
    case "sortColumn":
      s.sortColumn(step.params.col as number, step.params.ascending as boolean);
      break;
    case "clearFormat":
      s.clearFormat();
      break;
    case "setFrozenRows":
      s.setFrozenRows(step.params.count as number);
      break;
    case "setFrozenCols":
      s.setFrozenCols(step.params.count as number);
      break;
    case "deleteCells":
      s.deleteCells();
      break;
    case "setActive":
      s.setActive(step.params.row as number, step.params.col as number);
      break;
    case "resizeCol":
      s.resizeCol(step.params.col as number, step.params.width as number);
      break;
    case "resizeRow":
      s.resizeRow(step.params.row as number, step.params.height as number);
      break;
    case "addSheet":
      s.addSheet();
      break;
    case "deleteSheet":
      s.deleteSheet(step.params.id as string);
      break;
    case "renameSheet":
      s.renameSheet(step.params.id as string, step.params.name as string);
      break;
    case "mergeCells":
      s.mergeCells();
      break;
    case "unmergeCells":
      s.unmergeCells();
      break;
    case "setCellComment":
      s.setCellComment(step.params.row as number, step.params.col as number, step.params.comment as string);
      break;
    case "removeCellComment":
      s.removeCellComment(step.params.row as number, step.params.col as number);
      break;
    case "setCellHyperlink":
      s.setCellHyperlink(step.params.row as number, step.params.col as number, step.params.url as string);
      break;
    case "removeCellHyperlink":
      s.removeCellHyperlink(step.params.row as number, step.params.col as number);
      break;
    case "setCellImage":
      s.setCellImage(step.params.row as number, step.params.col as number, step.params.imageUrl as string);
      break;
    case "removeCellImage":
      s.removeCellImage(step.params.row as number, step.params.col as number);
      break;
    case "setSheetTabColor":
      s.setSheetTabColor(step.params.id as string, step.params.color as string | undefined);
      break;
    case "defineNamedRange":
      s.defineNamedRange(
        step.params.name as string,
        step.params.range as import("../types").Selection,
        step.params.sheetId as string | undefined,
        step.params.comment as string | undefined,
        step.params.formula as string | undefined,
      );
      break;
    case "removeNamedRange":
      s.removeNamedRange(step.params.name as string);
      break;
    case "copy":
      s.copy();
      break;
    case "cut":
      s.cut();
      break;
    case "paste":
      s.paste();
      break;
    case "pasteValuesOnly":
      s.pasteValuesOnly();
      break;
    case "pasteFormatOnly":
      s.pasteFormatOnly();
      break;
    case "pasteTransposed":
      s.pasteTransposed();
      break;
    case "textToColumns":
      s.textToColumns(step.params.delimiter as string);
      break;
    case "multiSort":
      s.multiSort(step.params.levels as { col: number; ascending: boolean }[]);
      break;
    case "applyOutsideBorders":
      s.applyOutsideBorders(step.params.border as import("../types").BorderStyle);
      break;
    case "updateNamedRange":
      s.updateNamedRange(
        step.params.name as string,
        step.params.range as import("../types").Selection,
        step.params.comment as string | undefined,
        step.params.formula as string | undefined,
      );
      break;
    default:
      return `This macro contains a step FluxSheets cannot replay: ${step.action}`;
  }
  return null;
}



