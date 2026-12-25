import { useState, useMemo, useCallback, useRef } from "react";
import { useSheetStore } from "../store/sheetStore";
import { isValidName, a1ToSelection, selectionToA1 } from "../lib/namedRanges";
import { isValidLambdaFormula } from "../types";
import type { Selection } from "../types";
import { useConfirm } from "./ConfirmModal";
import { useDialogA11y } from "../hooks/useDialogA11y";

export function NamedRangesDialog({ onClose }: { onClose: () => void }) {
  const defineNamedRange = useSheetStore(s => s.defineNamedRange);
  const updateNamedRange = useSheetStore(s => s.updateNamedRange);
  const removeNamedRange = useSheetStore(s => s.removeNamedRange);
  const selection = useSheetStore(s => s.selection);
  const { modal: confirmModal, showConfirm } = useConfirm();
  const { dialogRef, dialogProps } = useDialogA11y(true);

  // Named-range actions replace `sheets`, so subscribing to it refreshes the list. (A selector that
  // builds a new array on every call would re-render forever under zustand 5.)
  const sheets = useSheetStore(s => s.sheets);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const allRanges = useMemo(() => useSheetStore.getState().getAllNamedRanges(), [sheets]);

  const [mode, setMode] = useState<"list" | "add" | "edit">("list");
  const [entryType, setEntryType] = useState<"range" | "function">("range");
  const [editingName, setEditingName] = useState("");
  const [newName, setNewName] = useState("");
  const [newRange, setNewRange] = useState(() => {
    const sel = selection.ranges[0];
    if (!sel) return "";
    return selectionToA1(sel);
  });
  const [newFormula, setNewFormula] = useState("");
  const [newComment, setNewComment] = useState("");
  const [error, setError] = useState("");
  const [searchFilter, setSearchFilter] = useState("");

  const nameInputRef = useRef<HTMLInputElement | null>(null);

  const filteredRanges = useMemo(() => {
    if (!searchFilter) return allRanges;
    const lower = searchFilter.toLowerCase();
    return allRanges.filter(
      nr =>
        nr.name.toLowerCase().includes(lower) ||
        selectionToA1(nr.range).toLowerCase().includes(lower) ||
        nr.sheetName.toLowerCase().includes(lower) ||
        (nr.formula ?? "").toLowerCase().includes(lower) ||
        (nr.comment ?? "").toLowerCase().includes(lower)
    );
  }, [allRanges, searchFilter]);

  const resetForm = useCallback(() => {
    setNewName("");
    setNewRange("");
    setNewFormula("");
    setNewComment("");
    setError("");
    setEditingName("");
    setEntryType("range");
    setMode("list");
  }, []);

  function handleAdd() {
    setError("");
    const name = newName.trim();
    if (!name) { setError("Name is required"); return; }
    if (!isValidName(name)) { setError("Invalid name (letters, digits, underscore; cannot be a cell reference or reserved word)"); return; }
    const parsedRange = a1ToSelection(newRange.trim() || "A1");
    if (!parsedRange) { setError("Invalid range (e.g. A1:B10)"); return; }
    if (entryType === "function" && !isValidLambdaFormula(newFormula)) {
      setError('Function formula must be a top-level LAMBDA(...).');
      return;
    }
    if (entryType === "range" && !newRange.trim()) {
      setError("Range is required");
      return;
    }

    // Check if name already exists
    const existing = allRanges.find(nr => nr.name.toUpperCase() === name.toUpperCase());
    if (existing) { setError(`Name "${name}" already exists`); return; }

    defineNamedRange(name, parsedRange, undefined, newComment.trim() || undefined, entryType === "function" ? newFormula.trim() : undefined);
    resetForm();
  }

  function handleEdit() {
    setError("");
    const parsedRange = a1ToSelection(newRange.trim() || "A1");
    if (!parsedRange) { setError("Invalid range (e.g. A1:B10)"); return; }
    if (entryType === "function" && !isValidLambdaFormula(newFormula)) {
      setError('Function formula must be a top-level LAMBDA(...).');
      return;
    }
    if (entryType === "range" && !newRange.trim()) {
      setError("Range is required");
      return;
    }
    updateNamedRange(editingName, parsedRange, newComment.trim() || undefined, entryType === "function" ? newFormula.trim() : undefined);
    resetForm();
  }

  function startEdit(nr: { name: string; range: Selection; comment?: string; formula?: string }) {
    setMode("edit");
    setEditingName(nr.name);
    setNewName(nr.name);
    setNewRange(selectionToA1(nr.range));
    setNewFormula(nr.formula ?? "");
    setNewComment(nr.comment ?? "");
    setEntryType(nr.formula ? "function" : "range");
    setError("");
  }

  async function handleDelete(name: string) {
    if (!(await showConfirm(`Permanently delete named range "${name}"? This cannot be undone.`, { title: 'Delete Named Range', confirmLabel: 'Delete' }))) return;
    removeNamedRange(name);
    if (editingName === name) resetForm();
  }

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 90,
        background: "rgba(0,0,0,0.4)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        ref={dialogRef}
        {...dialogProps}
        aria-label="Named Ranges"
        style={{
          width: 580,
          maxHeight: "80vh",
          background: "var(--fs-bg-secondary)",
          border: "1px solid var(--fs-border)",
          borderRadius: 8,
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
        }}
      >
        {/* Header */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "12px 16px",
            borderBottom: "1px solid var(--fs-border)",
          }}
        >
          <span style={{ fontSize: 14, fontWeight: 600, color: "var(--fs-text)" }}>
            Named Ranges
          </span>
          <button
            onClick={onClose}
            style={{
              border: "none",
              background: "none",
              color: "var(--fs-text-muted)",
              cursor: "pointer",
              fontSize: 16,
              lineHeight: 1,
            }}
          >
            x
          </button>
        </div>

        {/* Search + New button row */}
        <div style={{ display: "flex", gap: 8, padding: "8px 16px", borderBottom: "1px solid var(--fs-border)", alignItems: "center" }}>
          <input
            value={searchFilter}
            onChange={e => setSearchFilter(e.target.value)}
            placeholder="Search named ranges..."
            style={{
              flex: 1,
              padding: "4px 8px",
              border: "1px solid var(--fs-border)",
              borderRadius: 4,
              background: "var(--fs-bg)",
              color: "var(--fs-text)",
              fontSize: 12,
              boxSizing: "border-box",
            }}
          />
          <button
            onClick={() => { setMode("add"); setNewName(""); setNewRange(""); setNewFormula(""); setNewComment(""); setError(""); setEntryType("range"); }}
            style={{
              padding: "5px 14px",
              border: "none",
              borderRadius: 4,
              background: "var(--fs-accent)",
              color: "var(--fs-accent-foreground)",
              cursor: "pointer",
              fontSize: 12,
              fontWeight: 600,
              whiteSpace: "nowrap",
            }}
          >
            + New
          </button>
        </div>

        {/* Add/Edit form */}
        {(mode === "add" || mode === "edit") && (
          <div style={{ padding: "12px 16px", borderBottom: "1px solid var(--fs-border)" }}>
            <div style={{ fontSize: 12, fontWeight: 600, color: "var(--fs-text)", marginBottom: 8 }}>
              {mode === "edit" ? `Edit: ${editingName}` : "New Named Range"}
            </div>
            <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
              {(["range", "function"] as const).map((type) => (
                <button
                  key={type}
                  onClick={() => setEntryType(type)}
                  style={{
                    padding: "4px 10px",
                    borderRadius: 999,
                    border: "1px solid var(--fs-border)",
                    background: entryType === type ? "var(--fs-accent)" : "transparent",
                    color: entryType === type ? "var(--fs-accent-foreground)" : "var(--fs-text-muted)",
                    cursor: "pointer",
                    fontSize: 11,
                    fontWeight: 600,
                  }}
                >
                  {type === "range" ? "Range" : "Function"}
                </button>
              ))}
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap" }}>
              <div style={{ flex: "1 1 120px", minWidth: 100 }}>
                <label style={{ fontSize: 11, color: "var(--fs-text-muted)", display: "block", marginBottom: 4 }}>
                  Name
                </label>
                <input
                  ref={nameInputRef}
                  value={newName}
                  onChange={e => setNewName(e.target.value)}
                  placeholder="e.g. Sales"
                  disabled={mode === "edit"}
                  style={{
                    width: "100%",
                    padding: "4px 8px",
                    border: "1px solid var(--fs-border)",
                    borderRadius: 4,
                    background: mode === "edit" ? "var(--fs-bg-secondary)" : "var(--fs-bg)",
                    color: "var(--fs-text)",
                    fontSize: 12,
                    boxSizing: "border-box",
                    opacity: mode === "edit" ? 0.6 : 1,
                  }}
                />
              </div>
              {entryType === "range" ? (
                <div style={{ flex: "1 1 120px", minWidth: 100 }}>
                  <label style={{ fontSize: 11, color: "var(--fs-text-muted)", display: "block", marginBottom: 4 }}>
                    Range
                  </label>
                  <input
                    value={newRange}
                    onChange={e => setNewRange(e.target.value)}
                    placeholder="e.g. A1:D10"
                    style={{
                      width: "100%",
                      padding: "4px 8px",
                      border: "1px solid var(--fs-border)",
                      borderRadius: 4,
                      background: "var(--fs-bg)",
                      color: "var(--fs-text)",
                      fontSize: 12,
                      boxSizing: "border-box",
                    }}
                  />
                </div>
              ) : (
                <div style={{ flex: "2 1 220px", minWidth: 180 }}>
                  <label style={{ fontSize: 11, color: "var(--fs-text-muted)", display: "block", marginBottom: 4 }}>
                    Formula
                  </label>
                  <input
                    value={newFormula}
                    onChange={e => setNewFormula(e.target.value)}
                    placeholder="=LAMBDA(x, x*2)"
                    style={{
                      width: "100%",
                      padding: "4px 8px",
                      border: "1px solid var(--fs-border)",
                      borderRadius: 4,
                      background: "var(--fs-bg)",
                      color: "var(--fs-text)",
                      fontSize: 12,
                      fontFamily: "monospace",
                      boxSizing: "border-box",
                    }}
                  />
                </div>
              )}
              <div style={{ flex: "2 1 180px", minWidth: 140 }}>
                <label style={{ fontSize: 11, color: "var(--fs-text-muted)", display: "block", marginBottom: 4 }}>
                  Comment
                </label>
                <input
                  value={newComment}
                  onChange={e => setNewComment(e.target.value)}
                  placeholder="Optional description"
                  style={{
                    width: "100%",
                    padding: "4px 8px",
                    border: "1px solid var(--fs-border)",
                    borderRadius: 4,
                    background: "var(--fs-bg)",
                    color: "var(--fs-text)",
                    fontSize: 12,
                    boxSizing: "border-box",
                  }}
                />
              </div>
            </div>
            <div style={{ display: "flex", gap: 8, marginTop: 8, alignItems: "center" }}>
              {error && (
                <div style={{ fontSize: 11, color: "#ef4444", flex: 1 }}>{error}</div>
              )}
              <div style={{ flex: 1 }} />
              <button
                onClick={resetForm}
                style={{
                  padding: "5px 12px",
                  border: "1px solid var(--fs-border)",
                  borderRadius: 4,
                  background: "transparent",
                  color: "var(--fs-text-muted)",
                  cursor: "pointer",
                  fontSize: 12,
                }}
              >
                Cancel
              </button>
              <button
                onClick={mode === "edit" ? handleEdit : handleAdd}
                style={{
                  padding: "5px 14px",
                  border: "none",
                  borderRadius: 4,
                  background: "var(--fs-accent)",
                  color: "var(--fs-accent-foreground)",
                  cursor: "pointer",
                  fontSize: 12,
                  fontWeight: 600,
                }}
              >
                {mode === "edit" ? "Save" : "Add"}
              </button>
            </div>
          </div>
        )}

        {/* Table */}
        <div style={{ flex: 1, overflow: "auto" }}>
          {filteredRanges.length === 0 ? (
            <div style={{ fontSize: 12, color: "var(--fs-text-muted)", padding: "24px 0", textAlign: "center" }}>
              {allRanges.length === 0 ? "No named ranges defined" : "No matches"}
            </div>
          ) : (
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
              <thead>
                <tr style={{ borderBottom: "1px solid var(--fs-border)", background: "var(--fs-bg)" }}>
                  <th style={thStyle}>Name</th>
                  <th style={thStyle}>Type</th>
                  <th style={thStyle}>Definition</th>
                  <th style={thStyle}>Sheet</th>
                  <th style={thStyle}>Comment</th>
                  <th style={{ ...thStyle, width: 80, textAlign: "center" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredRanges.map(nr => (
                  <tr key={nr.name} style={{ borderBottom: "1px solid var(--fs-border)" }}>
                    <td style={tdStyle}>
                      <span style={{ fontWeight: 500, color: "var(--fs-text)" }}>{nr.name}</span>
                    </td>
                    <td style={tdStyle}>
                      <span style={{ color: "var(--fs-text-muted)" }}>{nr.formula ? "Function" : "Range"}</span>
                    </td>
                    <td style={tdStyle}>
                      <span style={{ color: "var(--fs-text-muted)", fontFamily: "monospace" }}>
                        {nr.formula ? nr.formula : selectionToA1(nr.range)}
                      </span>
                    </td>
                    <td style={tdStyle}>
                      <span style={{ color: "var(--fs-text-muted)" }}>{nr.sheetName}</span>
                    </td>
                    <td style={{ ...tdStyle, maxWidth: 140, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      <span style={{ color: "var(--fs-text-muted)" }}>{nr.comment ?? ""}</span>
                    </td>
                    <td style={{ ...tdStyle, textAlign: "center" }}>
                      <button
                        onClick={() => startEdit(nr)}
                        style={actionBtnStyle}
                        title="Edit"
                      >
                        Edit
                      </button>
                      <button
                        onClick={() => handleDelete(nr.name)}
                        style={{ ...actionBtnStyle, color: "#ef4444" }}
                        title="Delete"
                      >
                        Del
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
      {confirmModal}
    </div>
  );
}

// ── Inline styles ──

const thStyle: React.CSSProperties = {
  padding: "6px 10px",
  textAlign: "left",
  fontSize: 11,
  fontWeight: 600,
  color: "var(--fs-text-muted)",
  whiteSpace: "nowrap",
};

const tdStyle: React.CSSProperties = {
  padding: "6px 10px",
  color: "var(--fs-text)",
  whiteSpace: "nowrap",
};

const actionBtnStyle: React.CSSProperties = {
  border: "none",
  background: "none",
  color: "var(--fs-text-muted)",
  cursor: "pointer",
  fontSize: 11,
  fontWeight: 500,
  padding: "2px 6px",
};
