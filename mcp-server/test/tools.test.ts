import { describe, expect, it } from "vitest";
import { FluxClient } from "../src/client.js";
import {
  appendRow,
  createChart,
  getCellRange,
  getSheetSchema,
  runFormula,
  setCellValue,
} from "../src/tools.js";
import { makeFetch, type RouteHandler } from "./helpers.js";

const BASE = "http://127.0.0.1:18428";
const TOKEN = "t".repeat(16);

function setup(routes: Record<string, RouteHandler>) {
  const mock = makeFetch(routes);
  const client = new FluxClient({ baseUrl: BASE, token: TOKEN, fetchImpl: mock.fetchImpl });
  return { client, mock };
}

const SHEETS = { json: { result: [{ id: "s1", name: "Sheet1" }, { id: "s2", name: "Sheet2" }] } };
const ACTIVE_S1 = { json: { result: { id: "s1", name: "Sheet1" } } };

describe("getCellRange", () => {
  it("densifies the sparse cell list into a 2D grid (formula -> computed value)", async () => {
    const { client, mock } = setup({
      "GET /api/sheets": SHEETS,
      "GET /api/sheets/active": ACTIVE_S1,
      "GET /api/cells": {
        json: {
          result: [
            { ref: "A1", value: "Name", formula: null, computedValue: "Name" },
            { ref: "B2", value: null, formula: "1+1", computedValue: 2 },
          ],
        },
      },
    });
    const out = await getCellRange(client, { range: "A1:B2" });
    expect(out.values).toEqual([
      ["Name", null],
      [null, 2],
    ]);
    // No sheet arg => no set_active_sheet dispatch.
    expect(mock.calls.some((c) => c.pathname === "/api")).toBe(false);
    expect(mock.calls.find((c) => c.pathname === "/api/cells")!.query.range).toBe("A1:B2");
  });

  it("switches the active sheet when a different sheet is requested", async () => {
    const { client, mock } = setup({
      "GET /api/sheets": SHEETS,
      "GET /api/sheets/active": ACTIVE_S1,
      "POST /api": { json: { id: 1, result: { ok: true }, error: null } },
      "GET /api/cells": { json: { result: [] } },
    });
    await getCellRange(client, { sheet: "Sheet2", range: "A1:A1" });
    const dispatch = mock.calls.find((c) => c.pathname === "/api");
    expect(dispatch).toBeDefined();
    expect(dispatch!.body).toMatchObject({ method: "set_active_sheet", params: { id: "s2" } });
  });

  it("errors clearly on an unknown sheet", async () => {
    const { client } = setup({ "GET /api/sheets": SHEETS, "GET /api/sheets/active": ACTIVE_S1 });
    await expect(getCellRange(client, { sheet: "Nope", range: "A1:A1" })).rejects.toThrow(
      /not found.*Sheet1, Sheet2/,
    );
  });
});

describe("setCellValue", () => {
  it("parses the A1 cell and posts a single-cell write", async () => {
    const { client, mock } = setup({
      "GET /api/sheets": SHEETS,
      "GET /api/sheets/active": ACTIVE_S1,
      "POST /api/cells": { json: { result: { ok: true } } },
    });
    await setCellValue(client, { cell: "C4", value: 42 });
    const write = mock.calls.find((c) => c.pathname === "/api/cells" && c.method === "POST");
    expect(write!.body).toEqual({ cells: [{ row: 3, col: 2, value: "42" }] });
    expect(write!.headers["x-api-token"]).toBe(TOKEN);
  });
});

describe("appendRow", () => {
  it("writes below the used range and resolves header + letter keys", async () => {
    const { client, mock } = setup({
      "GET /api/sheets": SHEETS,
      "GET /api/sheets/active": ACTIVE_S1,
      "GET /api/stats": { json: { result: { maxRow: 4, maxCol: 1, cellCount: 10, sheetCount: 2 } } },
      // Row 1 headers: A="Name", B="Amount"
      "GET /api/cells": {
        json: {
          result: [
            { ref: "A1", value: "Name", formula: null, computedValue: "Name" },
            { ref: "B1", value: "Amount", formula: null, computedValue: "Amount" },
          ],
        },
      },
      "POST /api/cells": { json: { result: { ok: true } } },
    });
    const out = await appendRow(client, { values: { Amount: 99, A: "Acme" } });
    // maxRow=4 (0-based) => new row index 5 (0-based) => row 6 (1-based).
    expect(out.row).toBe(6);
    const write = mock.calls.find((c) => c.pathname === "/api/cells" && c.method === "POST");
    const cells = (write!.body as { cells: { row: number; col: number; value: string }[] }).cells;
    // "Amount" header -> col 1; "A" letter -> col 0. Both on row index 5.
    expect(cells).toContainEqual({ row: 5, col: 1, value: "99" });
    expect(cells).toContainEqual({ row: 5, col: 0, value: "Acme" });
  });
});

