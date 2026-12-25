import { useCallback, useState } from "react";
import type { ChartDefinition, ChartType, Selection } from "../types";
import { useSheetStore } from "../store/sheetStore";
import { cellKey } from "../lib/cellUtils";
import { X } from "../lib/icons";
import ChartPanel from './ChartPanel';

// ─── Default chart palette ────────────────────────────────

// FluxSheets categorical palette — leads with the jade-green identity, then a
// sophisticated warm/earth/teal set (deliberately not the generic blue→purple ramp).
const PALETTE = [
  "#16a06d", "#0d9488", "#d97706", "#c2683f", "#7c5295",
  "#5b7083", "#b7902e", "#b3446c", "#6b8e23", "#8a5a3c",
];

function getThemeColors(theme?: string, fallback?: string[]) {
  if (fallback && fallback.length) return fallback;
  switch ((theme||'default').toLowerCase()) {
    case 'monochrome': return ['#111827','#374151','#4b5563','#6b7280','#9ca3af','#d1d5db'];
    case 'warm': return ['#ff6b6b','#f59e0b','#fb923c','#f97316','#ef4444','#b45309'];
    case 'cool': return ['#3b82f6','#06b6d4','#10b981','#14b8a6','#22c55e','#0ea5e9'];
    case 'corporate': return ['#1e3a5f','#3d5a80','#5390d9','#7ec8e3','#48bfe3','#64dfdf'];
    default: return PALETTE;
  }
}


// ─── Data extraction ──────────────────────────────────────

function extractRangeValues(range: Selection): number[] {
  const store = useSheetStore.getState();
  const sheet = store.activeSheet();
  const vals: number[] = [];
  for (let r = range.start.row; r <= range.end.row; r++) {
    for (let c = range.start.col; c <= range.end.col; c++) {
      const cell = sheet.cells.get(cellKey(r, c));
      const v = cell?.computedValue ?? cell?.value;
      vals.push(typeof v === "number" ? v : parseFloat(String(v)) || 0);
    }
  }
  return vals;
}

function extractRangeLabels(range: Selection): string[] {
  const store = useSheetStore.getState();
  const sheet = store.activeSheet();
  const labels: string[] = [];
  for (let r = range.start.row; r <= range.end.row; r++) {
    for (let c = range.start.col; c <= range.end.col; c++) {
      const cell = sheet.cells.get(cellKey(r, c));
      const v = cell?.computedValue ?? cell?.value;
      labels.push(v != null ? String(v) : `${r + 1}`);
    }
  }
  return labels;
}

// ─── SVG Chart Renderers ──────────────────────────────────

interface ChartData {
  labels: string[];
  series: { name: string; values: number[] }[];
}

function getChartData(chart: ChartDefinition): ChartData {
  const labels = chart.labelRange ? extractRangeLabels(chart.labelRange) : [];
  const series = chart.dataRanges.map((range, i) => ({
    name: chart.seriesNames?.[i] || `Series ${i + 1}`,
    values: extractRangeValues(range),
  }));
  // If no labels, generate numeric indices
  const maxLen = Math.max(...series.map(s => s.values.length), 0);
  if (labels.length === 0) {
    for (let i = 0; i < maxLen; i++) labels.push(String(i + 1));
  }
  return { labels, series };
}

const PADDING = { top: 30, right: 20, bottom: 30, left: 50 };

interface RenderOpts {
  gridStyle?: 'solid' | 'dashed' | 'none';
  axisSize?: number;
  axisColor?: string;
  rotX?: number;
  rotY?: number;
  showDataLabels?: boolean;
  xAxisTitle?: string;
  yAxisTitle?: string;
}

function renderBarChart(data: ChartData, w: number, h: number, colors: string[], showGrid: boolean, opts?: RenderOpts) {
  const extraBottom = opts?.xAxisTitle ? 18 : 0;
  const extraLeft = opts?.yAxisTitle ? 18 : 0;
  const padLeft = PADDING.left + extraLeft;
  const plotW = w - padLeft - PADDING.right;
  const plotH = h - PADDING.top - PADDING.bottom - extraBottom;
  const allVals = data.series.flatMap(s => s.values);
  const maxVal = Math.max(...allVals, 1);
  const n = data.labels.length;
  const seriesCount = data.series.length;
  const groupW = plotW / (n || 1);
  const barW = Math.max(2, (groupW * 0.8) / seriesCount);
  const gap = groupW * 0.1;

  return (
    <g transform={`translate(${padLeft},${PADDING.top})`}>
      {showGrid && Array.from({ length: 5 }, (_, i) => {
        const y = plotH - (plotH * (i + 1)) / 5;
        return <line key={i} x1={0} x2={plotW} y1={y} y2={y} stroke="var(--fs-grid, #333)" strokeWidth={0.5} strokeDasharray={opts?.gridStyle==='dashed'? "3 3": undefined} />;
      })}
      {data.series.map((s, si) =>
        s.values.map((v, vi) => {
          const barH = (v / maxVal) * plotH;
          const x = vi * groupW + gap + si * barW;
          const y = plotH - barH;
          return (<g key={`${si}-${vi}`}><rect x={x} y={y} width={barW} height={barH} fill={colors[si % colors.length]} rx={1} opacity={0.85} />{opts?.showDataLabels && <text x={x + barW/2} y={y - 4} textAnchor="middle" fill={opts?.axisColor ?? "#ccc"} fontSize={(opts?.axisSize ?? 9) - 1}>{v}</text>}</g>);
        })
      )}
      {/* X axis labels */}
      {data.labels.map((l, i) => (
        <text key={i} x={i * groupW + groupW / 2} y={plotH + 16} textAnchor="middle" fill={opts?.axisColor ?? "var(--fs-text-2, #888)"} fontSize={opts?.axisSize ?? 9} transform={`rotate(${opts?.rotX ?? 0}, ${i * groupW + groupW / 2}, ${plotH + 16})`}>{l.slice(0, 8)}</text>
      ))}
      {/* Y axis labels */}
      {Array.from({ length: 5 }, (_, i) => {
        const val = (maxVal * (i + 1)) / 5;
        const y = plotH - (plotH * (i + 1)) / 5;
        return <text key={i} x={-6} y={y + 3} textAnchor="end" fill={opts?.axisColor ?? "var(--fs-text-2, #888)"} fontSize={opts?.axisSize ?? 9} transform={`rotate(${opts?.rotY ?? 0}, ${-6}, ${y + 3})`}>{val >= 1000 ? `${(val / 1000).toFixed(1)}k` : val.toFixed(val < 10 ? 1 : 0)}</text>;
      })}
      {/* X-Axis Title */}
      {opts?.xAxisTitle && <text x={plotW / 2} y={plotH + 28 + extraBottom * 0.3} textAnchor="middle" fill={opts.axisColor ?? "var(--fs-text-2, #888)"} fontSize={10} fontWeight="600">{opts.xAxisTitle}</text>}
      {/* Y-Axis Title */}
      {opts?.yAxisTitle && <text x={-padLeft + 10} y={plotH / 2} textAnchor="middle" fill={opts.axisColor ?? "var(--fs-text-2, #888)"} fontSize={10} fontWeight="600" transform={`rotate(-90, ${-padLeft + 10}, ${plotH / 2})`}>{opts.yAxisTitle}</text>}
    </g>
  );
}

function renderLineChart(data: ChartData, w: number, h: number, colors: string[], showGrid: boolean, opts?: RenderOpts) {
  const extraBottom = opts?.xAxisTitle ? 18 : 0;
  const extraLeft = opts?.yAxisTitle ? 18 : 0;
  const padLeft = PADDING.left + extraLeft;
  const plotW = w - padLeft - PADDING.right;
  const plotH = h - PADDING.top - PADDING.bottom - extraBottom;
  const allVals = data.series.flatMap(s => s.values);
  const maxVal = Math.max(...allVals, 1);
  const n = data.labels.length;

  return (
    <g transform={`translate(${padLeft},${PADDING.top})`}>
      {showGrid && Array.from({ length: 5 }, (_, i) => {
        const y = plotH - (plotH * (i + 1)) / 5;
        return <line key={i} x1={0} x2={plotW} y1={y} y2={y} stroke="var(--fs-grid, #333)" strokeWidth={0.5} strokeDasharray={opts?.gridStyle==='dashed'? "3 3": undefined} />;
      })}
      {data.series.map((s, si) => {
        const points = s.values.map((v, vi) => {
          const x = n > 1 ? (vi / (n - 1)) * plotW : plotW / 2;
          const y = plotH - (v / maxVal) * plotH;
          return `${x},${y}`;
        }).join(" ");
        return (
          <g key={si}>
            <polyline points={points} fill="none" stroke={colors[si % colors.length]} strokeWidth={2} />
            {s.values.map((v, vi) => {
              const x = n > 1 ? (vi / (n - 1)) * plotW : plotW / 2;
              const y = plotH - (v / maxVal) * plotH;
              return <g key={vi}><circle cx={x} cy={y} r={3} fill={colors[si % colors.length]} />{opts?.showDataLabels && <text x={x} y={y - 8} textAnchor="middle" fill={opts.axisColor ?? "#ccc"} fontSize={(opts.axisSize ?? 9) - 1}>{v}</text>}</g>;
            })}
          </g>
        );
      })}
      {data.labels.map((l, i) => (
        <text key={i} x={n > 1 ? (i / (n - 1)) * plotW : plotW / 2} y={plotH + 16} textAnchor="middle" fill={opts?.axisColor ?? "var(--fs-text-2, #888)"} fontSize={opts?.axisSize ?? 9}>{l.slice(0, 8)}</text>
      ))}
      {Array.from({ length: 5 }, (_, i) => {
        const val = (maxVal * (i + 1)) / 5;
        const y = plotH - (plotH * (i + 1)) / 5;
        return <text key={i} x={-6} y={y + 3} textAnchor="end" fill={opts?.axisColor ?? "var(--fs-text-2, #888)"} fontSize={opts?.axisSize ?? 9}>{val >= 1000 ? `${(val / 1000).toFixed(1)}k` : val.toFixed(val < 10 ? 1 : 0)}</text>;
      })}
      {opts?.xAxisTitle && <text x={plotW / 2} y={plotH + 28 + extraBottom * 0.3} textAnchor="middle" fill={opts.axisColor ?? "var(--fs-text-2, #888)"} fontSize={10} fontWeight="600">{opts.xAxisTitle}</text>}
      {opts?.yAxisTitle && <text x={-padLeft + 10} y={plotH / 2} textAnchor="middle" fill={opts.axisColor ?? "var(--fs-text-2, #888)"} fontSize={10} fontWeight="600" transform={`rotate(-90, ${-padLeft + 10}, ${plotH / 2})`}>{opts.yAxisTitle}</text>}
    </g>
  );
}

