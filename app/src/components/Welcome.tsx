/**
 * FluxSheets Welcome — data-precise grid sheet.
 * Inter + Inter Tight + IBM Plex Mono. Sharp 2px corners.
 * Top-left A1 cell with formula bar. Real grid, not card layout.
 */
import { useEffect, useState } from "react";
import type { RecentFileEntry } from "../types";

export function shortcutModifier(platform: string): string {
  return /mac|iphone|ipad/i.test(platform) ? "⌘" : "Ctrl";
}

// Animated formula showcase — illustrative product chrome (a hero animation of what the
// engine evaluates), not a claim about the user's data.
const FORMULAS = [
  "=SUMIF(B2:B600, \">100\", C2:C600)",
  "=ARRAYFORMULA( IF(D2:D > 0, D2:D / E2:E, 0))",
  "=QUERY(Sheet2!A:Z, \"select A, sum(C) where B != null group by A label A 'item'\", 1)",
  "=PIVOT(data!A1:F, \"region\", \"month\", SUM, F)",
];

// Honest "time ago" derived from the stored lastModified timestamp.
function relTime(ms: number): string {
  const s = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (s < 60) return "just now";
  const m = Math.floor(s / 60); if (m < 60) return `${m} m`;
  const h = Math.floor(m / 60); if (h < 24) return `${h} h`;
  const d = Math.floor(h / 24); if (d < 7) return `${d}d`;
  const w = Math.floor(d / 7); if (w < 5) return `${w}w`;
  return `${Math.floor(d / 30)}mo`;
}

