import { useState } from 'react';
import { useDialogA11y } from "../hooks/useDialogA11y";
import { useSheetStore } from "../store/sheetStore";
import { cellKey, parseA1Range } from "../lib/cellUtils";
import type { CellValue } from "../types";

interface SparklineConfig {
  type: 'line' | 'bar' | 'win-loss';
  color: string;
  range: string;
}

export function shouldShowSparklineAxis(showAxis: boolean): boolean {
  return showAxis;
}

/** Numbers in the chosen range (text and blanks skipped); empty for an empty or invalid range. */
export function getSparklinePreviewData(rangeText: string, getValue: (row: number, col: number) => CellValue | undefined): number[] {
  const sel = parseA1Range(rangeText);
  if (!sel) return [];
  const r0 = Math.min(sel.start.row, sel.end.row), r1 = Math.max(sel.start.row, sel.end.row);
  const c0 = Math.min(sel.start.col, sel.end.col), c1 = Math.max(sel.start.col, sel.end.col);
  if ((r1 - r0 + 1) * (c1 - c0 + 1) > 1000) return [];
  const out: number[] = [];
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const v = getValue(r, c);
      if (typeof v === 'number' && Number.isFinite(v)) out.push(v);
    }
  }
  return out;
}

export function getBarHeights(values: number[], height: number): number[] {
  const max = Math.max(0, ...values);
  return values.map(value => max === 0 ? 0 : (value / max) * height);
}

export function SparklineGenerator({ onInsert }: { onInsert: (config: SparklineConfig) => void }) {
  const { dialogRef, dialogProps } = useDialogA11y(true);
  const [config, setConfig] = useState<SparklineConfig>({
    type: 'line',
    color: '#16a06d',
    range: 'A1:A10',
  });

  const sheet = useSheetStore(s => s.sheets.find(sh => sh.id === s.activeSheetId) ?? s.sheets[0]);
  const previewData = getSparklinePreviewData(config.range, (row, col) => {
    const cell = sheet?.cells.get(cellKey(row, col));
    return cell ? (cell.computedValue ?? cell.value) : null;
  });

  const renderPreview = () => {
    const width = 120;
    const height = 40;
    if (previewData.length === 0) {
      return <svg width={width} height={height} aria-label="Empty preview" style={{ border: "1px solid var(--fs-border)", borderRadius: 4 }} />;
    }
    const max = Math.max(...previewData);
    const min = Math.min(...previewData);
    const range = max - min || 1;

    if (config.type === 'line') {
      const points = previewData.map((val, i) => {
        const x = previewData.length > 1 ? (i / (previewData.length - 1)) * width : width / 2;
        const y = height - ((val - min) / range) * height;
        return `${x},${y}`;
      }).join(' ');

      return (
        <svg width={width} height={height} style={{ border: "1px solid var(--fs-border)", borderRadius: 4 }}>
          <polyline points={points} fill="none" stroke={config.color} strokeWidth="2" />
        </svg>
      );
    }

    if (config.type === 'bar') {
      const barWidth = width / previewData.length;
      const barHeights = getBarHeights(previewData, height);
      return (
        <svg width={width} height={height} style={{ border: "1px solid var(--fs-border)", borderRadius: 4 }}>
          {previewData.map((val, i) => {
            const barHeight = barHeights[i];
            return (
              <rect key={i} x={i * barWidth} y={height - barHeight} width={barWidth - 1} height={barHeight} fill={config.color} />
            );
          })}
        </svg>
      );
    }

    return (
      <svg width={width} height={height} style={{ border: "1px solid var(--fs-border)", borderRadius: 4 }}>
        {previewData.map((val, i) => {
          const barWidth = width / previewData.length;
          const color = val > 10 ? '#10b981' : '#ef4444';
          return (
            <rect key={i} x={i * barWidth} y={height / 2 - 2} width={barWidth - 1} height={4} fill={color} />
          );
        })}
      </svg>
    );
  };

  const typeBtn = (type: SparklineConfig['type'], _label: string): React.CSSProperties => ({
    padding: "8px 12px",
    border: config.type === type ? "2px solid var(--fs-accent)" : "1px solid var(--fs-border)",
    borderRadius: 4,
    background: config.type === type ? "var(--fs-bg-tertiary)" : "var(--fs-bg)",
    color: "var(--fs-text)",
    cursor: "pointer",
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: 4,
    flex: 1,
    fontSize: 11,
  });

  return (
    <div
      ref={dialogRef}
      {...dialogProps}
      aria-label="Sparkline Generator"
      style={{ padding: 16, display: "flex", flexDirection: "column", gap: 12, width: 320, color: "var(--fs-text)" }}
    >
      <h3 style={{ fontSize: 14, fontWeight: 600, display: "flex", alignItems: "center", gap: 8 }}>
        Sparkline Generator
      </h3>

      <div>
        <label style={labelStyle}>Chart Type</label>
        <div style={{ display: "flex", gap: 6 }}>
          <button onClick={() => setConfig({ ...config, type: 'line' })} style={typeBtn('line', 'Line')}>
            <span style={{ fontSize: 16 }}>~</span>
            <span>Line</span>
          </button>
          <button onClick={() => setConfig({ ...config, type: 'bar' })} style={typeBtn('bar', 'Bar')}>
            <span style={{ fontSize: 16 }}>|</span>
            <span>Bar</span>
          </button>
          <button onClick={() => setConfig({ ...config, type: 'win-loss' })} style={typeBtn('win-loss', 'Win/Loss')}>
            <span style={{ fontSize: 16 }}>+/-</span>
            <span>Win/Loss</span>
          </button>
        </div>
      </div>

      <div>
        <label style={labelStyle}>Data Range</label>
        <input
          type="text"
          value={config.range}
          onChange={(e) => setConfig({ ...config, range: e.target.value })}
          placeholder="A1:A10"
          style={inputStyle}
        />
      </div>

      <div>
        <label style={labelStyle}>Color</label>
        <input
          type="color"
          aria-label="Sparkline color"
          value={config.color}
          onChange={(e) => setConfig({ ...config, color: e.target.value })}
          style={{ width: "100%", height: 32, borderRadius: 4, cursor: "pointer", border: "none", background: "none" }}
        />
      </div>

      <div>
        <label style={labelStyle}>Preview</label>
        <div style={{ display: "flex", justifyContent: "center", padding: 12, background: "var(--fs-bg)", borderRadius: 4, border: "1px solid var(--fs-border)" }}>
          {renderPreview()}
        </div>
      </div>

      <button
        onClick={() => onInsert(config)}
        style={{
          width: "100%",
          padding: "8px 16px",
          background: "var(--fs-accent)",
          color: "var(--fs-accent-foreground)",
          border: "none",
          borderRadius: 4,
          cursor: "pointer",
          fontSize: 12,
          fontWeight: 600,
        }}
      >
        Insert Sparkline
      </button>
    </div>
  );
}

const labelStyle: React.CSSProperties = {
  display: "block",
  fontSize: 11,
  fontWeight: 500,
  color: "var(--fs-text-secondary)",
  marginBottom: 4,
};

const inputStyle: React.CSSProperties = {
  width: "100%",
  padding: "6px 8px",
  border: "1px solid var(--fs-border)",
  borderRadius: 4,
  background: "var(--fs-bg)",
  color: "var(--fs-text)",
  fontSize: 12,
  outline: "none",
};
