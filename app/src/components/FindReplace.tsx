import { useSheetStore } from "../store/sheetStore";
import { useAppStore } from "../store/appStore";

export function FindReplace() {
  const findText = useSheetStore(s => s.findText);
  const replaceText = useSheetStore(s => s.replaceText);
  const findResults = useSheetStore(s => s.findResults);
  const findIndex = useSheetStore(s => s.findIndex);
  const setFindText = useSheetStore(s => s.setFindText);
  const setReplaceText = useSheetStore(s => s.setReplaceText);
  const findNext = useSheetStore(s => s.findNext);
  const findPrev = useSheetStore(s => s.findPrev);
  const replaceCurrent = useSheetStore(s => s.replaceCurrent);
  const replaceAll = useSheetStore(s => s.replaceAll);
  const toggleFindReplace = useAppStore(s => s.toggleFindReplace);
  const caseSensitive = useSheetStore(s => s.findCaseSensitive);
  const useRegex = useSheetStore(s => s.findUseRegex);
  const inFormulas = useSheetStore(s => s.findInFormulas);
  const acrossSheets = useSheetStore(s => s.findAcrossSheets);
  const setCaseSensitive = useSheetStore(s => s.setFindCaseSensitive);
  const setUseRegex = useSheetStore(s => s.setFindUseRegex);
  const setInFormulas = useSheetStore(s => s.setFindInFormulas);
  const setAcrossSheets = useSheetStore(s => s.setFindAcrossSheets);

  return (
    <div
      style={{
        position: "absolute",
        top: 90,
        right: 16,
        width: 320,
        background: "var(--fs-surface)",
        border: "1px solid var(--fs-border)",
        borderRadius: 6,
        padding: 12,
        zIndex: 100,
        boxShadow: "0 4px 20px rgba(0,0,0,0.3)",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
        <span style={{ fontSize: 13, fontWeight: 600, color: "var(--fs-text)" }}>Find & Replace</span>
        <button
          onClick={toggleFindReplace}
          title="Close Find & Replace"
          style={{
            border: "none",
            background: "transparent",
            color: "var(--fs-text-muted)",
            cursor: "pointer",
            fontSize: 16,
          }}
        >
          ✕
        </button>
      </div>

      {/* Find */}
      <div style={{ display: "flex", gap: 4, marginBottom: 6 }}>
        <input
          placeholder="Find..."
          value={findText}
          onChange={e => setFindText(e.target.value)}
          onKeyDown={e => { if (e.key === "Enter") findNext(); }}
          autoFocus
          style={inputStyle}
        />
        <SmBtn label="◀" onClick={findPrev} title="Find Previous" />
        <SmBtn label="▶" onClick={findNext} title="Find Next" />
      </div>

      {/* Replace */}
      <div style={{ display: "flex", gap: 4, marginBottom: 8 }}>
        <input
          placeholder="Replace with..."
          value={replaceText}
          onChange={e => setReplaceText(e.target.value)}
          onKeyDown={e => { if (e.key === "Enter") replaceCurrent(); }}
          style={inputStyle}
        />
        <SmBtn label="1" onClick={replaceCurrent} title="Replace" />
        <SmBtn label="All" onClick={replaceAll} title="Replace All" />
      </div>

      {/* Search Options */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
        <OptionToggle label="Aa" active={caseSensitive} onClick={() => setCaseSensitive(!caseSensitive)} title="Case Sensitive" />
        <OptionToggle label=".*" active={useRegex} onClick={() => setUseRegex(!useRegex)} title="Use Regex" />
        <OptionToggle label="fx" active={inFormulas} onClick={() => setInFormulas(!inFormulas)} title="Search in Formulas" />
        <OptionToggle label="⧉" active={acrossSheets} onClick={() => setAcrossSheets(!acrossSheets)} title="Search Across Sheets" />
      </div>

      {/* Status */}
      <div style={{ fontSize: 11, color: "var(--fs-text-muted)" }}>
        {findResults.length > 0
          ? `${findIndex + 1} of ${findResults.length} matches`
          : findText ? "No matches" : ""}
      </div>
    </div>
  );
}

function OptionToggle({ label, active, onClick, title }: { label: string; active: boolean; onClick: () => void; title?: string }) {
  return (
    <button
      onClick={onClick}
      title={title}
      style={{
        height: 22,
        padding: "0 6px",
        border: `1px solid ${active ? "var(--fs-accent, #16a06d)" : "var(--fs-border)"}`,
        borderRadius: 3,
        background: active ? "var(--fs-accent, #16a06d)" : "var(--fs-bg-tertiary)",
        color: active ? "var(--fs-accent-foreground, #000)" : "var(--fs-text-secondary)",
        cursor: "pointer",
        fontSize: 11,
        fontWeight: active ? 600 : 400,
      }}
    >
      {label}
    </button>
  );
}

function SmBtn({ label, onClick, title }: { label: string; onClick: () => void; title?: string }) {
  return (
    <button
      onClick={onClick}
      title={title}
      style={{
        width: 28,
        height: 24,
        border: "1px solid var(--fs-border)",
        borderRadius: 3,
        background: "var(--fs-bg-tertiary)",
        color: "var(--fs-text-secondary)",
        cursor: "pointer",
        fontSize: 11,
        flexShrink: 0,
      }}
    >
      {label}
    </button>
  );
}

const inputStyle: React.CSSProperties = {
  flex: 1,
  height: 24,
  border: "1px solid var(--fs-border)",
  borderRadius: 3,
  background: "var(--fs-cell-edit-bg)",
  color: "var(--fs-text)",
  fontSize: 12,
  padding: "0 8px",
  outline: "none",
};
