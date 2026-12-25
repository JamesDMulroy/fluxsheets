import { useState } from "react";
import { useAppStore } from "../store/appStore";
import { useSheetStore } from "../store/sheetStore";

export function validateFrozenPaneValue(value: number, max: number): number | null {
  return Number.isFinite(value) && value >= 0 && value <= max ? value : null;
}

export function validateAutoSaveInterval(value: number): number | null {
  return Number.isFinite(value) && value >= 5 && value <= 300 ? value : null;
}
import type { AccentColor } from "../types";
import { useDialogA11y } from "../hooks/useDialogA11y";
import { invoke } from "../lib/safeTauri";
import { AiKeyField } from "./AiKeyField";
import { loadAiConfig, saveAiConfig, type AiConfig, type AiProviderKind } from "../lib/aiConfig";

/** Detect whether the opt-in local REST API is available through its fixed Rust probe. */
export async function probeLocalRestHealth(): Promise<boolean> {
  return (await invoke<boolean>("probe_local_api")?.catch(() => false)) ?? false;
}

export function Settings() {
  const settings = useAppStore(s => s.settings);
  const updateSettings = useAppStore(s => s.updateSettings);
  const toggleSettings = useAppStore(s => s.toggleSettings);
  const setFrozenRows = useSheetStore(s => s.setFrozenRows);
  const setFrozenCols = useSheetStore(s => s.setFrozenCols);
  const sheet = useSheetStore(s => s.activeSheet());

  const [aiCfg, setAiCfg] = useState<AiConfig>(() => loadAiConfig());
  const accents: AccentColor[] = ["green", "violet", "blue", "emerald", "rose"];
  const { dialogRef, dialogProps } = useDialogA11y(true);

  // ── API Access (Developer): reveal the per-session REST/MCP token ──────────
  // The token is only meaningful when the local REST API is enabled (the app was
  // launched with FLUXSHEETS_API=1). We detect enablement by probing the
  // unauthenticated /api/health endpoint, and ONLY then fetch the in-memory token via
  // the `get_api_token` IPC command. This never writes the token to disk and does not
  // enable the API — it just surfaces the token an operator needs for the MCP server.
  const [apiState, setApiState] = useState<"idle" | "checking" | "enabled" | "disabled">("idle");
  const [apiToken, setApiToken] = useState("");
  const [tokenCopied, setTokenCopied] = useState(false);

  async function revealApiToken() {
    setApiState("checking");
    setApiToken("");
    setTokenCopied(false);
    // 1) Is the opt-in REST server actually up? (health is unauthenticated)
    const up = await probeLocalRestHealth();
    if (!up) {
      setApiState("disabled");
      return;
    }
    // 2) It's up — retrieve the in-memory session token via IPC (never touches disk).
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      const token = await invoke<string>("get_api_token");
      setApiToken(token);
      setApiState("enabled");
    } catch {
      setApiState("disabled");
    }
  }

  async function copyApiToken() {
    try {
      await navigator.clipboard.writeText(apiToken);
      setTokenCopied(true);
      setTimeout(() => setTokenCopied(false), 1500);
    } catch {
      /* clipboard unavailable — user can select the field manually */
    }
  }

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        background: "rgba(0,0,0,0.5)",
        zIndex: 100,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
      onClick={e => { if (e.target === e.currentTarget) toggleSettings(); }}
    >
      <div
        ref={dialogRef}
        {...dialogProps}
        aria-labelledby="settings-dialog-title"
        style={{
          width: 400,
          maxHeight: "80vh",
          background: "var(--fs-surface)",
          border: "1px solid var(--fs-border)",
          borderRadius: 8,
          padding: 20,
          overflowY: "auto",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <h2 id="settings-dialog-title" style={{ margin: 0, fontSize: 16, fontWeight: 600, color: "var(--fs-text)" }}>Settings</h2>
          <button onClick={toggleSettings} title="Close Settings" style={closeBtnStyle}>✕</button>
        </div>

        <Section title="Theme">
          <div style={{ display: "flex", gap: 8 }}>
            <ThemeBtn label="Dark" active={settings.theme === "dark"} onClick={() => updateSettings({ theme: "dark" })} />
            <ThemeBtn label="Light" active={settings.theme === "light"} onClick={() => updateSettings({ theme: "light" })} />
          </div>
        </Section>

        <Section title="Accent Color">
          <div style={{ display: "flex", gap: 6 }}>
            {accents.map(c => (
              <button
                key={c}
                onClick={() => updateSettings({ accentColor: c })}
                aria-label={`Accent color ${c}`}
                aria-pressed={settings.accentColor === c}
                title={`Accent color ${c}`}
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: "50%",
                  border: settings.accentColor === c ? "2px solid var(--fs-text)" : "2px solid transparent",
                  background: c === "green" ? "#16a06d" : c === "violet" ? "#8b5cf6" : c === "blue" ? "#3b82f6" : c === "emerald" ? "#10b981" : "#f43f5e",
                  cursor: "pointer",
                }}
              />
            ))}
          </div>
        </Section>

        <Section title="Grid">
          <Toggle label="Show Grid Lines" checked={settings.gridLines} onChange={v => updateSettings({ gridLines: v })} />
        </Section>

        <Section title="Freeze Panes">
          <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
            <label style={labelStyle}>
              Rows:
              <input
                type="number"
                min={0}
                max={20}
                value={sheet.frozenRows}
                onChange={e => { const value = validateFrozenPaneValue(parseInt(e.target.value), 20); if (value !== null) setFrozenRows(value); }}
                style={numInputStyle}
              />
            </label>
            <label style={labelStyle}>
              Cols:
              <input
                type="number"
                min={0}
                max={10}
                value={sheet.frozenCols}
                onChange={e => { const value = validateFrozenPaneValue(parseInt(e.target.value), 10); if (value !== null) setFrozenCols(value); }}
                style={numInputStyle}
              />
            </label>
          </div>
        </Section>

        <Section title="Auto-Save">
          <Toggle label="Enable Auto-Save" checked={settings.autoSave} onChange={v => updateSettings({ autoSave: v })} />
          {settings.autoSave && (
            <label style={{ ...labelStyle, marginTop: 8 }}>
              Interval:
              <input
                type="number"
                min={5}
                max={300}
                value={settings.autoSaveIntervalSec}
                onChange={e => { const value = validateAutoSaveInterval(parseInt(e.target.value)); if (value !== null) updateSettings({ autoSaveIntervalSec: value }); }}
                style={numInputStyle}
              />
              <span style={{ fontSize: 11, color: "var(--fs-text-muted)" }}>sec</span>
            </label>
          )}
        </Section>

        <Section title="Advanced surfaces (off by default)">
          <p style={{ fontSize: 11, color: "var(--fs-text-muted)", marginBottom: 8 }}>
            Heavy or networked features. Leaving these off keeps FluxSheets fully local, offline, and private.
          </p>
          {([
            ["realtimeCollab", "Real-time collaboration (preview)"],
            ["aiAssistant", "AI assistant (AI Formula / Analysis / =AI())"],
          ] as [keyof typeof settings.surfaces, string][]).map(([key, label]) => (
            <Toggle
              key={key}
              label={label}
              checked={settings.surfaces?.[key] ?? false}
              onChange={v => updateSettings({ surfaces: { ...settings.surfaces, [key]: v } })}
            />
          ))}
        </Section>

        <Section title="AI Provider">
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <label style={labelStyle}>Provider</label>
            <select
              value={aiCfg.provider}
              onChange={e => { const c = { ...aiCfg, provider: e.target.value as AiProviderKind }; setAiCfg(c); saveAiConfig(c); }}
              aria-label="AI provider"
              style={{ ...selectStyle, width: "100%" }}
            >
              <option value="anthropic">Anthropic</option>
              <option value="openai">OpenAI</option>
              <option value="local">Local model</option>
              <option value="custom">Custom endpoint</option>
            </select>
            <div style={{ fontSize: 10, color: "var(--fs-text-muted)" }}>
              {aiCfg.provider === "anthropic" && "Uses your Anthropic API key."}
              {aiCfg.provider === "openai" && "Uses your OpenAI API key."}
              {aiCfg.provider === "local" && "A model server running on this computer, such as Ollama or LM Studio. Servers on other computers on your network are not supported."}
              {aiCfg.provider === "custom" && "A public HTTPS address that speaks the OpenAI API. The key you save is only sent to this host."}
            </div>
            <label style={labelStyle}>Model</label>
            <input
              type="text"
              value={aiCfg.model}
              onChange={e => { const c = { ...aiCfg, model: e.target.value }; setAiCfg(c); saveAiConfig(c); }}
              placeholder={aiCfg.provider === "anthropic" ? "claude-sonnet-4-5-20250929" : "gpt-4o-mini"}
              style={{ ...selectStyle, width: "100%" }}
            />
            {aiCfg.provider === "local" && (
              <>
                <label style={labelStyle}>Port</label>
                <input
                  type="number"
                  value={aiCfg.port}
                  onChange={e => { const c = { ...aiCfg, port: Number(e.target.value) }; setAiCfg(c); saveAiConfig(c); }}
                  aria-label="Local model port"
                  style={{ ...selectStyle, width: "100%" }}
                />
              </>
            )}
            {aiCfg.provider === "custom" && (
              <>
                <label style={labelStyle}>Endpoint</label>
                <input
                  type="text"
                  value={aiCfg.endpoint}
                  onChange={e => { const c = { ...aiCfg, endpoint: e.target.value }; setAiCfg(c); saveAiConfig(c); }}
                  placeholder="https://api.example.com/v1"
                  aria-label="Custom endpoint"
                  style={{ ...selectStyle, width: "100%" }}
                />
              </>
            )}
            <AiKeyField config={aiCfg} />
          </div>
        </Section>

        <Section title="API Access (Developer)">
          <p style={{ fontSize: 11, color: "var(--fs-text-muted)", marginBottom: 8 }}>
            The local REST API (and the MCP server that wraps it) is off unless you launch
            FluxSheets with <code>FLUXSHEETS_API=1</code>. When it's on, AI tools use a
            per-session token to drive this workbook.
          </p>
          <button onClick={revealApiToken} title="Check API status and reveal the session token" style={{
            padding: "5px 12px",
            border: "1px solid var(--fs-border)",
            borderRadius: 4,
            background: "var(--fs-bg-tertiary)",
            color: "var(--fs-text)",
            cursor: "pointer",
            fontSize: 12,
          }}>
            {apiState === "checking" ? "Checking…" : apiState === "enabled" ? "Refresh token" : "Show API token"}
          </button>

          {apiState === "disabled" && (
            <div style={{ fontSize: 11, color: "var(--fs-text-muted)", marginTop: 8 }}>
              API is not enabled. Restart FluxSheets with the environment variable
              {" "}<code>FLUXSHEETS_API=1</code> to turn on the local REST API, then try again.
            </div>
          )}

          {apiState === "enabled" && (
            <div style={{ marginTop: 8 }}>
              <div style={{ display: "flex", gap: 6 }}>
                <input
                  type="text"
                  value={apiToken}
                  readOnly
                  aria-label="API session token"
                  onFocus={e => e.currentTarget.select()}
                  style={{
                    flex: 1,
                    height: 28,
                    border: "1px solid var(--fs-border)",
                    borderRadius: 4,
                    background: "var(--fs-bg-tertiary)",
                    color: "var(--fs-text)",
                    fontFamily: "Consolas, monospace",
                    fontSize: 11,
                    padding: "0 8px",
                    outline: "none",
                    boxSizing: "border-box",
                  }}
                />
                <button onClick={copyApiToken} title="Copy token to clipboard" style={{
                  padding: "0 12px",
                  border: "1px solid var(--fs-border)",
                  borderRadius: 4,
                  background: "var(--fs-bg-tertiary)",
                  color: "var(--fs-text)",
                  cursor: "pointer",
                  fontSize: 12,
                }}>
                  {tokenCopied ? "Copied" : "Copy"}
                </button>
              </div>
              <div style={{ fontSize: 10, color: "var(--fs-text-muted)", marginTop: 6 }}>
                Loopback-only and token-gated, but anyone with this token can read and modify
                your open workbook. Don't share it. It changes every time the app restarts.
                Set it as <code>FLUXSHEETS_API_TOKEN</code> for the FluxSheets MCP server.
              </div>
            </div>
          )}
        </Section>

      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div style={{ marginBottom: 16 }}>
      <div style={{ fontSize: 12, fontWeight: 600, color: "var(--fs-text-secondary)", marginBottom: 6 }}>{title}</div>
      {children}
    </div>
  );
}

