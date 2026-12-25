import { useAppStore } from "../store/appStore";
import { useDialogA11y } from "../hooks/useDialogA11y";

export function RecoveryDialog() {
  const recoveryState = useAppStore(s => s.recoveryState);
  const recoverDraft = useAppStore(s => s.recoverDraft);
  const discardDraft = useAppStore(s => s.discardDraft);
  const { dialogRef, dialogProps } = useDialogA11y(!!recoveryState);

  if (!recoveryState) return null;

  const date = new Date(recoveryState.timestamp);
  const timeStr = date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 200,
        background: "rgba(0,0,0,0.5)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <div
        ref={dialogRef}
        {...dialogProps}
        aria-labelledby="recovery-dialog-title"
        style={{
          width: 400,
          padding: 32,
          background: "var(--fs-bg-secondary)",
          borderRadius: 12,
          border: "1px solid var(--fs-border)",
          boxShadow: "0 8px 32px rgba(0,0,0,0.4)",
          display: "flex",
          flexDirection: "column",
          gap: 16,
        }}
      >
        {/* Icon */}
        <div
          style={{
            width: 40,
            height: 40,
            borderRadius: 8,
            background: "var(--fs-accent)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 20,
            color: "var(--fs-accent-foreground)",
          }}
        >
          !
        </div>

        <h2 id="recovery-dialog-title" style={{ fontSize: 16, fontWeight: 700, color: "var(--fs-text)", margin: 0 }}>
          Recover unsaved changes?
        </h2>

        <p style={{ fontSize: 13, color: "var(--fs-text-secondary)", margin: 0, lineHeight: 1.5 }}>
          FluxSheets found unsaved work from a previous session.
        </p>

        <div
          style={{
            padding: "8px 12px",
            borderRadius: 6,
            background: "var(--fs-bg-tertiary)",
            fontSize: 12,
            color: "var(--fs-text-muted)",
          }}
        >
          <div><strong style={{ color: "var(--fs-text-secondary)" }}>File:</strong> {recoveryState.fileName || "Untitled"}</div>
          <div><strong style={{ color: "var(--fs-text-secondary)" }}>Last saved:</strong> {timeStr}</div>
        </div>

        <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
          <button
            onClick={recoverDraft}
            style={{
              flex: 1,
              padding: "10px 16px",
              border: "none",
              borderRadius: 6,
              background: "var(--fs-accent)",
              color: "var(--fs-accent-foreground)",
              cursor: "pointer",
              fontSize: 13,
              fontWeight: 600,
            }}
            onMouseEnter={e => {
              (e.currentTarget as HTMLElement).style.background = "var(--fs-accent-hover, var(--fs-accent))";
            }}
            onMouseLeave={e => {
              (e.currentTarget as HTMLElement).style.background = "var(--fs-accent)";
            }}
          >
            Recover
          </button>
          <button
            onClick={discardDraft}
            style={{
              flex: 1,
              padding: "10px 16px",
              border: "1px solid var(--fs-border)",
              borderRadius: 6,
              background: "transparent",
              color: "var(--fs-text-secondary)",
              cursor: "pointer",
              fontSize: 13,
              fontWeight: 600,
            }}
            onMouseEnter={e => {
              (e.currentTarget as HTMLElement).style.background = "var(--fs-bg-tertiary)";
            }}
            onMouseLeave={e => {
              (e.currentTarget as HTMLElement).style.background = "transparent";
            }}
          >
            Discard
          </button>
        </div>
      </div>
    </div>
  );
}
