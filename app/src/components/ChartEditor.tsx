import { useState, useCallback } from "react";
import { useSheetStore } from "../store/sheetStore";
import { useDialogA11y } from "../hooks/useDialogA11y";
import { X, BarChart3, LineChart, PieChart, ScatterChart, AreaChart, Radar, Target, Waves, Bubbles, ArrowDownNarrowWide, Combine, CandlestickChart, TrendingDown, LayoutGrid, Donut, Grid3x3 } from "../lib/icons";
import type { ChartType, ChartDefinition } from "../types";
import { parseA1Range, selectionToA1Range } from "../lib/cellUtils";

const CHART_TYPES: { type: ChartType; label: string; icon: typeof BarChart3 }[] = [
  { type: "bar", label: "Bar", icon: BarChart3 },
  { type: "column", label: "Column", icon: BarChart3 },
  { type: "line", label: "Line", icon: LineChart },
  { type: "area", label: "Area", icon: AreaChart },
  { type: "pie", label: "Pie", icon: PieChart },
  { type: "scatter", label: "Scatter", icon: ScatterChart },
  { type: "radar", label: "Radar", icon: Radar },
  { type: "histogram", label: "Histogram", icon: Target },
  { type: "waterfall", label: "Waterfall", icon: Waves },
  { type: "bubble", label: "Bubble", icon: Bubbles },
  { type: "funnel", label: "Funnel", icon: ArrowDownNarrowWide },
  { type: "combo", label: "Combo", icon: Combine },
  { type: "boxplot", label: "Box Plot", icon: CandlestickChart },
  { type: "stock", label: "Stock/OHLC", icon: TrendingDown },
  { type: "treemap", label: "Treemap", icon: LayoutGrid },
  { type: "sunburst", label: "Sunburst", icon: Donut },
  { type: "heatmap", label: "Heatmap", icon: Grid3x3 },
  { type: "column3d", label: "Column 3D", icon: BarChart3 },
  { type: "line3d", label: "Line 3D", icon: LineChart },
  { type: "pie3d", label: "Pie 3D", icon: PieChart },
  { type: "filledMap", label: "Filled Map", icon: LayoutGrid },
];

const LEGEND_POSITIONS: { value: ChartDefinition['legendPosition']; label: string }[] = [
  { value: "top", label: "Top" },
  { value: "bottom", label: "Bottom" },
  { value: "left", label: "Left" },
  { value: "right", label: "Right" },
  { value: "none", label: "Hidden" },
];

interface ChartEditorProps {
  onClose: () => void;
}

export function parseOptionalLabelRange(value: string): { ok: true; range?: ReturnType<typeof parseA1Range> } | { ok: false } {
  if (!value) return { ok: true };
  const range = parseA1Range(value);
  return range ? { ok: true, range } : { ok: false };
}

