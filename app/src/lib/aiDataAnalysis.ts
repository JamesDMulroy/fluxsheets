import type { ChartConfig } from "./chartTypes";
import { invoke } from "@tauri-apps/api/core";
import { toProvider, type AiConfig } from "./aiConfig";

export interface CellRangeData {
  headers: string[];
  rows: (string | number | null)[][];
}

export interface AnalysisResult {
  analysis: string;
  suggestedChartType: ChartConfig["type"] | null;
}

const CHART_TYPES: ChartConfig["type"][] = [
  "line", "bar", "pie", "scatter", "area", "radar", "bubble",
  "waterfall", "treemap", "heatmap", "funnel", "combo",
  "boxplot", "stock", "sunburst", "gauge", "gantt",
];

function formatDataAsTable(data: CellRangeData): string {
  const { headers, rows } = data;
  const headerLine = headers.join(" | ");
  const separator = headers.map(() => "---").join(" | ");
  const rowLines = rows.map(r =>
    r.map(c => (c === null || c === undefined ? "" : String(c))).join(" | ")
  );
  return [headerLine, separator, ...rowLines].join("\n");
}

function buildPrompt(data: CellRangeData, question: string): string {
  const table = formatDataAsTable(data);
  return `You are a data analyst. The user has spreadsheet data and a question about it.

## Spreadsheet Data
${table}

## User Question
${question}

## Instructions
1. Analyze the data to answer the question concisely.
2. If a chart would help visualize the answer, suggest exactly ONE chart type from: ${CHART_TYPES.join(", ")}.
3. Format your response as:
ANALYSIS: <your analysis text>
CHART: <chart_type or none>

Keep the analysis under 300 words. Be specific with numbers from the data.`;
}

function parseResponse(raw: string): AnalysisResult {
  const analysisMatch = raw.match(/ANALYSIS:\s*([\s\S]*?)(?=\nCHART:|$)/i);
  const chartMatch = raw.match(/CHART:\s*(\S+)/i);

  const analysis = analysisMatch?.[1]?.trim() || raw.trim();
  let suggestedChartType: ChartConfig["type"] | null = null;

  if (chartMatch) {
    const candidate = chartMatch[1].toLowerCase().replace(/[^a-z]/g, "") as ChartConfig["type"];
    if (CHART_TYPES.includes(candidate)) suggestedChartType = candidate;
  }

  return { analysis, suggestedChartType };
}

async function queryProvider(prompt: string, config: AiConfig): Promise<string> {
  return invoke<string>("ai_query", { provider: toProvider(config), model: config.model, prompt });
}

export async function analyzeData(
  data: CellRangeData,
  question: string,
  provider: AiConfig,
): Promise<AnalysisResult> {
  if (!data.headers.length || !data.rows.length) {
    throw new Error("No data provided for analysis");
  }
  if (!question.trim()) {
    throw new Error("No question provided");
  }
  const prompt = buildPrompt(data, question);
  const raw = await queryProvider(prompt, provider);
  return parseResponse(raw);
}

// ─── AI Data Cleaning ─────────────────────────────────────

export interface CleaningResult {
  suggestions: CleaningSuggestion[];
  summary: string;
}

export interface CleaningSuggestion {
  row: number;
  col: number;
  currentValue: string;
  suggestedValue: string;
  reason: string;
}

function buildCleaningPrompt(data: CellRangeData): string {
  const table = formatDataAsTable(data);
  return `You are a data cleaning specialist. Analyze this spreadsheet data for issues.

## Spreadsheet Data
${table}

## Instructions
Find data quality issues: inconsistent formats, typos, missing values, outliers, duplicates, invalid entries.
For each issue found, suggest a correction.

Format your response EXACTLY as:
SUMMARY: <1-2 sentence summary of issues found>
FIXES:
ROW:<row_index> COL:<col_index> CURRENT:<current_value> SUGGESTED:<suggested_value> REASON:<reason>

Row/col indices are 0-based. Only list actual problems, max 20 suggestions.
If data is clean, respond with:
SUMMARY: Data appears clean. No issues found.
FIXES: none`;
}

