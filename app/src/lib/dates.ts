/**
 * The one date representation in FluxSheets: spreadsheet serial days, Excel 1900 date system.
 * Serial 1 = 1900-01-01; Excel's fictitious 29 Feb 1900 is serial 60; time of day is the fraction.
 * All calendar arithmetic here works on calendar parts in UTC, so no time zone can shift a date.
 * Converting from 0.2.x millisecond values uses the local calendar the old build displayed.
 */

export const MAX_SERIAL = 2958465; // 9999-12-31
const DAY_MS = 86400000;
const BASE_AFTER_LEAP = Date.UTC(1899, 11, 30); // serials >= 61
const MARCH_1_1900 = 61;

export interface DateParts {
  year: number; month: number; day: number; hour: number; minute: number; second: number; millisecond: number;
}

/** UTC midnight of a calendar date, exact for every year (Date.UTC maps years 0-99 to 1900-1999). */
function utcMidnight(year: number, monthIndex: number, day: number): number {
  const d = new Date(0);
  d.setUTCFullYear(year, monthIndex, day);
  return d.getTime();
}

/**
 * Serial for a calendar date and time. The year is taken literally (Excel's "year < 1900 adds 1900"
 * rule belongs to the DATE function). Month overflow moves the year; day overflow is counted in
 * serial space from the first of the month, as Excel does, so DATE(1900,1,60) and DATE(1900,3,0)
 * are both 60 (the fictitious 29 Feb 1900) and DATE(1900,1,0) is 0. Null before 1900-01-00 or after 9999.
 */
export function serialFromParts(year: number, month: number, day: number, hour = 0, minute = 0, second = 0): number | null {
  if (![year, month, day, hour, minute, second].every(Number.isFinite)) return null;
  const frac = (hour * 3600 + minute * 60 + second) / 86400;
  const y = year + Math.floor((month - 1) / 12);
  const m0 = (((month - 1) % 12) + 12) % 12;
  if (y < 1900 || y > 9999) return null;
  let first = Math.round((utcMidnight(y, m0, 1) - BASE_AFTER_LEAP) / DAY_MS);
  if (first < MARCH_1_1900) first -= 1; // January and February 1900 come before the fictitious 29 Feb
  const serial = first + day - 1 + frac;
  return serial > MAX_SERIAL + 1 - 1e-9 || serial < 0 ? null : serial;
}

/** Calendar parts of a serial (0 <= serial <= MAX_SERIAL); 0.x is a time on day 0 ("1900-01-00"). */
export function partsFromSerial(serial: number): DateParts | null {
  if (!Number.isFinite(serial) || serial < 0 || serial >= MAX_SERIAL + 1) return null;
  const whole = Math.floor(serial);
  let totalMs = Math.round((serial - whole) * DAY_MS);
  let dayNumber = whole;
  if (totalMs >= DAY_MS) { totalMs -= DAY_MS; dayNumber += 1; }
  const time = {
    hour: Math.floor(totalMs / 3600000),
    minute: Math.floor((totalMs % 3600000) / 60000),
    second: Math.floor((totalMs % 60000) / 1000),
    millisecond: totalMs % 1000,
  };
  if (dayNumber === 0) return { year: 1900, month: 1, day: 0, ...time };
  if (dayNumber === 60) return { year: 1900, month: 2, day: 29, ...time };
  const offset = dayNumber < 60 ? dayNumber + 1 : dayNumber;
  const d = new Date(BASE_AFTER_LEAP + offset * DAY_MS);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), ...time };
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone?: string): Intl.DateTimeFormat {
  const key = timeZone ?? "";
  let f = formatters.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric", era: "short",
    });
    formatters.set(key, f);
  }
  return f;
}

