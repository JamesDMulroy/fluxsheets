import { useState, useCallback, useEffect } from "react";
import { X, History, Save, RotateCcw, Trash2, Tag } from "../lib/icons";
import { useSheetStore } from "../store/sheetStore";
import { useAppStore } from "../store/appStore";
import { saveToJson, loadFromJson } from "../lib/fileTypes";
import { getWorkbookToken, snapshotRestoreTrust } from "../lib/externalContentTrust";
import { useDialogA11y } from "../hooks/useDialogA11y";

export interface VersionSnapshot {
  id: string;
  name: string;
  timestamp: number;
  data: string; // JSON serialized workbook
  cellCount: number;
  sheetCount: number;
  /**
   * Which workbook this snapshot was captured in (lib/externalContentTrust.ts).
   * Snapshots are persisted in localStorage and outlive both the workbook and
   * the session, so this is what lets a restore tell "the workbook still open"
   * from "a workbook from an earlier session" before deciding whether the
   * current external-content trust may be kept.
   *
   * OPAQUE — compare it only via `snapshotRestoreTrust`, never order or parse
   * it. Optional: snapshots written before this field existed have no stamp and
   * deliberately fail closed.
   */
  workbookToken?: string;
  /**
   * LEGACY, read-only. The first version of this stamp was a module-local
   * integer that restarted at 0 in every app process, so snapshot `1` from an
   * old session compared equal to the first workbook of the session running now
   * and could inherit its trust. Declared here only so snapshots already sitting
   * in localStorage still parse; `snapshotRestoreTrust` is never handed this
   * value, and it rejects non-string stamps anyway, so every such snapshot
   * re-arms the gate on restore.
   */
  workbookEpoch?: number;
}

const STORAGE_KEY = "fluxsheets-version-history";

export function parseVersionSnapshots(raw: string | null): VersionSnapshot[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is VersionSnapshot =>
      item !== null && typeof item === "object" &&
      typeof item.id === "string" && typeof item.name === "string" &&
      typeof item.timestamp === "number" && Number.isFinite(item.timestamp) &&
      typeof item.data === "string" && typeof item.cellCount === "number" &&
      Number.isFinite(item.cellCount) && typeof item.sheetCount === "number" &&
      Number.isFinite(item.sheetCount) &&
      (item.workbookToken === undefined || typeof item.workbookToken === "string") &&
      (item.workbookEpoch === undefined || typeof item.workbookEpoch === "number")
    );
  } catch {
    return [];
  }
}

export function restoreErrorMessage(error: unknown): string {
  return `Failed to restore version: ${error instanceof Error ? error.message : String(error)}`;
}

function loadSnapshots(): VersionSnapshot[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return parseVersionSnapshots(raw);
  } catch {
    return [];
  }
}

function saveSnapshots(snapshots: VersionSnapshot[]): void {
  // Keep max 50 snapshots to prevent storage issues
  const trimmed = snapshots.slice(-50);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // If quota exceeded, keep only last 20
    localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed.slice(-20)));
  }
}

