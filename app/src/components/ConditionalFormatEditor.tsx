import { useState, useCallback, useEffect, useRef } from "react";
import { useSheetStore } from "../store/sheetStore";
import { X, Trash2, Plus } from "../lib/icons";
import type { CFRuleType, ConditionalFormatRule } from "../types";
import { parseA1Range, selectionToA1Range } from "../lib/cellUtils";

const RULE_CATEGORIES = [
  {
    label: "Value Rules",
    rules: [
      { type: "greaterThan" as CFRuleType, label: "Greater than" },
      { type: "lessThan" as CFRuleType, label: "Less than" },
      { type: "equalTo" as CFRuleType, label: "Equal to" },
      { type: "between" as CFRuleType, label: "Between" },
      { type: "notBetween" as CFRuleType, label: "Not between" },
      { type: "duplicateValues" as CFRuleType, label: "Duplicate Values" },
      { type: "uniqueValues" as CFRuleType, label: "Unique Values" },
      { type: "aboveAverage" as CFRuleType, label: "Above Average" },
      { type: "belowAverage" as CFRuleType, label: "Below Average" },
    ],
  },
  {
    label: "Text Rules",
    rules: [
      { type: "textContains" as CFRuleType, label: "Text contains" },
      { type: "textNotContains" as CFRuleType, label: "Text doesn't contain" },
      { type: "textStartsWith" as CFRuleType, label: "Text starts with" },
      { type: "textEndsWith" as CFRuleType, label: "Text ends with" },
    ],
  },
  {
    label: "Color Scales & Bars",
    rules: [
      { type: "colorScale" as CFRuleType, label: "Color Scale" },
      { type: "dataBar" as CFRuleType, label: "Data Bar" },
    ],
  },
];

export function syncDefaultRange(current: string, previousDefault: string, nextDefault: string): string {
  return current === previousDefault ? nextDefault : current;
}

export function allRuleTypesSelectable(types: readonly CFRuleType[]): boolean {
  return types.every(type => RULE_CATEGORIES.some(category => category.rules.some(rule => rule.type === type)));
}


// Preset style options
const STYLE_PRESETS = [
  { label: "Red Fill", style: { bgColor: "#fee2e2", textColor: "#dc2626" } },
  { label: "Yellow Fill", style: { bgColor: "#fef9c3", textColor: "#ca8a04" } },
  { label: "Green Fill", style: { bgColor: "#dcfce7", textColor: "#16a34a" } },
  { label: "Blue Fill", style: { bgColor: "#dbeafe", textColor: "#2563eb" } },
  { label: "Red Text", style: { textColor: "#ef4444", bold: true } },
  { label: "Green Text", style: { textColor: "#22c55e", bold: true } },
];

interface Props {
  onClose: () => void;
}

