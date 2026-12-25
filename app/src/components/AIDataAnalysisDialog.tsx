import { useState, useCallback } from "react";
import { AiKeyField } from "./AiKeyField";
import { loadAiConfig, type AiConfig } from "../lib/aiConfig";
import { X, Brain, Play, BarChart3, Loader2, Sparkles, TrendingUp, Check, AlertTriangle } from "../lib/icons";
import { useSheetStore } from "../store/sheetStore";
import { useAppStore } from "../store/appStore";
import {
  analyzeData, cleanData, forecastData, detectAnomalies,
  type AnalysisResult,
  type CleaningResult, type ForecastResult, type AnomalyResult,
} from "../lib/aiDataAnalysis";
import { colToLetter } from "../lib/cellUtils";

type Tab = "analyze" | "clean" | "forecast" | "anomaly";

export function getForecastOutputCells(er: number, sc: number, predictions: { label: string; value: number }[]) {
  return predictions.map((p, i) => ({ row: er + 1 + i, labelCol: sc, valueCol: sc + 1, label: p.label, value: String(p.value) }));
}

function extractRangeData(
  sheet: import('../types').Sheet,
  range: { start: { row: number; col: number }; end: { row: number; col: number } },
) {
  const sr = Math.min(range.start.row, range.end.row);
  const er = Math.max(range.start.row, range.end.row);
  const sc = Math.min(range.start.col, range.end.col);
  const ec = Math.max(range.start.col, range.end.col);

  const headers: string[] = [];
  for (let c = sc; c <= ec; c++) {
    const cell = sheet.cells.get(`${sr},${c}`);
    headers.push(cell?.value?.toString() ?? colToLetter(c));
  }

  const rows: (string | number | null)[][] = [];
  for (let r = sr + 1; r <= er; r++) {
    const row: (string | number | null)[] = [];
    for (let c = sc; c <= ec; c++) {
      const cell = sheet.cells.get(`${r},${c}`);
      if (!cell || cell.value === undefined || cell.value === null) row.push(null);
      else if (typeof cell.value === "number") row.push(cell.value);
      else row.push(String(cell.value));
    }
    rows.push(row);
  }
  return { headers, rows, sr, sc };
}