function renderAreaChart(data: ChartData, w: number, h: number, colors: string[], showGrid: boolean, opts?: RenderOpts) {
  const extraBottom = opts?.xAxisTitle ? 18 : 0;
  const extraLeft = opts?.yAxisTitle ? 18 : 0;
  const padLeft = PADDING.left + extraLeft;
  const plotW = w - padLeft - PADDING.right;
  const plotH = h - PADDING.top - PADDING.bottom - extraBottom;
  const allVals = data.series.flatMap(s => s.values);
  const maxVal = Math.max(...allVals, 1);
  const n = data.labels.length;

  return (
    <g transform={`translate(${padLeft},${PADDING.top})`}>
      {showGrid && Array.from({ length: 5 }, (_, i) => {
        const y = plotH - (plotH * (i + 1)) / 5;
        return <line key={i} x1={0} x2={plotW} y1={y} y2={y} stroke="var(--fs-grid, #333)" strokeWidth={0.5} strokeDasharray={opts?.gridStyle==='dashed'?"3 3":undefined} />;
      })}
      {data.series.map((s, si) => {
        const points = s.values.map((v, vi) => {
          const x = n > 1 ? (vi / (n - 1)) * plotW : plotW / 2;
          const y = plotH - (v / maxVal) * plotH;
          return `${x},${y}`;
        });
        const areaPath = `M${points[0]} ${points.join(" L")} L${points[points.length - 1].split(",")[0]},${plotH} L${points[0].split(",")[0]},${plotH} Z`;
        return (
          <g key={si}>
            <path d={areaPath} fill={colors[si % colors.length]} opacity={0.2} />
            <polyline points={points.join(" ")} fill="none" stroke={colors[si % colors.length]} strokeWidth={2} />
          </g>
        );
      })}
      {data.labels.map((l, i) => (
        <text key={i} x={n > 1 ? (i / (n - 1)) * plotW : plotW / 2} y={plotH + 16} textAnchor="middle" fill={opts?.axisColor ?? "var(--fs-text-2, #888)"} fontSize={opts?.axisSize ?? 9}>{l.slice(0, 8)}</text>
      ))}
      {/* Y axis labels */}
      {Array.from({ length: 5 }, (_, i) => {
        const val = (maxVal * (i + 1)) / 5;
        const y = plotH - (plotH * (i + 1)) / 5;
        return <text key={i} x={-6} y={y + 3} textAnchor="end" fill={opts?.axisColor ?? "var(--fs-text-2, #888)"} fontSize={opts?.axisSize ?? 9}>{val >= 1000 ? `${(val / 1000).toFixed(1)}k` : val.toFixed(val < 10 ? 1 : 0)}</text>;
      })}
      {opts?.xAxisTitle && <text x={plotW / 2} y={plotH + 28 + extraBottom * 0.3} textAnchor="middle" fill={opts.axisColor ?? "var(--fs-text-2, #888)"} fontSize={10} fontWeight="600">{opts.xAxisTitle}</text>}
      {opts?.yAxisTitle && <text x={-padLeft + 10} y={plotH / 2} textAnchor="middle" fill={opts.axisColor ?? "var(--fs-text-2, #888)"} fontSize={10} fontWeight="600" transform={`rotate(-90, ${-padLeft + 10}, ${plotH / 2})`}>{opts.yAxisTitle}</text>}
    </g>
  );
}

function renderPieChart(data: ChartData, w: number, h: number, colors: string[]) {
  const cx = w / 2;
  const cy = h / 2;
  const r = Math.min(w, h) / 2 - 30;
  const values = data.series[0]?.values || [];
  const total = values.reduce((a, b) => a + Math.abs(b), 0) || 1;

  let currentAngle = -Math.PI / 2;
  const slices = values.map((v, i) => {
    const angle = (Math.abs(v) / total) * 2 * Math.PI;
    const startAngle = currentAngle;
    currentAngle += angle;
    const endAngle = currentAngle;
    const x1 = cx + r * Math.cos(startAngle);
    const y1 = cy + r * Math.sin(startAngle);
    const x2 = cx + r * Math.cos(endAngle);
    const y2 = cy + r * Math.sin(endAngle);
    const largeArc = angle > Math.PI ? 1 : 0;
    const d = `M${cx},${cy} L${x1},${y1} A${r},${r} 0 ${largeArc},1 ${x2},${y2} Z`;
    return <path key={i} d={d} fill={colors[i % colors.length]} opacity={0.85} stroke="var(--fs-surface-0, #111)" strokeWidth={1} />;
  });

  return (
    <g>
      {slices}
      {/* Labels */}
      {values.map((v, i) => {
        const midAngle = -Math.PI / 2 + values.slice(0, i).reduce((a, b) => a + Math.abs(b), 0) / total * 2 * Math.PI + (Math.abs(v) / total) * Math.PI;
        const lx = cx + (r * 0.65) * Math.cos(midAngle);
        const ly = cy + (r * 0.65) * Math.sin(midAngle);
        const pct = ((Math.abs(v) / total) * 100).toFixed(0);
        return +pct > 3 ? <text key={i} x={lx} y={ly} textAnchor="middle" dominantBaseline="central" fill="white" fontSize={10} fontWeight="bold">{pct}%</text> : null;
      })}
    </g>
  );
}

function renderScatterChart(data: ChartData, w: number, h: number, colors: string[], showGrid: boolean, opts?: RenderOpts) {
  const extraBottom = opts?.xAxisTitle ? 18 : 0;
  const extraLeft = opts?.yAxisTitle ? 18 : 0;
  const padLeft = PADDING.left + extraLeft;
  const plotW = w - padLeft - PADDING.right;
  const plotH = h - PADDING.top - PADDING.bottom - extraBottom;
  // For scatter: first series = X values, second = Y values
  const xVals = data.series[0]?.values || [];
  const yVals = data.series[1]?.values || xVals;
  const minX = Math.min(...xVals, 0);
  const maxX = Math.max(...xVals, 1);
  const minY = Math.min(...yVals, 0);
  const maxY = Math.max(...yVals, 1);
  const rangeX = maxX - minX || 1;
  const rangeY = maxY - minY || 1;

  return (
    <g transform={`translate(${padLeft},${PADDING.top})`}>
      {showGrid && Array.from({ length: 5 }, (_, i) => {
        const y = plotH - (plotH * (i + 1)) / 5;
        return <line key={`h${i}`} x1={0} x2={plotW} y1={y} y2={y} stroke="var(--fs-grid, #333)" strokeWidth={0.5} strokeDasharray={opts?.gridStyle==='dashed'?"3 3":undefined} />;
      })}
      {showGrid && Array.from({ length: 5 }, (_, i) => {
        const x = (plotW * (i + 1)) / 5;
        return <line key={`v${i}`} x1={x} x2={x} y1={0} y2={plotH} stroke="var(--fs-grid, #333)" strokeWidth={0.5} strokeDasharray={opts?.gridStyle==='dashed'?"3 3":undefined} />;
      })}
      {xVals.map((xv, i) => {
        const yv = yVals[i] ?? 0;
        const x = ((xv - minX) / rangeX) * plotW;
        const y = plotH - ((yv - minY) / rangeY) * plotH;
        return (
          <g key={i}>
            <circle cx={x} cy={y} r={4} fill={colors[i % colors.length]} opacity={0.7} />
            {opts?.showDataLabels && <text x={x + 6} y={y - 6} fill={opts.axisColor ?? "#ccc"} fontSize={(opts.axisSize ?? 9) - 1}>({xv},{yv})</text>}
          </g>
        );
      })}
      {/* X axis labels */}
      {Array.from({ length: 5 }, (_, i) => {
        const val = minX + (rangeX * (i + 1)) / 5;
        const x = (plotW * (i + 1)) / 5;
        return <text key={i} x={x} y={plotH + 16} textAnchor="middle" fill={opts?.axisColor ?? "var(--fs-text-2, #888)"} fontSize={opts?.axisSize ?? 9}>{val >= 1000 ? `${(val / 1000).toFixed(1)}k` : val.toFixed(val < 10 ? 1 : 0)}</text>;
      })}
      {/* Y axis labels */}
      {Array.from({ length: 5 }, (_, i) => {
        const val = minY + (rangeY * (i + 1)) / 5;
        const y = plotH - (plotH * (i + 1)) / 5;
        return <text key={i} x={-6} y={y + 3} textAnchor="end" fill={opts?.axisColor ?? "var(--fs-text-2, #888)"} fontSize={opts?.axisSize ?? 9}>{val >= 1000 ? `${(val / 1000).toFixed(1)}k` : val.toFixed(val < 10 ? 1 : 0)}</text>;
      })}
      {opts?.xAxisTitle && <text x={plotW / 2} y={plotH + 28 + extraBottom * 0.3} textAnchor="middle" fill={opts.axisColor ?? "var(--fs-text-2, #888)"} fontSize={10} fontWeight="600">{opts.xAxisTitle}</text>}
      {opts?.yAxisTitle && <text x={-padLeft + 10} y={plotH / 2} textAnchor="middle" fill={opts.axisColor ?? "var(--fs-text-2, #888)"} fontSize={10} fontWeight="600" transform={`rotate(-90, ${-padLeft + 10}, ${plotH / 2})`}>{opts.yAxisTitle}</text>}
    </g>
  );
}

function renderRadarChart(data: ChartData, w: number, h: number, colors: string[], showGrid: boolean, opts?: RenderOpts) {
  const cx = w / 2;
  const cy = h / 2;
  const r = Math.min(w, h) / 2 - 40;
  const axes = data.labels.length || 1;
  const allVals = data.series.flatMap(s => s.values);
  const maxVal = Math.max(...allVals, 1);

  const angleStep = (2 * Math.PI) / axes;
  const getPoint = (index: number, value: number) => {
    const angle = -Math.PI / 2 + index * angleStep;
    const dist = (value / maxVal) * r;
    return { x: cx + dist * Math.cos(angle), y: cy + dist * Math.sin(angle) };
  };

  return (
    <g>
      {/* Grid rings */}
      {showGrid && Array.from({ length: 4 }, (_, i) => {
        const ringR = (r * (i + 1)) / 4;
        const pts = Array.from({ length: axes }, (_, ai) => {
          const angle = -Math.PI / 2 + ai * angleStep;
          return `${cx + ringR * Math.cos(angle)},${cy + ringR * Math.sin(angle)}`;
        }).join(" ");
        return <polygon key={i} points={pts} fill="none" stroke="var(--fs-grid, #333)" strokeWidth={0.5} />;
      })}
      {/* Spokes */}
      {Array.from({ length: axes }, (_, i) => {
        const angle = -Math.PI / 2 + i * angleStep;
        return <line key={i} x1={cx} y1={cy} x2={cx + r * Math.cos(angle)} y2={cy + r * Math.sin(angle)} stroke="var(--fs-grid, #333)" strokeWidth={0.5} />;
      })}
      {/* Data polygons */}
      {data.series.map((s, si) => {
        const pts = s.values.map((v, vi) => {
          const p = getPoint(vi, v);
          return `${p.x},${p.y}`;
        }).join(" ");
        const color = colors[si % colors.length];
        return (
          <g key={si}>
            <polygon points={pts} fill={color} fillOpacity={0.15} stroke={color} strokeWidth={2} />
            {s.values.map((v, vi) => {
              const p = getPoint(vi, v);
              return <circle key={vi} cx={p.x} cy={p.y} r={3} fill={color} />;
            })}
          </g>
        );
      })}
      {/* Axis labels */}
      {data.labels.map((l, i) => {
        const angle = -Math.PI / 2 + i * angleStep;
        const lx = cx + (r + 14) * Math.cos(angle);
        const ly = cy + (r + 14) * Math.sin(angle);
        return <text key={i} x={lx} y={ly} textAnchor="middle" dominantBaseline="central" fill={opts?.axisColor ?? "var(--fs-text-2, #888)"} fontSize={opts?.axisSize ?? 9}>{l.slice(0, 8)}</text>;
      })}
    </g>
  );
}

