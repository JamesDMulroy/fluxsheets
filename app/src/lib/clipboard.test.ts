import { describe, it, expect, vi, beforeEach } from "vitest";
import { copyToClipboard } from "./clipboard";
import { cellKey } from "./cellUtils";
import type { Cell, CellStyle, Selection, Sheet } from "../types";

// Regression for FluxSheets↔FluxSlate interop: copying a range must place BOTH a real
// HTML <table> (so a rich editor / Word / FluxSlate document pastes a formatted table)
// AND a TSV text/plain fallback on the system clipboard. Before this, copy wrote TSV only,
// so pasting into a document produced tab-separated plain text, not a table.

let written: Record<string, string>;

beforeEach(() => {
  written = {};
  // Minimal ClipboardItem stub that records the blobs it's given.
  (globalThis as unknown as { ClipboardItem: unknown }).ClipboardItem = class {
    items: Record<string, Blob>;
    constructor(items: Record<string, Blob>) { this.items = items; }
  };
  Object.defineProperty(globalThis, "navigator", {
    value: {
      clipboard: {
        write: vi.fn(async (items: Array<{ items: Record<string, Blob> }>) => {
          const map = items[0].items;
          for (const k of Object.keys(map)) written[k] = await map[k].text();
        }),
        writeText: vi.fn(async () => {}),
      },
    },
    configurable: true,
  });
});

function makeSheet(cells: Map<string, Cell>): Sheet {
  return { id: "s1", cells } as unknown as Sheet;
}

describe("copyToClipboard — interop (HTML table + TSV)", () => {
  it("writes a real HTML <table> with cell text AND a TSV fallback", async () => {
    const cells = new Map<string, Cell>();
    cells.set(cellKey(0, 0), { value: "Item", styleIndex: 0 } as Cell);
    cells.set(cellKey(0, 1), { value: "Qty", styleIndex: 0 } as Cell);
    cells.set(cellKey(1, 0), { value: "Apples" } as Cell);
    cells.set(cellKey(1, 1), { value: "12" } as Cell);
    const styles: CellStyle[] = [{ bold: true, align: "center" }];
    const range: Selection = { start: { row: 0, col: 0 }, end: { row: 1, col: 1 } };

    copyToClipboard(makeSheet(cells), range, styles, false);
    await vi.waitFor(() => expect(Object.keys(written)).toContain("text/html"));

    const html = written["text/html"];
    expect(html).toContain("<table>");
    expect(html).toContain("<tr>");
    expect(html).toContain("Apples");
    expect(html).toContain("12");
    // header cells carry the bold/center style so formatting survives the paste
    expect(html).toContain("font-weight:700");
    expect(html).toContain("text-align:center");
    // numeric cells (12) right-align (spreadsheet-aware); text cells (Apples) do not
    expect(html).toMatch(/<td style="text-align:right">12<\/td>/);
    expect(html).toContain("<td>Apples</td>");

    // TSV fallback for plain-text targets
    expect(written["text/plain"]).toBe("Item\tQty\nApples\t12");
  });

  it("escapes HTML-special characters in cell values", async () => {
    const cells = new Map<string, Cell>();
    cells.set(cellKey(0, 0), { value: "<b>&\"x" } as Cell);
    const range: Selection = { start: { row: 0, col: 0 }, end: { row: 0, col: 0 } };

    copyToClipboard(makeSheet(cells), range, [], false);
    await vi.waitFor(() => expect(Object.keys(written)).toContain("text/html"));

    const html = written["text/html"];
    expect(html).toContain("&lt;b&gt;&amp;&quot;x");
    expect(html).not.toContain("<b>&\"x");
  });

  it("sanitizes CSS style values so a crafted color can't break out of the attribute", async () => {
    const cells = new Map<string, Cell>();
    cells.set(cellKey(0, 0), { value: "x", styleIndex: 0 } as Cell);
    // a malicious color trying to inject an event handler / extra attribute
    const styles: CellStyle[] = [{ textColor: 'red" onmouseover="alert(1)' }];
    const range: Selection = { start: { row: 0, col: 0 }, end: { row: 0, col: 0 } };

    copyToClipboard(makeSheet(cells), range, styles, false);
    await vi.waitFor(() => expect(Object.keys(written)).toContain("text/html"));

    const html = written["text/html"];
    // the quote that would close the style attribute is stripped, so it can't break out
    expect(html).not.toContain('red"');
    expect(html).not.toContain("alert(1)"); // parens stripped
    expect(html).toContain("color:red");
    // style attribute is well-formed: no inner quote (each style="" has exactly 2 quotes)
    const quotes = (html.match(/"/g) ?? []).length;
    const styleAttrs = (html.match(/ style="/g) ?? []).length;
    expect(quotes).toBe(styleAttrs * 2);
  });
});