export function VersionHistoryDialog({ onClose }: { onClose: () => void }) {
  const theme = useAppStore(s => s.settings.theme);
  const dark = theme === "dark";
  const sheets = useSheetStore(s => s.sheets);
  const styles = useSheetStore(s => s.styles);
  const activeSheetId = useSheetStore(s => s.activeSheetId);
  const pivotConfigs = useSheetStore(s => s.pivotConfigs);
  const slicers = useSheetStore(s => s.slicers);
  const scenarios = useSheetStore(s => s.scenarios);
  const loadSheets = useSheetStore(s => s.loadSheets);

  const [snapshots, setSnapshots] = useState<VersionSnapshot[]>([]);
  const [snapshotName, setSnapshotName] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [confirmRestore, setConfirmRestore] = useState<string | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const { dialogRef, dialogProps } = useDialogA11y(true);

  useEffect(() => {
    setSnapshots(loadSnapshots());
  }, []);

  const handleSave = useCallback(() => {
    const json = saveToJson(
      sheets,
      styles,
      sheets.findIndex(s => s.id === activeSheetId),
      pivotConfigs,
      slicers,
      scenarios,
    );
    let totalCells = 0;
    for (const s of sheets) totalCells += s.cells.size;

    const snap: VersionSnapshot = {
      id: `ver-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name: snapshotName.trim() || `Version ${new Date().toLocaleString()}`,
      timestamp: Date.now(),
      data: json,
      cellCount: totalCells,
      sheetCount: sheets.length,
      workbookToken: getWorkbookToken(),
    };

    const updated = [...snapshots, snap];
    setSnapshots(updated);
    saveSnapshots(updated);
    setSnapshotName("");
  }, [sheets, styles, activeSheetId, pivotConfigs, slicers, scenarios, snapshots, snapshotName]);

  const handleRestore = useCallback((id: string) => {
    const snap = snapshots.find(s => s.id === id);
    if (!snap) return;

    try {
      const {
        sheets: restoredSheets,
        styles: restoredStyles,
        activeSheetIndex,
        pivotConfigs: restoredPivots,
        slicers: restoredSlicers,
        scenarios: restoredScenarios,
      } = loadFromJson(snap.data);
      if (restoredSheets.length > 0) {
        // Keep the user's external-content decision ONLY when this snapshot
        // provably came from the workbook that is still open AND that workbook
        // is trusted right now. Everything else — a snapshot from an earlier
        // session, from a different file, or one carrying no stamp / the legacy
        // numeric epoch — re-arms the gate, because a restore re-loads content
        // that can carry externally supplied formulas. See snapshotRestoreTrust().
        const trust = snapshotRestoreTrust(snap.workbookToken);
        loadSheets(restoredSheets, restoredStyles, activeSheetIndex, restoredPivots ?? [], restoredSlicers, restoredScenarios, { trust });
      }
      setConfirmRestore(null);
      setRestoreError(null);
    } catch (e) {
      console.error("Failed to restore version:", e);
      setRestoreError(restoreErrorMessage(e));
    }
  }, [snapshots, loadSheets]);

  const handleDelete = useCallback((id: string) => {
    const updated = snapshots.filter(s => s.id !== id);
    setSnapshots(updated);
    saveSnapshots(updated);
    if (selectedId === id) setSelectedId(null);
  }, [snapshots, selectedId]);

  const bg = dark ? "bg-gray-800" : "bg-white";
  const text = dark ? "text-gray-100" : "text-gray-900";
  const border = dark ? "border-gray-600" : "border-gray-300";
  const inputBg = dark ? "bg-gray-700 text-gray-100" : "bg-white text-gray-900";
  const hoverBg = dark ? "hover:bg-gray-700" : "hover:bg-gray-100";
  const selectedBg = dark ? "bg-gray-700" : "bg-[var(--fs-accent-glow)]/20";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
      <div ref={dialogRef} {...dialogProps} aria-labelledby="version-history-title" className={`${bg} ${text} rounded-lg shadow-xl w-[500px] max-h-[80vh] flex flex-col`}>
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-600">
          <div className="flex items-center gap-2">
            <History size={18} className="text-[var(--fs-accent)]" />
            <h2 id="version-history-title" className="font-semibold">Version History</h2>
          </div>
          <button onClick={onClose} aria-label="Close" className="p-1 hover:bg-gray-600 rounded"><X size={16} /></button>
        </div>

        <div className="p-4 space-y-4 overflow-y-auto flex-1">
          {restoreError && <div role="alert" className="text-sm text-red-600">{restoreError}</div>}
          {/* Save new snapshot */}
          <div className="flex gap-2">
            <input
              value={snapshotName}
              onChange={e => setSnapshotName(e.target.value)}
              placeholder="Version name (optional)"
              className={`flex-1 px-3 py-2 border ${border} rounded ${inputBg} text-sm`}
              onKeyDown={e => e.key === "Enter" && handleSave()}
            />
            <button
              onClick={handleSave}
              className="flex items-center gap-1 px-3 py-2 bg-[var(--fs-accent)] text-[var(--fs-accent-foreground)] rounded text-sm hover:bg-[var(--fs-accent-hover)]"
            >
              <Save size={14} />
              Save
            </button>
          </div>

          {/* Snapshot list */}
          {snapshots.length === 0 ? (
            <div className="text-center text-gray-400 py-8 text-sm">
              No saved versions yet. Save a snapshot to create a restore point.
            </div>
          ) : (
            <div className="space-y-1">
              {[...snapshots].reverse().map(snap => (
                <div
                  key={snap.id}
                  onClick={() => setSelectedId(snap.id === selectedId ? null : snap.id)}
                  className={`p-3 rounded cursor-pointer border ${border} ${snap.id === selectedId ? selectedBg : ""} ${hoverBg}`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Tag size={14} className="text-gray-400" />
                      <span className="font-medium text-sm">{snap.name}</span>
                    </div>
                    <span className="text-xs text-gray-400">
                      {new Date(snap.timestamp).toLocaleString()}
                    </span>
                  </div>
                  <div className="text-xs text-gray-400 mt-1">
                    {snap.sheetCount} sheet{snap.sheetCount !== 1 ? "s" : ""}, {snap.cellCount} cell{snap.cellCount !== 1 ? "s" : ""}
                  </div>

                  {snap.id === selectedId && (
                    <div className="flex gap-2 mt-2 pt-2 border-t border-gray-600">
                      {confirmRestore === snap.id ? (
                        <div className="flex items-center gap-2 text-sm">
                          <span className="text-yellow-400">Restore this version? Current data will be replaced.</span>
                          <button
                            onClick={e => { e.stopPropagation(); handleRestore(snap.id); }}
                            className="px-2 py-1 bg-yellow-600 text-white rounded text-xs hover:bg-yellow-700"
                          >
                            Confirm
                          </button>
                          <button
                            onClick={e => { e.stopPropagation(); setConfirmRestore(null); }}
                            className="px-2 py-1 bg-gray-600 text-white rounded text-xs"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <>
                          <button
                            onClick={e => { e.stopPropagation(); setConfirmRestore(snap.id); }}
                            className="flex items-center gap-1 px-2 py-1 bg-green-600 text-white rounded text-xs hover:bg-green-700"
                          >
                            <RotateCcw size={12} />
                            Restore
                          </button>
                          <button
                            onClick={e => { e.stopPropagation(); handleDelete(snap.id); }}
                            className="flex items-center gap-1 px-2 py-1 bg-red-600 text-white rounded text-xs hover:bg-red-700"
                          >
                            <Trash2 size={12} />
                            Delete
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
