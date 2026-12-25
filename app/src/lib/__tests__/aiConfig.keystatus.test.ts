import { beforeEach, describe, expect, it, vi } from "vitest";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

import {
  isAiKeySaved,
  refreshAiKeyStatus,
  rememberAiKeySaved,
  type AiConfig,
} from "../aiConfig";

const openai: AiConfig = { provider: "openai", model: "", port: 11434, endpoint: "" };
const local: AiConfig = { provider: "local", model: "", port: 11434, endpoint: "" };
const custom = (endpoint: string): AiConfig => ({ provider: "custom", model: "", port: 11434, endpoint });

describe("AI key status cache", () => {
  beforeEach(() => {
    localStorage.clear();
    invoke.mockReset();
  });

  it("reads back a remembered provider slot", () => {
    rememberAiKeySaved(openai, true);
    expect(isAiKeySaved(openai)).toBe(true);
  });

  it("scopes custom key status to its endpoint host", () => {
    rememberAiKeySaved(custom("https://a.example.com/v1"), true);
    expect(isAiKeySaved(custom("https://a.example.com/other"))).toBe(true);
    expect(isAiKeySaved(custom("https://b.example.net/v1"))).toBe(false);
  });

  it("stores only boolean status values", () => {
    rememberAiKeySaved(openai, true);
    const stored = JSON.parse(localStorage.getItem("fluxsheets-ai-key-status")!);
    expect(stored).toEqual({ openai_key: true });
    expect(Object.values(stored).every(value => typeof value === "boolean")).toBe(true);
  });

  it("refreshes and remembers secret_status", async () => {
    invoke.mockResolvedValue({ saved: true, last4: "1234" });
    await expect(refreshAiKeyStatus(openai)).resolves.toBe(true);
    expect(isAiKeySaved(openai)).toBe(true);
    expect(invoke).toHaveBeenCalledWith("secret_status", { name: "openai_key" });
  });

  it("never saves a local key status", () => {
    rememberAiKeySaved(local, true);
    expect(isAiKeySaved(local)).toBe(false);
    expect(localStorage.getItem("fluxsheets-ai-key-status")).toBeNull();
  });
});
