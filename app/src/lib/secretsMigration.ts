import { invoke } from "@tauri-apps/api/core";
import { saveAiConfig, type AiConfig } from "./aiConfig";

const STORAGE_KEY = "fluxsheets-ai-config";
const SAVED_CONFIG_KEY = "fluxsheets-ai-config-v2";
const FAILURE_MESSAGE = "Your AI key could not be moved to the system credential store; it is still saved as before. Try again from Settings.";

type OldConfig = {
  provider: "anthropic" | "openai-compatible";
  apiKey?: string;
  model: string;
  endpoint?: string;
};

type SecretName = "anthropic_key" | "openai_key" | "custom_key";
export async function migrateAiSecrets(): Promise<{ migrated: boolean; message?: string }> {
  const original = localStorage.getItem(STORAGE_KEY);
  if (!original) return { migrated: false };

  let config: OldConfig;
  try {
    config = JSON.parse(original) as OldConfig;
  } catch {
    return { migrated: false };
  }
  if (!config.apiKey) {
    if (localStorage.getItem(SAVED_CONFIG_KEY) || config.provider !== "openai-compatible" || !config.endpoint) {
      return { migrated: false };
    }
    const normalizedEndpoint = config.endpoint.replace(/\/+$/, "");
    let localUrl: URL;
    try {
      localUrl = new URL(config.endpoint);
    } catch {
      return { migrated: false };
    }
    if (
      (localUrl.hostname !== "localhost" && localUrl.hostname !== "127.0.0.1") ||
      normalizedEndpoint === "http://localhost:11434/v1"
    ) {
      return { migrated: false };
    }
    await saveAiConfig({ provider: "local", model: config.model, port: Number(localUrl.port) || 11434, endpoint: "" });
    return { migrated: true };
  }

  let targetProvider: AiConfig["provider"];
  let port = 11434;
  let savedEndpoint = "";
  let name: SecretName | undefined;
  let endpoint: string | undefined;
  if (config.provider === "anthropic") {
    targetProvider = "anthropic";
    name = "anthropic_key";
  } else if (config.provider === "openai-compatible" && config.endpoint) {
    endpoint = config.endpoint;
    let url: URL;
    try {
      url = new URL(endpoint);
    } catch {
      return { migrated: false, message: FAILURE_MESSAGE };
    }
    if (url.hostname === "localhost" || url.hostname === "127.0.0.1") {
      targetProvider = "local";
      port = Number(url.port) || 11434;
    } else if (url.hostname === "api.openai.com") {
      targetProvider = "openai";
      name = "openai_key";
    } else {
      targetProvider = "custom";
      savedEndpoint = endpoint;
      name = "custom_key";
    }
  } else {
    return { migrated: false, message: FAILURE_MESSAGE };
  }

  try {
    if (name) {
      await invoke("secret_set", { name, value: config.apiKey, ...(name === "custom_key" ? { endpoint } : {}) });
      const status = await invoke<{ saved: boolean; last4: string | null }>("secret_status", { name, ...(name === "custom_key" ? { endpoint } : {}) });
      if (!status.saved || status.last4 !== config.apiKey.slice(-4)) throw new Error("credential verification failed");
    }
    await saveAiConfig({ provider: targetProvider, model: config.model, port, endpoint: savedEndpoint });
    const updated = { ...config };
    delete updated.apiKey;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    return { migrated: true };
  } catch {
    // Restore the exact original serialization, including whitespace and property order.
    localStorage.setItem(STORAGE_KEY, original);
    return { migrated: false, message: FAILURE_MESSAGE };
  }
}