export function ChartEditor({ onClose }: ChartEditorProps) {
  const addChart = useSheetStore(s => s.addChart);
  const selection = useSheetStore(s => s.selection);
  const { dialogRef, dialogProps } = useDialogA11y(true);

  // Pre-fill data range from current selection
  const defaultRange = selection.ranges.length > 0
    ? selectionToA1Range(selection.ranges[0])
    : selectionToA1Range({ start: selection.active, end: selection.active });

  const [chartType, setChartType] = useState<ChartType>("bar");
  const [title, setTitle] = useState("Chart");
  const [dataRange, setDataRange] = useState(defaultRange);
  const [labelRange, setLabelRange] = useState("");
  const [showLegend, setShowLegend] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  const [legendPosition, setLegendPosition] = useState<ChartDefinition['legendPosition']>("bottom");
  const [showDataLabels, setShowDataLabels] = useState(false);
  const [xAxisTitle, setXAxisTitle] = useState("");
  const [yAxisTitle, setYAxisTitle] = useState("");

  const hasAxes = chartType !== "pie" && chartType !== "treemap" && chartType !== "sunburst";

  const handleCreate = useCallback(() => {
    const parsed = parseA1Range(dataRange);
    if (!parsed) return;

    const labelResult = parseOptionalLabelRange(labelRange);
    if (!labelResult.ok) return;
    const labelParsed = labelResult.range;

    const chart: ChartDefinition = {
      id: `chart_${Date.now()}`,
      type: chartType,
      title,
      labelRange: labelParsed ?? undefined,
      dataRanges: [parsed],
      position: { x: 100, y: 50 },
      size: { width: 400, height: 280 },
      showLegend,
      showGridLines: showGrid,
      legendPosition,
      showDataLabels,
      xAxisTitle: xAxisTitle || undefined,
      yAxisTitle: yAxisTitle || undefined,
    };

    addChart(chart);
    onClose();
  }, [chartType, title, dataRange, labelRange, showLegend, showGrid, legendPosition, showDataLabels, xAxisTitle, yAxisTitle, addChart, onClose]);

  const inputStyle = {
    width: "100%",
    padding: "4px 8px",
    borderRadius: 4,
    border: "1px solid var(--fs-border)",
    background: "var(--fs-bg)",
    color: "var(--fs-text)",
    fontSize: 12,
    outline: "none",
  };

  const labelStyle = { fontSize: 11, color: "var(--fs-text-secondary)", marginBottom: 4, display: "block" as const };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: "rgba(0,0,0,0.5)" }}>
      <div
        ref={dialogRef}
        {...dialogProps}
        aria-label="Insert Chart"
        className="rounded-lg shadow-2xl"
        style={{
          width: 440,
          maxHeight: "90vh",
          overflowY: "auto",
          background: "var(--fs-bg-secondary)",
          border: "1px solid var(--fs-border)",
          color: "var(--fs-text)",
        }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3" style={{ borderBottom: "1px solid var(--fs-border)" }}>
          <span style={{ fontSize: 14, fontWeight: 600 }}>Insert Chart</span>
          <button onClick={onClose} aria-label="Close" style={{ background: "none", border: "none", color: "var(--fs-text-muted)", cursor: "pointer" }}>
            <X size={16} />
          </button>
        </div>

        <div className="p-4 flex flex-col gap-3">
          {/* Chart type picker */}
          <div>
            <label style={labelStyle}>Chart Type</label>
            <div className="flex gap-1 flex-wrap">
              {CHART_TYPES.map(ct => {
                const Icon = ct.icon;
                return (
                  <button
                    key={ct.type}
                    onClick={() => setChartType(ct.type)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 4,
                      padding: "4px 10px",
                      borderRadius: 4,
                      border: chartType === ct.type ? "1px solid var(--fs-accent)" : "1px solid var(--fs-border)",
                      background: chartType === ct.type ? "var(--fs-accent-bg, rgba(99,102,241,0.15))" : "transparent",
                      color: chartType === ct.type ? "var(--fs-accent)" : "var(--fs-text-secondary)",
                      cursor: "pointer",
                      fontSize: 11,
                    }}
                  >
                    <Icon size={14} />
                    {ct.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Title */}
          <div>
            <label style={labelStyle}>Title</label>
            <input aria-label="Chart title" value={title} onChange={e => setTitle(e.target.value)} style={inputStyle} />
          </div>

          {/* Data Range */}
          <div>
            <label style={labelStyle}>Data Range (e.g. A1:A10)</label>
            <input value={dataRange} onChange={e => setDataRange(e.target.value)} placeholder="A1:A10" style={inputStyle} />
          </div>

          {/* Label Range */}
          <div>
            <label style={labelStyle}>Label Range (optional, e.g. B1:B10)</label>
            <input value={labelRange} onChange={e => setLabelRange(e.target.value)} placeholder="B1:B10" style={inputStyle} />
          </div>

          {/* Axis Titles */}
          {hasAxes && (
            <div className="flex gap-2">
              <div style={{ flex: 1 }}>
                <label style={labelStyle}>X-Axis Title</label>
                <input value={xAxisTitle} onChange={e => setXAxisTitle(e.target.value)} placeholder="e.g., Time Period" style={inputStyle} />
              </div>
              <div style={{ flex: 1 }}>
                <label style={labelStyle}>Y-Axis Title</label>
                <input value={yAxisTitle} onChange={e => setYAxisTitle(e.target.value)} placeholder="e.g., Amount ($)" style={inputStyle} />
              </div>
            </div>
          )}

          {/* Legend Position */}
          <div>
            <label style={labelStyle}>Legend Position</label>
            <div className="flex gap-1">
              {LEGEND_POSITIONS.map(pos => (
                <button
                  key={pos.value}
                  onClick={() => setLegendPosition(pos.value)}
                  style={{
                    padding: "3px 10px",
                    borderRadius: 4,
                    border: legendPosition === pos.value ? "1px solid var(--fs-accent)" : "1px solid var(--fs-border)",
                    background: legendPosition === pos.value ? "var(--fs-accent-bg, rgba(99,102,241,0.15))" : "transparent",
                    color: legendPosition === pos.value ? "var(--fs-accent)" : "var(--fs-text-secondary)",
                    cursor: "pointer",
                    fontSize: 11,
                  }}
                >
                  {pos.label}
                </button>
              ))}
            </div>
          </div>

          {/* Options */}
          <div className="flex gap-4">
            <label className="flex items-center gap-1" style={{ fontSize: 11, color: "var(--fs-text-secondary)", cursor: "pointer" }}>
              <input type="checkbox" checked={showLegend} onChange={e => setShowLegend(e.target.checked)} />
              Legend
            </label>
            <label className="flex items-center gap-1" style={{ fontSize: 11, color: "var(--fs-text-secondary)", cursor: "pointer" }}>
              <input type="checkbox" checked={showGrid} onChange={e => setShowGrid(e.target.checked)} />
              Grid Lines
            </label>
            <label className="flex items-center gap-1" style={{ fontSize: 11, color: "var(--fs-text-secondary)", cursor: "pointer" }}>
              <input type="checkbox" checked={showDataLabels} onChange={e => setShowDataLabels(e.target.checked)} />
              Data Labels
            </label>
          </div>

          {/* Buttons */}
          <div className="flex justify-end gap-2 pt-2">
            <button
              onClick={onClose}
              style={{
                padding: "6px 16px",
                borderRadius: 4,
                border: "1px solid var(--fs-border)",
                background: "transparent",
                color: "var(--fs-text-secondary)",
                cursor: "pointer",
                fontSize: 12,
              }}
            >
              Cancel
            </button>
            <button
              onClick={handleCreate}
              disabled={!parseA1Range(dataRange)}
              style={{
                padding: "6px 16px",
                borderRadius: 4,
                border: "none",
                background: parseA1Range(dataRange) ? "var(--fs-accent)" : "var(--fs-border)",
                color: parseA1Range(dataRange) ? "var(--fs-accent-foreground)" : "var(--fs-text-muted)",
                cursor: parseA1Range(dataRange) ? "pointer" : "default",
                fontSize: 12,
                fontWeight: 600,
              }}
            >
              Insert Chart
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
