import { useRef, useState } from "react";
import { useSheetStore } from "../store/sheetStore";
import { useAppStore } from "../store/appStore";
import { NUMBER_FORMATS } from "../lib/numberFormat";
import type { BorderStyle } from "../types";

export function clearFormatting(clearFormat: () => void, setDirty: (dirty: boolean) => void) {
  clearFormat();
  setDirty(true);
}

export function FormatToolbar() {
  const applyStyle = useSheetStore(s => s.applyStyle);
  const applyOutsideBorders = useSheetStore(s => s.applyOutsideBorders);
  const clearFormat = useSheetStore(s => s.clearFormat);
  const mergeCells = useSheetStore(s => s.mergeCells);
  const unmergeCells = useSheetStore(s => s.unmergeCells);
  const styles = useSheetStore(s => s.styles);
  const activeCell = useSheetStore(s => s.activeCell());
  const setDirty = useAppStore(s => s.setDirty);
  const formatPainterActive = useSheetStore(s => s.formatPainterActive);
  const copyFormatPainter = useSheetStore(s => s.copyFormatPainter);
  const cancelFormatPainter = useSheetStore(s => s.cancelFormatPainter);

  const currentStyle = activeCell?.styleIndex != null ? styles[activeCell.styleIndex] : undefined;

  const apply = (patch: Parameters<typeof applyStyle>[0]) => {
    applyStyle(patch);
    setDirty(true);
  };

  const applyOutside = (border: BorderStyle) => {
    applyOutsideBorders(border);
    setDirty(true);
  };

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        height: 30,
        background: "var(--fs-bg-secondary)",
        borderBottom: "1px solid var(--fs-border)",
        padding: "0 8px",
        gap: 4,
        flexShrink: 0,
        overflowX: "auto",
      }}
    >
      {/* Font family */}
      <select
        value={currentStyle?.fontFamily ?? "Segoe UI"}
        onChange={e => apply({ fontFamily: e.target.value })}
        style={selectStyle}
        title="Font Family"
      >
        <option value="Segoe UI">Segoe UI</option>
        <option value="Arial">Arial</option>
        <option value="Calibri">Calibri</option>
        <option value="Consolas">Consolas</option>
        <option value="Times New Roman">Times New Roman</option>
        <option value="Courier New">Courier New</option>
      </select>

      {/* Font size */}
      <select
        value={currentStyle?.fontSize ?? 13}
        onChange={e => apply({ fontSize: parseInt(e.target.value) })}
        style={{ ...selectStyle, width: 44 }}
        title="Font Size"
      >
        {[8, 9, 10, 11, 12, 13, 14, 16, 18, 20, 24, 28, 36].map(s => (
          <option key={s} value={s}>{s}</option>
        ))}
      </select>

      <Sep />

      {/* Bold / Italic / Underline */}
      <FmtBtn label="B" active={!!currentStyle?.bold} onClick={() => apply({ bold: !currentStyle?.bold })} style={{ fontWeight: 700 }} />
      <FmtBtn label="I" active={!!currentStyle?.italic} onClick={() => apply({ italic: !currentStyle?.italic })} style={{ fontStyle: "italic" }} />
      <FmtBtn label="U" active={!!currentStyle?.underline} onClick={() => apply({ underline: !currentStyle?.underline })} style={{ textDecoration: "underline" }} />
      <FmtBtn label="S" active={!!currentStyle?.strikethrough} onClick={() => apply({ strikethrough: !currentStyle?.strikethrough })} style={{ textDecoration: "line-through" }} title="Strikethrough" />

      <Sep />

      {/* Alignment */}
      <FmtBtn label="≡L" active={currentStyle?.align === "left"} onClick={() => apply({ align: "left" })} title="Align Left" />
      <FmtBtn label="≡C" active={currentStyle?.align === "center"} onClick={() => apply({ align: "center" })} title="Align Center" />
      <FmtBtn label="≡R" active={currentStyle?.align === "right"} onClick={() => apply({ align: "right" })} title="Align Right" />

      <Sep />

      {/* Number format */}
      <select
        value={currentStyle?.numberFormat ?? ""}
        onChange={e => apply({ numberFormat: e.target.value })}
        style={{ ...selectStyle, width: 90 }}
        title="Number Format"
      >
        {NUMBER_FORMATS.map(f => (
          <option key={f.format} value={f.format}>{f.label}</option>
        ))}
      </select>

      <Sep />

      {/* Text color */}
      <label title="Text Color" style={{ display: "flex", alignItems: "center", cursor: "pointer" }}>
        <span style={{ fontSize: 12, marginRight: 2, color: "var(--fs-text-secondary)" }}>A</span>
        <input
          type="color"
          value={currentStyle?.textColor ?? "#ededf5"}
          onChange={e => apply({ textColor: e.target.value })}
          style={{ width: 20, height: 18, border: "none", cursor: "pointer", padding: 0 }}
        />
      </label>

      {/* Background color */}
      <label title="Background Color" style={{ display: "flex", alignItems: "center", cursor: "pointer" }}>
        <span style={{ fontSize: 12, marginRight: 2, color: "var(--fs-text-secondary)" }}>BG</span>
        <input
          type="color"
          value={currentStyle?.bgColor ?? "#0a0a12"}
          onChange={e => apply({ bgColor: e.target.value })}
          style={{ width: 20, height: 18, border: "none", cursor: "pointer", padding: 0 }}
        />
      </label>

      <Sep />

      {/* Borders */}
      <BorderDropdown onApply={apply} onApplyOutside={applyOutside} />

      {/* Word wrap */}
      <FmtBtn label="↩" active={!!currentStyle?.wrap} onClick={() => apply({ wrap: !currentStyle?.wrap })} title="Word Wrap" />

      {/* Text rotation */}
      <select
        value={currentStyle?.textRotation ?? 0}
        onChange={e => apply({ textRotation: Number(e.target.value) || undefined })}
        title="Text Rotation"
        style={{ ...selectStyle, width: 44 }}
      >
        <option value={0}>0°</option>
        <option value={45}>45°</option>
        <option value={90}>90°</option>
        <option value={-45}>-45°</option>
        <option value={-90}>-90°</option>
      </select>

      {/* Indent */}
      <FmtBtn label="⇥" active={false} onClick={() => apply({ indent: Math.min(15, (currentStyle?.indent ?? 0) + 1) })} title="Increase Indent" />
      <FmtBtn label="⇤" active={false} onClick={() => apply({ indent: Math.max(0, (currentStyle?.indent ?? 0) - 1) })} title="Decrease Indent" />

      <Sep />

      {/* Format Painter */}
      <FmtBtn
        label="🖌"
        active={formatPainterActive}
        onClick={() => {
          if (formatPainterActive) { cancelFormatPainter(); }
          else { copyFormatPainter(); }
        }}
        title={formatPainterActive ? "Cancel Format Painter (Esc)" : "Format Painter — copy formatting from selected cell"}
      />

      <Sep />

      {/* Merge / Unmerge */}
      <FmtBtn label="⬚M" active={false} onClick={() => { mergeCells(); setDirty(true); }} title="Merge Cells" />
      <FmtBtn label="⬚U" active={false} onClick={() => { unmergeCells(); setDirty(true); }} title="Unmerge Cells" />

      {/* Clear format */}
      <FmtBtn label="✕" active={false} onClick={() => clearFormatting(clearFormat, setDirty)} title="Clear Formatting" />
    </div>
  );
}

