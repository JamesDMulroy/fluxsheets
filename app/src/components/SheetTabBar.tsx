import { useState, useRef } from "react";
import { useSheetStore } from "../store/sheetStore";
import { useConfirm } from "./ConfirmModal";

export function cancelSheetRename(): null {
  return null;
}

const TAB_COLORS = [
  '#16a06d', '#0d9488', '#d97706', '#c2683f', '#7c5295',
  '#5b7083', '#b7902e', '#b3446c', '#6b8e23',
];

export function SheetTabBar() {
  const sheets = useSheetStore(s => s.sheets);
  const activeSheetId = useSheetStore(s => s.activeSheetId);
  const setActiveSheet = useSheetStore(s => s.setActiveSheet);
  const addSheet = useSheetStore(s => s.addSheet);
  const deleteSheet = useSheetStore(s => s.deleteSheet);
  const renameSheet = useSheetStore(s => s.renameSheet);
  const setSheetTabColor = useSheetStore(s => s.setSheetTabColor);
  const duplicateSheet = useSheetStore(s => s.duplicateSheet);
  const hiddenSheetIds = useSheetStore(s => s.hiddenSheetIds);
  const hideSheet = useSheetStore(s => s.hideSheet);
  const unhideSheet = useSheetStore(s => s.unhideSheet);
  const visibleSheets = sheets.filter(s => !hiddenSheetIds.has(s.id));
  const hiddenSheets = sheets.filter(s => hiddenSheetIds.has(s.id));

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [colorPickerSheetId, setColorPickerSheetId] = useState<string | null>(null);
  const [colorPickerPos, setColorPickerPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const inputRef = useRef<HTMLInputElement | null>(null);
  const cancelRenameOnBlur = useRef(false);
  const { modal: confirmModal, showConfirm } = useConfirm();

  const handleDoubleClick = (id: string, name: string) => {
    setEditingId(id);
    setEditName(name);
    setTimeout(() => inputRef.current?.focus(), 0);
  };

  const handleCommitRename = () => {
    if (cancelRenameOnBlur.current) {
      cancelRenameOnBlur.current = false;
      return;
    }
    if (editingId && editName.trim()) {
      renameSheet(editingId, editName.trim());
    }
    setEditingId(null);
  };

  const handleContextMenu = (e: React.MouseEvent, id: string) => {
    e.preventDefault();
    setColorPickerSheetId(id);
    setColorPickerPos({ x: e.clientX, y: e.clientY - 120 });
  };

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        height: 28,
        background: "var(--fs-bg-secondary)",
        borderTop: "1px solid var(--fs-border)",
        padding: "0 4px",
        gap: 2,
        flexShrink: 0,
      }}
    >
      {/* Add sheet button */}
      <button
        onClick={addSheet}
        style={{
          width: 24,
          height: 22,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          border: "1px solid var(--fs-border)",
          borderRadius: 3,
          background: "transparent",
          color: "var(--fs-text-secondary)",
          cursor: "pointer",
          fontSize: 14,
          flexShrink: 0,
        }}
        title="Add sheet"
      >
        +
      </button>

      {/* Sheet tabs */}
      <div style={{ display: "flex", gap: 1, overflow: "auto", flex: 1 }}>
        {visibleSheets.map(sheet => {
          const isActive = sheet.id === activeSheetId;
          return (
            <div
              key={sheet.id}
              onClick={() => setActiveSheet(sheet.id)}
              onDoubleClick={() => handleDoubleClick(sheet.id, sheet.name)}
              onContextMenu={(e) => handleContextMenu(e, sheet.id)}
              style={{
                padding: "3px 14px 4px",
                borderRadius: "4px 4px 0 0",
                background: isActive ? "var(--fs-bg)" : "transparent",
                color: isActive ? (sheet.tabColor || "var(--fs-accent)") : "var(--fs-text-secondary)",
                fontWeight: isActive ? 600 : 400,
                fontSize: 12,
                cursor: "pointer",
                borderTop: isActive
                  ? `2px solid ${sheet.tabColor || "var(--fs-accent)"}`
                  : sheet.tabColor ? `2px solid ${sheet.tabColor}40` : "2px solid transparent",
                borderLeft: isActive ? "1px solid var(--fs-border)" : "1px solid transparent",
                borderRight: isActive ? "1px solid var(--fs-border)" : "1px solid transparent",
                marginTop: -1,
                whiteSpace: "nowrap",
                minWidth: 54,
                textAlign: "center",
                userSelect: "none",
              }}
            >
              {editingId === sheet.id ? (
                <input
                  ref={inputRef}
                  value={editName}
                  onChange={e => setEditName(e.target.value)}
                  onBlur={handleCommitRename}
                  onKeyDown={e => {
                    if (e.key === "Enter") handleCommitRename();
                    if (e.key === "Escape") {
                      cancelRenameOnBlur.current = true;
                      setEditingId(cancelSheetRename());
                    }
                  }}
                  style={{
                    width: 80,
                    background: "var(--fs-cell-edit-bg)",
                    border: "1px solid var(--fs-accent)",
                    borderRadius: 2,
                    color: "var(--fs-text)",
                    fontSize: 12,
                    padding: "0 4px",
                    outline: "none",
                  }}
                />
              ) : (
                sheet.name
              )}
            </div>
          );
        })}
      </div>

      {/* Tab color picker popup */}
      {colorPickerSheetId && (
        <>
          <div
            style={{ position: "fixed", inset: 0, zIndex: 100 }}
            onClick={() => setColorPickerSheetId(null)}
          />
          <div
            style={{
              position: "fixed",
              left: colorPickerPos.x,
              top: colorPickerPos.y,
              zIndex: 101,
              background: "var(--fs-bg-secondary)",
              border: "1px solid var(--fs-border)",
              borderRadius: 6,
              padding: 8,
              display: "flex",
              flexDirection: "column",
              gap: 6,
              boxShadow: "0 4px 12px rgba(0,0,0,0.3)",
            }}
          >
            <div style={{ fontSize: 10, color: "var(--fs-text-muted)", fontWeight: 500 }}>Tab Color</div>
            <div style={{ display: "flex", gap: 4, flexWrap: "wrap", maxWidth: 130 }}>
              {TAB_COLORS.map(c => (
                <button
                  key={c}
                  onClick={() => { setSheetTabColor(colorPickerSheetId, c); setColorPickerSheetId(null); }}
                  style={{
                    width: 18, height: 18, borderRadius: 3, border: "1px solid var(--fs-border)",
                    background: c, cursor: "pointer",
                  }}
                  title={c}
                />
              ))}
            </div>
            <div style={{ display: "flex", gap: 4, flexDirection: "column" }}>
              <div style={{ display: "flex", gap: 4 }}>
                <button
                  onClick={() => { setSheetTabColor(colorPickerSheetId, undefined); setColorPickerSheetId(null); }}
                  style={{
                    flex: 1, padding: "2px 6px", fontSize: 10, borderRadius: 3,
                    border: "1px solid var(--fs-border)", background: "transparent",
                    color: "var(--fs-text-secondary)", cursor: "pointer",
                  }}
                >
                  Clear Color
                </button>
              </div>
              <button
                onClick={() => { duplicateSheet(colorPickerSheetId); setColorPickerSheetId(null); }}
                style={{
                  width: "100%", padding: "2px 6px", fontSize: 10, borderRadius: 3,
                  border: "1px solid var(--fs-border)", background: "transparent",
                  color: "var(--fs-text-secondary)", cursor: "pointer",
                }}
              >
                Duplicate Sheet
              </button>
              {visibleSheets.length > 1 && (
                <button
                  onClick={() => { hideSheet(colorPickerSheetId); setColorPickerSheetId(null); }}
                  style={{
                    width: "100%", padding: "2px 6px", fontSize: 10, borderRadius: 3,
                    border: "1px solid var(--fs-border)", background: "transparent",
                    color: "var(--fs-text-secondary)", cursor: "pointer",
                  }}
                >
                  Hide Sheet
                </button>
              )}
              {hiddenSheets.length > 0 && (
                <select
                  onChange={e => { unhideSheet(e.target.value); setColorPickerSheetId(null); }}
                  defaultValue=""
                  style={{
                    width: "100%", padding: "2px 4px", fontSize: 10, borderRadius: 3,
                    border: "1px solid var(--fs-border)", background: "var(--fs-bg-tertiary)",
                    color: "var(--fs-text-secondary)", cursor: "pointer",
                  }}
                >
                  <option value="" disabled>Unhide Sheet...</option>
                  {hiddenSheets.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              )}
              {sheets.length > 1 && (
                <button
                  onClick={async () => { if (await showConfirm('Delete this sheet? This cannot be undone.', { title: 'Delete Sheet', confirmLabel: 'Delete' })) { deleteSheet(colorPickerSheetId); setColorPickerSheetId(null); } }}
                  style={{
                    width: "100%", padding: "2px 6px", fontSize: 10, borderRadius: 3,
                    border: "1px solid #ef4444", background: "transparent",
                    color: "#ef4444", cursor: "pointer",
                  }}
                >
                  Delete Sheet
                </button>
              )}
            </div>
          </div>
        </>
      )}
      {confirmModal}
    </div>
  );
}
