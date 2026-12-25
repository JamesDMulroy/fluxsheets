import type { CellValue } from "../types";
import { partsFromSerial } from "./dates";
import { parseDateText } from "./dateText";

/** Common number format codes */
export const NUMBER_FORMATS = [
  { label: "General", format: "" },
  { label: "Number", format: "#,##0.00" },
  { label: "Integer", format: "#,##0" },
  { label: "Currency", format: "$#,##0.00" },
  { label: "Accounting", format: '_($* #,##0.00_)' },
  { label: "Percent", format: "0%" },
  { label: "Percent (2dp)", format: "0.00%" },
  { label: "Scientific", format: "0.00E+0" },
  { label: "Fraction", format: "# ?/?" },
  { label: "Date", format: "mm/dd/yyyy" },
  { label: "Date (long)", format: "mmmm d, yyyy" },
  { label: "Time", format: "hh:mm:ss" },
  { label: "Date Time", format: "mm/dd/yyyy hh:mm" },
  { label: "Text", format: "@" },
] as const;

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Format a cell value for display */
export function formatCellValue(value: CellValue, numberFormat?: string): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  if (typeof value === "string") {
    if (value.startsWith("#")) return value; // error values
    if (numberFormat === "@") return value;
    return value;
  }

  // Number formatting
  if (typeof value !== "number") return String(value);
  if (!numberFormat || numberFormat === "") return smartNumberDisplay(value);
  if (numberFormat === "@") return smartNumberDisplay(value);

  return applyNumberFormat(value, numberFormat);
}

export function dateEditText(value: CellValue, numberFormat?: string): string | null {
  if (typeof value !== "number" || !numberFormat || !isDateTimeFormat(numberFormat)) return null;
  const v = Math.round(value * 86400) / 86400;
  if (Number.isInteger(v) && v >= 1) return formatCellValue(v, "m/d/yyyy");
  if (v < 1) return formatCellValue(v, "h:mm:ss AM/PM");
  return formatCellValue(v, "m/d/yyyy h:mm:ss AM/PM");
}

/** Smart display for numbers without explicit format */
function smartNumberDisplay(n: number): string {
  if (Number.isInteger(n) && Math.abs(n) < 1e15) return String(n);
  const s = n.toPrecision(15);
  if (s.includes(".")) {
    return s.replace(/\.?0+$/, "");
  }
  return s;
}

// ── Multi-Section Format Resolver ──────────────────────────────

function applyNumberFormat(value: number, fmt: string): string {
  // Split by semicolons for multi-section formats (pos;neg;zero;text)
  // But don't split inside quoted strings
  const sections = splitFormatSections(fmt);

  if (sections.length === 1) {
    return formatSection(value, sections[0]);
  }

  if (sections.length === 2) {
    // pos;neg
    if (value >= 0) return formatSection(value, sections[0]);
    return formatSection(Math.abs(value), sections[1]);
  }

  if (sections.length >= 3) {
    // pos;neg;zero[;text]
    if (value > 0) return formatSection(value, sections[0]);
    if (value < 0) return formatSection(Math.abs(value), sections[1]);
    return formatSection(0, sections[2]);
  }

  return formatSection(value, fmt);
}

function splitFormatSections(fmt: string): string[] {
  const sections: string[] = [];
  let current = "";
  let inQuote = false;

  for (let i = 0; i < fmt.length; i++) {
    const ch = fmt[i];
    if (ch === '"') {
      inQuote = !inQuote;
      current += ch;
    } else if (ch === ";" && !inQuote) {
      sections.push(current);
      current = "";
    } else if (ch === "\\" && i + 1 < fmt.length) {
      current += ch + fmt[++i];
    } else {
      current += ch;
    }
  }
  sections.push(current);
  return sections;
}

// ── Single Section Formatter ───────────────────────────────────