function parseCleaningResponse(raw: string, data: CellRangeData): CleaningResult {
  const summaryMatch = raw.match(/SUMMARY:\s*(.*?)(?=\nFIXES:|$)/is);
  const summary = summaryMatch?.[1]?.trim() || "Analysis complete.";

  const suggestions: CleaningSuggestion[] = [];
  const fixSection = raw.match(/FIXES:\s*([\s\S]*)/i)?.[1] ?? "";

  if (fixSection.toLowerCase().includes("none")) {
    return { suggestions: [], summary };
  }

  const fixLines = fixSection.split("\n").filter(l => l.includes("ROW:"));
  for (const line of fixLines) {
    const rowM = line.match(/ROW:\s*(\d+)/);
    const colM = line.match(/COL:\s*(\d+)/);
    const curM = line.match(/CURRENT:\s*(.*?)(?=\s+SUGGESTED:|$)/);
    const sugM = line.match(/SUGGESTED:\s*(.*?)(?=\s+REASON:|$)/);
    const reaM = line.match(/REASON:\s*(.*)/);
    if (rowM && colM) {
      const row = parseInt(rowM[1]);
      const col = parseInt(colM[1]);
      if (row < data.rows.length && col < data.headers.length) {
        suggestions.push({
          row,
          col,
          currentValue: curM?.[1]?.trim() ?? String(data.rows[row]?.[col] ?? ""),
          suggestedValue: sugM?.[1]?.trim() ?? "",
          reason: reaM?.[1]?.trim() ?? "",
        });
      }
    }
  }

  return { suggestions, summary };
}

export async function cleanData(
  data: CellRangeData,
  provider: AiConfig,
): Promise<CleaningResult> {
  if (!data.headers.length || !data.rows.length) {
    throw new Error("No data provided for cleaning");
  }
  const prompt = buildCleaningPrompt(data);
  const raw = await queryProvider(prompt, provider);
  return parseCleaningResponse(raw, data);
}

// ─── AI Forecasting ───────────────────────────────────────

export interface ForecastResult {
  predictions: { label: string; value: number }[];
  method: string;
  confidence: string;
  explanation: string;
}

function buildForecastPrompt(data: CellRangeData, periods: number): string {
  const table = formatDataAsTable(data);
  return `You are a forecasting analyst. Given this time series data, predict the next ${periods} values.

## Spreadsheet Data
${table}

## Instructions
1. Identify the time series pattern (trend, seasonality, etc.)
2. Choose the best forecasting method
3. Predict the next ${periods} data points

Format your response EXACTLY as:
METHOD: <method name, e.g., "Linear Trend", "Moving Average", "Exponential Smoothing">
CONFIDENCE: <low/medium/high>
EXPLANATION: <1-2 sentences about the pattern>
PREDICTIONS:
LABEL:<label> VALUE:<number>
LABEL:<label> VALUE:<number>
...

Use reasonable labels continuing the pattern in the data.`;
}

function parseForecastResponse(raw: string): ForecastResult {
  const methodM = raw.match(/METHOD:\s*(.*)/i);
  const confM = raw.match(/CONFIDENCE:\s*(.*)/i);
  const explM = raw.match(/EXPLANATION:\s*(.*?)(?=\nPREDICTIONS:|$)/is);

  const predictions: { label: string; value: number }[] = [];
  const predSection = raw.match(/PREDICTIONS:\s*([\s\S]*)/i)?.[1] ?? "";
  const predLines = predSection.split("\n").filter(l => l.includes("LABEL:"));
  for (const line of predLines) {
    const labelM = line.match(/LABEL:\s*(.*?)(?=\s+VALUE:|$)/);
    const valueM = line.match(/VALUE:\s*([\d.,-]+)/);
    if (labelM && valueM) {
      predictions.push({
        label: labelM[1].trim(),
        value: parseFloat(valueM[1].replace(/,/g, "")) || 0,
      });
    }
  }

  return {
    predictions,
    method: methodM?.[1]?.trim() ?? "Unknown",
    confidence: confM?.[1]?.trim() ?? "medium",
    explanation: explM?.[1]?.trim() ?? "",
  };
}

