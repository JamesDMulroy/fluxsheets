import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import type { AiConfig } from "../aiConfig";
import { keyStatus, removeKey, saveKey } from "../aiKeyActions";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

const mockedInvoke = vi.mocked(invoke);

describe("aiKeyActions", () => {
  beforeEach(() => {
    mockedInvoke.mockReset();
    localStorage.clear();
  });

  it("saves a custom key for its endpoint and stores only key status", async () => {
    mockedInvoke.mockResolvedValue({ saved: true, last4: "abcd" } as never);
    const config: AiConfig = { provider: "custom", model: "", port: 11434, endpoint: "https://ai.example.com/v1" };

    await expect(saveKey(config, "secret-abcd")).resolves.toEqual({ saved: true, last4: "abcd" });

    expect(mockedInvoke).toHaveBeenCalledWith("secret_set", {
      name: "custom_key", value: "secret-abcd", endpoint: "https://ai.example.com/v1",
    });
    for (let i = 0; i < localStorage.length; i += 1) {
      expect(localStorage.getItem(localStorage.key(i)!)).not.toContain("secret-abcd");
    }
  });

  it("removes a saved openai key", async () => {
    mockedInvoke.mockResolvedValue({ saved: false, last4: null } as never);
    const config: AiConfig = { provider: "openai", model: "", port: 11434, endpoint: "" };

    await removeKey(config);

    expect(mockedInvoke).toHaveBeenCalledWith("secret_clear", { name: "openai_key" });
  });

  it("does not query status for a local model", async () => {
    const config: AiConfig = { provider: "local", model: "llama3", port: 11434, endpoint: "" };

    await expect(keyStatus(config)).resolves.toBeNull();
    expect(mockedInvoke).not.toHaveBeenCalled();
  });
});
