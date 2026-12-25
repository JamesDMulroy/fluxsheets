/**
 * AIFormulaRow — the single optional instrument-style "ASSIST · draft formula" row
 * shared by both autocomplete dropdowns (FormulaBar + CellEditor).
 *
 * Design-freeze contract: this component renders NOTHING unless the parent decides
 * it should (parent gates on `settings.surfaces.aiAssistant` AND `isAIConfigured`).
 * The parent owns that gate so the AI plumbing stays out of the default render path.
 *
 * Behavior:
 *  - Debounces the LLM call 500ms after `partial` settles (never per-keystroke).
 *  - AI egress only happens on explicit activation (click / Enter / Tab while
 *    highlighted) — the debounce only pre-warms the prompt, it does NOT auto-call.
 *  - Shows a lightweight loading state; errors are swallowed quietly (no toast).
 *  - On success calls `onInsert(formula)` — the parent wires this to its existing
 *    insertFormula / acceptSuggestion path.
 */
import { useEffect, useRef, useState } from "react";
import { Wand2 } from "../lib/icons";
import {
  loadAIConfig,
  queryAI,
  buildInlineFormulaPrompt,
  extractFormula,
} from "../lib/aiFormula";

interface AIFormulaRowProps {
  /** Text typed after '=' (partial formula). */
  partial: string;
  /** Active cell reference in A1 notation. */
  cellRef: string;
  /** A few adjacent cell values / headers for grounding. */
  neighbors: string[];
  /** Whether this row is the highlighted keyboard target. */
  highlighted: boolean;
  /** Called when the pointer enters the row (parent updates its selection index). */
  onHover: () => void;
  /** Insert the returned formula into the editor. */
  onInsert: (formula: string) => void;
  /** Imperative activation handle for the parent's Enter/Tab keydown path. */
  activateRef?: React.MutableRefObject<(() => void) | null>;
}

export function canActivateFormula(promptReady: boolean, loading: boolean) {
  return promptReady && !loading;
}

export function createFormulaRequestGeneration() {
  let generation = 0;
  return {
    begin: () => ++generation,
    invalidate: () => { generation += 1; },
    isCurrent: (requestGeneration: number) => requestGeneration === generation,
  };
}

export function AIFormulaRow({
  partial,
  cellRef,
  neighbors,
  highlighted,
  onHover,
  onInsert,
  activateRef,
}: AIFormulaRowProps) {
  const [loading, setLoading] = useState(false);
  const [errored, setErrored] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const promptReadyRef = useRef(false);
  const requestGenerationRef = useRef(createFormulaRequestGeneration());

  // Debounce: mark the prompt "ready" 500ms after the partial settles. This is the
  // rate-limit gate — it does NOT fire a network call, it only permits activation to.
  useEffect(() => {
    promptReadyRef.current = false;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => { promptReadyRef.current = true; }, 500);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      requestGenerationRef.current.invalidate();
    };
  }, [partial, cellRef]);

  const activate = () => {
    if (!canActivateFormula(promptReadyRef.current, loading)) return;
    const requestGeneration = requestGenerationRef.current.begin();
    const prompt = buildInlineFormulaPrompt({ partial, cellRef, neighbors });
    const config = loadAIConfig();
    setErrored(false);
    setLoading(true);
    queryAI(prompt, config)
      .then(raw => {
        if (!requestGenerationRef.current.isCurrent(requestGeneration)) return;
        const formula = extractFormula(raw);
        if (formula) onInsert(formula);
        else setErrored(true);
      })
      .catch(() => { if (requestGenerationRef.current.isCurrent(requestGeneration)) setErrored(true); /* quiet: no crash, no noisy toast */ })
      .finally(() => { if (requestGenerationRef.current.isCurrent(requestGeneration)) setLoading(false); });
  };

  // Expose activation to the parent keydown handler.
  useEffect(() => {
    if (activateRef) activateRef.current = activate;
    return () => { if (activateRef) activateRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [partial, cellRef, neighbors, loading]);

  return (
    <div
      role="option"
      aria-selected={highlighted}
      onMouseDown={(e) => { e.preventDefault(); activate(); }}
      onMouseEnter={onHover}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "4px 8px",
        cursor: loading ? "progress" : "pointer",
        borderTop: "1px solid var(--fs-border)",
        background: highlighted ? "rgba(22,160,109,0.14)" : "rgba(22,160,109,0.05)",
        fontFamily: "Consolas, 'SF Mono', monospace",
        fontSize: 12,
      }}
    >
      <Wand2 size={12} style={{ color: "var(--fs-accent)", flexShrink: 0 }} aria-hidden />
      {/* Instrument-style tag: uppercase jade "ASSIST" + lighter descriptor */}
      <span
        style={{
          fontSize: 9,
          fontWeight: 700,
          letterSpacing: "0.14em",
          color: "var(--fs-accent)",
          flexShrink: 0,
        }}
      >
        ASSIST
      </span>
      <span
        style={{
          fontSize: 10.5,
          letterSpacing: "0.02em",
          color: "var(--fs-text-muted)",
          flexShrink: 0,
        }}
      >
        · draft formula
      </span>

      {/* "=<partial>…" preview */}
      {partial.trim() && (
        <span
          style={{
            color: "var(--fs-text-muted)",
            fontSize: 10.5,
            maxWidth: 110,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          ={partial.trim()}…
        </span>
      )}

      {/* Right-aligned status micro-badge: controlled-capability, not a chatbot */}
      <span
        aria-live="polite"
        style={{
          marginLeft: "auto",
          flexShrink: 0,
          fontSize: 8.5,
          fontWeight: 700,
          letterSpacing: "0.12em",
          fontVariantNumeric: "tabular-nums",
          color: errored && !loading ? "var(--fs-danger)" : "var(--fs-text-muted)",
        }}
      >
        {loading ? "···" : errored ? "NO DRAFT" : "EGRESS OFF"}
      </span>
    </div>
  );
}