export async function forecastData(
  data: CellRangeData,
  periods: number,
  provider: AiConfig,
): Promise<ForecastResult> {
  if (!data.headers.length || !data.rows.length) {
    throw new Error("No data provided for forecasting");
  }
  const prompt = buildForecastPrompt(data, periods);
  const raw = await queryProvider(prompt, provider);
  return parseForecastResponse(raw);
}

// ─── AI Anomaly Detection ──────────────────────────────────

export interface AnomalyResult {
  anomalies: AnomalyItem[];
  summary: string;
  severity: "low" | "medium" | "high";
}

export interface AnomalyItem {
  row: number;
  col: number;
  value: string;
  reason: string;
  severity: "low" | "medium" | "high";
}

function buildAnomalyPrompt(data: CellRangeData): string {
  const table = formatDataAsTable(data);
  return `You are a data quality analyst specializing in anomaly detection. Analyze this spreadsheet data for anomalies and outliers.

## Spreadsheet Data
${table}

## Instructions
Look for:
1. Statistical outliers (values far from mean/median)
2. Data entry errors (implausible values, wrong sign, magnitude errors)
3. Pattern breaks (value that doesn't fit the trend)
4. Type inconsistencies (text in numeric column, date format mismatch)
5. Missing or empty values in required fields

Rate each anomaly severity: low, medium, or high.
Also rate the overall data quality severity: low, medium, or high.

Format your response EXACTLY as:
SUMMARY: <1-2 sentence summary>
SEVERITY: <low|medium|high>
ANOMALIES:
ROW:<row_index> COL:<col_index> VALUE:<cell_value> SEVERITY:<low|medium|high> REASON:<reason>

Row/col indices are 0-based (row 0 = first data row, not header). Max 25 anomalies.
If no anomalies found:
SUMMARY: No anomalies detected. Data appears consistent.
SEVERITY: low
ANOMALIES: none`;
}

function parseAnomalyResponse(raw: string, data: CellRangeData): AnomalyResult {
  const summaryM = raw.match(/SUMMARY:\s*(.*?)(?=\nSEVERITY:|$)/is);
  const severityM = raw.match(/SEVERITY:\s*(low|medium|high)/i);
  const summary = summaryM?.[1]?.trim() || "Analysis complete.";
  const severity = (severityM?.[1]?.toLowerCase() as "low" | "medium" | "high") ?? "low";

  const anomalies: AnomalyItem[] = [];
  const anomalySection = raw.match(/ANOMALIES:\s*([\s\S]*)/i)?.[1] ?? "";

  if (!anomalySection.toLowerCase().startsWith("none")) {
    const lines = anomalySection.split("\n").filter(l => l.includes("ROW:"));
    for (const line of lines) {
      const rowM = line.match(/ROW:\s*(\d+)/);
      const colM = line.match(/COL:\s*(\d+)/);
      const valM = line.match(/VALUE:\s*(.*?)(?=\s+SEVERITY:|$)/);
      const sevM = line.match(/SEVERITY:\s*(low|medium|high)/i);
      const reaM = line.match(/REASON:\s*(.*)/);
      if (rowM && colM) {
        const row = parseInt(rowM[1]);
        const col = parseInt(colM[1]);
        if (row < data.rows.length && col < data.headers.length) {
          anomalies.push({
            row,
            col,
            value: valM?.[1]?.trim() ?? String(data.rows[row]?.[col] ?? ""),
            severity: (sevM?.[1]?.toLowerCase() as "low" | "medium" | "high") ?? "low",
            reason: reaM?.[1]?.trim() ?? "",
          });
        }
      }
    }
  }

  return { anomalies, summary, severity };
}

export async function detectAnomalies(
  data: CellRangeData,
  provider: AiConfig,
): Promise<AnomalyResult> {
  if (!data.headers.length || !data.rows.length) {
    throw new Error("No data provided for anomaly detection");
  }
  const prompt = buildAnomalyPrompt(data);
  const raw = await queryProvider(prompt, provider);
  return parseAnomalyResponse(raw, data);
}
