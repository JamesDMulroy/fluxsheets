import { describe, expect, it, vi } from "vitest";
import {
  MAX_SERIAL, partsFromSerial, serialFromMs, serialFromParts, msFromSerial, isLegacyMillis, zonedParts,
} from "../dates";

// Expected values from Microsoft's documentation (DATE, DATEVALUE, TIME, "Date systems in Excel").
describe("serial days, Excel 1900 date system", () => {
  it("documented anchors", () => {
    expect(serialFromParts(1900, 1, 1)).toBe(1);            // "January 1, 1900 is serial number 1"
    expect(serialFromParts(2008, 1, 1)).toBe(39448);        // DATE docs example
    expect(serialFromParts(2011, 8, 22)).toBe(40777);       // DATEVALUE("8/22/2011") docs example
    expect(serialFromParts(9999, 12, 31)).toBe(MAX_SERIAL); // last valid date, 2958465
    expect(serialFromParts(1900, 1, 1, 12, 0, 0)).toBe(1.5); // TIME(12,0,0) = 0.5 (TIME docs)
  });

  it("keeps Excel's 29 February 1900 (serial 60) and its neighbours", () => {
    expect(serialFromParts(1900, 2, 28)).toBe(59);
    expect(serialFromParts(1900, 2, 29)).toBe(60);
    expect(serialFromParts(1900, 3, 1)).toBe(61);
    expect(partsFromSerial(60)).toMatchObject({ year: 1900, month: 2, day: 29 });
    expect(partsFromSerial(61)).toMatchObject({ year: 1900, month: 3, day: 1 });
    expect(partsFromSerial(59)).toMatchObject({ year: 1900, month: 2, day: 28 });
  });

  it("month and day overflow like DATE (DATE(2008,14,2) is 2 Feb 2009 in the docs)", () => {
    expect(serialFromParts(2008, 14, 2)).toBe(serialFromParts(2009, 2, 2));
    expect(serialFromParts(2008, 1, 35)).toBe(serialFromParts(2008, 2, 4));
  });

  it("dates before 1900 have no serial", () => {
    expect(serialFromParts(1899, 12, 31)).toBeNull();
    expect(partsFromSerial(-1)).toBeNull();
    expect(partsFromSerial(MAX_SERIAL + 1)).toBeNull();
  });

  it("round-trips every day from 1900-03-01 to 2100-12-31", () => {
    // One assertion over all 73,000 days: an expect() per day took longer than the 5 s test budget
    // when the suite shared the build PC. The check is unchanged: every day must round-trip.
    const wrong: number[] = [];
    const last = serialFromParts(2100, 12, 31)!;
    for (let s = 61; s <= last; s++) {
      const p = partsFromSerial(s)!;
      if (serialFromParts(p.year, p.month, p.day) !== s) wrong.push(s);
    }
    expect(wrong).toEqual([]);
  });

  it("time of day is the fraction (12:30 = 0.520833...)", () => {
    const s = serialFromParts(2024, 3, 10, 12, 30, 0)!;
    const p = partsFromSerial(s)!;
    expect([p.hour, p.minute, p.second]).toEqual([12, 30, 0]);
    expect(s - Math.floor(s)).toBeCloseTo(12.5 / 24, 9); // a serial near 45,000 keeps ~1e-11 of the fraction
  });
});

