import { beforeEach, describe, expect, it, vi } from "vitest";
import { analyzeData } from "../aiDataAnalysis";
import type { AiConfig } from "../aiConfig";

const { invokeMock } = vi.hoisted(() => ({ invokeMock: vi.fn() }));

vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));

const cannedResponse = "ANALYSIS: Revenue increased.\nCHART: line";
const data = { headers: ["Revenue"], rows: [[10], [20]] };

describe("analyzeData Rust query", () => {
  beforeEach(() => {
    invokeMock.mockReset();
    invokeMock.mockResolvedValue(cannedResponse);
  });

  it("sends an OpenAI query without a key and parses its response", async () => {
    const config: AiConfig = { provider: "openai", model: "gpt-test", port: 11434, endpoint: "" };

    const result = await analyzeData(data, "What changed?", config);

    expect(invokeMock).toHaveBeenCalledTimes(1);
    const [command, args] = invokeMock.mock.calls[0];
    expect(command).toBe("ai_query");
    expect(args).toEqual({ provider: { kind: "openai" }, model: "gpt-test", prompt: expect.any(String) });
    expect(JSON.stringify(invokeMock.mock.calls)).not.toMatch(/key|secret|token/i);
    expect(result).toEqual({ analysis: "Revenue increased.", suggestedChartType: "line" });
  });

  it("sends a local query with its port and parses its response", async () => {
    const config: AiConfig = { provider: "local", model: "llama-test", port: 11434, endpoint: "" };

    const result = await analyzeData(data, "What changed?", config);

    expect(invokeMock).toHaveBeenCalledTimes(1);
    const [command, args] = invokeMock.mock.calls[0];
    expect(command).toBe("ai_query");
    expect(args).toEqual({ provider: { kind: "local", port: 11434 }, model: "llama-test", prompt: expect.any(String) });
    expect(JSON.stringify(invokeMock.mock.calls)).not.toMatch(/key|secret|token/i);
    expect(result).toEqual({ analysis: "Revenue increased.", suggestedChartType: "line" });
  });
});
