/**
 * Shared AI formula-assistant plumbing for the modal and inline formula flows.
 * AI egress stays disabled until the user has configured a provider.
 */

import { invoke } from "@tauri-apps/api/core";
import {
  DEFAULT_AI_CONFIG,
  hasSavedAiConfig,
  isAiKeySaved,
  loadAiConfig,
  toProvider,
  type AiConfig,
} from "./aiConfig";

export { DEFAULT_AI_CONFIG } from "./aiConfig";
export type AIConfig = AiConfig;

export function loadAIConfig(): AiConfig {
  return loadAiConfig();
}

/** AI egress is permitted only when the selected provider has been configured. */
export function isAIConfigured(config: AiConfig): boolean {
  return config.provider === "local" ? hasSavedAiConfig() : isAiKeySaved(config);
}

export async function queryAI(prompt: string, config: AiConfig): Promise<string> {
  const result = await invoke<string>("ai_query", {
    provider: toProvider(config),
    model: config.model,
    prompt,
  });
  return result.trim();
}
/** Context fed to the inline prompt builder. All fields are optional/best-effort. */
export interface InlinePromptContext {
  /** The text typed after the leading '=' (the partial formula so far). */
  partial: string;
  /** Active cell reference in A1 notation, e.g. "B10". */
  cellRef: string;
  /** A few adjacent cell values / headers for grounding, e.g. ["A1=Region", "A2=West"]. */
  neighbors?: string[];
}

/**
 * Build a concise prompt for the inline "Ask AI to write this formula" row.
 * Pure function → unit-testable, no network.
 */
export function buildInlineFormulaPrompt(ctx: InlinePromptContext): string {
  const partial = (ctx.partial ?? "").trim();
  const neighbors = (ctx.neighbors ?? []).filter(Boolean);
  const neighborBlock = neighbors.length > 0
    ? `\nNearby cells for context:\n${neighbors.map(n => `- ${n}`).join("\n")}`
    : "";

  return `You are a spreadsheet formula assistant. Complete or write a single A1-style spreadsheet formula.

Active cell: ${ctx.cellRef}
The user started typing (after '='): "${partial}"${neighborBlock}

Return ONLY the formula, starting with '='. No markdown, no backticks, no explanation.`;
}

/**
 * Extract a clean "=..."-prefixed formula from a raw LLM response.
 * Pure function → unit-testable. Returns null when nothing formula-shaped is found.
 */
export function extractFormula(raw: string): string | null {
  if (!raw) return null;
  const text = raw.trim();
  // Prefer an explicit FORMULA: line if the model used the dialog format.
  const labeled = text.match(/FORMULA:\s*(=.+)/i);
  if (labeled) return labeled[1].trim();
  // Otherwise take the first line that begins with '='.
  for (const line of text.split(/\r?\n/)) {
    const t = line.trim().replace(/^`+|`+$/g, "").trim();
    if (t.startsWith("=")) return t;
  }
  // Last resort: any =FUNC(...) anywhere.
  const anywhere = text.match(/(=[A-Za-z][A-Za-z0-9_.]*\s*\(.*\))/);
  return anywhere ? anywhere[1].trim() : null;
}
