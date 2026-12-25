import { invoke } from "@tauri-apps/api/core";

export type AiProviderKind = "anthropic" | "openai" | "local" | "custom";

export interface AiConfig {
  provider: AiProviderKind;
  model: string;
  port: number;
  endpoint: string;
}

export const DEFAULT_AI_CONFIG: AiConfig = {
  provider: "local",
  model: "",
  port: 11434,
  endpoint: "",
};

const STORAGE_KEY = "fluxsheets-ai-config-v2";
const KEY_STATUS_STORAGE_KEY = "fluxsheets-ai-key-status";

function keyStatusSlot(config: AiConfig): string | null {
  const name = secretNameFor(config);
  if (name === null) return null;
  if (config.provider !== "custom") return name;
  try {
    return `${name}@${new URL(config.endpoint).host}`;
  } catch {
    return null;
  }
}

export function hasSavedAiConfig(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== null;
  } catch {
    return false;
  }
}

export function rememberAiKeySaved(config: AiConfig, saved: boolean): void {
  const slot = keyStatusSlot(config);
  if (slot === null) return;
  try {
    const stored = localStorage.getItem(KEY_STATUS_STORAGE_KEY);
    const parsed: unknown = stored === null ? {} : JSON.parse(stored);
    const statuses = parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : {};
    if (saved) statuses[slot] = true;
    else delete statuses[slot];
    localStorage.setItem(KEY_STATUS_STORAGE_KEY, JSON.stringify(statuses));
  } catch {
    // Status is a convenience cache; credential storage remains authoritative.
  }
}

export function isAiKeySaved(config: AiConfig): boolean {
  const slot = keyStatusSlot(config);
  if (slot === null) return false;
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY_STATUS_STORAGE_KEY) ?? "{}");
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
      && (parsed as Record<string, unknown>)[slot] === true;
  } catch {
    return false;
  }
}

export async function refreshAiKeyStatus(config: AiConfig): Promise<boolean> {
  const name = secretNameFor(config);
  if (name === null) return false;
  try {
    const endpoint = secretEndpointFor(config);
    const args = endpoint === undefined ? { name } : { name, endpoint };
    const result = await invoke<{ saved: boolean }>("secret_status", args);
    rememberAiKeySaved(config, result.saved);
    return result.saved;
  } catch {
    return false;
  }
}

export type AiQueryProvider =
  | { kind: "anthropic" }
  | { kind: "openai" }
  | { kind: "local"; port: number }
  | { kind: "custom"; endpoint: string };

export function loadAiConfig(): AiConfig {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === null) return { ...DEFAULT_AI_CONFIG };
    const parsed: unknown = JSON.parse(stored);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ...DEFAULT_AI_CONFIG };
    }
    return { ...DEFAULT_AI_CONFIG, ...parsed } as AiConfig;
  } catch {
    return { ...DEFAULT_AI_CONFIG };
  }
}

export function saveAiConfig(config: AiConfig): void {
  const { provider, model, port, endpoint } = config;
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ provider, model, port, endpoint }));
}

export function toProvider(config: AiConfig): AiQueryProvider {
  switch (config.provider) {
    case "anthropic":
      return { kind: "anthropic" };
    case "openai":
      return { kind: "openai" };
    case "local":
      return { kind: "local", port: config.port };
    case "custom":
      return { kind: "custom", endpoint: config.endpoint };
  }
}

export function secretNameFor(
  config: AiConfig,
): "anthropic_key" | "openai_key" | "custom_key" | null {
  switch (config.provider) {
    case "anthropic":
      return "anthropic_key";
    case "openai":
      return "openai_key";
    case "custom":
      return "custom_key";
    case "local":
      return null;
  }
}

export function secretEndpointFor(config: AiConfig): string | undefined {
  return config.provider === "custom" ? config.endpoint : undefined;
}