export function AIDataAnalysisDialog({ onClose }: { onClose: () => void }) {
  const theme = useAppStore(s => s.settings.theme);
  const dark = theme === "dark";
  const selection = useSheetStore(s => s.selection);
  const activeSheet = useSheetStore(s => s.activeSheet);
  const addChart = useSheetStore(s => s.addChart);
  const setCellValue = useSheetStore(s => s.setCellValue);

  const [tab, setTab] = useState<Tab>("analyze");
  const [config] = useState<AiConfig>(() => loadAiConfig());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Analyze
  const [question, setQuestion] = useState("");
  const [analysisResult, setAnalysisResult] = useState<AnalysisResult | null>(null);

  // Clean
  const [cleanResult, setCleanResult] = useState<CleaningResult | null>(null);
  const [appliedFixes, setAppliedFixes] = useState<Set<number>>(new Set());

  // Forecast
  const [forecastPeriods, setForecastPeriods] = useState(6);
  const [forecastResult, setForecastResult] = useState<ForecastResult | null>(null);
  const [forecastApplied, setForecastApplied] = useState(false);

  // Anomaly Detection
  const [anomalyResult, setAnomalyResult] = useState<AnomalyResult | null>(null);

  const selRange = selection.ranges[0];
  const rangeLabel = selRange
    ? `${colToLetter(selRange.start.col)}${selRange.start.row + 1}:${colToLetter(selRange.end.col)}${selRange.end.row + 1}`
    : "No selection";

  // ── Analyze ──

  const handleAnalyze = useCallback(async () => {
    setError(null);
    setAnalysisResult(null);
    setLoading(true);
    try {
      const sheet = activeSheet();
      const range = selection.ranges[0];
      if (!range) throw new Error("No range selected");
      const { headers, rows } = extractRangeData(sheet, range);
      const res = await analyzeData({ headers, rows }, question, config);
      setAnalysisResult(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally { setLoading(false); }
  }, [activeSheet, selection, question, config]);

  const handleCreateChart = useCallback(() => {
    if (!analysisResult?.suggestedChartType) return;
    const range = selection.ranges[0];
    if (!range) return;
    const sr = Math.min(range.start.row, range.end.row);
    const er = Math.max(range.start.row, range.end.row);
    const sc = Math.min(range.start.col, range.end.col);
    const ec = Math.max(range.start.col, range.end.col);
    addChart({
      id: `chart-ai-${Date.now()}`,
      type: analysisResult.suggestedChartType,
      title: "AI Suggested Chart",
      dataRanges: [{ start: { row: sr, col: sc }, end: { row: er, col: ec } }],
      position: { x: 100, y: 100 },
      size: { width: 500, height: 350 },
      showLegend: true,
      showGridLines: true,
    });
  }, [analysisResult, selection, addChart]);

  // ── Clean ──

  const handleClean = useCallback(async () => {
    setError(null);
    setCleanResult(null);
    setAppliedFixes(new Set());
    setLoading(true);
    try {
      const sheet = activeSheet();
      const range = selection.ranges[0];
      if (!range) throw new Error("No range selected");
      const { headers, rows } = extractRangeData(sheet, range);
      const res = await cleanData({ headers, rows }, config);
      setCleanResult(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally { setLoading(false); }
  }, [activeSheet, selection, config]);

  const applyFix = useCallback((index: number) => {
    if (!cleanResult) return;
    const range = selection.ranges[0];
    if (!range) return;
    const { sr, sc } = extractRangeData(activeSheet(), range);
    const fix = cleanResult.suggestions[index];
    // +1 to skip header row
    const targetRow = sr + 1 + fix.row;
    const targetCol = sc + fix.col;
    setCellValue(targetRow, targetCol, fix.suggestedValue);
    setAppliedFixes(prev => new Set([...prev, index]));
  }, [cleanResult, selection, activeSheet, setCellValue]);

  const applyAllFixes = useCallback(() => {
    if (!cleanResult) return;
    const range = selection.ranges[0];
    if (!range) return;
    const { sr, sc } = extractRangeData(activeSheet(), range);
    cleanResult.suggestions.forEach((fix, index) => {
      const targetRow = sr + 1 + fix.row;
      const targetCol = sc + fix.col;
      setCellValue(targetRow, targetCol, fix.suggestedValue);
      setAppliedFixes(prev => new Set([...prev, index]));
    });
  }, [cleanResult, selection, activeSheet, setCellValue]);

  // ── Forecast ──

  const handleForecast = useCallback(async () => {
    setError(null);
    setForecastResult(null);
    setForecastApplied(false);
    setLoading(true);
    try {
      const sheet = activeSheet();
      const range = selection.ranges[0];
      if (!range) throw new Error("No range selected");
      const { headers, rows } = extractRangeData(sheet, range);
      const res = await forecastData({ headers, rows }, forecastPeriods, config);
      setForecastResult(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally { setLoading(false); }
  }, [activeSheet, selection, forecastPeriods, config]);

  const applyForecast = useCallback(() => {
    if (!forecastResult) return;
    const range = selection.ranges[0];
    if (!range) return;
    const sheet = activeSheet();
    // Append forecast data below the selected range
    const er = Math.max(range.start.row, range.end.row);
    const sc = Math.min(range.start.col, range.end.col);
    getForecastOutputCells(er, sc, forecastResult.predictions).forEach(({ row, labelCol, valueCol, label, value }) => {
      setCellValue(row, labelCol, label);
      setCellValue(row, valueCol, value);
    });
    setForecastApplied(true);
  }, [forecastResult, selection, activeSheet, setCellValue]);

  // ── Anomaly Detection ──

  const handleDetectAnomalies = useCallback(async () => {
    setError(null);
    setAnomalyResult(null);
    setLoading(true);
    try {
      const sheet = activeSheet();
      const range = selection.ranges[0];
      if (!range) throw new Error("No range selected");
      const { headers, rows } = extractRangeData(sheet, range);
      const res = await detectAnomalies({ headers, rows }, config);
      setAnomalyResult(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally { setLoading(false); }
  }, [activeSheet, selection, config]);

  // ── Styles ──

  const bg = dark ? "bg-gray-800" : "bg-white";
  const text = dark ? "text-gray-100" : "text-gray-900";
  const border = dark ? "border-gray-600" : "border-gray-300";
  const inputBg = dark ? "bg-gray-700 text-gray-100" : "bg-white text-gray-900";
  const muted = dark ? "text-gray-400" : "text-gray-500";
  const tabActiveClass = "border-b-2 border-[var(--fs-accent)] text-[var(--fs-accent)]";
  const tabInactiveClass = `${muted} hover:text-[var(--fs-accent)]`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
      <div className={`${bg} ${text} rounded-lg shadow-xl w-[580px] max-h-[92vh] flex flex-col`}>
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-600">
          <div className="flex items-center gap-2">
            <Brain size={18} className="text-[var(--fs-accent)]" />
            <h2 className="font-semibold">AI Data Tools</h2>
          </div>
          <button onClick={onClose} className="p-1 hover:bg-gray-600 rounded">
            <X size={16} />
          </button>
        </div>

        {/* Tabs */}
        <div className={`flex border-b ${border}`}>
          {([
            { id: "analyze", label: "Analyze", icon: Brain },
            { id: "clean", label: "Clean Data", icon: Sparkles },
            { id: "forecast", label: "Forecast", icon: TrendingUp },
            { id: "anomaly", label: "Anomalies", icon: AlertTriangle },
          ] as const).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => { setTab(id); setError(null); }}
              className={`flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium ${tab === id ? tabActiveClass : tabInactiveClass}`}
            >
              <Icon size={14} />
              {label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="p-4 space-y-4 overflow-y-auto flex-1">
          {/* Range info */}
          <div className="text-sm">
            <span className={muted}>Selected range: </span>
            <span className="font-mono font-medium">{rangeLabel}</span>
          </div>

          <AiKeyField config={config} />

          {tab === "analyze" && (
            <>
              <div>
                <label className="block text-sm font-medium mb-1">Question about your data</label>
                <textarea value={question} onChange={e => setQuestion(e.target.value)}
                  placeholder="e.g., What trends do you see? Which category has the highest growth?"
                  rows={3} className={`w-full px-3 py-2 border ${border} rounded ${inputBg} text-sm resize-none`} />
              </div>
              <button onClick={handleAnalyze} disabled={loading || !question.trim()}
                className="flex items-center gap-2 px-4 py-2 bg-[var(--fs-accent)] text-[var(--fs-accent-foreground)] rounded hover:bg-[var(--fs-accent-hover)] disabled:opacity-50">
                {loading ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />}
                {loading ? "Analyzing..." : "Analyze"}
              </button>
              {analysisResult && (
                <div className="space-y-3">
                  <div className={`p-3 rounded border ${dark ? "border-gray-600 bg-gray-700" : "border-gray-200 bg-gray-50"}`}>
                    <h3 className="text-sm font-semibold mb-2">Analysis</h3>
                    <p className="text-sm whitespace-pre-wrap">{analysisResult.analysis}</p>
                  </div>
                  {analysisResult.suggestedChartType && (
                    <div className="flex items-center gap-3">
                      <span className="text-sm">Suggested chart: <strong>{analysisResult.suggestedChartType}</strong></span>
                      <button onClick={handleCreateChart}
                        className="flex items-center gap-1 px-3 py-1.5 bg-[var(--fs-accent)] text-[var(--fs-accent-foreground)] rounded text-sm hover:bg-[var(--fs-accent-hover)]">
                        <BarChart3 size={14} /> Create Chart
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {tab === "clean" && (
            <>
              <p className={`text-sm ${muted}`}>
                AI will scan your selection for data quality issues (typos, inconsistent formats, outliers) and suggest fixes.
              </p>
              <button onClick={handleClean} disabled={loading}
                className="flex items-center gap-2 px-4 py-2 bg-[var(--fs-accent)] text-[var(--fs-accent-foreground)] rounded hover:bg-[var(--fs-accent-hover)] disabled:opacity-50">
                {loading ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
                {loading ? "Scanning..." : "Scan for Issues"}
              </button>
              {cleanResult && (
                <div className="space-y-3">
                  <div className={`p-3 rounded border ${dark ? "border-gray-600 bg-gray-700" : "border-gray-200 bg-gray-50"}`}>
                    <p className="text-sm">{cleanResult.summary}</p>
                  </div>
                  {cleanResult.suggestions.length > 0 ? (
                    <>
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-medium">{cleanResult.suggestions.length} issues found</span>
                        <button onClick={applyAllFixes}
                          className="text-xs px-3 py-1.5 bg-green-600 text-white rounded hover:bg-green-700">
                          Apply All
                        </button>
                      </div>
                      <div className="space-y-2 max-h-64 overflow-y-auto">
                        {cleanResult.suggestions.map((s, idx) => (
                          <div key={idx}
                            className={`p-2.5 rounded border text-sm ${dark ? "border-gray-600 bg-gray-750" : "border-gray-200 bg-gray-50"} ${appliedFixes.has(idx) ? "opacity-50" : ""}`}>
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className={`text-xs mb-0.5 ${muted}`}>Row {s.row + 1}, Col {s.col + 1}</div>
                                <div className="flex items-center gap-2 text-xs">
                                  <span className="line-through text-red-400">{s.currentValue || "(empty)"}</span>
                                  <span>→</span>
                                  <span className="text-green-400 font-medium">{s.suggestedValue}</span>
                                </div>
                                <div className={`text-xs mt-0.5 ${muted}`}>{s.reason}</div>
                              </div>
                              {!appliedFixes.has(idx) ? (
                                <button onClick={() => applyFix(idx)}
                                  className="shrink-0 px-2 py-1 bg-green-600 text-white rounded text-xs hover:bg-green-700">
                                  Apply
                                </button>
                              ) : (
                                <Check size={16} className="shrink-0 text-green-400" />
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </>
                  ) : (
                    <div className="flex items-center gap-2 text-green-400 text-sm">
                      <Check size={16} /> Data looks clean — no issues found
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {tab === "forecast" && (
            <>
              <p className={`text-sm ${muted}`}>
                AI will analyze your time series data and predict future values. Select data with a label column and value column.
              </p>
              <div>
                <label className="block text-sm font-medium mb-1">Periods to forecast</label>
                <input type="number" min={1} max={24} value={forecastPeriods}
                  onChange={e => setForecastPeriods(Math.max(1, Math.min(24, Number(e.target.value))))}
                  className={`w-32 px-3 py-2 border ${border} rounded ${inputBg} text-sm`} />
              </div>
              <button onClick={handleForecast} disabled={loading}
                className="flex items-center gap-2 px-4 py-2 bg-[var(--fs-accent)] text-[var(--fs-accent-foreground)] rounded hover:bg-[var(--fs-accent-hover)] disabled:opacity-50">
                {loading ? <Loader2 size={16} className="animate-spin" /> : <TrendingUp size={16} />}
                {loading ? "Forecasting..." : "Generate Forecast"}
              </button>
              {forecastResult && (
                <div className="space-y-3">
                  <div className={`p-3 rounded border ${dark ? "border-gray-600 bg-gray-700" : "border-gray-200 bg-gray-50"}`}>
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-sm font-semibold">Method:</span>
                      <span className="text-sm">{forecastResult.method}</span>
                      <span className={`text-xs px-1.5 py-0.5 rounded-full ${
                        forecastResult.confidence === "high" ? "bg-green-600 text-white" :
                        forecastResult.confidence === "medium" ? "bg-yellow-600 text-white" :
                        "bg-red-600 text-white"
                      }`}>{forecastResult.confidence} confidence</span>
                    </div>
                    {forecastResult.explanation && <p className="text-sm">{forecastResult.explanation}</p>}
                  </div>
                  {forecastResult.predictions.length > 0 && (
                    <>
                      <div className="overflow-auto max-h-52 rounded border border-gray-600">
                        <table className="w-full text-sm">
                          <thead>
                            <tr className={`${dark ? "bg-gray-700" : "bg-gray-100"}`}>
                              <th className="px-3 py-2 text-left font-medium">Label</th>
                              <th className="px-3 py-2 text-right font-medium">Value</th>
                            </tr>
                          </thead>
                          <tbody>
                            {forecastResult.predictions.map((p, i) => (
                              <tr key={i} className={dark ? "border-t border-gray-700" : "border-t border-gray-100"}>
                                <td className="px-3 py-1.5">{p.label}</td>
                                <td className="px-3 py-1.5 text-right font-mono">{p.value.toLocaleString()}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <button onClick={applyForecast} disabled={forecastApplied}
                        className="flex items-center gap-2 px-4 py-2 bg-[var(--fs-accent)] text-[var(--fs-accent-foreground)] rounded hover:bg-[var(--fs-accent-hover)] disabled:opacity-50">
                        {forecastApplied ? <Check size={16} /> : <Play size={16} />}
                        {forecastApplied ? "Appended to Sheet" : "Append to Sheet"}
                      </button>
                    </>
                  )}
                </div>
              )}
            </>
          )}

          {tab === "anomaly" && (
            <>
              <p className={`text-sm ${muted}`}>
                AI will scan your selected data for statistical outliers, data entry errors, pattern breaks, and type inconsistencies.
              </p>
              <button onClick={handleDetectAnomalies} disabled={loading}
                className="flex items-center gap-2 px-4 py-2 bg-[var(--fs-accent)] text-[var(--fs-accent-foreground)] rounded hover:bg-[var(--fs-accent-hover)] disabled:opacity-50">
                {loading ? <Loader2 size={16} className="animate-spin" /> : <AlertTriangle size={16} />}
                {loading ? "Scanning..." : "Detect Anomalies"}
              </button>
              {anomalyResult && (
                <div className="space-y-3">
                  <div className={`p-3 rounded border ${dark ? "border-gray-600 bg-gray-700" : "border-gray-200 bg-gray-50"}`}>
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-sm">{anomalyResult.summary}</span>
                      <span className={`text-xs px-1.5 py-0.5 rounded-full ${
                        anomalyResult.severity === "high" ? "bg-red-600 text-white" :
                        anomalyResult.severity === "medium" ? "bg-yellow-600 text-white" :
                        "bg-green-600 text-white"
                      }`}>{anomalyResult.severity} severity</span>
                    </div>
                  </div>
                  {anomalyResult.anomalies.length > 0 ? (
                    <div className="space-y-2 max-h-64 overflow-y-auto">
                      {anomalyResult.anomalies.map((a, idx) => (
                        <div key={idx}
                          className={`p-2.5 rounded border text-sm ${dark ? "border-gray-600 bg-gray-750" : "border-gray-200 bg-gray-50"}`}>
                          <div className="flex items-start gap-2">
                            <span className={`shrink-0 text-xs px-1.5 py-0.5 rounded-full mt-0.5 ${
                              a.severity === "high" ? "bg-red-600 text-white" :
                              a.severity === "medium" ? "bg-yellow-600 text-white" :
                              "bg-blue-600 text-white"
                            }`}>{a.severity}</span>
                            <div className="min-w-0">
                              <div className={`text-xs mb-0.5 ${muted}`}>Row {a.row + 1}, Col {a.col + 1}</div>
                              <div className="font-mono text-sm text-red-400">{a.value || "(empty)"}</div>
                              <div className={`text-xs mt-0.5 ${muted}`}>{a.reason}</div>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 text-green-400 text-sm">
                      <Check size={16} /> No anomalies detected — data looks consistent
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {/* Error */}
          {error && (
            <div className="p-3 bg-red-900/30 border border-red-700 rounded text-sm text-red-300">
              {error}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