function renderDonutChart(data: ChartData, w: number, h: number, colors: string[]) {
  const cx = w / 2;
  const cy = h / 2;
  const outerR = Math.min(w, h) / 2 - 30;
  const innerR = outerR * 0.55;
  const values = data.series[0]?.values || [];
  const total = values.reduce((a, b) => a + Math.abs(b), 0) || 1;

  let currentAngle = -Math.PI / 2;
  const slices = values.map((v, i) => {
    const angle = (Math.abs(v) / total) * 2 * Math.PI;
    const startAngle = currentAngle;
    currentAngle += angle;
    const endAngle = currentAngle;
    const x1 = cx + outerR * Math.cos(startAngle);
    const y1 = cy + outerR * Math.sin(startAngle);
    const x2 = cx + outerR * Math.cos(endAngle);
    const y2 = cy + outerR * Math.sin(endAngle);
    const ix1 = cx + innerR * Math.cos(startAngle);
    const iy1 = cy + innerR * Math.sin(startAngle);
    const ix2 = cx + innerR * Math.cos(endAngle);
    const iy2 = cy + innerR * Math.sin(endAngle);
    const largeArc = angle > Math.PI ? 1 : 0;
    const d = `M${x1},${y1} A${outerR},${outerR} 0 ${largeArc},1 ${x2},${y2} L${ix2},${iy2} A${innerR},${innerR} 0 ${largeArc},0 ${ix1},${iy1} Z`;
    return <path key={i} d={d} fill={colors[i % colors.length]} opacity={0.85} stroke="var(--fs-surface-0, #111)" strokeWidth={1} />;
  });

  return (
    <g>
      {slices}
      {values.map((v, i) => {
        const midAngle = -Math.PI / 2 + values.slice(0, i).reduce((a, b) => a + Math.abs(b), 0) / total * 2 * Math.PI + (Math.abs(v) / total) * Math.PI;
        const midR = (outerR + innerR) / 2;
        const lx = cx + midR * Math.cos(midAngle);
        const ly = cy + midR * Math.sin(midAngle);
        const pct = ((Math.abs(v) / total) * 100).toFixed(0);
        return +pct > 3 ? <text key={i} x={lx} y={ly} textAnchor="middle" dominantBaseline="central" fill="white" fontSize={10} fontWeight="bold">{pct}%</text> : null;
      })}
    </g>
  );
}

function renderStackedBarChart(data: ChartData, w: number, h: number, colors: string[], showGrid: boolean, horizontal: boolean, opts?: RenderOpts) {
  const padLeft = PADDING.left + (opts?.yAxisTitle ? 18 : 0);
  const plotW = w - padLeft - PADDING.right;
  const plotH = h - PADDING.top - PADDING.bottom - (opts?.xAxisTitle ? 18 : 0);
  const n = data.labels.length;

  // Calculate stacked totals per category
  const totals = Array.from({ length: n }, (_, vi) =>
    data.series.reduce((sum, s) => sum + Math.abs(s.values[vi] ?? 0), 0)
  );
  const maxTotal = Math.max(...totals, 1);

  if (horizontal) {
    const barH = Math.max(2, (plotH / (n || 1)) * 0.7);
    const gap = (plotH / (n || 1)) * 0.15;
    return (
      <g transform={`translate(${padLeft},${PADDING.top})`}>
        {showGrid && Array.from({ length: 5 }, (_, i) => {
          const x = (plotW * (i + 1)) / 5;
          return <line key={i} x1={x} x2={x} y1={0} y2={plotH} stroke="var(--fs-grid, #333)" strokeWidth={0.5} />;
        })}
        {data.labels.map((l, vi) => {
          let cumX = 0;
          return (
            <g key={vi}>
              {data.series.map((s, si) => {
                const val = Math.abs(s.values[vi] ?? 0);
                const barW = (val / maxTotal) * plotW;
                const x = cumX;
                cumX += barW;
                const y = vi * (plotH / n) + gap;
                return <rect key={si} x={x} y={y} width={barW} height={barH} fill={colors[si % colors.length]} rx={1} opacity={0.85} />;
              })}
              <text x={-4} y={vi * (plotH / n) + gap + barH / 2} textAnchor="end" dominantBaseline="central" fill={opts?.axisColor ?? "var(--fs-text-2, #888)"} fontSize={opts?.axisSize ?? 9}>{l.slice(0, 8)}</text>
            </g>
          );
        })}
      </g>
    );
  }

  // Vertical stacked
  const groupW = plotW / (n || 1);
  const barW = Math.max(2, groupW * 0.7);
  const gap = groupW * 0.15;
  return (
    <g transform={`translate(${padLeft},${PADDING.top})`}>
      {showGrid && Array.from({ length: 5 }, (_, i) => {
        const y = plotH - (plotH * (i + 1)) / 5;
        return <line key={i} x1={0} x2={plotW} y1={y} y2={y} stroke="var(--fs-grid, #333)" strokeWidth={0.5} />;
      })}
      {data.labels.map((l, vi) => {
        let cumH = 0;
        return (
          <g key={vi}>
            {data.series.map((s, si) => {
              const val = Math.abs(s.values[vi] ?? 0);
              const segH = (val / maxTotal) * plotH;
              const y = plotH - cumH - segH;
              cumH += segH;
              const x = vi * groupW + gap;
              return <rect key={si} x={x} y={y} width={barW} height={segH} fill={colors[si % colors.length]} rx={1} opacity={0.85} />;
            })}
            <text x={vi * groupW + groupW / 2} y={plotH + 16} textAnchor="middle" fill={opts?.axisColor ?? "var(--fs-text-2, #888)"} fontSize={opts?.axisSize ?? 9}>{l.slice(0, 8)}</text>
          </g>
        );
      })}
      {Array.from({ length: 5 }, (_, i) => {
        const val = (maxTotal * (i + 1)) / 5;
        const y = plotH - (plotH * (i + 1)) / 5;
        return <text key={i} x={-6} y={y + 3} textAnchor="end" fill={opts?.axisColor ?? "var(--fs-text-2, #888)"} fontSize={opts?.axisSize ?? 9}>{val >= 1000 ? `${(val / 1000).toFixed(1)}k` : val.toFixed(val < 10 ? 1 : 0)}</text>;
      })}
    </g>
  );
}

function renderRadarFilledChart(data: ChartData, w: number, h: number, colors: string[], showGrid: boolean, opts?: RenderOpts) {
  const cx = w / 2;
  const cy = h / 2;
  const r = Math.min(w, h) / 2 - 40;
  const axes = data.labels.length || 1;
  const allVals = data.series.flatMap(s => s.values);
  const maxVal = Math.max(...allVals, 1);

  const angleStep = (2 * Math.PI) / axes;
  const getPoint = (index: number, value: number) => {
    const angle = -Math.PI / 2 + index * angleStep;
    const dist = (value / maxVal) * r;
    return { x: cx + dist * Math.cos(angle), y: cy + dist * Math.sin(angle) };
  };

  return (
    <g>
      {showGrid && Array.from({ length: 4 }, (_, i) => {
        const ringR = (r * (i + 1)) / 4;
        const pts = Array.from({ length: axes }, (_, ai) => {
          const angle = -Math.PI / 2 + ai * angleStep;
          return `${cx + ringR * Math.cos(angle)},${cy + ringR * Math.sin(angle)}`;
        }).join(" ");
        return <polygon key={i} points={pts} fill="none" stroke="var(--fs-grid, #333)" strokeWidth={0.5} />;
      })}
      {Array.from({ length: axes }, (_, i) => {
        const angle = -Math.PI / 2 + i * angleStep;
        return <line key={i} x1={cx} y1={cy} x2={cx + r * Math.cos(angle)} y2={cy + r * Math.sin(angle)} stroke="var(--fs-grid, #333)" strokeWidth={0.5} />;
      })}
      {data.series.map((s, si) => {
        const pts = s.values.map((v, vi) => {
          const p = getPoint(vi, v);
          return `${p.x},${p.y}`;
        }).join(" ");
        const color = colors[si % colors.length];
        return <polygon key={si} points={pts} fill={color} fillOpacity={0.45} stroke={color} strokeWidth={2} />;
      })}
      {data.labels.map((l, i) => {
        const angle = -Math.PI / 2 + i * angleStep;
        const lx = cx + (r + 14) * Math.cos(angle);
        const ly = cy + (r + 14) * Math.sin(angle);
        return <text key={i} x={lx} y={ly} textAnchor="middle" dominantBaseline="central" fill={opts?.axisColor ?? "var(--fs-text-2, #888)"} fontSize={opts?.axisSize ?? 9}>{l.slice(0, 8)}</text>;
      })}
    </g>
  );
}

function renderHistogramChart(data: ChartData, w: number, h: number, colors: string[], showGrid: boolean, opts?: RenderOpts) {
  const plotW = w - PADDING.left - PADDING.right;
  const plotH = h - PADDING.top - PADDING.bottom;
  const values = data.series[0]?.values || [];

  // Create frequency bins
  const minVal = Math.min(...values, 0);
  const maxVal = Math.max(...values, 1);
  const binCount = Math.max(Math.min(Math.ceil(Math.sqrt(values.length)), 20), 3);
  const binWidth = (maxVal - minVal) / binCount || 1;
  const bins: number[] = new Array(binCount).fill(0);
  for (const v of values) {
    const idx = Math.min(Math.floor((v - minVal) / binWidth), binCount - 1);
    bins[idx]++;
  }
  const maxFreq = Math.max(...bins, 1);
  const barW = plotW / binCount;

  return (
    <g transform={`translate(${PADDING.left},${PADDING.top})`}>
      {showGrid && Array.from({ length: 5 }, (_, i) => {
        const y = plotH - (plotH * (i + 1)) / 5;
        return <line key={i} x1={0} x2={plotW} y1={y} y2={y} stroke="var(--fs-grid, #333)" strokeWidth={0.5} />;
      })}
      {bins.map((freq, i) => {
        const barH = (freq / maxFreq) * plotH;
        const x = i * barW;
        const y = plotH - barH;
        return <rect key={i} x={x} y={y} width={barW} height={barH} fill={colors[0]} opacity={0.85} stroke="var(--fs-surface-0, #111)" strokeWidth={0.5} />;
      })}
      {/* X axis labels (bin edges) */}
      {bins.map((_, i) => {
        const val = minVal + i * binWidth;
        return (
          <text key={i} x={i * barW + barW / 2} y={plotH + 16} textAnchor="middle" fill={opts?.axisColor ?? "var(--fs-text-2, #888)"} fontSize={opts?.axisSize ?? 9}>
            {val >= 1000 ? `${(val / 1000).toFixed(1)}k` : val.toFixed(val < 10 ? 1 : 0)}
          </text>
        );
      })}
      {/* Y axis labels (frequency) */}
      {Array.from({ length: 5 }, (_, i) => {
        const val = (maxFreq * (i + 1)) / 5;
        const y = plotH - (plotH * (i + 1)) / 5;
        return <text key={i} x={-6} y={y + 3} textAnchor="end" fill={opts?.axisColor ?? "var(--fs-text-2, #888)"} fontSize={opts?.axisSize ?? 9}>{Math.round(val)}</text>;
      })}
    </g>
  );
}

function renderWaterfallChart(data: ChartData, w: number, h: number, _colors: string[], showGrid: boolean, opts?: RenderOpts) {
  const plotW = w - PADDING.left - PADDING.right;
  const plotH = h - PADDING.top - PADDING.bottom;
  const values = data.series[0]?.values || [];
  const n = values.length || 1;

  // Calculate cumulative positions
  const cumulative: number[] = [];
  let running = 0;
  for (const v of values) {
    cumulative.push(running);
    running += v;
  }

  const allPositions = [...cumulative, running];
  const minPos = Math.min(...allPositions);
  const maxPos = Math.max(...allPositions);
  const range = maxPos - minPos || 1;

  const barW = Math.max(2, (plotW / n) * 0.7);
  const gap = (plotW / n) * 0.15;

  const toY = (val: number) => plotH - ((val - minPos) / range) * plotH;

  return (
    <g transform={`translate(${PADDING.left},${PADDING.top})`}>
      {showGrid && Array.from({ length: 5 }, (_, i) => {
        const y = plotH - (plotH * (i + 1)) / 5;
        return <line key={i} x1={0} x2={plotW} y1={y} y2={y} stroke="var(--fs-grid, #333)" strokeWidth={0.5} />;
      })}
      {/* Zero line */}
      {minPos < 0 && <line x1={0} x2={plotW} y1={toY(0)} y2={toY(0)} stroke="var(--fs-text-2, #888)" strokeWidth={1} strokeDasharray="3,3" />}
      {values.map((v, i) => {
        const start = cumulative[i];
        const end = start + v;
        const top = Math.min(start, end);
        const bottom = Math.max(start, end);
        const x = i * (plotW / n) + gap;
        const yTop = toY(bottom);
        const yBottom = toY(top);
        const barH = Math.max(1, yBottom - yTop);
        const fill = v >= 0 ? "#10b981" : "#f43f5e";
        return (
          <g key={i}>
            <rect x={x} y={yTop} width={barW} height={barH} fill={fill} opacity={0.85} rx={1} />
            {/* Connector line to next bar */}
            {i < values.length - 1 && (
              <line x1={x + barW} x2={(i + 1) * (plotW / n) + gap} y1={toY(end)} y2={toY(end)} stroke="var(--fs-text-2, #888)" strokeWidth={0.5} strokeDasharray="2,2" />
            )}
          </g>
        );
      })}
      {/* X axis labels */}
      {data.labels.map((l, i) => (
        <text key={i} x={i * (plotW / n) + (plotW / n) / 2} y={plotH + 16} textAnchor="middle" fill={opts?.axisColor ?? "var(--fs-text-2, #888)"} fontSize={opts?.axisSize ?? 9}>{l.slice(0, 8)}</text>
      ))}
      {/* Y axis labels */}
      {Array.from({ length: 5 }, (_, i) => {
        const val = minPos + (range * (i + 1)) / 5;
        const y = plotH - (plotH * (i + 1)) / 5;
        return <text key={i} x={-6} y={y + 3} textAnchor="end" fill={opts?.axisColor ?? "var(--fs-text-2, #888)"} fontSize={opts?.axisSize ?? 9}>{val >= 1000 ? `${(val / 1000).toFixed(1)}k` : val.toFixed(val < 10 ? 1 : 0)}</text>;
      })}
    </g>
  );
}

