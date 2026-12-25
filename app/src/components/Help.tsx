import { useAppStore } from "../store/appStore";
import { useDialogA11y } from "../hooks/useDialogA11y";
import { APP_VERSION } from "../lib/appVersion";

export const HELP_DIALOG_ROLE = "dialog";

export function Help() {
  const toggleHelp = useAppStore(s => s.toggleHelp);
  const { dialogRef, dialogProps } = useDialogA11y(true);

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        background: "rgba(0,0,0,0.5)",
        zIndex: 100,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
      onClick={e => { if (e.target === e.currentTarget) toggleHelp(); }}
    >
      <div
        ref={dialogRef}
        {...dialogProps}
        role={HELP_DIALOG_ROLE}
        aria-label="FluxSheets Help"
        style={{
          width: 480,
          maxHeight: "80vh",
          background: "var(--fs-surface)",
          border: "1px solid var(--fs-border)",
          borderRadius: 8,
          padding: 20,
          overflowY: "auto",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: "var(--fs-text)" }}>FluxSheets Help</h2>
          <button
            onClick={toggleHelp}
            title="Close Help"
            style={{ border: "none", background: "transparent", color: "var(--fs-text-muted)", cursor: "pointer", fontSize: 16 }}
          >
            ✕
          </button>
        </div>

        <Section title="Navigation">
          <Shortcut keys="Arrow keys" desc="Move active cell" />
          <Shortcut keys="Tab / Shift+Tab" desc="Move right/left" />
          <Shortcut keys="Enter" desc="Start editing / move down" />
          <Shortcut keys="Home" desc="Go to column A" />
          <Shortcut keys="Ctrl+Home" desc="Go to A1" />
          <Shortcut keys="End" desc="Go to last used column" />
          <Shortcut keys="Ctrl+End" desc="Go to last used cell" />
          <Shortcut keys="PgUp / PgDn" desc="Scroll page up/down" />
        </Section>

        <Section title="Editing">
          <Shortcut keys="F2 / Enter" desc="Edit active cell" />
          <Shortcut keys="Type any key" desc="Start editing with that character" />
          <Shortcut keys="Delete / Backspace" desc="Clear selected cells" />
          <Shortcut keys="Escape" desc="Cancel editing" />
          <Shortcut keys="Ctrl+Z" desc="Undo" />
          <Shortcut keys="Ctrl+Y" desc="Redo" />
        </Section>

        <Section title="Selection">
          <Shortcut keys="Shift+Arrow" desc="Extend selection" />
          <Shortcut keys="Ctrl+A" desc="Select all" />
          <Shortcut keys="Ctrl+Click" desc="Multi-select" />
          <Shortcut keys="Shift+Click" desc="Extend to cell" />
        </Section>

        <Section title="Clipboard">
          <Shortcut keys="Ctrl+C" desc="Copy" />
          <Shortcut keys="Ctrl+X" desc="Cut" />
          <Shortcut keys="Ctrl+V" desc="Paste" />
        </Section>

        <Section title="Files">
          <Shortcut keys="Ctrl+N" desc="New file" />
          <Shortcut keys="Ctrl+O" desc="Open file" />
          <Shortcut keys="Ctrl+S" desc="Save" />
          <Shortcut keys="Ctrl+Shift+S" desc="Save As" />
        </Section>

        <Section title="Formatting">
          <Shortcut keys="Ctrl+B" desc="Bold" />
          <Shortcut keys="Ctrl+I" desc="Italic" />
          <Shortcut keys="Ctrl+U" desc="Underline" />
        </Section>

        <Section title="Other">
          <Shortcut keys="Ctrl+F" desc="Find & Replace" />
          <Shortcut keys="Ctrl+," desc="Settings" />
          <Shortcut keys="F1" desc="Help" />
        </Section>

        <Section title="Formulas">
          <p style={{ fontSize: 12, color: "var(--fs-text-secondary)", lineHeight: 1.6, margin: "0 0 6px" }}>
            Start a cell with <code style={codeStyle}>=</code> to enter a formula.
          </p>
          <p style={{ fontSize: 12, color: "var(--fs-text-secondary)", lineHeight: 1.6, margin: 0 }}>
            <strong>Supported functions:</strong> SUM, AVERAGE, COUNT, COUNTA, MIN, MAX, ABS, ROUND, FLOOR, CEILING,
            MOD, POWER, SQRT, IF, AND, OR, NOT, IFERROR, CONCATENATE, CONCAT, LEFT, RIGHT, MID, LEN, TRIM, UPPER,
            LOWER, TEXT, VLOOKUP, INDEX, MATCH, NOW, TODAY, DATE, YEAR, MONTH, DAY
          </p>
        </Section>

        <Section title="Updates">
          <p style={{ fontSize: 12, color: "var(--fs-text-secondary)", lineHeight: 1.6, margin: 0 }}>
            FluxSheets never checks for updates by itself. New versions are published at{" "}
            <code style={codeStyle}>https://jamesmulroy.com/git/</code>. To update, download the installer from that page
            and run it; your workbooks and settings are kept.
          </p>
        </Section>

        <div style={{ textAlign: "center", marginTop: 12, fontSize: 11, color: "var(--fs-text-muted)" }}>
          FluxSheets v{APP_VERSION} — SummitFlux LLC
        </div>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ marginBottom: 14 }}>
      <div style={{ fontSize: 12, fontWeight: 600, color: "var(--fs-accent)", marginBottom: 4 }}>{title}</div>
      {children}
    </div>
  );
}

function Shortcut({ keys, desc }: { keys: string; desc: string }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", padding: "2px 0", fontSize: 12 }}>
      <span style={{ color: "var(--fs-text-secondary)" }}>{desc}</span>
      <kbd style={{
        background: "var(--fs-bg-tertiary)",
        border: "1px solid var(--fs-border)",
        borderRadius: 3,
        padding: "0 6px",
        fontSize: 11,
        color: "var(--fs-text-muted)",
      }}>
        {keys}
      </kbd>
    </div>
  );
}

const codeStyle: React.CSSProperties = {
  background: "var(--fs-bg-tertiary)",
  padding: "1px 4px",
  borderRadius: 3,
  fontSize: 12,
};
