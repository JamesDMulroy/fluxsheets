import { beforeEach, describe, expect, it, vi } from "vitest";

const { invoke, saveAiConfig } = vi.hoisted(() => ({ invoke: vi.fn(), saveAiConfig: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("../aiConfig", () => ({ saveAiConfig }));

import { migrateAiSecrets } from "../secretsMigration";

const KEY = "fluxsheets-ai-config";
const message = "Your AI key could not be moved to the system credential store; it is still saved as before. Try again from Settings.";

describe("migrateAiSecrets", () => {
  beforeEach(() => {
    localStorage.clear();
    invoke.mockReset();
    saveAiConfig.mockReset().mockResolvedValue(undefined);
  });

  it("stores and verifies the key before removing it from localStorage", async () => {
    const old = { provider: "openai-compatible", apiKey: "sk-test-1234", model: "gpt-test", endpoint: "https://api.openai.com/v1" };
    localStorage.setItem(KEY, JSON.stringify(old));
    invoke.mockResolvedValueOnce({ saved: true }).mockResolvedValueOnce({ saved: true, last4: "1234" });

    expect(await migrateAiSecrets()).toEqual({ migrated: true });
    expect(invoke).toHaveBeenCalledTimes(2);
    expect(invoke).toHaveBeenNthCalledWith(1, "secret_set", { name: "openai_key", value: old.apiKey });
    expect(saveAiConfig).toHaveBeenCalledWith({ provider: "openai", model: "gpt-test", port: 11434, endpoint: "" });
    expect(JSON.parse(localStorage.getItem(KEY)!)).not.toHaveProperty("apiKey");
  });

  it("saves a full Anthropic config", async () => {
    localStorage.setItem(KEY, JSON.stringify({ provider: "anthropic", apiKey: "secret-1234", model: "claude" }));
    invoke.mockResolvedValueOnce({ saved: true }).mockResolvedValueOnce({ saved: true, last4: "1234" });
    await migrateAiSecrets();
    expect(saveAiConfig).toHaveBeenCalledWith({ provider: "anthropic", model: "claude", port: 11434, endpoint: "" });
  });

  it.each(["reject", "mismatch"]) ("preserves the original entry when verification %s", async (failure) => {
    const original = '{ "provider": "anthropic", "apiKey": "secret-1234", "model": "claude" }';
    localStorage.setItem(KEY, original);
    if (failure === "reject") invoke.mockRejectedValueOnce(new Error("failed"));
    else invoke.mockResolvedValueOnce({ saved: true }).mockResolvedValueOnce({ saved: true, last4: "0000" });

    expect(await migrateAiSecrets()).toEqual({ migrated: false, message });
    expect(localStorage.getItem(KEY)).toBe(original);
  });

  it("maps localhost to local with its port and does not store the key", async () => {
    localStorage.setItem(KEY, JSON.stringify({ provider: "openai-compatible", apiKey: "local-secret", model: "local-model", endpoint: "http://localhost:12345/v1" }));

    expect(await migrateAiSecrets()).toEqual({ migrated: true });
    expect(invoke).not.toHaveBeenCalled();
    expect(saveAiConfig).toHaveBeenCalledWith({ provider: "local", model: "local-model", port: 12345, endpoint: "" });
  });

  it("saves a full custom config with its endpoint", async () => {
    const endpoint = "https://ai.example.com/v1";
    localStorage.setItem(KEY, JSON.stringify({ provider: "openai-compatible", apiKey: "custom-secret", model: "custom-model", endpoint }));
    invoke.mockResolvedValueOnce({ saved: true }).mockResolvedValueOnce({ saved: true, last4: "cret" });
    await migrateAiSecrets();
    expect(saveAiConfig).toHaveBeenCalledWith({ provider: "custom", model: "custom-model", port: 11434, endpoint });
  });
});

describe("keyless local endpoints", () => {
  beforeEach(() => {
    localStorage.clear();
    invoke.mockReset();
    saveAiConfig.mockReset().mockResolvedValue(undefined);
  });

  it("migrates a keyless localhost endpoint on a non-default port", async () => {
    localStorage.setItem(KEY, JSON.stringify({ provider: "openai-compatible", model: "local-model", endpoint: "http://localhost:1234/v1" }));
    expect(await migrateAiSecrets()).toEqual({ migrated: true });
    expect(saveAiConfig).toHaveBeenCalledWith({ provider: "local", model: "local-model", port: 1234, endpoint: "" });
    expect(invoke).not.toHaveBeenCalled();
  });

  it("does not migrate the default keyless local endpoint", async () => {
    localStorage.setItem(KEY, JSON.stringify({ provider: "openai-compatible", model: "local-model", endpoint: "http://localhost:11434/v1/" }));
    expect(await migrateAiSecrets()).toEqual({ migrated: false });
    expect(saveAiConfig).not.toHaveBeenCalled();
    expect(invoke).not.toHaveBeenCalled();
  });

  it("does not overwrite an existing v2 config", async () => {
    localStorage.setItem(KEY, JSON.stringify({ provider: "openai-compatible", model: "old-model", endpoint: "http://localhost:1234/v1" }));
    localStorage.setItem("fluxsheets-ai-config-v2", JSON.stringify({ provider: "openai", model: "new-model" }));
    expect(await migrateAiSecrets()).toEqual({ migrated: false });
    expect(saveAiConfig).not.toHaveBeenCalled();
    expect(invoke).not.toHaveBeenCalled();
  });

  it("does not migrate a keyless non-localhost endpoint", async () => {
    localStorage.setItem(KEY, JSON.stringify({ provider: "openai-compatible", model: "remote-model", endpoint: "https://ai.example.com/v1" }));
    expect(await migrateAiSecrets()).toEqual({ migrated: false });
    expect(saveAiConfig).not.toHaveBeenCalled();
    expect(invoke).not.toHaveBeenCalled();
  });
});
