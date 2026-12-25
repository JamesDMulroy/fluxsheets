import { useMemo } from "react";
import { useSheetStore } from "../store/sheetStore";
import { useAppStore } from "../store/appStore";
import { explainFormula } from "../lib/formulaExplainer";
import { cellKey, toA1 } from "../lib/cellUtils";
import { useDialogA11y } from "../hooks/useDialogA11y";

export function FormulaExplainerDialog({ onClose }: { onClose: () => void }) {
  const active = useSheetStore((s) => s.selection.active);
  const sheet = useSheetStore((s) => s.activeSheet());
  const cell = sheet.cells.get(cellKey(active.row, active.col));
  const formula = typeof cell?.formula === 'string' ? cell.formula : '';
  const hasFormula = formula.trim().length > 0;
  const explanation = useMemo(() => explainFormula(formula || String(cell?.value ?? '')), [formula, cell?.value]);
  const { dialogRef, dialogProps } = useDialogA11y(true);

  return (
    <div className="fixed inset-0 z-[120] bg-black/45 flex items-center justify-center" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        ref={dialogRef}
        {...dialogProps}
        aria-label="Formula Explainer"
        className="w-[720px] max-w-[92vw] max-h-[86vh] overflow-y-auto rounded-xl border border-gray-700 bg-[#111827] text-gray-100 shadow-2xl p-5"
      >
        <div className="flex items-start justify-between gap-4 mb-4">
          <div>
            <h2 className="text-lg font-semibold">Formula Explainer</h2>
            <p className="text-sm text-gray-400">Cell {toA1(active.row, active.col)} on {sheet.name}</p>
          </div>
          <button onClick={onClose} className="px-3 py-1.5 rounded border border-gray-600 text-sm hover:bg-white/10">Close</button>
        </div>

        <div className="rounded-lg border border-gray-700 bg-black/20 p-3 mb-4">
          <div className="text-xs uppercase tracking-wide text-gray-400 mb-1">Formula</div>
          <code className="text-sm break-all whitespace-pre-wrap">{formula || String(cell?.value ?? 'No formula in selected cell')}</code>
        </div>

        <div className="space-y-4 text-sm">
          {!hasFormula && (
            <p className="text-gray-400">No formula in selected cell.</p>
          )}
          {hasFormula && (
            <section>
              <div className="font-medium mb-1">Summary</div>
              <p className="text-gray-300">{explanation.summary}</p>
            </section>
          )}
          {hasFormula && (
            <section>
              <div className="font-medium mb-1">What it is doing</div>
              <ul className="list-disc pl-5 space-y-1 text-gray-300">
                {explanation.steps.map((step, idx) => <li key={idx}>{step}</li>)}
              </ul>
            </section>
          )}
          {hasFormula && !!explanation.functions.length && (
            <section>
              <div className="font-medium mb-1">Functions detected</div>
              <div className="flex flex-wrap gap-2">{explanation.functions.map((fn) => <span key={fn} className="px-2 py-1 rounded bg-[var(--fs-accent)]/20 border border-[var(--fs-accent)]/30 text-xs">{fn}</span>)}</div>
            </section>
          )}
          {hasFormula && !!explanation.referencedSheets.length && (
            <section>
              <div className="font-medium mb-1">Cross-sheet references</div>
              <div className="flex flex-wrap gap-2">{explanation.referencedSheets.map((name) => <span key={name} className="px-2 py-1 rounded bg-emerald-500/20 border border-emerald-500/30 text-xs">{name}</span>)}</div>
            </section>
          )}
          {hasFormula && !!explanation.warnings.length && (
            <section>
              <div className="font-medium mb-1">Review notes</div>
              <ul className="list-disc pl-5 space-y-1 text-amber-300">{explanation.warnings.map((w, idx) => <li key={idx}>{w}</li>)}</ul>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