function renderBubbleChart(data: ChartData, w: number, h: number, colors: string[], showGrid: boolean, opts?: RenderOpts) {
  const plotW = w - PADDING.left - PADDING.right;
  const plotH = h - PADDING.top - PADDING.bottom;
  // Series 0 = X, Series 1 = Y, Series 2 = radius dimension
  const xVals = data.series[0]?.values || [];
  const yVals = data.series[1]?.values || xVals;
  const rVals = data.series[2]?.values || xVals.map(() => 1);
  const maxX = Math.max(...xVals, 1);
  const maxY = Math.max(...yVals, 1);
  const maxR = Math.max(...rVals, 1);
  const maxBubbleR = Math.min(plotW, plotH) * 0.08;

  return (
    <g transform={`translate(${PADDING.left},${PADDING.top})`}>
      {showGrid && Array.from({ length: 5 }, (_, i) => {
        const y = plotH - (plotH * (i + 1)) / 5;
        return <line key={i} x1={0} x2={plotW} y1={y} y2={y} stroke="var(--fs-grid, #333)" strokeWidth={0.5} />;
      })}
      {xVals.map((xv, i) => {
        const yv = yVals[i] ?? 0;
        const rv = rVals[i] ?? 1;
        const x = (xv / maxX) * plotW;
        const y = plotH - (yv / maxY) * plotH;
        const bubbleR = Math.max(3, (rv / maxR) * maxBubbleR);
        return <circle key={i} cx={x} cy={y} r={bubbleR} fill={colors[i % colors.length]} opacity={0.6} stroke={colors[i % colors.length]} strokeWidth={1} />;
      })}
      {/* Y axis labels */}
      {Array.from({ length: 5 }, (_, i) => {
        const val = (maxY * (i + 1)) / 5;
        const y = plotH - (plotH * (i + 1)) / 5;
        return <text key={i} x={-6} y={y + 3} textAnchor="end" fill={opts?.axisColor ?? "var(--fs-text-2, #888)"} fontSize={opts?.axisSize ?? 9}>{val >= 1000 ? `${(val / 1000).toFixed(1)}k` : val.toFixed(val < 10 ? 1 : 0)}</text>;
      })}
    </g>
  );
}

function renderFunnelChart(data: ChartData, w: number, h: number, colors: string[], showGrid: boolean, opts?: RenderOpts) {
  const plotW = w - PADDING.left - PADDING.right;
  const plotH = h - PADDING.top - PADDING.bottom;
  const values = data.series[0]?.values || [];
  const n = values.length || 1;
  const maxVal = Math.max(...values, 1);
  const rowH = plotH / n;

  return (
    <g transform={`translate(${PADDING.left},${PADDING.top})`}>
      {showGrid && <line x1={plotW / 2} x2={plotW / 2} y1={0} y2={plotH} stroke="var(--fs-grid, #333)" strokeWidth={0.5} />}
      {values.map((v, i) => {
        const barW = (v / maxVal) * plotW;
        const x = (plotW - barW) / 2;
        const y = i * rowH;
        const barH = rowH * 0.85;
        return (
          <g key={i}>
            <rect x={x} y={y} width={barW} height={barH} fill={colors[i % colors.length]} opacity={0.85} rx={2} />
            <text x={plotW / 2} y={y + barH / 2} textAnchor="middle" dominantBaseline="central" fill="white" fontSize={10} fontWeight="bold">
              {data.labels[i]?.slice(0, 12) || `${v}`}
            </text>
          </g>
        );
      })}
      {/* Right-side value labels */}
      {values.map((v, i) => {
        const barW = (v / maxVal) * plotW;
        const x = (plotW + barW) / 2 + 6;
        const y = i * rowH + (rowH * 0.85) / 2;
        return (
          <text key={i} x={x} y={y} dominantBaseline="central" fill={opts?.axisColor ?? "var(--fs-text-2, #888)"} fontSize={opts?.axisSize ?? 9}>
            {v >= 1000 ? `${(v / 1000).toFixed(1)}k` : v.toFixed(v < 10 ? 1 : 0)}
          </text>
        );
      })}
    </g>
  );
}

export function comboScaleBounds(values: number[]): { min: number; max: number } {
  const min = Math.min(...values);
  const max = Math.max(...values);
  return { min: Number.isFinite(min) ? min : 0, max: Number.isFinite(max) ? max : 1 };
}

export function treemapFractions(values: number[]): number[] {
  const total = values.reduce((sum, value) => sum + Math.abs(value), 0);
  return values.map(value => total > 0 && value !== 0 ? Math.abs(value) / total : 0);
}

function renderComboChart(data: ChartData, w: number, h: number, colors: string[], showGrid: boolean, opts?: RenderOpts) {
  const extraBottom = opts?.xAxisTitle ? 18 : 0;
  const extraLeft = opts?.yAxisTitle ? 18 : 0;
  const padLeft = PADDING.left + extraLeft;
  const plotW = w - padLeft - PADDING.right - 30; // extra space for right Y axis
  const plotH = h - PADDING.top - PADDING.bottom - extraBottom;
  const n = data.labels.length || 1;

  // First series = bars (left Y axis), second series = line (right Y axis)
  const barSeries = data.series[0];
  const lineSeries = data.series[1] || barSeries;
  const barVals = barSeries?.values || [];
  const lineVals = lineSeries?.values || [];
  const barBounds = comboScaleBounds(barVals);
  const lineBounds = comboScaleBounds(lineVals);
  const maxBar = Math.max(0, barBounds.max);
  const minBar = Math.min(0, barBounds.min);
  const maxLine = lineBounds.max;
  const minLine = lineBounds.min;
  const barRange = maxBar - minBar || 1;
  const lineRange = maxLine - minLine || 1;

  const groupW = plotW / n;
  const barW = Math.max(2, groupW * 0.6);
  const gap = groupW * 0.2;

  return (
    <g transform={`translate(${padLeft},${PADDING.top})`}>
      {showGrid && Array.from({ length: 5 }, (_, i) => {
        const y = plotH - (plotH * (i + 1)) / 5;
        return <line key={i} x1={0} x2={plotW} y1={y} y2={y} stroke="var(--fs-grid, #333)" strokeWidth={0.5} strokeDasharray={opts?.gridStyle==='dashed'?"3 3":undefined} />;
      })}
      {/* Bars (first series) */}
      {barVals.map((v, i) => {
        const barH = ((v - minBar) / barRange) * plotH;
        const x = i * groupW + gap;
        const y = plotH - barH;
        return (
          <g key={i}>
            <rect x={x} y={y} width={barW} height={barH} fill={colors[0]} opacity={0.7} rx={1} />
            {opts?.showDataLabels && <text x={x + barW / 2} y={y - 4} textAnchor="middle" fill={colors[0]} fontSize={(opts.axisSize ?? 9) - 1}>{v}</text>}
          </g>
        );
      })}
      {/* Line (second series) */}
      {lineVals.length > 0 && (() => {
        const points = lineVals.map((v, i) => {
          const x = i * groupW + groupW / 2;
          const y = plotH - ((v - minLine) / lineRange) * plotH;
          return `${x},${y}`;
        }).join(" ");
        return (
          <g>
            <polyline points={points} fill="none" stroke={colors[1] || colors[0]} strokeWidth={2.5} />
            {lineVals.map((v, i) => {
              const x = i * groupW + groupW / 2;
              const y = plotH - ((v - minLine) / lineRange) * plotH;
              return (
                <g key={i}>
                  <circle cx={x} cy={y} r={3.5} fill={colors[1] || colors[0]} stroke="var(--fs-surface-0, #111)" strokeWidth={1} />
                  {opts?.showDataLabels && <text x={x} y={y - 8} textAnchor="middle" fill={colors[1] || colors[0]} fontSize={(opts.axisSize ?? 9) - 1}>{v}</text>}
                </g>
              );
            })}
          </g>
        );
      })()}
      {/* X axis labels */}
      {data.labels.map((l, i) => (
        <text key={i} x={i * groupW + groupW / 2} y={plotH + 16} textAnchor="middle" fill={opts?.axisColor ?? "var(--fs-text-2, #888)"} fontSize={opts?.axisSize ?? 9}>{l.slice(0, 8)}</text>
      ))}
      {/* Left Y axis labels (bars) */}
      {Array.from({ length: 5 }, (_, i) => {
        const val = minBar + (barRange * (i + 1)) / 5;
        const y = plotH - (plotH * (i + 1)) / 5;
        return <text key={i} x={-6} y={y + 3} textAnchor="end" fill={colors[0]} fontSize={9}>{val >= 1000 ? `${(val / 1000).toFixed(1)}k` : val.toFixed(val < 10 ? 1 : 0)}</text>;
      })}
      {/* Right Y axis labels (line) */}
      {data.series.length > 1 && Array.from({ length: 5 }, (_, i) => {
        const val = minLine + (lineRange * (i + 1)) / 5;
        const y = plotH - (plotH * (i + 1)) / 5;
        return <text key={i} x={plotW + 6} y={y + 3} textAnchor="start" fill={colors[1] || colors[0]} fontSize={9}>{val >= 1000 ? `${(val / 1000).toFixed(1)}k` : val.toFixed(val < 10 ? 1 : 0)}</text>;
      })}
      {opts?.xAxisTitle && <text x={plotW / 2} y={plotH + 28 + extraBottom * 0.3} textAnchor="middle" fill={opts.axisColor ?? "var(--fs-text-2, #888)"} fontSize={10} fontWeight="600">{opts.xAxisTitle}</text>}
      {opts?.yAxisTitle && <text x={-padLeft + 10} y={plotH / 2} textAnchor="middle" fill={opts.axisColor ?? "var(--fs-text-2, #888)"} fontSize={10} fontWeight="600" transform={`rotate(-90, ${-padLeft + 10}, ${plotH / 2})`}>{opts.yAxisTitle}</text>}
    </g>
  );
}