function ThemeBtn({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      style={{
        padding: "4px 16px",
        border: active ? "1px solid var(--fs-accent)" : "1px solid var(--fs-border)",
        borderRadius: 4,
        background: active ? "var(--fs-selection)" : "var(--fs-bg-tertiary)",
        color: active ? "var(--fs-accent-hover)" : "var(--fs-text-secondary)",
        cursor: "pointer",
        fontSize: 12,
      }}
    >
      {label}
    </button>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", fontSize: 12, color: "var(--fs-text)", background: "none", border: "none", padding: 0, minHeight: 24, fontFamily: "inherit", textAlign: "left" }}
    >
      <div
        style={{
          width: 32,
          height: 18,
          borderRadius: 9,
          background: checked ? "var(--fs-accent)" : "var(--fs-border)",
          position: "relative",
          transition: "background 0.2s",
        }}
      >
        <div style={{
          position: "absolute",
          top: 2,
          left: checked ? 16 : 2,
          width: 14,
          height: 14,
          borderRadius: "50%",
          background: "#fff",
          transition: "left 0.2s",
        }} />
      </div>
      {label}
    </button>
  );
}

const closeBtnStyle: React.CSSProperties = {
  border: "none",
  background: "transparent",
  color: "var(--fs-text-muted)",
  cursor: "pointer",
  fontSize: 16,
};

const selectStyle: React.CSSProperties = {
  height: 28,
  border: "1px solid var(--fs-border)",
  borderRadius: 4,
  background: "var(--fs-bg-tertiary)",
  color: "var(--fs-text)",
  fontSize: 12,
  padding: "0 8px",
  outline: "none",
};

const numInputStyle: React.CSSProperties = {
  width: 50,
  height: 24,
  border: "1px solid var(--fs-border)",
  borderRadius: 3,
  background: "var(--fs-bg-tertiary)",
  color: "var(--fs-text)",
  fontSize: 12,
  padding: "0 6px",
  outline: "none",
  marginLeft: 6,
};

const labelStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 4,
  fontSize: 12,
  color: "var(--fs-text)",
};