function formatSection(value: number, fmt: string): string {
  // Strip color codes like [Red], [Blue] etc — we note them but don't apply
  const stripped = fmt.replace(/\[(Red|Blue|Green|Yellow|Magenta|Cyan|White|Black|Color\d+)\]/gi, "");

  // Strip condition codes like [>100], [<=0] etc
  const condStripped = stripped.replace(/\[[<>=!]+\d+(\.\d+)?\]/g, "");

  const section = condStripped.trim();
  if (!section) return smartNumberDisplay(value);

  // Check for date/time tokens
  if (isDateTimeFormat(section)) {
    return formatDateTime(value, section);
  }

  // Fraction format: # ?/? or # ??/??
  const fracMatch = section.match(/^([^?]*?)\s*(\?+)\s*\/\s*(\?+)$/);
  if (fracMatch) {
    return formatFraction(value, fracMatch[1].trim(), fracMatch[2].length);
  }

  // Percentage
  if (section.includes("%")) {
    const pct = value * 100;
    return formatNumericSection(pct, section.replace(/%/g, "")) + "%";
  }

  // Scientific notation
  const sciMatch = section.match(/E([+-])(\d+)/i);
  if (sciMatch) {
    const decPart = section.split(".")[1]?.replace(/E[+-]?\d+/i, "") ?? "";
    const decimals = decPart.replace(/[^0#?]/g, "").length || 2;
    const result = value.toExponential(decimals);
    return sciMatch[0].startsWith("E+") || sciMatch[0].startsWith("e+")
      ? result.toUpperCase()
      : result.replace(/e\+/, "e").toUpperCase();
  }

  // Build the formatted number
  return formatNumericSection(value, section);
}

function formatNumericSection(value: number, section: string): string {
  // Extract literal parts: quoted strings, escaped chars, currency symbols, underscores (padding)
  let numFmt = "";
  let prefix = "";
  let suffix = "";
  let inPrefix = true;

  let i = 0;
  while (i < section.length) {
    const ch = section[i];

    // Quoted literal
    if (ch === '"') {
      let lit = "";
      i++;
      while (i < section.length && section[i] !== '"') {
        lit += section[i++];
      }
      i++; // skip closing quote
      if (inPrefix) prefix += lit;
      else suffix += lit;
      continue;
    }

    // Escaped character
    if (ch === "\\") {
      const lit = section[++i] ?? "";
      i++;
      if (inPrefix) prefix += lit;
      else suffix += lit;
      continue;
    }

    // Underscore padding (next char width as space)
    if (ch === "_") {
      i += 2; // skip _ and the next char
      if (inPrefix) prefix += " ";
      else suffix += " ";
      continue;
    }

    // Asterisk repeat (skip — no fixed-width rendering)
    if (ch === "*") {
      i += 2;
      continue;
    }

    // Currency or other pass-through symbols before number part
    if (ch === "$" || ch === "\u20AC" || ch === "\u00A3" || ch === "\u00A5") {
      if (inPrefix) prefix += ch;
      else suffix += ch;
      i++;
      continue;
    }

    // Number format characters
    if ("#0?.,".includes(ch)) {
      inPrefix = false;
      numFmt += ch;
      i++;
      continue;
    }

    // Parentheses for negatives
    if (ch === "(") {
      prefix += "(";
      i++;
      continue;
    }
    if (ch === ")") {
      suffix += ")";
      i++;
      continue;
    }

    // Space between parts
    if (ch === " ") {
      if (inPrefix && numFmt === "") prefix += " ";
      else if (!inPrefix || numFmt !== "") suffix += " ";
      else prefix += " ";
      i++;
      continue;
    }

    // Minus sign
    if (ch === "-") {
      if (inPrefix && numFmt === "") prefix += "-";
      else suffix += "-";
      i++;
      continue;
    }

    // Any other character — treat as literal
    if (inPrefix) prefix += ch;
    else suffix += ch;
    i++;
  }

  // Parse number format
  const hasComma = numFmt.includes(",");
  const dotIndex = numFmt.indexOf(".");
  const intPart = dotIndex >= 0 ? numFmt.slice(0, dotIndex) : numFmt;
  const decPart = dotIndex >= 0 ? numFmt.slice(dotIndex + 1) : "";

  const decPlaces = decPart.replace(/[^0#?]/g, "").length;
  const minIntDigits = (intPart.match(/0/g) ?? []).length;

  const neg = value < 0;
  const abs = Math.abs(value);

  // Round to decimal places
  const rounded = decPlaces >= 0 ? Number(abs.toFixed(decPlaces)) : abs;

  // Split into integer and decimal parts
  const fixedStr = rounded.toFixed(decPlaces);
  const [rawInt, rawDec = ""] = fixedStr.split(".");

  // Format integer part
  let intStr = rawInt;
  // Pad with leading zeros if needed
  while (intStr.length < minIntDigits) {
    intStr = "0" + intStr;
  }
  // Suppress leading zeros for # format
  if (minIntDigits === 0 && intStr === "0" && decPlaces > 0) {
    intStr = "";
  }

  // Add thousands separator
  if (hasComma && intStr.length > 3) {
    intStr = intStr.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }

  // Format decimal part
  let decStr = rawDec;
  if (decPart) {
    // Handle trailing # (suppress trailing zeros) vs 0 (keep)
    const decChars = decPart.replace(/[^0#?]/g, "");
    let result = "";
    for (let d = 0; d < decChars.length; d++) {
      const digit = rawDec[d] ?? "0";
      const fmt = decChars[d];
      if (fmt === "#" && d >= rawDec.length) {
        // Suppress trailing zeros for # placeholders
        break;
      } else if (fmt === "?") {
        result += digit === "0" && d >= rawDec.length ? " " : digit;
      } else {
        result += digit;
      }
    }
    // Remove trailing spaces for ? placeholders
    decStr = result;
  }

  // Assemble
  let formatted = intStr;
  if (decPlaces > 0 && decStr.length > 0) {
    formatted += "." + decStr;
  }

  // Handle negative display
  let negPrefix = neg ? "-" : "";
  // If the format section already handles negatives (parentheses), don't add minus
  if (prefix.includes("(") || suffix.includes(")")) {
    if (neg) {
      negPrefix = "";
    } else {
      // Not negative but format has parens — replace with spaces
      prefix = prefix.replace("(", " ");
      suffix = suffix.replace(")", " ");
    }
  }

  return negPrefix + prefix + formatted + suffix;
}

// ── Fraction Formatting ────────────────────────────────────────

function formatFraction(value: number, intFormat: string, precision: number): string {
  const neg = value < 0;
  const abs = Math.abs(value);
  const whole = Math.floor(abs);
  const frac = abs - whole;

  if (frac === 0) {
    const prefix = neg ? "-" : "";
    if (intFormat.includes("#") || intFormat.includes("0")) {
      return prefix + whole + "    "; // pad where fraction would be
    }
    return prefix + String(whole);
  }

  // Find best fraction approximation
  const maxDenom = Math.pow(10, precision) - 1; // e.g. ? -> 9, ?? -> 99
  let bestNum = 0;
  let bestDen = 1;
  let bestErr = frac;

  for (let den = 1; den <= maxDenom; den++) {
    const num = Math.round(frac * den);
    const err = Math.abs(frac - num / den);
    if (err < bestErr) {
      bestErr = err;
      bestNum = num;
      bestDen = den;
      if (err === 0) break;
    }
  }

  const prefix = neg ? "-" : "";
  const numStr = String(bestNum).padStart(precision, " ");
  const denStr = String(bestDen).padStart(precision, " ");

  if (whole > 0 || intFormat.includes("0")) {
    return `${prefix}${whole} ${numStr}/${denStr}`;
  }
  return `${prefix}${numStr}/${denStr}`;
}

// ── Date/Time Formatting ───────────────────────────────────────

const DATE_TOKENS = /[ymdhs]|AM\/PM|A\/P/i;

function isDateTimeFormat(fmt: string): boolean {
  // Remove quoted strings before checking
  const cleaned = fmt
    .replace(/"[^"]*"/g, "")
    .replace(/\\./g, "")
    .replace(/\[(?![hms]+\])[^\]]*\]/gi, "") // [Red], [$-409], [>100]; keep elapsed [h] [m] [s]
    .replace(/[_*]./g, "")
    .replace(/E[+-]/gi, "");
  return DATE_TOKENS.test(cleaned);
}

function formatDateTime(serial: number, fmt: string): string {
  const p = partsFromSerial(serial);
  if (!p) return "#VALUE!";
  // Calendar and clock from the serial (no Date, no time zone); serial 1 is a Sunday.
  const d = {
    getHours: () => p.hour,
    getMinutes: () => p.minute,
    getSeconds: () => p.second,
    getFullYear: () => p.year,
    getMonth: () => p.month - 1,
    getDate: () => p.day,
    getDay: () => (Math.floor(serial) + 6) % 7,
  };

  const isAMPM = /AM\/PM/i.test(fmt);
  let hours = d.getHours();
  let ampm = "";
  if (isAMPM) {
    ampm = hours >= 12 ? "PM" : "AM";
    hours = hours % 12 || 12;
  }

  // Process the format string token by token
  let result = "";
  let i = 0;
  while (i < fmt.length) {
    // Quoted literal
    if (fmt[i] === '"') {
      i++;
      while (i < fmt.length && fmt[i] !== '"') {
        result += fmt[i++];
      }
      i++;
      continue;
    }
    // Escaped char
    if (fmt[i] === "\\") {
      result += fmt[++i] ?? "";
      i++;
      continue;
    }

    // AM/PM token
    if (fmt.slice(i, i + 5).toUpperCase() === "AM/PM") {
      result += ampm;
      i += 5;
      continue;
    }

    // yyyy
    if (fmt.slice(i, i + 4).toLowerCase() === "yyyy") {
      result += String(d.getFullYear());
      i += 4;
      continue;
    }
    // yy
    if (fmt.slice(i, i + 2).toLowerCase() === "yy") {
      result += String(d.getFullYear()).slice(-2);
      i += 2;
      continue;
    }
    // mmmm (full month name)
    if (fmt.slice(i, i + 4).toLowerCase() === "mmmm") {
      result += MONTH_NAMES[d.getMonth()];
      i += 4;
      continue;
    }
    // mmm (short month name)
    if (fmt.slice(i, i + 3).toLowerCase() === "mmm") {
      result += MONTH_SHORT[d.getMonth()];
      i += 3;
      continue;
    }
    // mm (month, 2-digit) — context: if preceded by h or H, treat as minutes
    if (fmt.slice(i, i + 2).toLowerCase() === "mm") {
      const before = fmt.slice(0, i).toLowerCase();
      const isMinutes = /[h]\s*:?\s*$/.test(before);
      if (isMinutes) {
        result += String(d.getMinutes()).padStart(2, "0");
      } else {
        result += String(d.getMonth() + 1).padStart(2, "0");
      }
      i += 2;
      continue;
    }
    // m (month single digit or minutes based on context)
    if (fmt[i].toLowerCase() === "m" && fmt[i + 1]?.toLowerCase() !== "m") {
      const before = fmt.slice(0, i).toLowerCase();
      const isMinutes = /[h]\s*:?\s*$/.test(before);
      if (isMinutes) {
        result += String(d.getMinutes());
      } else {
        result += String(d.getMonth() + 1);
      }
      i++;
      continue;
    }
    // dddd (full day name)
    if (fmt.slice(i, i + 4).toLowerCase() === "dddd") {
      result += DAY_NAMES[d.getDay()];
      i += 4;
      continue;
    }
    // ddd (short day name)
    if (fmt.slice(i, i + 3).toLowerCase() === "ddd") {
      result += DAY_SHORT[d.getDay()];
      i += 3;
      continue;
    }
    // dd (day 2-digit)
    if (fmt.slice(i, i + 2).toLowerCase() === "dd") {
      result += String(d.getDate()).padStart(2, "0");
      i += 2;
      continue;
    }
    // d (day single digit)
    if (fmt[i].toLowerCase() === "d" && fmt[i + 1]?.toLowerCase() !== "d") {
      result += String(d.getDate());
      i++;
      continue;
    }
    // hh (hours 2-digit)
    if (fmt.slice(i, i + 2).toLowerCase() === "hh") {
      result += String(hours).padStart(2, "0");
      i += 2;
      continue;
    }
    // h (hours single)
    if (fmt[i].toLowerCase() === "h" && fmt[i + 1]?.toLowerCase() !== "h") {
      result += String(hours);
      i++;
      continue;
    }
    // ss (seconds 2-digit)
    if (fmt.slice(i, i + 2).toLowerCase() === "ss") {
      result += String(d.getSeconds()).padStart(2, "0");
      i += 2;
      continue;
    }
    // s (seconds single)
    if (fmt[i].toLowerCase() === "s" && fmt[i + 1]?.toLowerCase() !== "s") {
      result += String(d.getSeconds());
      i++;
      continue;
    }

    // Pass through other characters (colons, slashes, spaces, commas)
    result += fmt[i];
    i++;
  }

  return result;
}

// ── Input Parsing ──────────────────────────────────────────────

/** Try to parse a string as a number for cell input */
export function parseInput(input: string): CellValue {
  const trimmed = input.trim();
  if (trimmed === "") return null;

  const parseNumberOrKeepText = (source: string, numberText: string, scale = 1): CellValue => {
    const n = parseFloat(numberText) / scale;
    if (!Number.isFinite(n)) return source;

    const unsigned = numberText.replace(/^-/, "");
    const [integerPart = "", fractionPart = ""] = unsigned.split(".");
    const significantDigits = (integerPart.replace(/^0+/, "") + fractionPart.replace(/0+$/, ""))
      .replace(/^0+/, "").length;
    const isPlainInteger = /^-?\d+$/.test(numberText);
    const withoutLeadingZeros = numberText.replace(/^(-?)0+(?=\d)/, "$1");
    if (
      significantDigits <= 15 ||
      (isPlainInteger && Number.isSafeInteger(n) && String(n) === withoutLeadingZeros)
    ) return n;
    return source;
  };

  // Boolean
  if (trimmed.toUpperCase() === "TRUE") return true;
  if (trimmed.toUpperCase() === "FALSE") return false;

  // Number
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return parseNumberOrKeepText(trimmed, trimmed);

  // Number with commas
  if (/^-?\d{1,3}(,\d{3})*(\.\d+)?$/.test(trimmed)) return parseNumberOrKeepText(trimmed, trimmed.replace(/,/g, ""));

  // Percentage
  if (/^-?\d+(\.\d+)?%$/.test(trimmed)) return parseNumberOrKeepText(trimmed, trimmed.slice(0, -1), 100);

  // Currency
  if (/^\$-?\d/.test(trimmed)) {
    return parseNumberOrKeepText(trimmed, trimmed.replace(/[$,]/g, ""));
  }

  // Negative in parentheses: (123.45)
  if (/^\(\d[\d,.]*\)$/.test(trimmed)) {
    const n = parseFloat(trimmed.replace(/[(),]/g, ""));
    if (Number.isFinite(n)) return -n;
  }

  // Accounting currency: $(1,234.56) or $1,234.56
  if (/^\$\(?\d[\d,.]*\)?$/.test(trimmed)) {
    const isNeg = trimmed.includes("(");
    const n = parseFloat(trimmed.replace(/[$(),]/g, ""));
    if (Number.isFinite(n)) return isNeg ? -n : n;
  }

  // Date or time input (mm/dd/yyyy, yyyy-mm-dd, 22-May-2011, 12:30): a serial when parseDateText accepts it
  if (/\d/.test(trimmed)) {
    const serial = parseDateText(trimmed);
    if (serial !== null) return serial;
  }

  return trimmed;
}

/** The number format Excel applies when this text is typed into a cell, or null when it is not a date/time. */
export function dateInputFormat(text: string): string | null {
  const trimmed = text.trim();
  if (!/\d/.test(trimmed)) return null;
  // Plain numbers, percents, currency and the like never go through the date branch.
  if (/^-?\d+(\.\d+)?$/.test(trimmed) || /^-?\d{1,3}(,\d{3})*(\.\d+)?$/.test(trimmed)) return null;
  if (/^-?\d+(\.\d+)?%$/.test(trimmed) || /^\$?-?\(?\d[\d,.]*\)?$/.test(trimmed)) return null;
  if (/^\(\d[\d,.]*\)$/.test(trimmed)) return null;
  const serial = parseDateText(trimmed);
  if (serial === null) return null;
  const hasTime = /\d:\d/.test(trimmed);
  const timeFmt = /\d:\d+:\d/.test(trimmed) ? "h:mm:ss" : "h:mm";
  if (!hasTime) return "m/d/yyyy";
  return serial >= 1 ? `m/d/yyyy ${timeFmt}` : timeFmt;
}