function renderBoxPlotChart(data: ChartData, w: number, h: number, colors: string[], showGrid: boolean, opts?: RenderOpts) {
  const plotW = w - PADDING.left - PADDING.right;
  const plotH = h - PADDING.top - PADDING.bottom;

  // Each series becomes one box plot: calculate min, Q1, median, Q3, max
  const computeStats = (vals: number[]) => {
    const sorted = [...vals].sort((a, b) => a - b);
    const n = sorted.length;
    if (n === 0) return { min: 0, q1: 0, median: 0, q3: 0, max: 0 };
    const median = n % 2 === 1 ? sorted[Math.floor(n / 2)] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
    const lowerHalf = sorted.slice(0, Math.floor(n / 2));
    const upperHalf = sorted.slice(Math.ceil(n / 2));
    const q1 = lowerHalf.length > 0
      ? (lowerHalf.length % 2 === 1 ? lowerHalf[Math.floor(lowerHalf.length / 2)] : (lowerHalf[lowerHalf.length / 2 - 1] + lowerHalf[lowerHalf.length / 2]) / 2)
      : median;
    const q3 = upperHalf.length > 0
      ? (upperHalf.length % 2 === 1 ? upperHalf[Math.floor(upperHalf.length / 2)] : (upperHalf[upperHalf.length / 2 - 1] + upperHalf[upperHalf.length / 2]) / 2)
      : median;
    return { min: sorted[0], q1, median, q3, max: sorted[n - 1] };
  };

  const allStats = data.series.map(s => computeStats(s.values));
  const globalMin = Math.min(...allStats.map(s => s.min));
  const globalMax = Math.max(...allStats.map(s => s.max));
  const range = globalMax - globalMin || 1;

  const n = allStats.length || 1;
  const groupW = plotW / n;
  const boxW = Math.max(8, groupW * 0.5);

  const toY = (val: number) => plotH - ((val - globalMin) / range) * plotH;

  return (
    <g transform={`translate(${PADDING.left},${PADDING.top})`}>
      {showGrid && Array.from({ length: 5 }, (_, i) => {
        const y = plotH - (plotH * (i + 1)) / 5;
        return <line key={i} x1={0} x2={plotW} y1={y} y2={y} stroke="var(--fs-grid, #333)" strokeWidth={0.5} />;
      })}
      {allStats.map((s, i) => {
        const cx = i * groupW + groupW / 2;
        const x1 = cx - boxW / 2;
        const color = colors[i % colors.length];
        return (
          <g key={i}>
            {/* Whisker: min to Q1 */}
            <line x1={cx} x2={cx} y1={toY(s.min)} y2={toY(s.q1)} stroke={color} strokeWidth={1.5} />
            {/* Min cap */}
            <line x1={cx - boxW / 4} x2={cx + boxW / 4} y1={toY(s.min)} y2={toY(s.min)} stroke={color} strokeWidth={1.5} />
            {/* Box: Q1 to Q3 */}
            <rect x={x1} y={toY(s.q3)} width={boxW} height={toY(s.q1) - toY(s.q3)} fill={color} opacity={0.3} stroke={color} strokeWidth={1.5} rx={1} />
            {/* Median line */}
            <line x1={x1} x2={x1 + boxW} y1={toY(s.median)} y2={toY(s.median)} stroke={color} strokeWidth={2.5} />
            {/* Whisker: Q3 to max */}
            <line x1={cx} x2={cx} y1={toY(s.q3)} y2={toY(s.max)} stroke={color} strokeWidth={1.5} />
            {/* Max cap */}
            <line x1={cx - boxW / 4} x2={cx + boxW / 4} y1={toY(s.max)} y2={toY(s.max)} stroke={color} strokeWidth={1.5} />
          </g>
        );
      })}
      {/* X axis labels — use series names or data labels */}
      {allStats.map((_, i) => {
        const label = data.series[i]?.name || data.labels[i] || `${i + 1}`;
        return (
          <text key={i} x={i * groupW + groupW / 2} y={plotH + 16} textAnchor="middle" fill={opts?.axisColor ?? "var(--fs-text-2, #888)"} fontSize={opts?.axisSize ?? 9}>{label.slice(0, 10)}</text>
        );
      })}
      {/* Y axis labels */}
      {Array.from({ length: 5 }, (_, i) => {
        const val = globalMin + (range * (i + 1)) / 5;
        const y = plotH - (plotH * (i + 1)) / 5;
        return <text key={i} x={-6} y={y + 3} textAnchor="end" fill={opts?.axisColor ?? "var(--fs-text-2, #888)"} fontSize={opts?.axisSize ?? 9}>{val >= 1000 ? `${(val / 1000).toFixed(1)}k` : val.toFixed(val < 10 ? 1 : 0)}</text>;
      })}
    </g>
  );
}

function renderStockChart(data: ChartData, w: number, h: number, _colors: string[], showGrid: boolean, opts?: RenderOpts) {
  const plotW = w - PADDING.left - PADDING.right;
  const plotH = h - PADDING.top - PADDING.bottom;
  // Expects 4 series: Open, High, Low, Close (in that order)
  const openVals = data.series[0]?.values || [];
  const highVals = data.series[1]?.values || openVals;
  const lowVals = data.series[2]?.values || openVals;
  const closeVals = data.series[3]?.values || openVals;
  const n = openVals.length || 1;
  const allVals = [...openVals, ...highVals, ...lowVals, ...closeVals];
  const minVal = Math.min(...allVals, 0);
  const maxVal = Math.max(...allVals, 1);
  const range = maxVal - minVal || 1;
  const candleW = Math.max(3, (plotW / n) * 0.6);
  const groupW = plotW / n;

  const toY = (val: number) => plotH - ((val - minVal) / range) * plotH;

  return (
    <g transform={`translate(${PADDING.left},${PADDING.top})`}>
      {showGrid && Array.from({ length: 5 }, (_, i) => {
        const y = plotH - (plotH * (i + 1)) / 5;
        return <line key={i} x1={0} x2={plotW} y1={y} y2={y} stroke="var(--fs-grid, #333)" strokeWidth={0.5} />;
      })}
      {openVals.map((open, i) => {
        const high = highVals[i] ?? open;
        const low = lowVals[i] ?? open;
        const close = closeVals[i] ?? open;
        const cx = i * groupW + groupW / 2;
        const x = cx - candleW / 2;
        const isUp = close >= open;
        const bodyTop = isUp ? close : open;
        const bodyBottom = isUp ? open : close;
        const fill = isUp ? "#10b981" : "#f43f5e";
        const bodyH = Math.max(1, toY(bodyBottom) - toY(bodyTop));
        return (
          <g key={i}>
            {/* High-low wick */}
            <line x1={cx} x2={cx} y1={toY(high)} y2={toY(low)} stroke={fill} strokeWidth={1} />
            {/* Open-close body */}
            <rect x={x} y={toY(bodyTop)} width={candleW} height={bodyH} fill={fill} opacity={0.9} rx={0.5} />
          </g>
        );
      })}
      {/* X axis labels */}
      {data.labels.map((l, i) => (
        <text key={i} x={i * groupW + groupW / 2} y={plotH + 16} textAnchor="middle" fill={opts?.axisColor ?? "var(--fs-text-2, #888)"} fontSize={opts?.axisSize ?? 9}>{l.slice(0, 8)}</text>
      ))}
      {/* Y axis labels */}
      {Array.from({ length: 5 }, (_, i) => {
        const val = minVal + (range * (i + 1)) / 5;
        const y = plotH - (plotH * (i + 1)) / 5;
        return <text key={i} x={-6} y={y + 3} textAnchor="end" fill={opts?.axisColor ?? "var(--fs-text-2, #888)"} fontSize={opts?.axisSize ?? 9}>{val >= 1000 ? `${(val / 1000).toFixed(1)}k` : val.toFixed(val < 10 ? 1 : 0)}</text>;
      })}
    </g>
  );
}

function renderTreemapChart(data: ChartData, w: number, h: number, colors: string[]) {
  const plotW = w - 10;
  const plotH = h - 10;
  const values = data.series[0]?.values || [];
  const total = values.reduce((a, b) => a + Math.abs(b), 0) || 1;

  // Simple squarified treemap: lay out rectangles proportional to values
  interface TRect { x: number; y: number; w: number; h: number; idx: number; val: number }
  const rects: TRect[] = [];

  // Sort indices by value descending for better layout
  const indices = values.map((v, i) => ({ v: Math.abs(v), i })).sort((a, b) => b.v - a.v);

  // Simple slice-and-dice layout
  let cx = 5, cy = 5, rw = plotW, rh = plotH;
  let remaining = total;
  let horizontal = rw >= rh;

  for (let idx = 0; idx < indices.length; idx++) {
    const { v, i } = indices[idx];
    if (v === 0) continue;
    const fraction = v / remaining;
    remaining -= v;

    if (horizontal) {
      const rectW = rw * fraction;
      rects.push({ x: cx, y: cy, w: Math.max(1, rectW), h: rh, idx: i, val: v });
      cx += rectW;
      rw -= rectW;
    } else {
      const rectH = rh * fraction;
      rects.push({ x: cx, y: cy, w: rw, h: Math.max(1, rectH), idx: i, val: v });
      cy += rectH;
      rh -= rectH;
    }
    horizontal = rw >= rh;
  }

  return (
    <g>
      {rects.map((r, ri) => {
        const label = data.labels[r.idx]?.slice(0, 10) || `${r.val}`;
        const fill = colors[r.idx % colors.length];
        const showLabel = r.w > 30 && r.h > 14;
        return (
          <g key={ri}>
            <rect x={r.x} y={r.y} width={r.w} height={r.h} fill={fill} opacity={0.8} stroke="var(--fs-surface-0, #111)" strokeWidth={1} rx={2} />
            {showLabel && (
              <text x={r.x + r.w / 2} y={r.y + r.h / 2} textAnchor="middle" dominantBaseline="central" fill="white" fontSize={Math.min(11, r.h * 0.4)} fontWeight="bold">
                {label}
              </text>
            )}
          </g>
        );
      })}
    </g>
  );
}

function renderSunburstChart(data: ChartData, w: number, h: number, colors: string[]) {
  const cx = w / 2;
  const cy = h / 2;
  const outerR = Math.min(w, h) / 2 - 20;
  const innerR = outerR * 0.3;

  // If multiple series, inner ring = first series, outer ring = second series
  // If single series, just one ring
  const rings = data.series.length > 1
    ? [
        { values: data.series[0].values, rInner: innerR, rOuter: innerR + (outerR - innerR) * 0.5 },
        { values: data.series[1].values, rInner: innerR + (outerR - innerR) * 0.5 + 2, rOuter: outerR },
      ]
    : [{ values: data.series[0]?.values || [], rInner: innerR, rOuter: outerR }];

  return (
    <g>
      {rings.map((ring, ri) => {
        const total = ring.values.reduce((a, b) => a + Math.abs(b), 0) || 1;
        let currentAngle = -Math.PI / 2;
        return ring.values.map((v, vi) => {
          const angle = (Math.abs(v) / total) * 2 * Math.PI;
          const startAngle = currentAngle;
          currentAngle += angle;
          const endAngle = currentAngle;
          const x1o = cx + ring.rOuter * Math.cos(startAngle);
          const y1o = cy + ring.rOuter * Math.sin(startAngle);
          const x2o = cx + ring.rOuter * Math.cos(endAngle);
          const y2o = cy + ring.rOuter * Math.sin(endAngle);
          const x1i = cx + ring.rInner * Math.cos(endAngle);
          const y1i = cy + ring.rInner * Math.sin(endAngle);
          const x2i = cx + ring.rInner * Math.cos(startAngle);
          const y2i = cy + ring.rInner * Math.sin(startAngle);
          const largeArc = angle > Math.PI ? 1 : 0;
          const d = [
            `M${x1o},${y1o}`,
            `A${ring.rOuter},${ring.rOuter} 0 ${largeArc},1 ${x2o},${y2o}`,
            `L${x1i},${y1i}`,
            `A${ring.rInner},${ring.rInner} 0 ${largeArc},0 ${x2i},${y2i}`,
            "Z",
          ].join(" ");
          const colorIdx = ri === 0 ? vi : vi + (data.series[0]?.values.length || 0);
          return (
            <path key={`${ri}-${vi}`} d={d} fill={colors[colorIdx % colors.length]} opacity={0.85} stroke="var(--fs-surface-0, #111)" strokeWidth={1} />
          );
        });
      })}
      {/* Center label */}
      {data.series.length > 1 && (
        <text x={cx} y={cy} textAnchor="middle" dominantBaseline="central" fill="var(--fs-text-2, #888)" fontSize={10} fontWeight="bold">
          {data.series[0]?.values.reduce((a, b) => a + b, 0).toFixed(0)}
        </text>
      )}
    </g>
  );
}