export function ConditionalFormatEditor({ onClose }: Props) {
  const sheet = useSheetStore(s => s.activeSheet());
  const addCF = useSheetStore(s => s.addConditionalFormat);
  const deleteCF = useSheetStore(s => s.deleteConditionalFormat);
  const selection = useSheetStore(s => s.selection);

  const existingRules = sheet.conditionalFormats ?? [];

  const defaultRange = selection.ranges.length > 0
    ? selectionToA1Range(selection.ranges[0])
    : selectionToA1Range({ start: selection.active, end: selection.active });

  const [ruleType, setRuleType] = useState<CFRuleType>("greaterThan");
  const [rangeStr, setRangeStr] = useState(defaultRange);
  const previousDefaultRange = useRef(defaultRange);
  useEffect(() => {
    setRangeStr(current => syncDefaultRange(current, previousDefaultRange.current, defaultRange));
    previousDefaultRange.current = defaultRange;
  }, [defaultRange]);
  const [value1, setValue1] = useState("");
  const [value2, setValue2] = useState("");
  const [stylePresetIdx, setStylePresetIdx] = useState(0);
  const [csMin, setCsMin] = useState("#ef4444");
  const [csMid, setCsMid] = useState("#fbbf24");
  const [csMax, setCsMax] = useState("#22c55e");
  const [threeColor, setThreeColor] = useState(true);
  const [dbColor, setDbColor] = useState("#16a06d");

  const needsValue1 = !["colorScale", "dataBar", "iconSet", "duplicateValues", "uniqueValues", "aboveAverage", "belowAverage"].includes(ruleType);
  const needsValue2 = ruleType === "between" || ruleType === "notBetween";
  const isColorScale = ruleType === "colorScale";
  const isDataBar = ruleType === "dataBar";

  const handleAdd = useCallback(() => {
    const range = parseA1Range(rangeStr);
    if (!range) return;

    const rule: ConditionalFormatRule = {
      id: `cf_${Date.now()}`,
      range,
      type: ruleType,
      priority: existingRules.length,
      enabled: true,
    };

    if (needsValue1) rule.value1 = value1;
    if (needsValue2) rule.value2 = value2;

    if (isColorScale) {
      rule.colorScale = threeColor ? { min: csMin, mid: csMid, max: csMax } : { min: csMin, max: csMax };
    } else if (isDataBar) {
      rule.dataBar = { color: dbColor };
    } else {
      rule.style = STYLE_PRESETS[stylePresetIdx]?.style;
    }

    addCF(rule);
  }, [ruleType, rangeStr, value1, value2, stylePresetIdx, csMin, csMid, csMax, dbColor, existingRules.length, addCF, needsValue1, needsValue2, isColorScale, isDataBar]);

  const inputStyle: React.CSSProperties = {
    width: "100%",
    padding: "4px 8px",
    borderRadius: 4,
    border: "1px solid var(--fs-border)",
    background: "var(--fs-bg)",
    color: "var(--fs-text)",
    fontSize: 12,
    outline: "none",
  };

  const labelStyle: React.CSSProperties = {
    fontSize: 11,
    color: "var(--fs-text-secondary)",
    marginBottom: 4,
    display: "block",
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: "rgba(0,0,0,0.5)" }}>
      <div
        data-testid="cf-editor"
        className="rounded-lg shadow-2xl"
        style={{
          width: 480,
          maxHeight: "80vh",
          overflow: "auto",
          background: "var(--fs-bg-secondary)",
          border: "1px solid var(--fs-border)",
          color: "var(--fs-text)",
        }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3" style={{ borderBottom: "1px solid var(--fs-border)" }}>
          <span style={{ fontSize: 14, fontWeight: 600 }}>Conditional Formatting</span>
          <button onClick={onClose} style={{ background: "none", border: "none", color: "var(--fs-text-muted)", cursor: "pointer" }}>
            <X size={16} />
          </button>
        </div>

        <div className="p-4 flex flex-col gap-3">
          {/* Existing rules */}
          {existingRules.length > 0 && (
            <div>
              <label style={labelStyle}>Active Rules</label>
              <div className="flex flex-col gap-1" style={{ maxHeight: 120, overflow: "auto" }}>
                {existingRules.map(r => (
                  <div key={r.id} className="flex items-center justify-between" style={{
                    padding: "4px 8px",
                    borderRadius: 4,
                    background: "var(--fs-bg)",
                    fontSize: 11,
                  }}>
                    <span>
                      <span style={{ color: "var(--fs-accent)", fontWeight: 600 }}>{r.type}</span>
                      {" on "}
                      <span style={{ color: "var(--fs-text-secondary)" }}>{selectionToA1Range(r.range)}</span>
                      {r.value1 !== undefined && <span> = {String(r.value1)}</span>}
                    </span>
                    <button
                      onClick={() => deleteCF(r.id)}
                      style={{ background: "none", border: "none", color: "var(--fs-text-muted)", cursor: "pointer" }}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* New rule */}
          <div style={{ borderTop: existingRules.length > 0 ? "1px solid var(--fs-border)" : "none", paddingTop: existingRules.length > 0 ? 12 : 0 }}>
            <label style={{ ...labelStyle, fontWeight: 600 }}>
              <Plus size={12} style={{ display: "inline", verticalAlign: "middle", marginRight: 4 }} />
              Add New Rule
            </label>
          </div>

          {/* Range */}
          <div>
            <label style={labelStyle}>Apply to Range</label>
            <input value={rangeStr} onChange={e => setRangeStr(e.target.value)} placeholder="A1:A100" style={inputStyle} />
          </div>

          {/* Rule type */}
          <div>
            <label style={labelStyle}>Rule Type</label>
            <select
              value={ruleType}
              onChange={e => setRuleType(e.target.value as CFRuleType)}
              style={{ ...inputStyle, cursor: "pointer" }}
            >
              {RULE_CATEGORIES.map(cat => (
                <optgroup key={cat.label} label={cat.label}>
                  {cat.rules.map(r => (
                    <option key={r.type} value={r.type}>{r.label}</option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>

          {/* Value inputs */}
          {needsValue1 && (
            <div>
              <label style={labelStyle}>{needsValue2 ? "Min Value" : "Value"}</label>
              <input value={value1} onChange={e => setValue1(e.target.value)} placeholder="0" style={inputStyle} />
            </div>
          )}
          {needsValue2 && (
            <div>
              <label style={labelStyle}>Max Value</label>
              <input value={value2} onChange={e => setValue2(e.target.value)} placeholder="100" style={inputStyle} />
            </div>
          )}

          {/* Style preset (for non-gradient rules) */}
          {!isColorScale && !isDataBar && (
            <div>
              <label style={labelStyle}>Format Style</label>
              <div className="flex gap-1 flex-wrap">
                {STYLE_PRESETS.map((preset, i) => (
                  <button
                    key={i}
                    onClick={() => setStylePresetIdx(i)}
                    style={{
                      padding: "3px 8px",
                      borderRadius: 4,
                      border: stylePresetIdx === i ? "1px solid var(--fs-accent)" : "1px solid var(--fs-border)",
                      background: preset.style.bgColor ?? "transparent",
                      color: preset.style.textColor ?? "var(--fs-text)",
                      fontWeight: preset.style.bold ? 700 : 400,
                      cursor: "pointer",
                      fontSize: 10,
                    }}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Color scale config */}
          {isColorScale && (
            <>
            <div className="flex items-center gap-2 mb-2">
              <label style={labelStyle}>Scale Type</label>
              <select value={threeColor ? "3" : "2"} onChange={e => setThreeColor(e.target.value === "3")} style={{ ...inputStyle, width: 100 }}>
                <option value="2">2-Color</option>
                <option value="3">3-Color</option>
              </select>
            </div>
            <div className="flex gap-2 items-end">
              <div className="flex-1">
                <label style={labelStyle}>Min</label>
                <input type="color" value={csMin} onChange={e => setCsMin(e.target.value)} style={{ width: "100%", height: 28, border: "none", cursor: "pointer" }} />
              </div>
              {threeColor && (<div className="flex-1">
                <label style={labelStyle}>Mid</label>
                <input type="color" value={csMid} onChange={e => setCsMid(e.target.value)} style={{ width: "100%", height: 28, border: "none", cursor: "pointer" }} />
              </div>)}
              <div className="flex-1">
                <label style={labelStyle}>Max</label>
                <input type="color" value={csMax} onChange={e => setCsMax(e.target.value)} style={{ width: "100%", height: 28, border: "none", cursor: "pointer" }} />
              </div>
            </div>
            </>
          )}

          {/* Data bar config */}
          {isDataBar && (
            <div>
              <label style={labelStyle}>Bar Color</label>
              <input type="color" value={dbColor} onChange={e => setDbColor(e.target.value)} style={{ width: 60, height: 28, border: "none", cursor: "pointer" }} />
            </div>
          )}

          {/* Buttons */}
          <div className="flex justify-end gap-2 pt-2">
            <button
              onClick={onClose}
              style={{
                padding: "6px 16px",
                borderRadius: 4,
                border: "1px solid var(--fs-border)",
                background: "transparent",
                color: "var(--fs-text-secondary)",
                cursor: "pointer",
                fontSize: 12,
              }}
            >
              Close
            </button>
            <button
              onClick={handleAdd}
              disabled={!parseA1Range(rangeStr)}
              style={{
                padding: "6px 16px",
                borderRadius: 4,
                border: "none",
                background: parseA1Range(rangeStr) ? "var(--fs-accent)" : "var(--fs-border)",
                color: parseA1Range(rangeStr) ? "var(--fs-accent-foreground)" : "var(--fs-text-muted)",
                cursor: parseA1Range(rangeStr) ? "pointer" : "default",
                fontSize: 12,
                fontWeight: 600,
              }}
            >
              Add Rule
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
