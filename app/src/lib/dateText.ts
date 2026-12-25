import { serialFromParts } from "./dates";

const months = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const monthNumber = (name: string) => months.findIndex(month => month === name.toLowerCase() || month.slice(0, 3) === name.toLowerCase()) + 1;

function parseTime(value: string): [number, number, number] | null {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/i.exec(value);
  if (!m) return null;
  let hour = Number(m[1]);
  const minute = Number(m[2]);
  const second = Number(m[3] ?? 0);
  const meridiem = m[4]?.toUpperCase();
  if (minute > 59 || second > 59) return null;
  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    hour = hour % 12 + (meridiem === "PM" ? 12 : 0);
  } else if (hour > 23) return null;
  return [hour, minute, second];
}

function parseDate(value: string): [number, number, number] | null {
  let m: RegExpExecArray | null;
  let year: number, month: number, day: number;
  if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(value))) {
    month = Number(m[1]); day = Number(m[2]); year = Number(m[3]);
    if (m[3].length === 2) year += year <= 29 ? 2000 : 1900;
  } else if ((m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(value))) {
    year = Number(m[1]); month = Number(m[2]); day = Number(m[3]);
  } else if ((m = /^(\d{1,2})[- ]([a-z]+)[- ](\d{4})$/i.exec(value))) {
    day = Number(m[1]); month = monthNumber(m[2]); year = Number(m[3]);
  } else if ((m = /^([a-z]+)\s+(\d{1,2}),\s*(\d{4})$/i.exec(value))) {
    month = monthNumber(m[1]); day = Number(m[2]); year = Number(m[3]);
  } else return null;
  if (month < 1 || month > 12 || year < 1900 || year > 9999) return null;
  // Excel's 1900 date system keeps the fictitious 29 February 1900 (serial 60); Excel accepts it typed.
  if (year === 1900 && month === 2 && day === 29) return [year, month, day];
  const check = new Date(0);
  check.setUTCFullYear(year, month - 1, day);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() + 1 !== month || check.getUTCDate() !== day) return null;
  return [year, month, day];
}

/** Parse common spreadsheet date and time text into Excel 1900 serial days. */
export function parseDateText(text: string): number | null {
  const value = text.trim();
  if (!value) return null;
  const timeOnly = parseTime(value);
  if (timeOnly) return serialFromParts(1900, 1, 0, ...timeOnly);
  const match = /^(.*?)\s+(\d{1,2}:\d{2}(?::\d{2})?\s*(?:AM|PM)?)$/i.exec(value);
  const date = parseDate(match ? match[1].trim() : value);
  if (!date) return null;
  const time = match ? parseTime(match[2]) : [0, 0, 0] as [number, number, number];
  if (!time) return null;
  return serialFromParts(...date, ...time);
}
