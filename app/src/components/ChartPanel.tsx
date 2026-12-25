import { useMemo } from "react";
import { useSheetStore } from "../store/sheetStore";
import type { ChartDefinition } from "../types";

const THEMES = ["default", "monochrome", "warm", "cool", "corporate"] as const;
const LEGEND_POS = ["top", "bottom", "left", "right", "none"] as const;
const GRID_STYLES = ["solid", "dashed", "none"] as const;

export const clampAxisLabelFontSize = (value: number) => Math.min(18, Math.max(8, value));
export const clampAxisLabelRotation = (value: number) => Math.min(90, Math.max(-90, value));

export default function ChartPanel({ chart, onClose }: { chart: ChartDefinition; onClose: () => void }) {
  const updateChart = useSheetStore(s => s.updateChart);

  const set = (patch: Partial<ChartDefinition>) => updateChart(chart.id, patch);

  const gridStyle = chart.gridLineStyle ?? (chart.showGridLines ? "solid" : "none");

  const previewTheme = useMemo(() => chart.colorTheme ?? "default", [chart.colorTheme]);

  return (
    <div className="fixed right-4 top-14 z-50 rounded-lg shadow-xl" style={{ width: 300, background: "var(--fs-bg-secondary)", border: "1px solid var(--fs-border)", color: "var(--fs-text)" }}>
      <div className="flex items-center justify-between px-3 py-2" style={{ borderBottom: "1px solid var(--fs-border)", fontSize: 12, fontWeight: 600 }}>
        Chart Options
        <button onClick={onClose} style={{ background: "transparent", border: 0, color: "var(--fs-text-secondary)", cursor: "pointer" }}>?</button>
      </div>
      <div className="p-3 flex flex-col gap-3" style={{ fontSize: 12 }}>
        <div>
          <label style={{ display: "block", fontSize: 11, color: "var(--fs-text-secondary)", marginBottom: 4 }}>Title</label>
          <input value={chart.title} onChange={e => set({ title: e.target.value })} style={{ width: "100%", padding: "6px 8px", borderRadius: 4, border: "1px solid var(--fs-border)", background: "var(--fs-bg)", color: "var(--fs-text)" }} />
        </div>
        <div>
          <label style={{ display: "block", fontSize: 11, color: "var(--fs-text-secondary)", marginBottom: 4 }}>Legend Position</label>
          <select value={chart.legendPosition ?? "bottom"} onChange={e => set({ legendPosition: e.target.value as any })} style={{ width: "100%", padding: "6px 8px", borderRadius: 4, border: "1px solid var(--fs-border)", background: "var(--fs-bg)", color: "var(--fs-text)" }}>
            {LEGEND_POS.map(p => <option key={p} value={p}>{p}</option>)}
          </select>
        </div>
        <div>
          <label style={{ display: "block", fontSize: 11, color: "var(--fs-text-secondary)", marginBottom: 4 }}>Color Theme</label>
          <select value={previewTheme} onChange={e => set({ colorTheme: e.target.value })} style={{ width: "100%", padding: "6px 8px", borderRadius: 4, border: "1px solid var(--fs-border)", background: "var(--fs-bg)", color: "var(--fs-text)" }}>
            {THEMES.map(t => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
        <div className="flex items-center gap-2">
          <label style={{ fontSize: 12 }}>
            <input type="checkbox" checked={!!chart.showDataLabels} onChange={e => set({ showDataLabels: e.target.checked })} /> Data Labels
          </label>
        </div>
        <div>
          <label style={{ display: "block", fontSize: 11, color: "var(--fs-text-secondary)", marginBottom: 4 }}>Grid Lines</label>
          <select value={gridStyle} onChange={e => {
            const val = e.target.value as ("solid"|"dashed"|"none");
            set({ gridLineStyle: val, showGridLines: val !== "none" });
          }} style={{ width: "100%", padding: "6px 8px", borderRadius: 4, border: "1px solid var(--fs-border)", background: "var(--fs-bg)", color: "var(--fs-text)" }}>
            {GRID_STYLES.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <div>
          <div style={{ fontSize: 11, color: "var(--fs-text-secondary)", marginBottom: 4 }}>Axis Titles</div>
          <div className="flex gap-2 items-center mb-2">
            <span style={{ width: 70, color: "var(--fs-text-secondary)", fontSize: 11 }}>X-Axis</span>
            <input value={chart.xAxisTitle ?? ""} onChange={e => set({ xAxisTitle: e.target.value || undefined })} placeholder="X-Axis Title" style={{ flex: 1, padding: "4px 6px", borderRadius: 4, border: "1px solid var(--fs-border)", background: "var(--fs-bg)", color: "var(--fs-text)", fontSize: 11 }} />
          </div>
          <div className="flex gap-2 items-center mb-2">
            <span style={{ width: 70, color: "var(--fs-text-secondary)", fontSize: 11 }}>Y-Axis</span>
            <input value={chart.yAxisTitle ?? ""} onChange={e => set({ yAxisTitle: e.target.value || undefined })} placeholder="Y-Axis Title" style={{ flex: 1, padding: "4px 6px", borderRadius: 4, border: "1px solid var(--fs-border)", background: "var(--fs-bg)", color: "var(--fs-text)", fontSize: 11 }} />
          </div>
        </div>
        <div>
          <div style={{ fontSize: 11, color: "var(--fs-text-secondary)", marginBottom: 4 }}>Axis Labels</div>
          <div className="flex gap-2 items-center mb-2">
            <span style={{ width: 70, color: "var(--fs-text-secondary)" }}>Font Size</span>
            <input type="number" min={8} max={18} value={chart.axisLabelFontSize ?? 11} onChange={e => set({ axisLabelFontSize: clampAxisLabelFontSize(parseInt(e.target.value)||11) })} style={{ width: 80, padding: "4px 6px", borderRadius: 4, border: "1px solid var(--fs-border)", background: "var(--fs-bg)", color: "var(--fs-text)" }} />
          </div>
          <div className="flex gap-2 items-center mb-2">
            <span style={{ width: 70, color: "var(--fs-text-secondary)" }}>Color</span>
            <input type="color" value={chart.axisLabelColor ?? "#888888"} onChange={e => set({ axisLabelColor: e.target.value })} />
          </div>
          <div className="flex gap-2 items-center">
            <span style={{ width: 70, color: "var(--fs-text-secondary)" }}>Rotate X</span>
            <input type="number" min={-90} max={90} value={chart.xAxisLabelRotation ?? 0} onChange={e => set({ xAxisLabelRotation: clampAxisLabelRotation(parseInt(e.target.value)||0) })} style={{ width: 80, padding: "4px 6px", borderRadius: 4, border: "1px solid var(--fs-border)", background: "var(--fs-bg)", color: "var(--fs-text)" }} />
            <span style={{ width: 70, color: "var(--fs-text-secondary)" }}>Rotate Y</span>
            <input type="number" min={-90} max={90} value={chart.yAxisLabelRotation ?? 0} onChange={e => set({ yAxisLabelRotation: clampAxisLabelRotation(parseInt(e.target.value)||0) })} style={{ width: 80, padding: "4px 6px", borderRadius: 4, border: "1px solid var(--fs-border)", background: "var(--fs-bg)", color: "var(--fs-text)" }} />
          </div>
        </div>
      </div>
    </div>
  );
}
