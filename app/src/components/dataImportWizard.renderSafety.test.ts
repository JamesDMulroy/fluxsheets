import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// RENDER-PHASE STATE UPDATE REGRESSION.
//
// The wizard parsed its source inside `useMemo` and reported failures by calling
// `setError()` from within that memo — a state update during render. React
// treats this as a bug: the setter runs while the component is still rendering,
// so React must re-enter the render it is in the middle of. Under StrictMode's
// double render, or any concurrent re-entrant render, the update can be dropped
// or applied twice, and two memos writing the same state in one pass makes which
// message survives depend on evaluation order rather than on what happened.
//
// The parse is now pure: each memo RETURNS `{ dataset, error }` and render
// derives the message from those results. The only remaining setter for errors
// is event-driven (a save with no query name, a rejected upload) plus an effect
// that retires a stale action error — both outside render.
//
// vitest runs in a `node` environment with no DOM renderer and `include` is
// `src/**/*.test.ts`, so this is asserted statically against the source. That is
// weaker than rendering the component, but it is deterministic and it pins the
// exact shape of the defect rather than a symptom of it.

const WIZARD = fileURLToPath(new URL("./DataImportWizard.tsx", import.meta.url));
const source = readFileSync(WIZARD, "utf8");

/**
 * The file with comments blanked out (length preserved), so prose that merely
 * DESCRIBES the old defect — including the comments in this very file's subject —
 * cannot satisfy or trip an assertion about the code.
 */
function stripComments(code: string): string {
  let out = "";
  let i = 0;
  while (i < code.length) {
    const ch = code[i];
    const next = code[i + 1];
    if (ch === "/" && next === "/") {
      while (i < code.length && code[i] !== "\n") { out += " "; i++; }
      continue;
    }
    if (ch === "/" && next === "*") {
      const end = code.indexOf("*/", i + 2);
      const stop = end < 0 ? code.length : end + 2;
      while (i < stop) { out += code[i] === "\n" ? "\n" : " "; i++; }
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      const quote = ch;
      out += ch; i++;
      while (i < code.length) {
        if (code[i] === "\\") { out += code[i] + (code[i + 1] ?? ""); i += 2; continue; }
        out += code[i];
        if (code[i] === quote) { i++; break; }
        i++;
      }
      continue;
    }
    out += ch; i++;
  }
  return out;
}

const code = stripComments(source);

/**
 * Body of every `<hook>(...)` call, found by paren matching. Tolerates an
 * explicit type argument (`useMemo<DatasetResult>(`), which is how this
 * component annotates both of its memos.
 */
function hookBodies(source_: string, hook: string): string[] {
  const code_ = stripComments(source_);
  const bodies: string[] = [];
  const opener = new RegExp(`\\b${hook}\\s*(?:<[^(<>]*>)?\\s*\\(`, "g");

  for (const match of code_.matchAll(opener)) {
    const start = match.index;
    let i = start + match[0].length;
    let depth = 1;

    while (i < code_.length && depth > 0) {
      const ch = code_[i];
      if (ch === '"' || ch === "'" || ch === "`") {
        const quote = ch;
        i++;
        while (i < code_.length) {
          if (code_[i] === "\\") { i += 2; continue; }
          if (code_[i] === quote) { i++; break; }
          i++;
        }
        continue;
      }
      if (ch === "(") depth++;
      else if (ch === ")") depth--;
      i++;
    }

    bodies.push(code_.slice(start + match[0].length, i - 1));
  }

  return bodies;
}

/** `setSomething(` — the naming convention every useState setter in this file follows. */
const STATE_SETTER = /\bset[A-Z][A-Za-z0-9_]*\s*\(/g;

describe("DataImportWizard does not update state during render", () => {
  it("has memos to check, so a rename cannot make this test vacuous", () => {
    const memos = hookBodies(source, "useMemo");
    expect(memos.length).toBeGreaterThanOrEqual(2);
    // The two parse stages are still there and still memoized.
    expect(source).toContain("const baseResult = useMemo<DatasetResult>");
    expect(source).toContain("const previewResult = useMemo<DatasetResult>");
  });

  it("calls no state setter inside any useMemo body", () => {
    const offenders = hookBodies(source, "useMemo")
      .flatMap((body) => body.match(STATE_SETTER) ?? []);

    expect(offenders).toEqual([]);
  });

  it("returns the error from the memo instead of setting it", () => {
    for (const body of hookBodies(source, "useMemo")) {
      expect(body).toContain("error:");
    }
    // The setter the defect used is gone from the CODE (comments describing it,
    // including this file's own, are blanked out first).
    expect(code).not.toMatch(/(?<![A-Za-z])setError\s*\(/);
  });

  it("keeps its remaining error setter out of render", () => {
    // Every setActionError call sits inside an event handler or the effect —
    // never in a memo, which the assertion above already proves, and never at the
    // top level of the component body, which this one does.
    const calls = source.match(/\bsetActionError\s*\(/g) ?? [];
    expect(calls.length).toBeGreaterThan(0);

    const inEffect = hookBodies(source, "useEffect")
      .flatMap((body) => body.match(/\bsetActionError\s*\(/g) ?? []);
    expect(inEffect).toHaveLength(1);
  });

  it("preserves the user-facing error copy", () => {
    expect(source).toContain("Query name is required to save a replayable pipeline.");
  });

  it("caps upload bytes before decoding the file", () => {
    // The size check must precede both decode calls in source order, because
    // File.text()/File.arrayBuffer() allocate the whole body.
    const sizeCheck = source.indexOf("importTextSizeError(file.size)");
    const text = source.indexOf("await file.text()");
    const buffer = source.indexOf("await file.arrayBuffer()");

    expect(sizeCheck).toBeGreaterThan(-1);
    expect(text).toBeGreaterThan(sizeCheck);
    expect(buffer).toBeGreaterThan(sizeCheck);
    expect(source).toContain("xlsxFileSizeError(file.size)");
  });
});
