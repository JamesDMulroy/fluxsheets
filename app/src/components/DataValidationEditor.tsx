import { useState, useMemo } from "react";
import { useSheetStore } from "../store/sheetStore";
import type { DataValidationRule, ValidationRuleType, ValidationOperator, ValidationErrorStyle } from "../types/index";
import { validateValue, describeRule } from "../lib/dataValidation";
import { useDialogA11y } from "../hooks/useDialogA11y";

const RULE_TYPES: { value: ValidationRuleType; label: string }[] = [
  { value: "list", label: "List of Items" },
  { value: "number", label: "Number" },
  { value: "integer", label: "Whole Number" },
  { value: "date", label: "Date" },
  { value: "textLength", label: "Text Length" },
  { value: "custom", label: "Custom Formula" },
];

const OPERATORS: { value: ValidationOperator; label: string }[] = [
  { value: "between", label: "Between" },
  { value: "notBetween", label: "Not Between" },
  { value: "equal", label: "Equal To" },
  { value: "notEqual", label: "Not Equal To" },
  { value: "greaterThan", label: "Greater Than" },
  { value: "lessThan", label: "Less Than" },
  { value: "greaterOrEqual", label: "Greater or Equal" },
  { value: "lessOrEqual", label: "Less or Equal" },
];

const DATE_OPERATORS: { value: ValidationOperator; label: string }[] = [
  { value: "between", label: "Between" },
  { value: "notBetween", label: "Not Between" },
  { value: "equal", label: "On" },
  { value: "notEqual", label: "Not On" },
  { value: "greaterThan", label: "After" },
  { value: "lessThan", label: "Before" },
  { value: "greaterOrEqual", label: "On or After" },
  { value: "lessOrEqual", label: "On or Before" },
];

const ERROR_STYLES: { value: ValidationErrorStyle; label: string; desc: string }[] = [
  { value: "stop", label: "Stop", desc: "Prevents invalid entry (shows error)" },
  { value: "warning", label: "Warning", desc: "Warns but allows the entry" },
  { value: "info", label: "Information", desc: "Shows info message, allows entry" },
];

export function hasRequiredValidationCriteria(rule: Pick<DataValidationRule, "type" | "operator" | "value1" | "value2">): boolean {
  if (rule.type === "list" || rule.type === "custom") return Boolean(rule.value1?.trim());
  if (rule.type === "number" || rule.type === "integer" || rule.type === "textLength" || rule.type === "date") {
    if (!rule.value1?.trim()) return false;
    return rule.operator !== "between" && rule.operator !== "notBetween" || Boolean(rule.value2?.trim());
  }
  return true;
}

interface Props {
  onClose: () => void;
}

