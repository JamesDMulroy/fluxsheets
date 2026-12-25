import { useState, useMemo } from "react";
import { X, Search } from "../lib/icons";
import { useDialogA11y } from "../hooks/useDialogA11y";

interface FuncInfo { name: string; args: string; desc: string }

const CATEGORIES: { name: string; fns: FuncInfo[] }[] = [
  { name: "Math", fns: [
    { name: "SUM", args: "range", desc: "Sum of values" },
    { name: "AVERAGE", args: "range", desc: "Average of values" },
    { name: "MIN", args: "range", desc: "Minimum value" },
    { name: "MAX", args: "range", desc: "Maximum value" },
    { name: "COUNT", args: "range", desc: "Count of numbers" },
    { name: "COUNTA", args: "range", desc: "Count of non-empty cells" },
    { name: "COUNTBLANK", args: "range", desc: "Count of empty cells" },
    { name: "ABS", args: "number", desc: "Absolute value" },
    { name: "ROUND", args: "number, digits", desc: "Round to digits" },
    { name: "ROUNDUP", args: "number, digits", desc: "Round up" },
    { name: "ROUNDDOWN", args: "number, digits", desc: "Round down" },
    { name: "FLOOR", args: "number, significance", desc: "Round down to multiple" },
    { name: "CEILING", args: "number, significance", desc: "Round up to multiple" },
    { name: "MOD", args: "number, divisor", desc: "Remainder" },
    { name: "POWER", args: "base, exponent", desc: "Power" },
    { name: "SQRT", args: "number", desc: "Square root" },
    { name: "INT", args: "number", desc: "Integer part" },
    { name: "SIGN", args: "number", desc: "Sign (-1, 0, 1)" },
    { name: "TRUNC", args: "number, digits", desc: "Truncate" },
    { name: "EVEN", args: "number", desc: "Round up to even" },
    { name: "ODD", args: "number", desc: "Round up to odd" },
    { name: "GCD", args: "a, b", desc: "Greatest common divisor" },
    { name: "LCM", args: "a, b", desc: "Least common multiple" },
    { name: "PRODUCT", args: "range", desc: "Product of values" },
    { name: "SUMPRODUCT", args: "range1, range2", desc: "Sum of products" },
    { name: "MROUND", args: "number, multiple", desc: "Round to multiple" },
    { name: "QUOTIENT", args: "numerator, denominator", desc: "Integer division" },
    { name: "RAND", args: "", desc: "Random 0-1" },
    { name: "RANDBETWEEN", args: "low, high", desc: "Random integer" },
    { name: "PI", args: "", desc: "Pi constant" },
    { name: "FACT", args: "number", desc: "Factorial" },
    { name: "COMBIN", args: "n, k", desc: "Combinations" },
    { name: "PERMUT", args: "n, k", desc: "Permutations" },
  ]},
  { name: "Trig", fns: [
    { name: "SIN", args: "radians", desc: "Sine" },
    { name: "COS", args: "radians", desc: "Cosine" },
    { name: "TAN", args: "radians", desc: "Tangent" },
    { name: "ASIN", args: "number", desc: "Arcsine" },
    { name: "ACOS", args: "number", desc: "Arccosine" },
    { name: "ATAN", args: "number", desc: "Arctangent" },
    { name: "ATAN2", args: "x, y", desc: "Arctangent of x/y" },
    { name: "RADIANS", args: "degrees", desc: "Degrees to radians" },
    { name: "DEGREES", args: "radians", desc: "Radians to degrees" },
    { name: "LOG", args: "number, base?", desc: "Logarithm" },
    { name: "LOG10", args: "number", desc: "Log base 10" },
    { name: "LN", args: "number", desc: "Natural log" },
    { name: "EXP", args: "number", desc: "e^number" },
  ]},
  { name: "Stats", fns: [
    { name: "MEDIAN", args: "range", desc: "Median value" },
    { name: "MODE", args: "range", desc: "Most frequent value" },
    { name: "STDEV", args: "range", desc: "Standard deviation (sample)" },
    { name: "STDEVP", args: "range", desc: "Standard deviation (population)" },
    { name: "VAR", args: "range", desc: "Variance (sample)" },
    { name: "VARP", args: "range", desc: "Variance (population)" },
    { name: "LARGE", args: "range, k", desc: "k-th largest" },
    { name: "SMALL", args: "range, k", desc: "k-th smallest" },
    { name: "RANK", args: "number, range", desc: "Rank in range" },
    { name: "PERCENTILE", args: "range, k", desc: "k-th percentile" },
    { name: "SUMIF", args: "range, criteria, sum_range?", desc: "Conditional sum" },
    { name: "COUNTIF", args: "range, criteria", desc: "Conditional count" },
    { name: "AVERAGEIF", args: "range, criteria, avg_range?", desc: "Conditional average" },
  ]},
  { name: "Text", fns: [
    { name: "CONCATENATE", args: "text1, text2, ...", desc: "Join text" },
    { name: "LEFT", args: "text, count", desc: "Left characters" },
    { name: "RIGHT", args: "text, count", desc: "Right characters" },
    { name: "MID", args: "text, start, count", desc: "Middle characters" },
    { name: "LEN", args: "text", desc: "Character count" },
    { name: "TRIM", args: "text", desc: "Remove extra spaces" },
    { name: "UPPER", args: "text", desc: "Uppercase" },
    { name: "LOWER", args: "text", desc: "Lowercase" },
    { name: "SUBSTITUTE", args: "text, old, new", desc: "Replace text" },
    { name: "REPLACE", args: "text, start, count, new", desc: "Replace by position" },
    { name: "FIND", args: "find, text", desc: "Find position (case-sensitive)" },
    { name: "SEARCH", args: "find, text", desc: "Find position (case-insensitive)" },
    { name: "REPT", args: "text, count", desc: "Repeat text" },
    { name: "TEXTJOIN", args: "delimiter, ignore_empty, range", desc: "Join with delimiter" },
    { name: "EXACT", args: "text1, text2", desc: "Case-sensitive compare" },
    { name: "CLEAN", args: "text", desc: "Remove non-printable" },
    { name: "CHAR", args: "number", desc: "Character from code" },
    { name: "CODE", args: "text", desc: "Code from character" },
    { name: "TEXT", args: "value, format", desc: "Format as text" },
    { name: "DOLLAR", args: "number, decimals?", desc: "Format as currency" },
    { name: "FIXED", args: "number, decimals?, no_commas?", desc: "Format with decimals" },
  ]},
  { name: "Lookup", fns: [
    { name: "VLOOKUP", args: "key, range, col, approx?", desc: "Vertical lookup" },
    { name: "XLOOKUP", args: "key, lookup, return, default?", desc: "Modern lookup" },
    { name: "HLOOKUP", args: "key, range, row, approx?", desc: "Horizontal lookup" },
    { name: "INDEX", args: "range, row, col?", desc: "Value at position" },
    { name: "MATCH", args: "key, range, type?", desc: "Position of match" },
    { name: "INDIRECT", args: "ref_text", desc: "Reference from text" },
    { name: "OFFSET", args: "ref, rows, cols, h?, w?", desc: "Offset reference" },
  ]},
  { name: "Logic", fns: [
    { name: "IF", args: "condition, true_val, false_val", desc: "Conditional value" },
    { name: "IFS", args: "cond1, val1, cond2, val2, ...", desc: "Multiple conditions" },
    { name: "AND", args: "cond1, cond2, ...", desc: "All true?" },
    { name: "OR", args: "cond1, cond2, ...", desc: "Any true?" },
    { name: "NOT", args: "value", desc: "Negate" },
    { name: "IFERROR", args: "value, error_value", desc: "Handle errors" },
    { name: "SWITCH", args: "expr, case1, val1, ..., default?", desc: "Switch/case" },
    { name: "CHOOSE", args: "index, val1, val2, ...", desc: "Choose by index" },
    { name: "ISBLANK", args: "value", desc: "Is blank?" },
    { name: "ISTEXT", args: "value", desc: "Is text?" },
    { name: "ISNUMBER", args: "value", desc: "Is number?" },
    { name: "ISERROR", args: "value", desc: "Is error?" },
    { name: "TYPE", args: "value", desc: "Value type code" },
  ]},
  { name: "Date/Time", fns: [
    { name: "NOW", args: "", desc: "Current date+time" },
    { name: "TODAY", args: "", desc: "Current date" },
    { name: "DATE", args: "year, month, day", desc: "Create date" },
    { name: "YEAR", args: "date", desc: "Year from date" },
    { name: "MONTH", args: "date", desc: "Month from date" },
    { name: "DAY", args: "date", desc: "Day from date" },
    { name: "HOUR", args: "time", desc: "Hour from time" },
    { name: "MINUTE", args: "time", desc: "Minute from time" },
    { name: "SECOND", args: "time", desc: "Second from time" },
    { name: "DATEVALUE", args: "date_text", desc: "Parse date text" },
    { name: "EDATE", args: "date, months", desc: "Add months" },
    { name: "EOMONTH", args: "date, months", desc: "End of month" },
    { name: "NETWORKDAYS", args: "start, end", desc: "Working days" },
    { name: "WORKDAY", args: "start, days", desc: "Add working days" },
    { name: "DATEDIF", args: "start, end, unit", desc: "Date difference" },
  ]},
  { name: "Financial", fns: [
    { name: "PMT", args: "rate, nper, pv", desc: "Payment amount" },
    { name: "FV", args: "rate, nper, pmt, pv?", desc: "Future value" },
    { name: "PV", args: "rate, nper, pmt, fv?", desc: "Present value" },
    { name: "NPV", args: "rate, values...", desc: "Net present value" },
    { name: "IRR", args: "values, guess?", desc: "Internal rate of return" },
    { name: "RATE", args: "nper, pmt, pv, fv?, guess?", desc: "Interest rate" },
  ]},
  { name: "Array", fns: [
    { name: "SORT", args: "range, col?, asc?", desc: "Sort range" },
    { name: "FILTER", args: "range, include, default?", desc: "Filter range" },
    { name: "UNIQUE", args: "range", desc: "Unique values" },
    { name: "SEQUENCE", args: "rows, cols?, start?, step?", desc: "Number sequence" },
    { name: "FLATTEN", args: "range", desc: "Flatten to column" },
    { name: "TRANSPOSE", args: "range", desc: "Transpose rows/cols" },
    { name: "QUERY", args: "range, query, headers?", desc: "SQL-like query" },
    { name: "SPARKLINE", args: "range, type?, color?", desc: "Inline chart" },
  ]},
];

