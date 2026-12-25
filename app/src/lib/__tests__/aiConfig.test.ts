import { beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_AI_CONFIG,
  loadAiConfig,
  saveAiConfig,
  secretEndpointFor,
  secretNameFor,
  toProvider,
  type AiConfig,
} from "../aiConfig";

describe("aiConfig", () => {
  beforeEach(() => localStorage.clear());

  it("returns the default config when nothing is stored", () => {
    expect(loadAiConfig()).toEqual(DEFAULT_AI_CONFIG);
  });

  it("round trips the non-secret config", () => {
    const config: AiConfig = { provider: "custom", model: "m1", port: 9000, endpoint: "https://ai.example" };
    saveAiConfig(config);
    expect(loadAiConfig()).toEqual(config);
  });

  it("falls back to defaults for invalid JSON", () => {
    localStorage.setItem("fluxsheets-ai-config-v2", "{");
    expect(loadAiConfig()).toEqual(DEFAULT_AI_CONFIG);
  });

  it("maps each provider and secret name", () => {
    const config = (provider: AiConfig["provider"]): AiConfig => ({ ...DEFAULT_AI_CONFIG, provider });
    expect(toProvider(config("anthropic"))).toEqual({ kind: "anthropic" });
    expect(secretNameFor(config("anthropic"))).toBe("anthropic_key");
    expect(toProvider(config("openai"))).toEqual({ kind: "openai" });
    expect(secretNameFor(config("openai"))).toBe("openai_key");
    expect(toProvider(config("local"))).toEqual({ kind: "local", port: 11434 });
    expect(secretNameFor(config("local"))).toBeNull();
    expect(toProvider(config("custom"))).toEqual({ kind: "custom", endpoint: "" });
    expect(secretNameFor(config("custom"))).toBe("custom_key");
    expect(secretEndpointFor(config("custom"))).toBe("");
    expect(secretEndpointFor(config("local"))).toBeUndefined();
  });

  it("never saves an apiKey field passed through a cast", () => {
    saveAiConfig({ ...DEFAULT_AI_CONFIG, apiKey: "should-not-persist" } as AiConfig);
    const saved = JSON.parse(localStorage.getItem("fluxsheets-ai-config-v2")!);
    expect(saved).not.toHaveProperty("apiKey");
  });
});