export function DataValidationEditor({ onClose }: Props) {
  const selection = useSheetStore((s) => s.selection);
  const activeSheet = useSheetStore((s) => s.activeSheet());
  const addValidationRule = useSheetStore((s) => s.addValidationRule);
  const deleteValidationRule = useSheetStore((s) => s.deleteValidationRule);

  const [ruleType, setRuleType] = useState<ValidationRuleType>("list");
  const [operator, setOperator] = useState<ValidationOperator>("between");
  const [value1, setValue1] = useState("");
  const [value2, setValue2] = useState("");
  const [allowBlank, setAllowBlank] = useState(true);
  const [showDropdown, setShowDropdown] = useState(true);
  const [errorTitle, setErrorTitle] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [errorStyle, setErrorStyle] = useState<ValidationErrorStyle>("stop");
  const [inputTitle, setInputTitle] = useState("");
  const [inputMessage, setInputMessage] = useState("");
  const [activeTab, setActiveTab] = useState<"criteria" | "input" | "error">("criteria");
  const [testValue, setTestValue] = useState("");

  const existingRules = activeSheet.validationRules || [];
  const needsOperator = ruleType === "number" || ruleType === "integer" || ruleType === "textLength" || ruleType === "date";
  const needsValue2 = needsOperator && (operator === "between" || operator === "notBetween");
  const isCustom = ruleType === "custom";
  const isDate = ruleType === "date";
  const isList = ruleType === "list";

  const selRange = selection.ranges[0];
  const rangeStr = selRange
    ? `${colLetter(selRange.start.col)}${selRange.start.row + 1}:${colLetter(selRange.end.col)}${selRange.end.row + 1}`
    : "No selection";

  // Build a preview rule for testing
  const previewRule = useMemo((): DataValidationRule => ({
    type: ruleType,
    operator: needsOperator ? operator : undefined,
    value1: value1 || undefined,
    value2: needsValue2 ? value2 : undefined,
    allowBlank,
    showDropdown: isList ? showDropdown : false,
    errorTitle: errorTitle || undefined,
    errorMessage: errorMsg || undefined,
    errorStyle,
    inputTitle: inputTitle || undefined,
    inputMessage: inputMessage || undefined,
    range: selRange || { start: { row: 0, col: 0 }, end: { row: 0, col: 0 } },
  }), [ruleType, operator, value1, value2, allowBlank, showDropdown, errorTitle, errorMsg, errorStyle, inputTitle, inputMessage, needsOperator, needsValue2, isList, selRange]);

  // Test validation with preview rule
  const testResult = useMemo(() => {
    if (!testValue && testValue !== "0") return null;
    const parsed = isNaN(Number(testValue)) ? testValue : Number(testValue);
    return validateValue(parsed, previewRule);
  }, [testValue, previewRule]);

  const handleAdd = () => {
    if (!selRange || !hasRequiredValidationCriteria(previewRule)) return;
    addValidationRule(previewRule);
    // Reset form
    setValue1("");
    setValue2("");
    setErrorMsg("");
    setErrorTitle("");
    setInputTitle("");
    setInputMessage("");
    setTestValue("");
  };

  const operatorList = isDate ? DATE_OPERATORS : OPERATORS;
  const { dialogRef, dialogProps } = useDialogA11y(true);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        ref={dialogRef}
        {...dialogProps}
        aria-label="Data Validation"
        className="bg-[var(--fs-bg-secondary)] border border-[var(--fs-border)] rounded-lg shadow-2xl w-[480px] max-h-[85vh] overflow-y-auto"
      >
        {/* Header */}
        <div className="flex justify-between items-center px-4 py-3 border-b border-[var(--fs-border)]">
          <div>
            <h3 className="text-sm font-semibold text-[var(--fs-text)]">Data Validation</h3>
            <span className="text-xs text-[var(--fs-text-dim)]">Range: {rangeStr}</span>
          </div>
          <button onClick={onClose} aria-label="Close" className="text-[var(--fs-text-dim)] hover:text-[var(--fs-text)] text-lg leading-none">x</button>
        </div>

        {/* Tabs */}
        <div className="flex border-b border-[var(--fs-border)]">
          {(["criteria", "input", "error"] as const).map(tab => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className="flex-1 px-3 py-2 text-xs font-medium"
              style={{
                color: activeTab === tab ? "var(--fs-accent)" : "var(--fs-text-dim)",
                borderBottom: activeTab === tab ? "2px solid var(--fs-accent)" : "2px solid transparent",
                background: "transparent",
                border: "none",
                borderBottomWidth: 2,
                borderBottomStyle: "solid",
                borderBottomColor: activeTab === tab ? "var(--fs-accent)" : "transparent",
                cursor: "pointer",
              }}
            >
              {tab === "criteria" ? "Criteria" : tab === "input" ? "Input Message" : "Error Alert"}
            </button>
          ))}
        </div>

        <div className="p-4">
          {/* Criteria Tab */}
          {activeTab === "criteria" && (
            <div className="space-y-3">
              <label className="block text-xs text-[var(--fs-text-dim)]">
                Validation Type
                <select
                  value={ruleType}
                  onChange={(e) => {
                    setRuleType(e.target.value as ValidationRuleType);
                    setOperator("between");
                  }}
                  className="block w-full mt-0.5 px-2 py-1.5 text-xs bg-[var(--fs-bg-primary)] border border-[var(--fs-border)] rounded text-[var(--fs-text)]"
                >
                  {RULE_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>{t.label}</option>
                  ))}
                </select>
              </label>

              {needsOperator && (
                <label className="block text-xs text-[var(--fs-text-dim)]">
                  Condition
                  <select
                    value={operator}
                    onChange={(e) => setOperator(e.target.value as ValidationOperator)}
                    className="block w-full mt-0.5 px-2 py-1.5 text-xs bg-[var(--fs-bg-primary)] border border-[var(--fs-border)] rounded text-[var(--fs-text)]"
                  >
                    {operatorList.map((o) => (
                      <option key={o.value} value={o.value}>{o.label}</option>
                    ))}
                  </select>
                </label>
              )}

              {isList && (
                <label className="block text-xs text-[var(--fs-text-dim)]">
                  Items (comma-separated)
                  <textarea
                    value={value1}
                    onChange={(e) => setValue1(e.target.value)}
                    placeholder="Option 1, Option 2, Option 3"
                    rows={3}
                    className="block w-full mt-0.5 px-2 py-1.5 text-xs bg-[var(--fs-bg-primary)] border border-[var(--fs-border)] rounded text-[var(--fs-text)] resize-y"
                  />
                </label>
              )}

              {isCustom && (
                <label className="block text-xs text-[var(--fs-text-dim)]">
                  Formula (use VALUE to reference cell)
                  <input
                    type="text"
                    value={value1}
                    onChange={(e) => setValue1(e.target.value)}
                    placeholder="VALUE>0, LEN(VALUE)>3, MOD(VALUE,2)=0"
                    className="block w-full mt-0.5 px-2 py-1.5 text-xs bg-[var(--fs-bg-primary)] border border-[var(--fs-border)] rounded text-[var(--fs-text)] font-mono"
                  />
                  <span className="text-[10px] text-[var(--fs-text-dim)] mt-0.5 block">
                    Supported: VALUE, LEN(VALUE), MOD(VALUE,n), ABS(VALUE), INT(VALUE), comparisons (&gt;, &lt;, =, !=, &lt;&gt;)
                  </span>
                </label>
              )}

              {needsOperator && !isList && !isCustom && (
                <>
                  <label className="block text-xs text-[var(--fs-text-dim)]">
                    {needsValue2 ? (isDate ? "Start Date" : "Minimum") : (isDate ? "Date" : "Value")}
                    <input
                      type={isDate ? "date" : "text"}
                      value={value1}
                      onChange={(e) => setValue1(e.target.value)}
                      placeholder={isDate ? "" : "0"}
                      className="block w-full mt-0.5 px-2 py-1.5 text-xs bg-[var(--fs-bg-primary)] border border-[var(--fs-border)] rounded text-[var(--fs-text)]"
                    />
                  </label>
                  {needsValue2 && (
                    <label className="block text-xs text-[var(--fs-text-dim)]">
                      {isDate ? "End Date" : "Maximum"}
                      <input
                        type={isDate ? "date" : "text"}
                        value={value2}
                        onChange={(e) => setValue2(e.target.value)}
                        placeholder={isDate ? "" : "100"}
                        className="block w-full mt-0.5 px-2 py-1.5 text-xs bg-[var(--fs-bg-primary)] border border-[var(--fs-border)] rounded text-[var(--fs-text)]"
                      />
                    </label>
                  )}
                </>
              )}

              <div className="flex gap-4 text-xs">
                <label className="flex items-center gap-1.5 text-[var(--fs-text-dim)] cursor-pointer">
                  <input type="checkbox" checked={allowBlank} onChange={(e) => setAllowBlank(e.target.checked)} />
                  Allow blank
                </label>
                {isList && (
                  <label className="flex items-center gap-1.5 text-[var(--fs-text-dim)] cursor-pointer">
                    <input type="checkbox" checked={showDropdown} onChange={(e) => setShowDropdown(e.target.checked)} />
                    Show dropdown in cell
                  </label>
                )}
              </div>

              {/* Preview / Test section */}
              <div className="mt-3 p-2.5 bg-[var(--fs-bg-primary)] rounded border border-[var(--fs-border)]">
                <div className="text-[10px] font-medium text-[var(--fs-text-dim)] uppercase tracking-wide mb-1.5">Test Validation</div>
                <div className="flex gap-2 items-center">
                  <input
                    type="text"
                    value={testValue}
                    onChange={(e) => setTestValue(e.target.value)}
                    placeholder="Enter test value..."
                    className="flex-1 px-2 py-1 text-xs bg-[var(--fs-bg-secondary)] border border-[var(--fs-border)] rounded text-[var(--fs-text)]"
                  />
                  {testResult !== null && (
                    <span className={`text-xs font-medium ${testResult.valid ? "text-green-400" : "text-red-400"}`}>
                      {testResult.valid ? "PASS" : "FAIL"}
                    </span>
                  )}
                </div>
                {testResult && !testResult.valid && testResult.message && (
                  <div className="text-[10px] text-red-400 mt-1">{testResult.message}</div>
                )}
              </div>
            </div>
          )}

          {/* Input Message Tab */}
          {activeTab === "input" && (
            <div className="space-y-3">
              <p className="text-xs text-[var(--fs-text-dim)]">
                Show a message when the cell is selected, helping users understand what to enter.
              </p>
              <label className="block text-xs text-[var(--fs-text-dim)]">
                Title
                <input
                  type="text"
                  value={inputTitle}
                  onChange={(e) => setInputTitle(e.target.value)}
                  placeholder="e.g., Department"
                  className="block w-full mt-0.5 px-2 py-1.5 text-xs bg-[var(--fs-bg-primary)] border border-[var(--fs-border)] rounded text-[var(--fs-text)]"
                />
              </label>
              <label className="block text-xs text-[var(--fs-text-dim)]">
                Message
                <textarea
                  value={inputMessage}
                  onChange={(e) => setInputMessage(e.target.value)}
                  placeholder="e.g., Select your department from the dropdown list"
                  rows={3}
                  className="block w-full mt-0.5 px-2 py-1.5 text-xs bg-[var(--fs-bg-primary)] border border-[var(--fs-border)] rounded text-[var(--fs-text)] resize-y"
                />
              </label>
              {/* Preview */}
              {(inputTitle || inputMessage) && (
                <div className="p-2.5 bg-[var(--fs-bg-primary)] rounded border border-[var(--fs-border)]">
                  <div className="text-[10px] font-medium text-[var(--fs-text-dim)] uppercase tracking-wide mb-1">Preview</div>
                  <div className="bg-[var(--fs-bg-secondary)] border border-[var(--fs-border)] rounded p-2 text-xs">
                    {inputTitle && <div className="font-semibold text-[var(--fs-text)] mb-0.5">{inputTitle}</div>}
                    {inputMessage && <div className="text-[var(--fs-text-dim)]">{inputMessage}</div>}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Error Alert Tab */}
          {activeTab === "error" && (
            <div className="space-y-3">
              <label className="block text-xs text-[var(--fs-text-dim)]">
                Style
                <div className="grid grid-cols-3 gap-1.5 mt-1">
                  {ERROR_STYLES.map(es => (
                    <button
                      key={es.value}
                      onClick={() => setErrorStyle(es.value)}
                      className="text-xs py-1.5 px-2 rounded border text-center"
                      style={{
                        background: errorStyle === es.value ? "var(--fs-accent)" : "var(--fs-bg-primary)",
                        color: errorStyle === es.value ? "var(--fs-accent-foreground)" : "var(--fs-text)",
                        borderColor: errorStyle === es.value ? "var(--fs-accent)" : "var(--fs-border)",
                        cursor: "pointer",
                      }}
                    >
                      {es.label}
                    </button>
                  ))}
                </div>
                <span className="text-[10px] text-[var(--fs-text-dim)] mt-1 block">
                  {ERROR_STYLES.find(e => e.value === errorStyle)?.desc}
                </span>
              </label>
              <label className="block text-xs text-[var(--fs-text-dim)]">
                Error Title
                <input
                  type="text"
                  value={errorTitle}
                  onChange={(e) => setErrorTitle(e.target.value)}
                  placeholder="e.g., Invalid Entry"
                  className="block w-full mt-0.5 px-2 py-1.5 text-xs bg-[var(--fs-bg-primary)] border border-[var(--fs-border)] rounded text-[var(--fs-text)]"
                />
              </label>
              <label className="block text-xs text-[var(--fs-text-dim)]">
                Error Message
                <textarea
                  value={errorMsg}
                  onChange={(e) => setErrorMsg(e.target.value)}
                  placeholder="e.g., Please enter a valid value"
                  rows={2}
                  className="block w-full mt-0.5 px-2 py-1.5 text-xs bg-[var(--fs-bg-primary)] border border-[var(--fs-border)] rounded text-[var(--fs-text)] resize-y"
                />
              </label>
              {/* Preview */}
              {(errorTitle || errorMsg) && (
                <div className="p-2.5 bg-[var(--fs-bg-primary)] rounded border border-[var(--fs-border)]">
                  <div className="text-[10px] font-medium text-[var(--fs-text-dim)] uppercase tracking-wide mb-1">Preview</div>
                  <div className="rounded p-2 text-xs border" style={{
                    background: errorStyle === "stop" ? "rgba(239,68,68,0.1)" : errorStyle === "warning" ? "rgba(234,179,8,0.1)" : "rgba(59,130,246,0.1)",
                    borderColor: errorStyle === "stop" ? "#ef4444" : errorStyle === "warning" ? "#eab308" : "#3b82f6",
                  }}>
                    <div className="flex items-center gap-1.5 mb-0.5">
                      <span style={{
                        color: errorStyle === "stop" ? "#ef4444" : errorStyle === "warning" ? "#eab308" : "#3b82f6",
                        fontSize: 12,
                      }}>
                        {errorStyle === "stop" ? "\u26D4" : errorStyle === "warning" ? "\u26A0" : "\u2139"}
                      </span>
                      {errorTitle && <span className="font-semibold text-[var(--fs-text)]">{errorTitle}</span>}
                    </div>
                    {errorMsg && <div className="text-[var(--fs-text-dim)] ml-5">{errorMsg}</div>}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Action buttons */}
        <div className="flex gap-2 px-4 pb-3">
          <button
            onClick={handleAdd}
            disabled={!selRange}
            className="flex-1 py-2 text-xs font-medium rounded"
            style={{
              background: selRange ? "var(--fs-accent)" : "var(--fs-bg-tertiary)",
              color: selRange ? "var(--fs-accent-foreground)" : "var(--fs-text-muted)",
              cursor: selRange ? "pointer" : "default",
              border: "none",
            }}
          >
            Apply Validation Rule
          </button>
          <button
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium rounded"
            style={{
              background: "var(--fs-bg-primary)",
              color: "var(--fs-text)",
              border: "1px solid var(--fs-border)",
              cursor: "pointer",
            }}
          >
            Cancel
          </button>
        </div>

        {/* Existing rules */}
        {existingRules.length > 0 && (
          <div className="px-4 pb-4">
            <div className="border-t border-[var(--fs-border)] pt-3">
              <div className="text-xs font-medium text-[var(--fs-text-dim)] mb-1.5">
                Active Rules ({existingRules.length})
              </div>
              <div className="space-y-1 max-h-[150px] overflow-y-auto">
                {existingRules.map((rule, idx) => {
                  const range = `${colLetter(rule.range.start.col)}${rule.range.start.row + 1}:${colLetter(rule.range.end.col)}${rule.range.end.row + 1}`;
                  const desc = describeRule(rule);
                  const styleIcon = rule.errorStyle === 'warning' ? '\u26A0' : rule.errorStyle === 'info' ? '\u2139' : '\u26D4';
                  return (
                    <div key={idx} className="flex items-center justify-between px-2.5 py-1.5 rounded text-xs border" style={{
                      background: "var(--fs-bg-primary)",
                      borderColor: "var(--fs-border)",
                    }}>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px]">{styleIcon}</span>
                          <span className="font-medium text-[var(--fs-text)]">{range}</span>
                        </div>
                        <div className="text-[var(--fs-text-dim)] truncate">{desc}</div>
                      </div>
                      <button
                        onClick={() => deleteValidationRule(idx)}
                        className="ml-2 px-1.5 text-red-400 hover:text-red-300 hover:bg-red-400/10 rounded"
                        title="Remove rule"
                      >
                        x
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function colLetter(col: number): string {
  let s = "";
  let c = col;
  while (c >= 0) {
    s = String.fromCharCode(65 + (c % 26)) + s;
    c = Math.floor(c / 26) - 1;
  }
  return s;
}




