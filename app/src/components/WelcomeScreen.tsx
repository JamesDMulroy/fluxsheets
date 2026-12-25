import { useAppStore } from "../store/appStore";
import type { RecentFileEntry } from "../types";

export function shouldOpenRecentFile(clickCount: number): boolean {
  // 0 = keyboard activation, 1 = first click; later clicks of a double-click are ignored.
  return clickCount <= 1;
}

function formatRelativeDate(timestamp: number): string {
  if (!timestamp) return "";
  const now = Date.now();
  const diff = now - timestamp;
  const seconds = Math.floor(diff / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);

  if (days > 30) {
    return new Date(timestamp).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
  }
  if (days > 0) return `${days} day${days > 1 ? "s" : ""} ago`;
  if (hours > 0) return `${hours} hour${hours > 1 ? "s" : ""} ago`;
  if (minutes > 0) return `${minutes} min${minutes > 1 ? "s" : ""} ago`;
  return "Just now";
}

export function WelcomeScreen() {
  const recentFiles = useAppStore(s => s.settings.recentFiles);
  const newFile = useAppStore(s => s.newFile);
  const openFile = useAppStore(s => s.openFile);
  const openRecentFile = useAppStore(s => s.openRecentFile);
  const dismissWelcomeScreen = useAppStore(s => s.dismissWelcomeScreen);

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 100,
        background: "var(--fs-bg)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <div
        style={{
          width: 520,
          maxHeight: "80vh",
          display: "flex",
          flexDirection: "column",
          gap: 24,
          padding: 40,
          background: "var(--fs-bg-secondary)",
          borderRadius: 12,
          border: "1px solid var(--fs-border)",
          boxShadow: "0 8px 32px rgba(0,0,0,0.3)",
        }}
      >
        {/* Header */}
        <div style={{ textAlign: "center" }}>
          <div
            style={{
              width: 48,
              height: 48,
              borderRadius: 10,
              background: "var(--fs-accent)",
              color: "var(--fs-accent-foreground)",
              margin: "0 auto 12px",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 22,
              fontWeight: 700,
            }}
          >
            Fx
          </div>
          <h1 style={{ fontSize: 22, fontWeight: 700, color: "var(--fs-text)", margin: 0 }}>
            FluxSheets
          </h1>
          <p style={{ fontSize: 12, color: "var(--fs-text-muted)", margin: "4px 0 0" }}>
            Spreadsheet editor by SummitFlux
          </p>
        </div>

        {/* Actions */}
        <div style={{ display: "flex", gap: 8 }}>
          <WelcomeButton label="New Workbook" shortcut="Ctrl+N" onClick={newFile} primary />
          <WelcomeButton label="Open File..." shortcut="Ctrl+O" onClick={openFile} />
          <WelcomeButton label="Skip" onClick={dismissWelcomeScreen} />
        </div>

        {/* Recent Files */}
        {recentFiles.length > 0 && (
          <div style={{ flex: 1, overflow: "auto", minHeight: 0 }}>
            <h3
              style={{
                fontSize: 11,
                fontWeight: 600,
                color: "var(--fs-text-muted)",
                textTransform: "uppercase",
                letterSpacing: "0.05em",
                margin: "0 0 8px",
              }}
            >
              Recent Files
            </h3>
            <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              {recentFiles.map((entry: RecentFileEntry, i: number) => {
                const dir = entry.path.substring(0, entry.path.length - entry.name.length - 1);
                return (
                  <button
                    key={i}
                    onClick={event => {
                      if (shouldOpenRecentFile(event.detail)) openRecentFile(entry.path);
                    }}
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "flex-start",
                      gap: 2,
                      padding: "8px 12px",
                      border: "none",
                      borderRadius: 6,
                      background: "transparent",
                      cursor: "pointer",
                      textAlign: "left",
                      width: "100%",
                    }}
                    onMouseEnter={e => {
                      (e.currentTarget as HTMLElement).style.background = "var(--fs-bg-tertiary)";
                    }}
                    onMouseLeave={e => {
                      (e.currentTarget as HTMLElement).style.background = "transparent";
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 8, width: "100%" }}>
                      <span
                        style={{
                          fontSize: 13,
                          fontWeight: 500,
                          color: "var(--fs-text)",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          flex: 1,
                          minWidth: 0,
                        }}
                      >
                        {entry.name}
                      </span>
                      {entry.lastModified > 0 && (
                        <span
                          style={{
                            fontSize: 10,
                            color: "var(--fs-text-muted)",
                            whiteSpace: "nowrap",
                            flexShrink: 0,
                          }}
                        >
                          {formatRelativeDate(entry.lastModified)}
                        </span>
                      )}
                    </div>
                    <span
                      style={{
                        fontSize: 11,
                        color: "var(--fs-text-muted)",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        maxWidth: "100%",
                      }}
                    >
                      {dir}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function WelcomeButton({
  label,
  shortcut,
  onClick,
  primary,
}: {
  label: string;
  shortcut?: string;
  onClick: () => void;
  primary?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      title={shortcut}
      style={{
        flex: 1,
        padding: "10px 16px",
        border: primary ? "none" : "1px solid var(--fs-border)",
        borderRadius: 6,
        background: primary ? "var(--fs-accent)" : "transparent",
        color: primary ? "var(--fs-accent-foreground)" : "var(--fs-text-secondary)",
        cursor: "pointer",
        fontSize: 12,
        fontWeight: 600,
        whiteSpace: "nowrap",
      }}
      onMouseEnter={e => {
        if (primary) {
          (e.currentTarget as HTMLElement).style.background = "var(--fs-accent-hover, var(--fs-accent))";
        } else {
          (e.currentTarget as HTMLElement).style.background = "var(--fs-bg-tertiary)";
        }
      }}
      onMouseLeave={e => {
        (e.currentTarget as HTMLElement).style.background = primary ? "var(--fs-accent)" : "transparent";
      }}
    >
      {label}
    </button>
  );
}