function renderGaugeChart(_data: ChartData, w: number, h: number, _colors: string[], chart: ChartDefinition): React.ReactNode {
  const cx = w / 2;
  const cy = h * 0.6;
  const r = Math.min(w, h) * 0.4;
  const min = chart.gaugeMin ?? 0;
  const max = chart.gaugeMax ?? 100;
  const value = _data.series[0]?.values[0] ?? 0;
  const range = max - min || 1;

  const zones = chart.gaugeZones ?? [
    { from: min, to: min + range * 0.33, color: '#10b981' },
    { from: min + range * 0.33, to: min + range * 0.66, color: '#f59e0b' },
    { from: min + range * 0.66, to: max, color: '#f43f5e' },
  ];

  // Gauge arc spans from -150deg to +150deg (total 300 deg)
  const startAngle = -150 * (Math.PI / 180);
  const endAngle = 150 * (Math.PI / 180);
  const totalAngle = endAngle - startAngle;
  const valToAngle = (v: number) => startAngle + ((Math.min(Math.max(v, min), max) - min) / range) * totalAngle;

  const arcPath = (a1: number, a2: number, radius: number, thickness: number) => {
    const inner = radius - thickness / 2;
    const outer = radius + thickness / 2;
    const x1o = cx + outer * Math.cos(a1);
    const y1o = cy + outer * Math.sin(a1);
    const x2o = cx + outer * Math.cos(a2);
    const y2o = cy + outer * Math.sin(a2);
    const x2i = cx + inner * Math.cos(a2);
    const y2i = cy + inner * Math.sin(a2);
    const x1i = cx + inner * Math.cos(a1);
    const y1i = cy + inner * Math.sin(a1);
    const large = (a2 - a1) > Math.PI ? 1 : 0;
    return `M${x1o},${y1o} A${outer},${outer} 0 ${large},1 ${x2o},${y2o} L${x2i},${y2i} A${inner},${inner} 0 ${large},0 ${x1i},${y1i} Z`;
  };

  const needleAngle = valToAngle(value);
  const needleLen = r * 0.85;
  const nx = cx + needleLen * Math.cos(needleAngle);
  const ny = cy + needleLen * Math.sin(needleAngle);

  return (
    <g>
      {/* Zone arcs */}
      {zones.map((z, i) => {
        const a1 = valToAngle(z.from);
        const a2 = valToAngle(z.to);
        return <path key={i} d={arcPath(a1, a2, r, 14)} fill={z.color} opacity={0.5} />;
      })}
      {/* Background track */}
      <path d={arcPath(startAngle, endAngle, r, 14)} fill="none" stroke="var(--fs-grid, #333)" strokeWidth={1} />
      {/* Tick marks */}
      {Array.from({ length: 6 }, (_, i) => {
        const v = min + (range * i) / 5;
        const a = valToAngle(v);
        const tx1 = cx + (r + 10) * Math.cos(a);
        const ty1 = cy + (r + 10) * Math.sin(a);
        const tx2 = cx + (r + 16) * Math.cos(a);
        const ty2 = cy + (r + 16) * Math.sin(a);
        return (
          <g key={i}>
            <line x1={tx1} y1={ty1} x2={tx2} y2={ty2} stroke="var(--fs-text-2, #888)" strokeWidth={1} />
            <text x={cx + (r + 24) * Math.cos(a)} y={cy + (r + 24) * Math.sin(a)} textAnchor="middle" dominantBaseline="central" fill="var(--fs-text-2, #888)" fontSize={8}>
              {v >= 1000 ? `${(v / 1000).toFixed(1)}k` : Math.round(v)}
            </text>
          </g>
        );
      })}
      {/* Needle */}
      <line x1={cx} y1={cy} x2={nx} y2={ny} stroke="var(--fs-text-1, #ccc)" strokeWidth={2.5} strokeLinecap="round" />
      <circle cx={cx} cy={cy} r={5} fill="var(--fs-text-1, #ccc)" />
      {/* Value label */}
      <text x={cx} y={cy + r * 0.35} textAnchor="middle" fill="var(--fs-text-1, #ccc)" fontSize={16} fontWeight="bold">
        {value >= 1000 ? `${(value / 1000).toFixed(1)}k` : value.toFixed(value === Math.round(value) ? 0 : 1)}
      </text>
    </g>
  );
}

function renderGanttChart(data: ChartData, w: number, h: number, colors: string[], showGrid: boolean, opts?: RenderOpts): React.ReactNode {
  const plotW = w - PADDING.left - PADDING.right;
  const plotH = h - PADDING.top - PADDING.bottom;
  // Series 0 = start values, Series 1 = duration values
  const starts = data.series[0]?.values ?? [];
  const durations = data.series[1]?.values ?? starts.map(() => 1);
  const n = starts.length || 1;
  const allEnds = starts.map((s, i) => s + (durations[i] ?? 1));
  const minStart = Math.min(...starts, 0);
  const maxEnd = Math.max(...allEnds, 1);
  const range = maxEnd - minStart || 1;
  const rowH = Math.min(plotH / n, 28);
  const barH = rowH * 0.65;

  return (
    <g transform={`translate(${PADDING.left},${PADDING.top})`}>
      {/* Grid */}
      {showGrid && Array.from({ length: 5 }, (_, i) => {
        const x = (plotW * (i + 1)) / 5;
        return <line key={i} x1={x} x2={x} y1={0} y2={n * rowH} stroke="var(--fs-grid, #333)" strokeWidth={0.5} />;
      })}
      {/* Bars */}
      {starts.map((s, i) => {
        const dur = durations[i] ?? 1;
        const x = ((s - minStart) / range) * plotW;
        const bw = Math.max(2, (dur / range) * plotW);
        const y = i * rowH + (rowH - barH) / 2;
        return (
          <g key={i}>
            <rect x={x} y={y} width={bw} height={barH} fill={colors[i % colors.length]} opacity={0.85} rx={3} />
            {/* Label inside bar if fits, else to the right */}
            <text
              x={bw > 50 ? x + bw / 2 : x + bw + 4}
              y={y + barH / 2}
              textAnchor={bw > 50 ? 'middle' : 'start'}
              dominantBaseline="central"
              fill={bw > 50 ? 'white' : 'var(--fs-text-2, #888)'}
              fontSize={9}
              fontWeight={bw > 50 ? 'bold' : 'normal'}
            >
              {(data.labels[i] ?? `Task ${i + 1}`).slice(0, 16)}
            </text>
          </g>
        );
      })}
      {/* Y axis labels (row labels) */}
      {starts.map((_s, i) => (
        <text key={i} x={-4} y={i * rowH + rowH / 2} textAnchor="end" dominantBaseline="central" fill={opts?.axisColor ?? "var(--fs-text-2, #888)"} fontSize={opts?.axisSize ?? 9}>
          {(data.labels[i] ?? `${i + 1}`).slice(0, 10)}
        </text>
      ))}
      {/* X axis labels (time values) */}
      {Array.from({ length: 6 }, (_, i) => {
        const val = minStart + (range * i) / 5;
        const x = (plotW * i) / 5;
        return <text key={i} x={x} y={n * rowH + 14} textAnchor="middle" fill={opts?.axisColor ?? "var(--fs-text-2, #888)"} fontSize={opts?.axisSize ?? 9}>{val >= 1000 ? `${(val / 1000).toFixed(1)}k` : Math.round(val)}</text>;
      })}
    </g>
  );
}

function renderHeatmapChart(data: ChartData, w: number, h: number, _colors: string[], showGrid: boolean) {
  const plotW = w - PADDING.left - PADDING.right;
  const plotH = h - PADDING.top - PADDING.bottom;
  // Treat each series as a row, each value as a column
  const rows = data.series.length || 1;
  const cols = Math.max(...data.series.map(s => s.values.length), 1);
  const cellW = plotW / cols;
  const cellH = plotH / rows;
  const allVals = data.series.flatMap(s => s.values);
  const minVal = Math.min(...allVals, 0);
  const maxVal = Math.max(...allVals, 1);
  const range = maxVal - minVal || 1;

  // Color interpolation: blue (low) -> yellow (mid) -> red (high)
  const heatColor = (v: number): string => {
    const t = (v - minVal) / range;
    if (t < 0.5) {
      const t2 = t * 2;
      const r = Math.round(50 + 205 * t2);
      const g = Math.round(50 + 155 * t2);
      const b = Math.round(200 - 150 * t2);
      return `rgb(${r},${g},${b})`;
    }
    const t2 = (t - 0.5) * 2;
    const r = Math.round(255);
    const g = Math.round(205 - 155 * t2);
    const b = Math.round(50 - 50 * t2);
    return `rgb(${r},${g},${b})`;
  };

  return (
    <g transform={`translate(${PADDING.left},${PADDING.top})`}>
      {data.series.map((s, ri) =>
        s.values.map((v, ci) => (
          <g key={`${ri}-${ci}`}>
            <rect x={ci * cellW} y={ri * cellH} width={cellW} height={cellH} fill={heatColor(v)} stroke={showGrid ? "var(--fs-surface-0, #111)" : "none"} strokeWidth={0.5} />
            {cellW > 25 && cellH > 12 && (
              <text x={ci * cellW + cellW / 2} y={ri * cellH + cellH / 2} textAnchor="middle" dominantBaseline="central" fill={v > (minVal + range * 0.5) ? "#111" : "#eee"} fontSize={Math.min(9, cellH * 0.5)}>
                {v >= 1000 ? `${(v / 1000).toFixed(1)}k` : v.toFixed(v < 10 ? 1 : 0)}
              </text>
            )}
          </g>
        ))
      )}
      {/* Column labels (from data labels) */}
      {data.labels.slice(0, cols).map((l, i) => (
        <text key={i} x={i * cellW + cellW / 2} y={plotH + 14} textAnchor="middle" fill="var(--fs-text-2, #888)" fontSize={8}>{l.slice(0, 6)}</text>
      ))}
      {/* Row labels (from series names) */}
      {data.series.map((s, i) => (
        <text key={i} x={-4} y={i * cellH + cellH / 2} textAnchor="end" dominantBaseline="central" fill="var(--fs-text-2, #888)" fontSize={8}>{s.name.slice(0, 8)}</text>
      ))}
    </g>
  );
}

// ─── Single Chart Component ───────────────────────────────

