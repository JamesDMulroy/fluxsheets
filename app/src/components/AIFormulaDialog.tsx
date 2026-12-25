import { useState, useRef, useEffect } from "react";
import { useAppStore } from "../store/appStore";
import { useSheetStore } from "../store/sheetStore";
import { colToLetter, maxUsedRow, maxUsedCol } from "../lib/cellUtils";
import { loadAIConfig, queryAI } from "../lib/aiFormula";
import { FORMULA_LIST } from "../lib/formulaList";
import { useDialogA11y } from "../hooks/useDialogA11y";

const AVAILABLE_FUNCTIONS = FORMULA_LIST.map(f => f.name);

export function AIFormulaDialog() {
  const toggleAIFormula = useAppStore(s => s.toggleAIFormula);
  const [description, setDescription] = useState("");
  const [generatedFormula, setGeneratedFormula] = useState("");
  const [explanation, setExplanation] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const { dialogRef, dialogProps } = useDialogA11y(true);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  function getContext(): { cellRef: string; sheetInfo: string } {
    const ss = useSheetStore.getState();
    const { row, col } = ss.selection.active;
    const cellRef = `${colToLetter(col)}${row + 1}`;

    const sheetLines: string[] = [];
    for (const sheet of ss.sheets) {
      const mr = maxUsedRow(sheet);
      const mc = maxUsedCol(sheet);
      if (mr === 0 && mc === 0 && sheet.cells.size === 0) {
        sheetLines.push(`- "${sheet.name}": empty`);
      } else {
        sheetLines.push(`- "${sheet.name}": data in A1:${colToLetter(mc)}${mr + 1} (${sheet.cells.size} cells)`);
      }
    }

    return { cellRef, sheetInfo: sheetLines.join("\n") };
  }

  async function handleGenerate() {
    if (!description.trim()) return;

    setLoading(true);
    setError(null);
    setGeneratedFormula("");
    setExplanation("");

    const { cellRef, sheetInfo } = getContext();

    const prompt = `You are a spreadsheet formula assistant for FluxSheets. Generate an A1-style spreadsheet formula based on the user's description.

Available functions: ${AVAILABLE_FUNCTIONS.join(", ")}

Cell references use A1 notation. Ranges use colon syntax (e.g. A1:A10). Cross-sheet references use the format SheetName!A1:B10.

Current active cell: ${cellRef}

Sheets in this workbook:
${sheetInfo}

User request: "${description}"

Respond with EXACTLY this format (no markdown, no backticks):
FORMULA: =<the formula>
EXPLANATION: <one or two sentence explanation of what the formula does>

Only output the formula and explanation, nothing else.`;

    try {
      const config = loadAIConfig();
      const text = (await queryAI(prompt, config)).trim();

      // Parse the response
      const formulaMatch = text.match(/FORMULA:\s*(=.+)/i);
      const explanationMatch = text.match(/EXPLANATION:\s*(.+)/is);

      if (formulaMatch) {
        setGeneratedFormula(formulaMatch[1].trim());
      } else {
        // Fallback: try to find anything that looks like a formula
        const fallback = text.match(/(=[A-Z]+\(.+\))/i);
        if (fallback) {
          setGeneratedFormula(fallback[1].trim());
        } else {
          setError("Could not parse a formula from the AI response. Try rephrasing your description.");
          setLoading(false);
          return;
        }
      }

      if (explanationMatch) {
        setExplanation(explanationMatch[1].trim());
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg.includes("Failed to fetch") || msg.includes("NetworkError")) {
        setError("Cannot connect to AI provider. Check your AI settings (provider, endpoint, API key).");
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  }

  function handleInsert() {
    if (!generatedFormula) return;
    const ss = useSheetStore.getState();
    const { row, col } = ss.selection.active;
    ss.setCellValue(row, col, generatedFormula);
    useAppStore.getState().setDirty(true);
    toggleAIFormula();
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.stopPropagation();
      toggleAIFormula();
    } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      handleGenerate();
    }
  }

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "rgba(0,0,0,0.5)",
        zIndex: 200,
      }}
      onClick={(e) => { if (e.target === e.currentTarget) toggleAIFormula(); }}
      onKeyDown={handleKeyDown}
    >
      <div
        ref={dialogRef}
        {...dialogProps}
        aria-label="AI Formula Generator"
        style={{
          width: 480,
          maxHeight: "80vh",
          background: "var(--fs-bg-secondary)",
          border: "1px solid var(--fs-border)",
          borderRadius: 8,
          display: "flex",
          flexDirection: "column",
          boxShadow: "0 8px 32px rgba(0,0,0,0.4)",
          overflow: "hidden",
        }}
      >
        {/* Header */}
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "12px 16px",
            borderBottom: "1px solid var(--fs-border)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: 14, fontWeight: 600, color: "var(--fs-text)" }}>
              AI Formula Generator
            </span>
            <span
              style={{
                fontSize: 10,
                padding: "1px 6px",
                borderRadius: 3,
                background: "var(--fs-accent)",
                color: "var(--fs-accent-foreground)",
                fontWeight: 500,
              }}
            >
              AI
            </span>
          </div>
          <button
            onClick={toggleAIFormula}
            style={{
              border: "none",
              background: "transparent",
              color: "var(--fs-text-muted)",
              cursor: "pointer",
              fontSize: 16,
              padding: "0 4px",
              lineHeight: 1,
            }}
          >
            ✕
          </button>
        </div>

        {/* Body */}
        <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 12, overflowY: "auto" }}>
          {/* Description input */}
          <div>
            <label
              style={{
                display: "block",
                fontSize: 11,
                color: "var(--fs-text-muted)",
                marginBottom: 4,
                fontWeight: 500,
              }}
            >
              Describe the formula you need
            </label>
            <textarea
              ref={inputRef}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  handleGenerate();
                }
              }}
              placeholder='e.g. "sum column A rows 1-10" or "average of non-empty cells in B" or "lookup value from Sheet2"'
              rows={3}
              style={{
                width: "100%",
                border: "1px solid var(--fs-border)",
                borderRadius: 4,
                background: "var(--fs-cell-edit-bg)",
                color: "var(--fs-text)",
                fontSize: 12,
                padding: "8px 10px",
                outline: "none",
                resize: "vertical",
                fontFamily: "inherit",
                boxSizing: "border-box",
                lineHeight: 1.5,
              }}
            />
            <div style={{ fontSize: 10, color: "var(--fs-text-muted)", marginTop: 3 }}>
              Ctrl+Enter to generate
            </div>
          </div>

          {/* Generate button */}
          <button
            onClick={handleGenerate}
            disabled={loading || !description.trim()}
            style={{
              height: 32,
              border: "none",
              borderRadius: 4,
              background: loading || !description.trim() ? "var(--fs-bg-tertiary)" : "var(--fs-accent)",
              color: loading || !description.trim() ? "var(--fs-text-muted)" : "var(--fs-accent-foreground)",
              fontSize: 12,
              fontWeight: 600,
              cursor: loading || !description.trim() ? "default" : "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
            }}
          >
            {loading ? (
              <>
                <Spinner />
                Generating...
              </>
            ) : (
              "Generate Formula"
            )}
          </button>

          {/* Error */}
          {error && (
            <div
              style={{
                padding: "8px 12px",
                borderRadius: 4,
                background: "rgba(239,68,68,0.12)",
                border: "1px solid rgba(239,68,68,0.3)",
                color: "#f87171",
                fontSize: 11,
                lineHeight: 1.5,
              }}
            >
              {error}
            </div>
          )}

          {/* Generated result */}
          {generatedFormula && (
            <div
              style={{
                borderRadius: 4,
                border: "1px solid var(--fs-border)",
                overflow: "hidden",
              }}
            >
              {/* Formula display */}
              <div
                style={{
                  padding: "10px 12px",
                  background: "var(--fs-cell-edit-bg)",
                  fontFamily: "'Consolas', 'Courier New', monospace",
                  fontSize: 13,
                  color: "var(--fs-accent)",
                  wordBreak: "break-all",
                  lineHeight: 1.5,
                  userSelect: "all",
                }}
              >
                {generatedFormula}
              </div>

              {/* Explanation */}
              {explanation && (
                <div
                  style={{
                    padding: "8px 12px",
                    background: "var(--fs-bg-tertiary)",
                    borderTop: "1px solid var(--fs-border)",
                    fontSize: 11,
                    color: "var(--fs-text-secondary)",
                    lineHeight: 1.5,
                  }}
                >
                  {explanation}
                </div>
              )}

              {/* Insert button */}
              <div
                style={{
                  padding: "8px 12px",
                  borderTop: "1px solid var(--fs-border)",
                  display: "flex",
                  justifyContent: "flex-end",
                  gap: 8,
                }}
              >
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(generatedFormula).catch(() => {});
                  }}
                  style={{
                    height: 28,
                    padding: "0 12px",
                    border: "1px solid var(--fs-border)",
                    borderRadius: 4,
                    background: "var(--fs-bg-tertiary)",
                    color: "var(--fs-text-secondary)",
                    fontSize: 11,
                    cursor: "pointer",
                    fontWeight: 500,
                  }}
                >
                  Copy
                </button>
                <button
                  onClick={handleInsert}
                  style={{
                    height: 28,
                    padding: "0 16px",
                    border: "none",
                    borderRadius: 4,
                    background: "var(--fs-accent)",
                    color: "var(--fs-accent-foreground)",
                    fontSize: 11,
                    cursor: "pointer",
                    fontWeight: 600,
                  }}
                >
                  Insert into Cell
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Spinner() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 14 14"
      style={{ animation: "fs-ai-spin 0.8s linear infinite" }}
    >
      <style>{`@keyframes fs-ai-spin { to { transform: rotate(360deg); } }`}</style>
      <circle
        cx="7"
        cy="7"
        r="5"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray="20 12"
      />
    </svg>
  );
}