function intlParts(ms: number, timeZone?: string): DateParts {
  const v: Record<string, string> = {};
  for (const p of formatterFor(timeZone).formatToParts(new Date(ms))) v[p.type] = p.value;
  const y = Number(v.year ?? 0);
  return {
    year: (v.era ?? "").startsWith("B") ? 1 - y : y, month: Number(v.month ?? 0), day: Number(v.day ?? 0),
    hour: Number(v.hour ?? 0) % 24, minute: Number(v.minute ?? 0), second: Number(v.second ?? 0),
    millisecond: ((ms % 1000) + 1000) % 1000,
  };
}

const msWithinSecond = (ms: number) => ((ms % 1000) + 1000) % 1000;

function wallMs(p: DateParts): number {
  const d = new Date(0);
  d.setUTCFullYear(p.year, p.month - 1, p.day);
  d.setUTCHours(p.hour, p.minute, p.second, 0);
  return d.getTime();
}

/** Zone offset (wall clock minus UTC) at an instant, to the second. */
function offsetAt(ms: number, timeZone: string): number {
  return wallMs(intlParts(ms, timeZone)) - (ms - msWithinSecond(ms));
}

// Per zone: the offset at each UTC midnight. A day whose midnight offset equals the next midnight's has
// no transition inside it, so one Intl call per day boundary serves every instant of the day (the
// boundaries are shared by neighbouring days, so a run of days costs about one Intl call each).
const boundaryOffsets = new Map<string, Map<number, number>>();

function boundaryOffset(day: number, timeZone: string): number {
  let zone = boundaryOffsets.get(timeZone);
  if (!zone) { zone = new Map(); boundaryOffsets.set(timeZone, zone); }
  let offset = zone.get(day);
  if (offset === undefined) {
    if (zone.size > 400_000) zone.clear();
    offset = offsetAt(day * DAY_MS, timeZone);
    zone.set(day, offset);
  }
  return offset;
}

/** Calendar parts of an instant in a time zone (undefined = this computer's zone). */
export function zonedParts(ms: number, timeZone?: string): DateParts {
  if (timeZone === undefined) {
    const d = new Date(ms);
    return {
      year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate(),
      hour: d.getHours(), minute: d.getMinutes(), second: d.getSeconds(), millisecond: d.getMilliseconds(),
    };
  }
  const day = Math.floor(ms / DAY_MS);
  const offset = boundaryOffset(day, timeZone);
  // A transition inside this day (or at the next midnight): format this instant directly.
  if (offset !== boundaryOffset(day + 1, timeZone)) return intlParts(ms, timeZone);
  const d = new Date(ms + offset);
  return {
    year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(),
    hour: d.getUTCHours(), minute: d.getUTCMinutes(), second: d.getUTCSeconds(), millisecond: d.getUTCMilliseconds(),
  };
}

/** 0.2.x stored JavaScript milliseconds; this is the serial of the local date and time the user saw. */
export function serialFromMs(ms: number, timeZone?: string): number | null {
  if (!Number.isFinite(ms)) return null;
  const p = zonedParts(ms, timeZone);
  const s = serialFromParts(p.year, p.month, p.day, p.hour, p.minute, p.second);
  return s === null ? null : s + p.millisecond / DAY_MS;
}

/** The instant whose local date and time in the zone is this serial (inverse of serialFromMs). */
export function msFromSerial(serial: number, timeZone?: string): number {
  const p = partsFromSerial(serial);
  if (!p) return NaN;
  const wall = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second, p.millisecond);
  let ms = wall;
  for (let i = 0; i < 3; i++) {
    const z = zonedParts(ms, timeZone);
    const seen = Date.UTC(z.year, z.month - 1, z.day, z.hour, z.minute, z.second, z.millisecond);
    if (seen === wall) break;
    ms += wall - seen;
  }
  return ms;
}

/** A number no serial can be: a 0.2.x millisecond value (including negative ones before 1970). */
export function isLegacyMillis(value: number): boolean {
  return Number.isFinite(value) && Math.abs(value) > MAX_SERIAL;
}
