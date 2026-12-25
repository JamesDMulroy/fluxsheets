import { beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...args: unknown[]) => invokeMock(...args) }));

import { queryAI } from "./aiFormula";
import type { AiConfig } from "./aiConfig";

beforeEach(() => { invokeMock.mockReset(); });

describe("queryAI uses the Tauri secret-safe command", () => {
  it("sends one ai_query with provider/model/prompt and no key", async () => {
    invokeMock.mockResolvedValue("  =SUM(A1:A10)  ");
    const config: AiConfig = { provider: "openai", model: "gpt-4o-mini", port: 11434, endpoint: "" };

    const result = await queryAI("sum column A", config);

    expect(invokeMock).toHaveBeenCalledTimes(1);
    expect(invokeMock).toHaveBeenCalledWith("ai_query", {
      provider: { kind: "openai" },
      model: "gpt-4o-mini",
      prompt: "sum column A",
    });
    expect(result).toBe("=SUM(A1:A10)");
  });

  it("propagates a rejected invoke", async () => {
    invokeMock.mockRejectedValue(new Error("credential unavailable"));
    const config: AiConfig = { provider: "local", model: "model", port: 11434, endpoint: "" };
    await expect(queryAI("hi", config)).rejects.toThrow("credential unavailable");
  });
});