describe("legacy milliseconds (0.2.x) to serials, by the local calendar the old build displayed", () => {
  it("uses the zone's calendar parts, across a DST change (America/Los_Angeles)", () => {
    // 2024-03-10 is the US spring-forward day. Midnight local before and after.
    const before = Date.UTC(2024, 2, 9, 8, 0, 0);  // 2024-03-09 00:00 PST
    const after = Date.UTC(2024, 2, 11, 7, 0, 0);  // 2024-03-11 00:00 PDT
    expect(serialFromMs(before, "America/Los_Angeles")).toBe(serialFromParts(2024, 3, 9));
    expect(serialFromMs(after, "America/Los_Angeles")).toBe(serialFromParts(2024, 3, 11));
  });

  it("UTC-8 and UTC+10 zones give the day the user saw", () => {
    const ms = Date.UTC(2024, 0, 15, 23, 0, 0); // 15 Jan 23:00 UTC
    expect(serialFromMs(ms, "America/Los_Angeles")).toBe(serialFromParts(2024, 1, 15, 15, 0, 0));
    expect(serialFromMs(ms, "Australia/Brisbane")).toBe(serialFromParts(2024, 1, 16, 9, 0, 0));
  });

  it("negative milliseconds (dates before 1970) convert; before 1900 gives null", () => {
    const ms = Date.UTC(1965, 5, 1, 12, 0, 0);
    expect(serialFromMs(ms, "UTC")).toBe(serialFromParts(1965, 6, 1, 12, 0, 0));
    expect(serialFromMs(Date.UTC(1850, 0, 1), "UTC")).toBeNull();
  });

  it("msFromSerial is the inverse in a zone", () => {
    const s = serialFromParts(2024, 7, 4, 9, 15, 0)!;
    expect(serialFromMs(msFromSerial(s, "Australia/Brisbane"), "Australia/Brisbane")).toBe(s);
  });

  it("legacy detection: only magnitudes no serial can reach", () => {
    expect(isLegacyMillis(1_700_000_000_000)).toBe(true);
    expect(isLegacyMillis(-150_000_000_000)).toBe(true);
    expect(isLegacyMillis(45292)).toBe(false);
    expect(isLegacyMillis(MAX_SERIAL)).toBe(false);
  });

  // Counts the work, not the seconds: a wall-clock limit fails on a slow or busy computer with nothing wrong.
  // 200,000 hourly cells span about 8,334 days, so the per-day cache needs about one Intl call per day plus
  // the hours of the clock-change days. One call per cell (200,000) would mean the cache is not working.
  it("converts 200,000 legacy cells with about one Intl call per day, not one per cell", () => {
    const start = Date.UTC(2020, 0, 1);
    const spy = vi.spyOn(Intl.DateTimeFormat.prototype, "formatToParts");
    try {
      for (const zone of [undefined, "America/Los_Angeles"]) {
        spy.mockClear();
        const t0 = performance.now();
        let last: number | null = null;
        for (let i = 0; i < 200_000; i++) last = serialFromMs(start + i * 3_600_000, zone);
        const elapsed = performance.now() - t0;
        expect(last).not.toBeNull();
        expect(spy.mock.calls.length, `Intl calls, zone ${zone ?? "local"}`).toBeLessThan(20_000);
        expect(elapsed, `zone ${zone ?? "local"}`).toBeLessThan(30_000);
      }
    } finally {
      spy.mockRestore();
    }
  }, 120_000);

  it("the per-day offset cache gives the same parts as Intl for every hour of 2024 (America/Los_Angeles)", () => {
    const f = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Los_Angeles", hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric",
    });
    for (let ms = Date.UTC(2024, 0, 1); ms < Date.UTC(2025, 0, 1); ms += 3_600_000 + 7_000) {
      const v: Record<string, string> = {};
      for (const p of f.formatToParts(new Date(ms))) v[p.type] = p.value;
      expect(zonedParts(ms, "America/Los_Angeles")).toMatchObject({
        year: Number(v.year), month: Number(v.month), day: Number(v.day), hour: Number(v.hour) % 24, minute: Number(v.minute), second: Number(v.second),
      });
    }
  }, 120_000);
});

describe("Excel serial arithmetic", () => {
  it("years 0-99 are taken literally, never as 1900-1999", () => {
    expect(serialFromParts(50, 1, 1)).toBeNull();
    expect(serialFromParts(99, 12, 31)).toBeNull();
    expect(serialFromParts(0, 1, 1)).toBeNull();
    const year50 = new Date(0);
    year50.setUTCFullYear(50, 0, 1);
    expect(serialFromMs(year50.getTime(), "UTC")).toBeNull();
  });

  it("day overflow counts serials across the fictitious 29 Feb 1900", () => {
    expect(serialFromParts(1900, 1, 60)).toBe(60);
    expect(serialFromParts(1900, 3, 0)).toBe(60);
    expect(serialFromParts(1900, 1, 0)).toBe(0);
    expect(serialFromParts(1900, 1, 61)).toBe(61);
    expect(serialFromParts(1900, 1, -1)).toBeNull();
  });

  it("Microsoft's DATE examples: DATE(2008,1,35) is 4 Feb 2008 and DATE(2008,-3,2) is 2 Sep 2007", () => {
    expect(serialFromParts(2008, 1, 35)).toBe(39482);
    expect(serialFromParts(2008, -3, 2)).toBe(39327);
    expect(serialFromParts(2008, 14, 2)).toBe(39846);
  });
});
