import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { formatDate } from "./format";

// DG1 guard: cell dates are spreadsheet serials everywhere. Millisecond date math
// (86400000, 25569, getTime()) may live only in the date helpers. A new use elsewhere
// in app/src (tests excluded) fails here and must go through lib/dates.ts instead.
const SRC = fileURLToPath(new URL("..", import.meta.url));
const ALLOWED = new Set([
  "lib/dates.ts",       // serial <-> ms / zone conversion helpers
  "lib/dateText.ts",    // text -> serial parser
  "lib/pivotEngine.ts", // day-of-year from serial parts via Date.UTC (no cell ms)
]);
const MS_MATH = /86400000|86_400_000|\b25569\b|\.getTime\(\)/;

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) { if (name !== "__tests__" && name !== "test") walk(full, out); }
    else if (/\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) && !name.endsWith(".d.ts")) out.push(full);
  }
  return out;
}

describe("dates guard", () => {
  it("no millisecond date math outside the date helpers", () => {
    const offenders: string[] = [];
    for (const file of walk(join(SRC, "lib")).concat(walk(join(SRC, "store")), walk(join(SRC, "services")), walk(join(SRC, "api")))) {
      const rel = file.slice(SRC.length).replace(/\\/g, "/").replace(/^\//, "");
      if (ALLOWED.has(rel)) continue;
      readFileSync(file, "utf8").split("\n").forEach((line, i) => {
        if (MS_MATH.test(line) && !line.trim().startsWith("//")) offenders.push(`${rel}:${i + 1}: ${line.trim()}`);
      });
    }
    expect(offenders).toEqual([]);
  });

  it("formatDate takes a serial only", () => {
    expect(formatDate(45322, "m/d/yyyy")).toBe("1/31/2024");
    expect(formatDate(45322)).toBe("01/31/2024");
    const src = readFileSync(join(SRC, "lib/format.ts"), "utf8");
    expect(src).not.toMatch(/instanceof Date/);
  });

  it("the dead serialToDate helper is gone from the formula engine", () => {
    const src = readFileSync(join(SRC, "lib/formulaEngine.ts"), "utf8");
    expect(src).not.toMatch(/function serialToDate\(/);
  });
});
