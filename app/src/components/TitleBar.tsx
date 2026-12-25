import { useState } from "react";
import { useAppStore } from "../store/appStore";
import CollaborationBar from "./CollaborationBar";

const isTauri = typeof window !== "undefined" && !!(window as any).__TAURI_INTERNALS__;

export function reportTitleBarError(report: (message: string) => void, error: unknown) {
  report(`Window control failed: ${error instanceof Error ? error.message : String(error)}`);
}

export function TitleBar() {
  const fileName = useAppStore(s => s.fileName);
  const isDirty = useAppStore(s => s.isDirty);
  const [windowError, setWindowError] = useState("");
  // Real-time collaboration is a default-off advanced surface (the current engine is a local
  // mock — hidden for v1 unless the user explicitly enables it in Settings).
  const collabEnabled = useAppStore(s => s.settings.surfaces?.realtimeCollab ?? false);

  const handleMinimize = async () => {
    if (!isTauri) return;
    try { const { getCurrentWindow } = await import("@tauri-apps/api/window"); await getCurrentWindow().minimize(); } catch (error) { reportTitleBarError(setWindowError, error); }
  };
  const handleMaximize = async () => {
    if (!isTauri) return;
    try { const { getCurrentWindow } = await import("@tauri-apps/api/window"); await getCurrentWindow().toggleMaximize(); } catch (error) { reportTitleBarError(setWindowError, error); }
  };
  const handleClose = async () => {
    if (!isTauri) return;
    try { const { getCurrentWindow } = await import("@tauri-apps/api/window"); await getCurrentWindow().close(); } catch (error) { reportTitleBarError(setWindowError, error); }
  };

  return (
    <div
      data-tauri-drag-region
      style={{
        display: "flex",
        alignItems: "center",
        height: 32,
        background: "var(--fs-bg-secondary)",
        borderBottom: "1px solid var(--fs-border)",
        padding: "0 8px",
        flexShrink: 0,
        userSelect: "none",
      }}
    >
      {/* Instrument mark — a jade plate with an inner tick, reading as a precision tool */}
      <div
        data-tauri-drag-region
        style={{
          width: 16,
          height: 16,
          marginRight: 6,
          borderRadius: 3,
          background: "var(--fs-accent)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
        }}
      >
        <span style={{ width: 2, height: 8, background: "var(--fs-bg-secondary)", borderRadius: 1 }} />
      </div>
      {/* Product wordmark — mono uppercase micro-tag */}
      <span
        data-tauri-drag-region
        style={{
          fontSize: 9.5,
          fontWeight: 700,
          letterSpacing: "0.18em",
          textTransform: "uppercase",
          color: "var(--fs-accent)",
          fontFamily: "Consolas, 'SF Mono', monospace",
          marginRight: 10,
          flexShrink: 0,
        }}
      >
        FluxSheets
      </span>

      {/* Title — active document */}
      <div
        data-tauri-drag-region
        style={{
          flex: 1,
          fontSize: 12,
          color: "var(--fs-text-secondary)",
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
      >
        {isDirty ? `${fileName} *` : fileName}
      </div>

      {/* Collaboration (default-off advanced surface) */}
      {collabEnabled && <CollaborationBar />}

      {/* Spacer before the window controls */}
      <div style={{ display: "flex", alignItems: "center", marginRight: 8 }}>
      </div>

      {windowError && <div role="alert" style={{ color: "var(--fs-error, #e81123)", fontSize: 11, marginRight: 8 }}>{windowError}</div>}

      {/* Window controls */}
      <div style={{ display: "flex", gap: 0, marginLeft: 8 }}>
        <WindowBtn icon="─" onClick={handleMinimize} />
        <WindowBtn icon="□" onClick={handleMaximize} />
        <WindowBtn icon="✕" onClick={handleClose} isClose />
      </div>
    </div>
  );
}

function WindowBtn({ icon, onClick, isClose }: { icon: string; onClick: () => void; isClose?: boolean }) {
  return (
    <button
      onClick={onClick}
      style={{
        width: 36,
        height: 32,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        border: "none",
        background: "transparent",
        color: "var(--fs-text-secondary)",
        cursor: "pointer",
        fontSize: 12,
      }}
      onMouseEnter={e => {
        (e.target as HTMLElement).style.background = isClose ? "#e81123" : "var(--fs-bg-tertiary)";
        if (isClose) (e.target as HTMLElement).style.color = "#fff";
      }}
      onMouseLeave={e => {
        (e.target as HTMLElement).style.background = "transparent";
        (e.target as HTMLElement).style.color = "var(--fs-text-secondary)";
      }}
    >
      {icon}
    </button>
  );
}