describe("getSheetSchema", () => {
  it("derives column headers from row 1 across the used width", async () => {
    const { client } = setup({
      "GET /api/sheets": SHEETS,
      "GET /api/sheets/active": ACTIVE_S1,
      "GET /api/stats": { json: { result: { maxRow: 9, maxCol: 2, cellCount: 30, sheetCount: 2 } } },
      "GET /api/cells": {
        json: {
          result: [
            { ref: "A1", value: "Id", formula: null, computedValue: "Id" },
            { ref: "C1", value: "City", formula: null, computedValue: "City" },
          ],
        },
      },
    });
    const out = await getSheetSchema(client, {});
    expect(out.rowCount).toBe(10);
    expect(out.columns).toEqual([
      { index: 0, column: "A", header: "Id" },
      { index: 1, column: "B", header: null },
      { index: 2, column: "C", header: "City" },
    ]);
  });
});

describe("createChart", () => {
  it("dispatches add_chart through the generic endpoint and confirms success", async () => {
    const { client, mock } = setup({
      "GET /api/sheets": SHEETS,
      "GET /api/sheets/active": ACTIVE_S1,
      "POST /api": { json: { id: 1, result: { ok: true }, error: null } },
    });
    const cfg = { type: "bar", range: "A1:B5", title: "T" };
    const out = await createChart(client, { config: cfg });
    expect(out.ok).toBe(true);
    const dispatch = mock.calls.find((c) => c.pathname === "/api");
    expect(dispatch!.body).toMatchObject({ method: "add_chart", params: { chart: cfg } });
  });

  it("rejects a non-object config", async () => {
    const { client } = setup({ "GET /api/sheets": SHEETS, "GET /api/sheets/active": ACTIVE_S1 });
    // @ts-expect-error deliberately wrong type
    await expect(createChart(client, { config: "nope" })).rejects.toThrow(/must be a chart/);
  });

  it("throws when the frontend does not confirm the chart with {ok:true}", async () => {
    const { client } = setup({
      "GET /api/sheets": SHEETS,
      "GET /api/sheets/active": ACTIVE_S1,
      "POST /api": { json: { id: 1, result: { status: "dispatched" }, error: null } },
    });
    const cfg = { type: "bar", range: "A1:B5", title: "T" };
    await expect(createChart(client, { config: cfg })).rejects.toThrow(/did not report success/);
  });

  it("throws when the frontend rejects the add_chart action", async () => {
    const { client } = setup({
      "GET /api/sheets": SHEETS,
      "GET /api/sheets/active": ACTIVE_S1,
      "POST /api": { json: { id: 1, result: null, error: "frontend did not respond within 10s" } },
    });
    const cfg = { type: "bar", range: "A1:B5", title: "T" };
    await expect(createChart(client, { config: cfg })).rejects.toThrow(/did not respond/);
  });
});

describe("runFormula", () => {
  it("evaluates via a scratch cell beyond the used range, then clears it", async () => {
    let scratchRead: string | undefined;
    const { client, mock } = setup({
      "GET /api/stats": { json: { result: { maxRow: 5, maxCol: 3, cellCount: 20, sheetCount: 1 } } },
      "POST /api/cells": { json: { result: { ok: true } } },
      "GET /api/cells": (call) => {
        scratchRead = call.query.range;
        return { json: { result: [{ ref: call.query.range, value: null, formula: "SUM(A1:A3)", computedValue: 6 }] } };
      },
    });
    const out = await runFormula(client, { formula: "SUM(A1:A3)" });
    expect(out.value).toBe(6);
    expect(out.formula).toBe("=SUM(A1:A3)");
    // maxRow=5 => scratchRow index 7 => A8.
    expect(scratchRead).toBe("A8");

    const posts = mock.calls.filter((c) => c.pathname === "/api/cells" && c.method === "POST");
    expect(posts).toHaveLength(2);
    // First write is the formula, second clears the scratch cell.
    expect((posts[0]!.body as { cells: { value: string }[] }).cells[0]!.value).toBe("=SUM(A1:A3)");
    expect((posts[1]!.body as { cells: { value: string }[] }).cells[0]!.value).toBe("");
  });

  it("clears the scratch cell even when the read fails", async () => {
    const { client, mock } = setup({
      "GET /api/stats": { json: { result: { maxRow: 0, maxCol: 0, cellCount: 0, sheetCount: 1 } } },
      "POST /api/cells": { json: { result: { ok: true } } },
      "GET /api/cells": { status: 500, json: { error: "boom" } },
    });
    await expect(runFormula(client, { formula: "1+1" })).rejects.toThrow(/boom/);
    const posts = mock.calls.filter((c) => c.pathname === "/api/cells" && c.method === "POST");
    // write + clear, despite the read throwing.
    expect(posts).toHaveLength(2);
    expect((posts[1]!.body as { cells: { value: string }[] }).cells[0]!.value).toBe("");
  });
});

describe("auth propagation through a tool", () => {
  it("surfaces the token hint when the server returns 401", async () => {
    const { client } = setup({
      "GET /api/sheets": { status: 401, text: "Missing or invalid X-Api-Token header" },
    });
    await expect(getSheetSchema(client, {})).rejects.toThrow(/FLUXSHEETS_API_TOKEN/);
  });
});