function ChartView({ chart, onDelete }: { chart: ChartDefinition; onDelete: (id: string) => void }) {
  const { size, position, type, title } = chart;
  const colors = getThemeColors(chart.colorTheme, chart.colors);
  const data = getChartData(chart);
  const w = size.width;
  const h = size.height;
  const [showPanel, setShowPanel] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const updateChart = useSheetStore(s => s.updateChart);
  const axisSize = chart.axisLabelFontSize ?? 9;
  const axisColor = chart.axisLabelColor ?? 'var(--fs-text-2,#888)';
  const rotX = chart.xAxisLabelRotation ?? 0;
  const rotY = chart.yAxisLabelRotation ?? 0;
  const gridStyle = chart.gridLineStyle ?? (chart.showGridLines ? 'solid' : 'none');

  const renderers: Record<ChartType, () => React.ReactNode> = {
    bar: () => renderBarChart(data, w, h, colors, chart.showGridLines, { gridStyle, axisSize, axisColor, rotX, rotY, showDataLabels: chart.showDataLabels }),
    column: () => renderBarChart(data, w, h, colors, chart.showGridLines, { gridStyle, axisSize, axisColor, rotX, rotY, showDataLabels: chart.showDataLabels }),
    line: () => renderLineChart(data, w, h, colors, chart.showGridLines, { gridStyle, axisSize, axisColor, rotX, rotY }),
    area: () => renderAreaChart(data, w, h, colors, chart.showGridLines),
    pie: () => renderPieChart(data, w, h, colors),
    scatter: () => renderScatterChart(data, w, h, colors, chart.showGridLines),
    radar: () => renderRadarChart(data, w, h, colors, chart.showGridLines),
    histogram: () => renderHistogramChart(data, w, h, colors, chart.showGridLines),
    waterfall: () => renderWaterfallChart(data, w, h, colors, chart.showGridLines),
    bubble: () => renderBubbleChart(data, w, h, colors, chart.showGridLines),
    funnel: () => renderFunnelChart(data, w, h, colors, chart.showGridLines),
    combo: () => renderComboChart(data, w, h, colors, chart.showGridLines),
    boxplot: () => renderBoxPlotChart(data, w, h, colors, chart.showGridLines),
    stock: () => renderStockChart(data, w, h, colors, chart.showGridLines),
    treemap: () => renderTreemapChart(data, w, h, colors),
    sunburst: () => renderSunburstChart(data, w, h, colors),
    heatmap: () => renderHeatmapChart(data, w, h, colors, chart.showGridLines),
    bar3d: () => renderBar3DChart(data, w, h, colors, !!chart.showDataLabels),
    pie3d: () => renderPie3DChart(data, w, h, colors, !!chart.showDataLabels),
    surface3d: () => renderSurface3DChart(data, w, h, colors),
    gauge: () => renderGaugeChart(data, w, h, colors, chart),
    gantt: () => renderGanttChart(data, w, h, colors, chart.showGridLines, { gridStyle, axisSize, axisColor, rotX, rotY }),
    donut: () => renderDonutChart(data, w, h, colors),
    columnStacked: () => renderStackedBarChart(data, w, h, colors, chart.showGridLines, false, { gridStyle, axisSize, axisColor, rotX, rotY }),
    barStacked: () => renderStackedBarChart(data, w, h, colors, chart.showGridLines, true, { gridStyle, axisSize, axisColor, rotX, rotY }),
    radarFilled: () => renderRadarFilledChart(data, w, h, colors, chart.showGridLines, { gridStyle, axisSize, axisColor, rotX, rotY }),
    column3d: () => renderColumn3DChart(data, w, h, colors, !!chart.showDataLabels),
    line3d: () => renderLine3DChart(data, w, h, colors, !!chart.showDataLabels),
    filledMap: () => renderFilledMapChart(data, w, h, colors, chart),
  };

  return (
    <div
      className="absolute bg-[var(--fs-surface-1,#1a1a2e)] border border-[var(--fs-grid,#333)] rounded-lg shadow-xl overflow-hidden group"
      style={{ left: position.x, top: position.y, width: w, height: h + 8 }}
    >
      <div className="flex items-center justify-between px-2 py-1 bg-[var(--fs-surface-2,#222)] text-[11px]">
        {editingTitle ? (
          <input
            autoFocus
            defaultValue={title || 'Chart'}
            onBlur={(e)=>{ updateChart(chart.id,{ title: e.target.value }); setEditingTitle(false);} }
            onKeyDown={(e)=>{ if(e.key==='Enter'){ updateChart(chart.id,{ title: (e.target as HTMLInputElement).value }); setEditingTitle(false);} }}
            className="text-[11px] px-1 py-0.5 rounded bg-[var(--fs-surface-1,#1a1a2e)] border border-[var(--fs-grid,#333)] text-[var(--fs-text-1,#ccc)]"
          />
        ) : (
          <span className="text-[var(--fs-text-1,#ccc)] font-medium truncate cursor-text" onClick={()=>setEditingTitle(true)}>{title || 'Chart'}</span>
        )}
        <div className="flex items-center gap-2">
          <button onClick={()=>setShowPanel(s=>!s)} className="opacity-0 group-hover:opacity-100 text-[var(--fs-text-2,#888)] hover:text-[var(--fs-text-1,#ccc)] transition-opacity">?</button>
          <button onClick={() => onDelete(chart.id)} className="opacity-0 group-hover:opacity-100 text-[var(--fs-text-2,#888)] hover:text-red-400 transition-opacity">
            <X size={12} />
          </button>
        </div>
      </div>
      {(() => {
        const legend = (data.series.length>0 && chart.legendPosition !== 'none' && chart.showLegend) ? (
          <div className="flex flex-wrap gap-2 p-2" style={{ color:'var(--fs-text-2,#888)', fontSize:9 }}>
            {data.series.map((s,i)=> (
              <span key={i} className="flex items-center gap-1">
                <span className="inline-block w-2 h-2 rounded-sm" style={{ backgroundColor: colors[i % colors.length] }} />
                {s.name}
              </span>
            ))}
          </div>
        ) : null;
        if(chart.legendPosition==='top') {
          return (
            <div className="flex flex-col">
              {legend}
              <svg width={w} height={h} className="block">{renderers[type]?.() || <text x={w/2} y={h/2} textAnchor="middle" fill="#888">Unsupported chart type</text>}</svg>
            </div>
          );
        } else if(chart.legendPosition==='left' || chart.legendPosition==='right') {
          return (
            <div className="flex" style={{ flexDirection: chart.legendPosition==='left' ? 'row' : 'row-reverse' }}>
              <div style={{ width: 120 }}>{legend}</div>
              <svg width={w-120} height={h} className="block">{renderers[type]?.() || <text x={(w-120)/2} y={h/2} textAnchor="middle" fill="#888">Unsupported chart type</text>}</svg>
            </div>
          );
        }
        return (
          <div className="flex flex-col">
            <svg width={w} height={h} className="block">{renderers[type]?.() || <text x={w/2} y={h/2} textAnchor="middle" fill="#888">Unsupported chart type</text>}</svg>
            {legend}
          </div>
        );
      })()}
      {showPanel && <ChartPanel chart={chart} onClose={()=>setShowPanel(false)} />}
    </div>
  );
}


// ─── Overlay (renders all charts for active sheet) ────────

export default function ChartOverlay() {
  const sheets = useSheetStore(s => s.sheets);
  const activeSheetId = useSheetStore(s => s.activeSheetId);
  const deleteChart = useSheetStore(s => s.deleteChart);

  const sheet = sheets.find(s => s.id === activeSheetId);
  const charts = sheet?.charts;

  const handleDelete = useCallback((id: string) => {
    deleteChart(id);
  }, [deleteChart]);

  if (!charts || charts.size === 0) return null;

  return (
    <>
      {Array.from(charts.values()).map(chart => (
        <ChartView key={chart.id} chart={chart} onDelete={handleDelete} />
      ))}
    </>
  );
}

function renderBar3DChart(data: ChartData, w: number, h: number, colors: string[], showLabels: boolean){
  const plotW = w - PADDING.left - PADDING.right;
  const plotH = h - PADDING.top - PADDING.bottom;
  const depth = 18;
  const allVals = data.series.flatMap(s => s.values);
  const maxVal = Math.max(...allVals, 1);
  const n = data.labels.length;
  const seriesCount = data.series.length;
  const groupW = plotW / (n || 1);
  const barW = Math.max(6, (groupW * 0.7) / Math.max(seriesCount,1));
  const gap = groupW * 0.15;

  return (
    <g transform={"translate(" + PADDING.left + "," + PADDING.top + ")"}>
      {Array.from({ length: 5 }, (_, i) => {
        const y = plotH - (plotH * (i + 1)) / 5;
        return <line key={i} x1={0} x2={plotW} y1={y} y2={y} stroke="var(--fs-grid,#333)" strokeWidth={0.5} />;
      })}
      {data.series.map((s, si) => s.values.map((v, vi) => {
        const barH = (v / maxVal) * plotH;
        const x = vi * groupW + gap + si * barW;
        const y = plotH - barH;
        const color = colors[si % colors.length];
        return (
          <g key={"b3d-"+si+"-"+vi}>
            <polygon points={[x, y, x+depth, y-depth, x+depth+barW, y-depth, x+barW, y].join(" ")} fill={color} opacity={0.9} />
            <polygon points={[x+barW, y, x+barW+depth, y-depth, x+barW+depth, y-depth+barH, x+barW, y+barH].join(" ")} fill={color} opacity={0.7} />
            <rect x={x} y={y} width={barW} height={barH} fill={color} opacity={0.85} />
            {showLabels && <text x={x + barW/2} y={y - 4} textAnchor="middle" fill="#ccc" fontSize={9}>{v}</text>}
          </g>
        );
      }))}
      {data.labels.map((l, i) => (
        <text key={i} x={i * groupW + groupW / 2} y={plotH + 16} textAnchor="middle" fill="var(--fs-text-2,#888)" fontSize={9}>{l.slice(0, 8)}</text>
      ))}
    </g>
  );
}

function renderPie3DChart(data: ChartData, w: number, h: number, colors: string[], showLabels: boolean){
  const cx = w/2; const cy = h/2; const rx = Math.min(w,h)/2 - 24; const ry = rx * 0.6; const dep = 14;
  const values = data.series[0]?.values || []; const total = values.reduce((a,b)=>a+Math.abs(b),0)||1;
  let angle = -Math.PI/2;
  const describe = (cx:number,cy:number,rx:number,ry:number,sa:number,ea:number) => {
    const x1=cx+rx*Math.cos(sa), y1=cy+ry*Math.sin(sa);
    const x2=cx+rx*Math.cos(ea), y2=cy+ry*Math.sin(ea);
    const large = (ea-sa)>Math.PI?1:0;
    return "M"+cx+","+cy+" L"+x1+","+y1+" A"+rx+","+ry+" 0 "+large+",1 "+x2+","+y2;
  };
  const slices = values.map((v,i)=>{
    const a = (Math.abs(v)/total)*2*Math.PI; const sa=angle; angle+=a; const ea=angle; const color = colors[i%colors.length];
    const top = describe(cx,cy,rx,ry,sa,ea) + " Z";
    const side = describe(cx,cy+dep,rx,ry,sa,ea) + " L"+cx+","+(cy+dep)+" Z";
    return (
      <g key={"p3d-"+i}>
        <path d={side} fill={color} opacity={0.6} />
        <path d={top} fill={color} opacity={0.9} />
      </g>
    );
  });
  return (
    <g>
      {slices}
      {showLabels && values.map((_v,i)=>{
        const mid = -Math.PI/2 + values.slice(0,i).reduce((a,b)=>a+Math.abs(b),0)/total*2*Math.PI + (Math.abs(values[i])/total)*Math.PI;
        const lx = cx + rx*0.65*Math.cos(mid); const ly = cy + ry*0.65*Math.sin(mid);
        const pct = ((Math.abs(values[i])/total)*100).toFixed(0);
        return +pct>3? <text key={"lbl-"+i} x={lx} y={ly} textAnchor="middle" dominantBaseline="central" fill="#fff" fontSize={10}>{pct}%</text>:null;
      })}
    </g>
  );
}

function renderSurface3DChart(data: ChartData, w: number, h: number, colors: string[]){
  const rows = data.series.length; const cols = Math.max(...data.series.map(s=>s.values.length),0);
  const plotW = w - PADDING.left - PADDING.right; const plotH = h - PADDING.top - PADDING.bottom;
  const cellW = plotW / Math.max(cols,1); const cellH = plotH / Math.max(rows,1);
  const allVals = data.series.flatMap(s=>s.values); const maxV = Math.max(...allVals,1); const scaleZ = Math.min(cellW, cellH) * 0.6;
  const isoX = (i:number,j:number)=> PADDING.left + i*cellW + j*10;
  const isoY = (_i:number,j:number,z:number)=> PADDING.top + j*cellH - z;
  const polys: React.ReactNode[] = [];
  for(let r=0;r<rows;r++){
    for(let c=0;c<cols;c++){
      const v = data.series[r]?.values[c] ?? 0; const z = (v/maxV)*scaleZ; const color = colors[r % colors.length];
      const x0 = isoX(c,r), y0 = isoY(c,r,0);
      const x1 = isoX(c+1,r), y1 = isoY(c+1,r,0);
      const x2 = isoX(c+1,r+1), y2 = isoY(c+1,r+1,0);
      const x3 = isoX(c,r+1), y3 = isoY(c,r+1,0);
      polys.push(<polygon key={"top-"+r+"-"+c} points={[x0,y0-z,x1,y1-z,x2,y2-z,x3,y3-z].join(" ")} fill={color} opacity={0.7} />);
      polys.push(<polygon key={"side1-"+r+"-"+c} points={[x1,y1-z,x1,y1,x2,y2,x2,y2-z].join(" ")} fill={color} opacity={0.5} />);
      polys.push(<polygon key={"side2-"+r+"-"+c} points={[x0,y0-z,x0,y0,x1,y1,x1,y1-z].join(" ")} fill={color} opacity={0.55} />);
    }
  }
  return <g>{polys}</g>;
}