interface FunctionBrowserProps { onClose: () => void; onInsert: (formula: string) => void }

export function FunctionBrowser({ onClose, onInsert }: FunctionBrowserProps) {
  const [search, setSearch] = useState("");
  const [activeCat, setActiveCat] = useState(CATEGORIES[0].name);

  const filtered = useMemo(() => {
    if (!search) return CATEGORIES.find((c) => c.name === activeCat)?.fns ?? [];
    const q = search.toLowerCase();
    return CATEGORIES.flatMap((c) => c.fns).filter(
      (f) => f.name.toLowerCase().includes(q) || f.desc.toLowerCase().includes(q)
    );
  }, [search, activeCat]);
  const { dialogRef, dialogProps } = useDialogA11y(true);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div
        ref={dialogRef}
        {...dialogProps}
        aria-label="Insert Function"
        className="relative w-[560px] max-h-[70vh] bg-[var(--fs-bg-2)] border border-[var(--fs-border)] rounded-lg shadow-xl flex flex-col overflow-hidden"
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--fs-border)]">
          <span className="text-sm font-semibold text-[var(--fs-text)]">Insert Function</span>
          <button onClick={onClose} aria-label="Close" className="p-1 rounded hover:bg-[var(--fs-bg-3)] text-[var(--fs-text-dim)]"><X size={14} /></button>
        </div>

        <div className="px-4 py-2 border-b border-[var(--fs-border)]">
          <div className="flex items-center gap-2 px-2 py-1 bg-[var(--fs-bg-1)] border border-[var(--fs-border)] rounded">
            <Search size={13} className="text-[var(--fs-text-dim)] shrink-0" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search functions..."
              className="flex-1 bg-transparent text-xs text-[var(--fs-text)] placeholder:text-[var(--fs-text-dim)] outline-none"
              autoFocus
            />
          </div>
        </div>

        {!search && (
          <div className="flex gap-1 px-4 py-2 border-b border-[var(--fs-border)] overflow-x-auto">
            {CATEGORIES.map((c) => (
              <button
                key={c.name}
                onClick={() => setActiveCat(c.name)}
                className={`px-2 py-0.5 text-[10px] font-medium rounded whitespace-nowrap transition-colors ${
                  activeCat === c.name
                    ? "bg-[var(--fs-accent)] text-[var(--fs-accent-foreground)]"
                    : "text-[var(--fs-text-dim)] hover:bg-[var(--fs-bg-3)]"
                }`}
              >
                {c.name} ({c.fns.length})
              </button>
            ))}
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-2 py-1">
          {filtered.map((f) => (
            <button
              key={f.name}
              onClick={() => { onInsert(`=${f.name}(`); onClose(); }}
              className="w-full text-left px-3 py-1.5 rounded hover:bg-[var(--fs-bg-3)] transition-colors group"
            >
              <div className="flex items-center gap-2">
                <code className="text-xs font-mono font-bold text-[var(--fs-accent)]">{f.name}</code>
                <span className="text-[10px] text-[var(--fs-text-dim)] font-mono">({f.args})</span>
              </div>
              <p className="text-[10px] text-[var(--fs-text-muted)] mt-0.5">{f.desc}</p>
            </button>
          ))}
        </div>

        <div className="px-4 py-2 border-t border-[var(--fs-border)] text-[10px] text-[var(--fs-text-dim)]">
          {search ? `${filtered.length} matches` : `${CATEGORIES.reduce((n, c) => n + c.fns.length, 0)} functions in ${CATEGORIES.length} categories`}
        </div>
      </div>
    </div>
  );
}