function FmtBtn({ label, active, onClick, title, style: customStyle }: {
  label: string; active: boolean; onClick: () => void; title?: string; style?: React.CSSProperties;
}) {
  return (
    <button
      onClick={onClick}
      title={title}
      style={{
        width: 26,
        height: 22,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        border: active ? "1px solid var(--fs-accent)" : "1px solid transparent",
        borderRadius: 3,
        background: active ? "var(--fs-selection)" : "transparent",
        color: active ? "var(--fs-accent)" : "var(--fs-text-secondary)",
        cursor: "pointer",
        fontSize: 12,
        flexShrink: 0,
        ...customStyle,
      }}
    >
      {label}
    </button>
  );
}

function Sep() {
  return <div style={{ width: 1, height: 18, background: "var(--fs-border)", flexShrink: 0 }} />;
}

function BorderDropdown({ onApply, onApplyOutside }: {
  onApply: (patch: Record<string, unknown>) => void;
  onApplyOutside: (border: BorderStyle) => void;
}) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const thin: BorderStyle = { width: 1, color: "var(--fs-text)", style: "solid" };
  const none = undefined;
  const options: { label: string; icon: string; borders: Record<string, BorderStyle | undefined>; outside?: boolean }[] = [
    { label: "All Borders", icon: "▦", borders: { borderTop: thin, borderRight: thin, borderBottom: thin, borderLeft: thin } },
    { label: "Outside Borders", icon: "▣", borders: {}, outside: true },
    { label: "Bottom Border", icon: "▁", borders: { borderBottom: thin } },
    { label: "Top Border", icon: "▔", borders: { borderTop: thin } },
    { label: "No Borders", icon: "☐", borders: { borderTop: none, borderRight: none, borderBottom: none, borderLeft: none } },
  ];

  return (
    <div style={{ position: "relative" }}>
      <button
        ref={btnRef}
        data-testid="borders-button"
        aria-label="Borders"
        onClick={() => {
          if (!open && btnRef.current) {
            const r = btnRef.current.getBoundingClientRect();
            setPos({ top: r.bottom + 2, left: r.left });
          }
          setOpen(!open);
        }}
        title="Borders"
        style={{
          width: 26, height: 22, display: "flex", alignItems: "center", justifyContent: "center",
          border: "1px solid transparent", borderRadius: 3, background: "transparent",
          color: "var(--fs-text-secondary)", cursor: "pointer", fontSize: 11, flexShrink: 0,
        }}
      >▦</button>
      {open && (
        <>
          <div style={{ position: "fixed", inset: 0, zIndex: 199 }} onClick={() => setOpen(false)} />
          <div data-testid="borders-popover" style={{
            position: "fixed", top: pos.top, left: pos.left, zIndex: 200,
            background: "var(--fs-bg-secondary)", border: "1px solid var(--fs-border)",
            borderRadius: 4, padding: 2, minWidth: 140, boxShadow: "0 4px 12px rgba(0,0,0,0.3)",
          }}>
            {options.map(o => (
              <button
                key={o.label}
                onClick={() => { if (o.outside) { onApplyOutside(thin); } else { onApply(o.borders); } setOpen(false); }}
                style={{
                  display: "flex", alignItems: "center", gap: 6, width: "100%", padding: "4px 8px",
                  border: "none", background: "transparent", color: "var(--fs-text)", cursor: "pointer",
                  fontSize: 11, borderRadius: 3, textAlign: "left",
                }}
                onMouseEnter={e => { (e.currentTarget as HTMLElement).style.background = "var(--fs-selection)"; }}
                onMouseLeave={e => { (e.currentTarget as HTMLElement).style.background = "transparent"; }}
              >
                <span style={{ fontSize: 13, width: 18, textAlign: "center" }}>{o.icon}</span>
                {o.label}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

const selectStyle: React.CSSProperties = {
  height: 22,
  border: "1px solid var(--fs-border)",
  borderRadius: 3,
  background: "var(--fs-bg-tertiary)",
  color: "var(--fs-text)",
  fontSize: 11,
  padding: "0 2px",
  outline: "none",
  cursor: "pointer",
};
