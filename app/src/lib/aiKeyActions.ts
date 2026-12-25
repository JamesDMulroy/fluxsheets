import { invoke } from "@tauri-apps/api/core";
import {
  rememberAiKeySaved,
  secretEndpointFor,
  secretNameFor,
  type AiConfig,
} from "./aiConfig";

export type SecretStatus = { saved: boolean; last4: string | null };

export async function keyStatus(config: AiConfig): Promise<SecretStatus | null> {
  const name = secretNameFor(config);
  if (name === null) return null;
  const endpoint = secretEndpointFor(config);
  const args = endpoint === undefined ? { name } : { name, endpoint };
  const result = await invoke<SecretStatus>("secret_status", args);
  rememberAiKeySaved(config, result.saved);
  return result;
}

export async function saveKey(config: AiConfig, value: string): Promise<SecretStatus> {
  const name = secretNameFor(config);
  if (name === null) throw new Error("No key needed for a local model.");
  const endpoint = secretEndpointFor(config);
  const args = endpoint === undefined ? { name, value } : { name, value, endpoint };
  const result = await invoke<SecretStatus>("secret_set", args);
  rememberAiKeySaved(config, result.saved);
  return result;
}

export async function removeKey(config: AiConfig): Promise<SecretStatus> {
  const name = secretNameFor(config);
  if (name === null) throw new Error("No key needed for a local model.");
  const endpoint = secretEndpointFor(config);
  const args = endpoint === undefined ? { name } : { name, endpoint };
  const result = await invoke<SecretStatus>("secret_clear", args);
  rememberAiKeySaved(config, result.saved);
  return result;
}