export default function Welcome({ onStart, recentFiles = [], onOpenRecent }: {
  onStart?: (kind: string) => void;
  recentFiles?: RecentFileEntry[];
  onOpenRecent?: (path: string) => void;
}) {
  const [activeFormula, setActiveFormula] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setActiveFormula((i) => (i + 1) % FORMULAS.length), 2400);
    return () => window.clearInterval(id);
  }, []);

  return (
    <div className="fx-root">
      <style>{styles}</style>

      <header className="fx-toolbar">
        <div className="fx-tb-l">
          <span className="fx-mark">
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden>
              <rect x="2" y="2" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.6" />
              <line x1="2"  y1="8"  x2="22" y2="8"  stroke="currentColor" strokeWidth="1" />
              <line x1="2"  y1="14" x2="22" y2="14" stroke="currentColor" strokeWidth="1" />
              <line x1="8"  y1="2"  x2="8"  y2="22" stroke="currentColor" strokeWidth="1" />
              <line x1="14" y1="2"  x2="14" y2="22" stroke="currentColor" strokeWidth="1" />
            </svg>
            FluxSheets
          </span>
          <span className="fx-tb-sep">·</span>
          <button className="fx-tb-btn">File</button>
          <button className="fx-tb-btn">Edit</button>
          <button className="fx-tb-btn">View</button>
          <button className="fx-tb-btn">Insert</button>
          <button className="fx-tb-btn">Format</button>
          <button className="fx-tb-btn">Data</button>
          <button className="fx-tb-btn">Tools</button>
        </div>
        <div className="fx-tb-r">
          <button className="fx-tb-btn fx-tb-btn--cell">A1</button>
          <span className="fx-tb-cell">read-only · 0.00 ms latency</span>
        </div>
      </header>

      <div className="fx-formula">
        <span className="fx-fx">fx</span>
        <code className="fx-formula-text">{FORMULAS[activeFormula]}</code>
        <span className="fx-formula-caret">|</span>
      </div>

      <main className="fx-grid">
        <div className="fx-corner" />
        <div className="fx-colhead">
          {Array.from({ length: 12 }).map((_, c) => (
            <div key={c} className="fx-col">{String.fromCharCode(65 + c)}</div>
          ))}
        </div>
        <div className="fx-rowhead">
          {Array.from({ length: 24 }).map((_, r) => (
            <div key={r} className="fx-row-num">{r + 1}</div>
          ))}
        </div>
        <div className="fx-cells">
          {/* A1 = headline cell */}
          <div className="fx-cell fx-cell-hero" style={{ gridColumn: "1 / 9", gridRow: "1 / 8" }}>
            <h1 className="fx-headline">
              The grid<br />
              <span className="fx-headline-em">computes.</span>
            </h1>
            <p className="fx-deck">
              FluxSheets is a spreadsheet for people who'd rather think in
              cells than tables. Real formulas, pivots, and a database mode
              that doesn't pretend a row is a record by accident.
            </p>
            <div className="fx-actions">
              <button className="fx-action fx-action--primary" onClick={() => onStart?.("new-sheet")}>
                <span className="fx-action-key">{shortcutModifier(navigator.platform)}N</span>
                Open a new sheet
              </button>
              <button className="fx-action" onClick={() => onStart?.("import")}>
                <span className="fx-action-key">{shortcutModifier(navigator.platform)}O</span>
                Open existing
              </button>
              <button className="fx-action fx-action--ghost" onClick={() => onStart?.("docs")}>
                Formula reference →
              </button>
            </div>
          </div>

          {/* Recent sheets row */}
          <div className="fx-cell fx-cell-recent" style={{ gridColumn: "9 / 13", gridRow: "1 / 8" }}>
            <div className="fx-recent-head">RECENT</div>
            {recentFiles.length > 0 ? (
              <ul>
                {recentFiles.slice(0, 6).map((f, i) => (
                  <li key={f.path} className="fx-recent-row" onClick={() => onOpenRecent?.(f.path)} title={f.path}>
                    <span className="fx-recent-num">{String(i + 1).padStart(2, "0")}</span>
                    <span className="fx-recent-name">{f.name}</span>
                    <span className="fx-recent-last">{relTime(f.lastModified)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="fx-recent-empty">No recent sheets yet — open one to begin.</div>
            )}
          </div>

          {/* Capability strip — honest product truths (not fabricated usage metrics) */}
          <div className="fx-cell fx-cell-stat" style={{ gridColumn: "1 / 4", gridRow: "8 / 13" }}>
            <div className="fx-stat-label">PRIVACY</div>
            <div className="fx-stat-num">Local</div>
            <div className="fx-stat-trend">Your data stays on this device</div>
          </div>
          <div className="fx-cell fx-cell-stat" style={{ gridColumn: "4 / 7", gridRow: "8 / 13" }}>
            <div className="fx-stat-label">FORMULAS</div>
            <div className="fx-stat-num">Native</div>
            <div className="fx-stat-trend">Real engine — SUM, QUERY, PIVOT</div>
          </div>
          <div className="fx-cell fx-cell-stat" style={{ gridColumn: "7 / 10", gridRow: "8 / 13" }}>
            <div className="fx-stat-label">STRUCTURE</div>
            <div className="fx-stat-num">Records</div>
            <div className="fx-stat-trend">Database mode, not rows by accident</div>
          </div>
          <div className="fx-cell fx-cell-stat" style={{ gridColumn: "10 / 13", gridRow: "8 / 13" }}>
            <div className="fx-stat-label">FORMATS</div>
            <div className="fx-stat-num">.fxs</div>
            <div className="fx-stat-trend">CSV &amp; XLSX import / export</div>
          </div>
        </div>
      </main>

      <footer className="fx-status">
        <span className="fx-status-cell">Ready</span>
        <span className="fx-status-cell">Local-first · private by default</span>
        <span className="fx-status-spacer" />
        <span className="fx-status-cell">{recentFiles.length > 0 ? `${recentFiles.length} recent` : "No sheet open"}</span>
        <span className="fx-status-cell">100%</span>
      </footer>
    </div>
  );
}

const styles = `
.fx-root { position: relative; min-height: 100vh; width: 100%; background: var(--bg, #F7F9FB); color: var(--fg, #0D1B2A); font-family: var(--font-body, 'Inter', system-ui, sans-serif); display: flex; flex-direction: column; }

.fx-toolbar { display: flex; justify-content: space-between; align-items: center; padding: 8px 14px; background: var(--surface, #FFFFFF); border-bottom: 1px solid var(--border, #D0D8E0); font-size: 13px; }
.fx-tb-l, .fx-tb-r { display: flex; align-items: center; gap: 4px; }
.fx-mark { display: inline-flex; align-items: center; gap: 8px; color: var(--accent, #00875F); font-weight: 700; font-family: var(--font-display, 'Inter Tight', sans-serif); font-size: 16px; letter-spacing: -0.005em; padding-right: 10px; }
.fx-tb-sep { color: var(--muted, #5A6776); margin: 0 4px; }
.fx-tb-btn { background: transparent; border: 0; padding: 6px 10px; cursor: pointer; font-family: inherit; font-size: 13px; color: var(--fg); }
.fx-tb-btn:hover { background: var(--bg, #F7F9FB); }
.fx-tb-btn--cell { background: var(--bg); border: 1px solid var(--border); padding: 4px 12px; font-family: var(--font-mono, 'IBM Plex Mono', monospace); font-size: 12px; }
.fx-tb-cell { font-family: var(--font-mono, monospace); font-size: 11px; color: var(--muted); padding: 0 8px; }

.fx-formula { display: flex; align-items: center; gap: 12px; padding: 8px 14px; background: var(--surface, #FFFFFF); border-bottom: 1px solid var(--border, #D0D8E0); font-family: var(--font-mono, 'IBM Plex Mono', monospace); }
.fx-fx { color: var(--accent, #00875F); font-style: italic; font-weight: 600; padding-right: 10px; border-right: 1px solid var(--border, #D0D8E0); }
.fx-formula-text { font-size: 13px; color: var(--fg); flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.fx-formula-caret { color: var(--accent-2, #1F77B4); animation: fx-blink 0.9s infinite; }
@keyframes fx-blink { 50% { opacity: 0; } }

.fx-grid { flex: 1; display: grid; grid-template-columns: 36px 1fr; grid-template-rows: 28px 1fr; }
.fx-corner { background: var(--bg, #F7F9FB); border-right: 1px solid var(--border); border-bottom: 1px solid var(--border); }
.fx-colhead { display: grid; grid-template-columns: repeat(12, 1fr); border-bottom: 1px solid var(--border); }
.fx-col { display: flex; align-items: center; justify-content: center; font-family: var(--font-mono, monospace); font-size: 11px; color: var(--muted); border-right: 1px solid var(--border); background: var(--bg, #F7F9FB); }
.fx-rowhead { display: grid; grid-template-rows: repeat(24, 1fr); border-right: 1px solid var(--border); background: var(--bg, #F7F9FB); }
.fx-row-num { display: flex; align-items: center; justify-content: center; font-family: var(--font-mono, monospace); font-size: 10px; color: var(--muted); border-bottom: 1px solid var(--border); }

.fx-cells { display: grid; grid-template-columns: repeat(12, 1fr); grid-template-rows: repeat(12, 1fr); background: var(--surface, #FFFFFF);
  background-image: linear-gradient(var(--border) 1px, transparent 1px), linear-gradient(90deg, var(--border) 1px, transparent 1px);
  background-size: calc(100% / 12) calc(100% / 12), calc(100% / 12) calc(100% / 12);
}

.fx-cell { padding: 24px 28px; }
.fx-cell-hero { background: var(--surface, #FFFFFF); }
.fx-headline { font-family: var(--font-display, 'Inter Tight', sans-serif); font-size: clamp(56px, 7vw, 110px); line-height: 0.95; font-weight: 800; letter-spacing: -0.04em; margin: 0 0 18px; color: var(--fg); }
.fx-headline-em { color: var(--accent, #00875F); font-style: italic; font-weight: 200; }

.fx-deck { font-size: 16px; line-height: 1.55; max-width: 50ch; color: var(--fg); opacity: 0.78; margin: 0 0 28px; }

.fx-actions { display: flex; flex-wrap: wrap; gap: 10px; }
.fx-action { display: inline-flex; align-items: center; gap: 10px; font-family: var(--font-body); font-size: 14px; font-weight: 600; cursor: pointer; padding: 9px 16px; border-radius: var(--radius-sm, 0px); border: 1.5px solid var(--border, #D0D8E0); background: var(--surface, #FFFFFF); color: var(--fg); transition: border-color 120ms; }
.fx-action:hover { border-color: var(--accent, #00875F); }
.fx-action--primary { background: var(--accent, #00875F); color: var(--surface, #FFFFFF); border-color: var(--accent); }
.fx-action--primary:hover { background: var(--accent-2, #1F77B4); border-color: var(--accent-2); }
.fx-action--ghost { background: transparent; border-color: transparent; color: var(--accent, #00875F); }
.fx-action--ghost:hover { color: var(--accent-2, #1F77B4); }
.fx-action-key { font-family: var(--font-mono, monospace); font-size: 11px; opacity: 1; }

.fx-cell-recent { background: var(--bg, #F7F9FB); padding: 18px 22px; }
.fx-recent-head { font-family: var(--font-mono, monospace); font-size: 10px; letter-spacing: 0.32em; color: var(--muted); margin-bottom: 14px; }
.fx-cell-recent ul { list-style: none; padding: 0; margin: 0; }
.fx-recent-row { display: grid; grid-template-columns: 24px 1fr; gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--border); cursor: pointer; align-items: baseline; }
.fx-recent-row:hover { background: var(--surface); }
.fx-recent-num { font-family: var(--font-mono); font-size: 10px; color: var(--muted); }
.fx-recent-name { font-family: var(--font-display); font-size: 15px; font-weight: 600; }
.fx-recent-meta { grid-column: 2; font-family: var(--font-mono); font-size: 10px; color: var(--muted); margin-top: 2px; }
.fx-recent-last { grid-column: 2; font-family: var(--font-mono); font-size: 10px; color: var(--muted, #5A6776); margin-top: 2px; }
.fx-recent-empty { font-family: var(--font-display); font-size: 13px; color: var(--muted, #5A6776); padding: 10px 0; line-height: 1.5; }

.fx-cell-stat { background: var(--surface); border-top: 2px solid var(--accent, #00875F); padding: 16px 22px; }
.fx-cell-stat-warn { border-top-color: #E0A85C; }
.fx-stat-label { font-family: var(--font-mono, monospace); font-size: 10px; letter-spacing: 0.22em; color: var(--muted); margin-bottom: 6px; }
.fx-stat-num { font-family: var(--font-display, 'Inter Tight', sans-serif); font-size: 38px; font-weight: 800; letter-spacing: -0.04em; color: var(--fg); line-height: 1; }
.fx-stat-trend { font-family: var(--font-mono, monospace); font-size: 11px; color: var(--muted, #5A6776); margin-top: 6px; }
.fx-cell-stat-warn .fx-stat-trend { color: #8A6018; }

.fx-status { display: flex; align-items: center; gap: 16px; padding: 6px 14px; background: var(--surface, #FFFFFF); border-top: 1px solid var(--border, #D0D8E0); font-family: var(--font-mono, monospace); font-size: 11px; color: var(--muted); }
.fx-status-spacer { flex: 1; }

@media (max-width: 920px) {
  .fx-cell-hero { grid-column: 1 / -1 !important; grid-row: 1 / 7 !important; }
  .fx-cell-recent { grid-column: 1 / -1 !important; grid-row: 7 / 11 !important; }
  .fx-cell-stat { grid-column: span 6 !important; grid-row: span 1 !important; }
}
`;
