import { describe, expect, it, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { ACCENT_HEX } from "../types";
import type { AppSettings } from "../types";
import { applyTheme } from "./appStore";

// Regression for the axe finding that white text on the default dark-theme
// --fs-accent (#16a06d) is 3.34:1, below WCAG AA's 4.5:1 for UI text. Fixed by
// a semantic --fs-accent-foreground token: dark/black on the default dark
// theme and every bright custom palette, white only on the light theme's
// darker jade. This test enumerates every palette/theme combination the app
// can actually render and asserts >=4.5:1, so a future hex tweak that
// reintroduces a failing pair is caught here instead of by axe in e2e.

function relLuminance(hex: string): number {
  const n = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16) / 255);
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(hexA: string, hexB: string): number {
  const [la, lb] = [relLuminance(hexA), relLuminance(hexB)].sort((a, b) => b - a);
  return (la + 0.05) / (lb + 0.05);
}

const cssPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "../styles/globals.css");
const css = readFileSync(cssPath, "utf-8");

function extractBlock(selector: string): string {
  const start = css.indexOf(selector);
  if (start === -1) throw new Error(`selector not found in globals.css: ${selector}`);
  const open = css.indexOf("{", start);
  const close = css.indexOf("}", open);
  return css.slice(open, close);
}

function extractVar(block: string, name: string): string {
  const m = block.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`));
  if (!m) throw new Error(`${name} not found in block`);
  return m[1];
}

describe("accent-fill foreground contrast (WCAG AA >= 4.5:1)", () => {
  it("default dark-theme jade (accent + hover) meets AA with its black foreground", () => {
    const block = extractBlock('[data-theme="dark"]');
    const fg = extractVar(block, "--fs-accent-foreground");
    const accent = extractVar(block, "--fs-accent");
    const hover = extractVar(block, "--fs-accent-hover");
    expect(fg.toLowerCase()).toBe("#000000");
    expect(contrast(accent, fg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(hover, fg)).toBeGreaterThanOrEqual(4.5);
  });

  it("default light-theme darker jade (accent + hover) meets AA with its white foreground", () => {
    const block = extractBlock('[data-theme="light"]');
    const fg = extractVar(block, "--fs-accent-foreground");
    const accent = extractVar(block, "--fs-accent");
    const hover = extractVar(block, "--fs-accent-hover");
    expect(fg.toLowerCase()).toBe("#ffffff");
    expect(contrast(accent, fg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(hover, fg)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(["violet", "blue", "emerald", "rose"] as const)(
    "custom %s palette (accent + hover) meets AA with its black foreground, from both CSS and ACCENT_HEX",
    (name) => {
      const cssBlock = extractBlock(`[data-accent="${name}"]`);
      const cssFg = extractVar(cssBlock, "--fs-accent-foreground");
      const cssAccent = extractVar(cssBlock, "--fs-accent");
      const cssHover = extractVar(cssBlock, "--fs-accent-hover");
      expect(cssFg.toLowerCase()).toBe("#000000");
      expect(contrast(cssAccent, cssFg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(cssHover, cssFg)).toBeGreaterThanOrEqual(4.5);

      const entry = ACCENT_HEX[name];
      expect(entry).toBeDefined();
      expect(entry!.foreground.toLowerCase()).toBe("#000000");
      expect(contrast(entry!.main, entry!.foreground)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(entry!.hover, entry!.foreground)).toBeGreaterThanOrEqual(4.5);
    },
  );
});

describe("applyTheme accent inline-style handling", () => {
  function stubDocument() {
    const attrs = new Map<string, string>();
    const styleProps = new Map<string, string>();
    const documentElement = {
      setAttribute: (k: string, v: string) => attrs.set(k, v),
      getAttribute: (k: string) => attrs.get(k) ?? null,
      style: {
        setProperty: (k: string, v: string) => styleProps.set(k, v),
        removeProperty: (k: string) => styleProps.delete(k),
      },
    };
    vi.stubGlobal("document", { documentElement });
    return { attrs, styleProps };
  }

  afterEach(() => vi.unstubAllGlobals());

  const baseSettings = { theme: "dark", accentColor: "green" } as AppSettings;

  it("sets inline overrides (including foreground) for a custom accent", () => {
    const { styleProps } = stubDocument();
    applyTheme({ ...baseSettings, accentColor: "violet" });

    expect(styleProps.get("--fs-accent")).toBe(ACCENT_HEX.violet!.main);
    expect(styleProps.get("--fs-accent-hover")).toBe(ACCENT_HEX.violet!.hover);
    expect(styleProps.get("--fs-accent-glow")).toBe(ACCENT_HEX.violet!.glow);
    expect(styleProps.get("--fs-accent-foreground")).toBe(ACCENT_HEX.violet!.foreground);
  });

  it("returning to green removes every inline accent override left by a prior custom accent", () => {
    const { styleProps } = stubDocument();
    applyTheme({ ...baseSettings, accentColor: "rose" });
    expect(styleProps.size).toBeGreaterThan(0);

    applyTheme({ ...baseSettings, accentColor: "green" });

    expect(styleProps.has("--fs-accent")).toBe(false);
    expect(styleProps.has("--fs-accent-hover")).toBe(false);
    expect(styleProps.has("--fs-accent-glow")).toBe(false);
    expect(styleProps.has("--fs-accent-foreground")).toBe(false);
  });
});