// ─── Column 3D (isometric boxes) ─────────────────────────────────────────────

function renderColumn3DChart(data: ChartData, w: number, h: number, colors: string[], showLabels: boolean) {
  const depth = 14;
  const padL = PADDING.left, padT = PADDING.top, padB = PADDING.bottom + 20, padR = PADDING.right + depth;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const allVals = data.series.flatMap(s => s.values);
  const maxVal = Math.max(...allVals, 1);
  const n = data.labels.length;
  const seriesCount = data.series.length;
  const groupW = plotW / (n || 1);
  const barW = Math.max(8, (groupW * 0.7) / Math.max(seriesCount, 1));

  const lighten = (hex: string) => {
    const n = parseInt(hex.slice(1), 16);
    const r = Math.min(255, ((n >> 16) & 0xff) + 60);
    const g = Math.min(255, ((n >> 8) & 0xff) + 60);
    const b = Math.min(255, (n & 0xff) + 60);
    return `rgb(${r},${g},${b})`;
  };
  const darken = (hex: string) => {
    const n = parseInt(hex.slice(1), 16);
    const r = Math.max(0, ((n >> 16) & 0xff) - 40);
    const g = Math.max(0, ((n >> 8) & 0xff) - 40);
    const bv = Math.max(0, (n & 0xff) - 40);
    return `rgb(${r},${g},${bv})`;
  };

  return (
    <g transform={`translate(${padL},${padT})`}>
      {Array.from({ length: 5 }, (_, i) => {
        const y = plotH - (plotH * (i + 1)) / 5;
        const val = ((maxVal * (i + 1)) / 5).toFixed(0);
        return (
          <g key={i}>
            <line x1={0} x2={plotW} y1={y} y2={y} stroke="var(--fs-grid,#333)" strokeWidth={0.5} />
            <text x={-4} y={y + 4} textAnchor="end" fill="var(--fs-text-2,#888)" fontSize={9}>{val}</text>
          </g>
        );
      })}
      {data.series.map((s, si) => s.values.map((v, vi) => {
        const barH = (v / maxVal) * plotH;
        const x = vi * groupW + groupW * 0.15 + si * (barW + 2);
        const y = plotH - barH;
        const color = colors[si % colors.length];
        const isHex = color.startsWith('#');
        const top = isHex ? lighten(color) : color;
        const side = isHex ? darken(color) : color;
        // Front face
        // Top face (parallelogram)
        // Side face (parallelogram)
        return (
          <g key={`c3d-${si}-${vi}`}>
            {/* side face */}
            <polygon
              points={`${x + barW},${y} ${x + barW + depth},${y - depth} ${x + barW + depth},${plotH - depth} ${x + barW},${plotH}`}
              fill={side} opacity={0.85}
            />
            {/* top face */}
            <polygon
              points={`${x},${y} ${x + depth},${y - depth} ${x + barW + depth},${y - depth} ${x + barW},${y}`}
              fill={top} opacity={0.95}
            />
            {/* front face */}
            <rect x={x} y={y} width={barW} height={barH} fill={color} opacity={0.9} />
            {showLabels && <text x={x + barW / 2} y={y - depth - 4} textAnchor="middle" fill="#ccc" fontSize={9}>{v}</text>}
          </g>
        );
      }))}
      {data.labels.map((l, i) => (
        <text key={i} x={i * groupW + groupW / 2} y={plotH + 14} textAnchor="middle" fill="var(--fs-text-2,#888)" fontSize={9}>{l.slice(0, 8)}</text>
      ))}
    </g>
  );
}

// ─── Line 3D (ribbon with depth + sphere data points) ────────────────────────

function renderLine3DChart(data: ChartData, w: number, h: number, colors: string[], showLabels: boolean) {
  const dx = 8, dy = -6; // ribbon depth offset
  const padL = PADDING.left, padT = PADDING.top, padB = PADDING.bottom + 20, padR = PADDING.right;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const allVals = data.series.flatMap(s => s.values);
  const maxVal = Math.max(...allVals, 1);
  const n = Math.max(...data.series.map(s => s.values.length), 1);
  const xStep = plotW / Math.max(n - 1, 1);

  return (
    <g transform={`translate(${padL},${padT})`}>
      {Array.from({ length: 5 }, (_, i) => {
        const y = plotH - (plotH * (i + 1)) / 5;
        return <line key={i} x1={0} x2={plotW} y1={y} y2={y} stroke="var(--fs-grid,#333)" strokeWidth={0.5} />;
      })}
      {data.series.map((s, si) => {
        const color = colors[si % colors.length];
        const pts = s.values.map((v, i) => ({
          x: i * xStep,
          y: plotH - (v / maxVal) * plotH,
        }));
        if (pts.length < 2) return null;

        // Build ribbon polygon: top line forward, shadow line backward
        const topPts = pts.map(p => `${p.x},${p.y}`).join(' ');
        const botPts = [...pts].reverse().map(p => `${p.x + dx},${p.y + dy}`).join(' ');
        const ribbonPts = topPts + ' ' + botPts;

        return (
          <g key={`l3d-${si}`}>
            {/* Ribbon fill */}
            <polygon points={ribbonPts} fill={color} opacity={0.25} />
            {/* Shadow line (depth) */}
            <polyline points={pts.map(p => `${p.x + dx},${p.y + dy}`).join(' ')} fill="none" stroke={color} strokeWidth={1.5} opacity={0.35} />
            {/* Main line */}
            <polyline points={topPts} fill="none" stroke={color} strokeWidth={2} />
            {/* 3D sphere data points */}
            {pts.map((p, i) => (
              <g key={i}>
                <circle cx={p.x} cy={p.y} r={5} fill={color} opacity={0.85} />
                <circle cx={p.x - 1.5} cy={p.y - 1.5} r={2} fill="white" opacity={0.4} />
                {showLabels && <text x={p.x} y={p.y - 9} textAnchor="middle" fill="#ccc" fontSize={9}>{s.values[i]}</text>}
              </g>
            ))}
          </g>
        );
      })}
      {data.labels.map((l, i) => (
        <text key={i} x={i * xStep} y={plotH + 14} textAnchor="middle" fill="var(--fs-text-2,#888)" fontSize={9}>{l.slice(0, 8)}</text>
      ))}
    </g>
  );
}

// ─── Filled Map (Choropleth) ──────────────────────────────────────────────────
// Simplified world map using ISO 3166-1 alpha-2 country codes.
// Data binding: series[0].values[i] = value for labels[i] (ISO code).

const WORLD_PATHS: Record<string, string> = {
  US: "M 80 110 L 155 110 L 155 155 L 80 155 Z",
  CA: "M 80 70 L 155 70 L 155 110 L 80 110 Z",
  MX: "M 95 155 L 150 155 L 140 180 L 100 180 Z",
  BR: "M 160 195 L 215 195 L 215 255 L 160 255 Z",
  AR: "M 160 255 L 200 255 L 195 295 L 165 295 Z",
  GB: "M 292 82 L 300 82 L 302 95 L 290 95 Z",
  FR: "M 300 95 L 318 95 L 318 112 L 300 112 Z",
  DE: "M 318 82 L 335 82 L 335 100 L 318 100 Z",
  IT: "M 315 110 L 330 110 L 333 132 L 313 128 Z",
  ES: "M 285 108 L 305 108 L 305 124 L 285 124 Z",
  RU: "M 345 60 L 510 60 L 510 110 L 345 110 Z",
  CN: "M 450 110 L 510 110 L 510 165 L 450 165 Z",
  IN: "M 430 140 L 475 140 L 470 195 L 435 190 Z",
  JP: "M 518 105 L 530 105 L 532 130 L 516 128 Z",
  AU: "M 470 220 L 540 220 L 540 275 L 470 275 Z",
  ZA: "M 325 250 L 355 250 L 352 280 L 325 280 Z",
  NG: "M 305 195 L 325 195 L 325 218 L 305 218 Z",
  EG: "M 340 145 L 363 145 L 363 168 L 340 168 Z",
  SA: "M 365 148 L 400 148 L 400 180 L 365 180 Z",
  TR: "M 345 112 L 380 112 L 380 128 L 345 128 Z",
  KR: "M 510 112 L 522 112 L 522 128 L 510 128 Z",
  ID: "M 475 195 L 535 195 L 535 215 L 475 215 Z",
  MX2: "M 95 155 L 145 155 L 140 180 L 100 180 Z",
};

function choroplethColor(val: number, min: number, max: number, scheme: 'blue' | 'red'): string {
  const t = max > min ? (val - min) / (max - min) : 0.5;
  const clamp = (x: number) => Math.max(0, Math.min(255, Math.round(x)));
  if (scheme === 'blue') {
    return `rgb(${clamp(230 - t * 190)},${clamp(230 - t * 130)},${clamp(255)})`;
  }
  return `rgb(${clamp(255)},${clamp(230 - t * 180)},${clamp(230 - t * 210)})`;
}

function renderFilledMapChart(data: ChartData, w: number, h: number, _colors: string[], chart: ChartDefinition): React.ReactNode {
  const values = data.series[0]?.values ?? [];
  const labels = data.labels;
  const valueMap: Record<string, number> = {};
  labels.forEach((iso, i) => {
    if (values[i] != null) valueMap[iso.toUpperCase()] = values[i];
  });
  const vals = Object.values(valueMap);
  const minV = Math.min(...vals, 0);
  const maxV = Math.max(...vals, 1);
  const scheme = (chart as any).mapColorScheme === 'red' ? 'red' : 'blue';

  const scaleX = w / 600;
  const scaleY = h / 340;

  return (
    <g>
      {/* Ocean background */}
      <rect x={0} y={0} width={w} height={h} fill="#1a2a3a" />
      {Object.entries(WORLD_PATHS).map(([iso, d]) => {
        const val = valueMap[iso];
        const fill = val != null
          ? choroplethColor(val, minV, maxV, scheme)
          : '#2a3a4a';
        // Scale path (all paths are defined for 600x340 viewBox)
        return (
          <g key={iso} transform={`scale(${scaleX},${scaleY})`}>
            <path d={d} fill={fill} stroke="#0a1a2a" strokeWidth={0.8} opacity={0.9}>
              <title>{iso}{val != null ? `: ${val}` : ''}</title>
            </path>
          </g>
        );
      })}
      {/* Legend */}
      {vals.length > 0 && (() => {
        const gradId = `cmap-grad-${chart.id}`;
        const lx = w - 80, ly = h - 20, lw = 60, lh = 8;
        return (
          <g>
            <defs>
              <linearGradient id={gradId} x1="0" x2="1" y1="0" y2="0">
                <stop offset="0%" stopColor={choroplethColor(minV, minV, maxV, scheme)} />
                <stop offset="100%" stopColor={choroplethColor(maxV, minV, maxV, scheme)} />
              </linearGradient>
            </defs>
            <rect x={lx} y={ly} width={lw} height={lh} fill={`url(#${gradId})`} rx={2} />
            <text x={lx} y={ly - 2} fill="#aaa" fontSize={8}>{minV}</text>
            <text x={lx + lw} y={ly - 2} textAnchor="end" fill="#aaa" fontSize={8}>{maxV}</text>
          </g>
        );
      })()}
    </g>
  );
}
