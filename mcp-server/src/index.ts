#!/usr/bin/env node
/**
 * fluxsheets-mcp — a stdio Model Context Protocol server that wraps FluxSheets'
 * opt-in local REST bridge (default 127.0.0.1:18428) so AI tools (Claude Desktop,
 * Cursor, Windsurf) can read and modify the currently open workbook.
 *
 * It is a PROXY, not a data layer: every capability is a loopback HTTP call to the
 * existing bridge, authenticated with the per-session `X-Api-Token`. No secrets beyond
 * that token, no external hosting, no shell/eval/filesystem access.
 *
 * Config (environment):
 *   FLUXSHEETS_API_URL   base URL of the REST bridge   (default http://127.0.0.1:18428)
 *   FLUXSHEETS_API_TOKEN per-session token from the app (Settings -> API Access)
 */

import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

import { FluxClient } from "./client.js";
import {
  appendRow,
  createChart,
  getCellRange,
  getSheetSchema,
  listSheets,
  runFormula,
  setCellValue,
} from "./tools.js";

const BASE_URL = (process.env.FLUXSHEETS_API_URL ?? "http://127.0.0.1:18428").trim();
const TOKEN = (process.env.FLUXSHEETS_API_TOKEN ?? "").trim();

const client = new FluxClient({ baseUrl: BASE_URL, token: TOKEN });

const server = new McpServer({ name: "fluxsheets-mcp", version: "0.1.0" });

/** Render a successful result as MCP text content (pretty JSON). */
function ok(data: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
}

/** Render an error as an MCP tool error with a clear, actionable message. */
function fail(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  return { content: [{ type: "text" as const, text: `Error: ${message}` }], isError: true };
}

// Light, defensive validators for free-form string args.
const sheetArg = z
  .string()
  .max(200)
  .optional()
  .describe("Sheet name or id. Omit to use the currently active sheet.");
const rangeArg = z
  .string()
  .regex(/^[A-Za-z]+\d+(:[A-Za-z]+\d+)?$/, 'range must be A1-style, e.g. "A1:C10" or "B2"')
  .describe('A1-style range, e.g. "A1:C10" or a single cell "B2".');
const cellArg = z
  .string()
  .regex(/^[A-Za-z]+\d+$/, 'cell must be A1-style, e.g. "B7"')
  .describe('A1-style single cell reference, e.g. "B7".');

// ── Tools ────────────────────────────────
server.registerTool(
  "list_sheets",
  {
    title: "List sheets",
    description: "List all sheets in the open FluxSheets workbook (id + name).",
    inputSchema: {},
  },
  async () => {
    try {
      return ok(await listSheets(client));
    } catch (err) {
      return fail(err);
    }
  },
);

server.registerTool(
  "get_cell_range",
  {
    title: "Get cell range",
    description:
      "Read a rectangular range as a dense 2D grid (row-major). Formula cells report " +
      "their computed value. Targets the given sheet (or the active sheet if omitted).",
    inputSchema: { sheet: sheetArg, range: rangeArg },
  },
  async ({ sheet, range }) => {
    try {
      return ok(await getCellRange(client, { sheet, range }));
    } catch (err) {
      return fail(err);
    }
  },
);

server.registerTool(
  "get_sheet_schema",
  {
    title: "Get sheet schema",
    description:
      "Infer a column schema from row 1 (headers) across the used-range width. Returns " +
      "each column's index, letter, and header text.",
    inputSchema: { sheet: sheetArg },
  },
  async ({ sheet }) => {
    try {
      return ok(await getSheetSchema(client, { sheet }));
    } catch (err) {
      return fail(err);
    }
  },
);

server.registerTool(
  "set_cell_value",
  {
    title: "Set cell value",
    description:
      "Set a single cell's value (or formula — prefix with '='). Targets the given sheet " +
      "(or the active sheet if omitted).",
    inputSchema: {
      sheet: sheetArg,
      cell: cellArg,
      value: z
        .union([z.string(), z.number(), z.boolean(), z.null()])
        .describe("Cell value. Strings starting with '=' are treated as formulas."),
    },
  },
  async ({ sheet, cell, value }) => {
    try {
      return ok(await setCellValue(client, { sheet, cell, value }));
    } catch (err) {
      return fail(err);
    }
  },
);

server.registerTool(
  "append_row",
  {
    title: "Append row",
    description:
      "Append a new row below the used range. `values` keys may be column letters " +
      '("A","B") or header names from row 1 (case-insensitive).',
    inputSchema: {
      sheet: sheetArg,
      values: z
        .record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()]))
        .describe('Map of column-letter-or-header -> value, e.g. {"A":"Acme","Amount":42}.'),
    },
  },
  async ({ sheet, values }) => {
    try {
      return ok(await appendRow(client, { sheet, values }));
    } catch (err) {
      return fail(err);
    }
  },
);

server.registerTool(
  "create_chart",
  {
    title: "Create chart",
    description:
      "Create a chart on a sheet from a chart-definition object. Confirms the app applied " +
      "it, but the REST bridge does not return a chart id.",
    inputSchema: {
      sheet: sheetArg,
      config: z
        .record(z.string(), z.unknown())
        .describe("A FluxSheets ChartDefinition object (type, range, title, etc.)."),
    },
  },
  async ({ sheet, config }) => {
    try {
      return ok(await createChart(client, { sheet, config }));
    } catch (err) {
      return fail(err);
    }
  },
);

server.registerTool(
  "run_formula",
  {
    title: "Run formula",
    description:
      "Evaluate a formula and return its value. Evaluated via a scratch cell on the active " +
      "sheet (written then cleared); this marks the workbook dirty.",
    inputSchema: {
      formula: z
        .string()
        .min(1)
        .max(8192)
        .describe('A formula, with or without the leading "=", e.g. "SUM(A1:A10)".'),
    },
  },
  async ({ formula }) => {
    try {
      return ok(await runFormula(client, { formula }));
    } catch (err) {
      return fail(err);
    }
  },
);

// ── Resources (read) ─────────────────────────────────────────────────────────
server.registerResource(
  "sheets",
  "fluxsheets://sheets",
  {
    title: "Workbook sheets",
    description: "The list of sheets in the open workbook.",
    mimeType: "application/json",
  },
  async (uri) => {
    const sheets = await listSheets(client);
    return {
      contents: [
        { uri: uri.href, mimeType: "application/json", text: JSON.stringify(sheets, null, 2) },
      ],
    };
  },
);

server.registerResource(
  "active-range",
  new ResourceTemplate("fluxsheets://active/{range}", { list: undefined }),
  {
    title: "Active-sheet range",
    description:
      'A cell range on the active sheet, e.g. fluxsheets://active/A1:C10. Returns a dense 2D grid.',
    mimeType: "application/json",
  },
  async (uri, variables) => {
    const range = Array.isArray(variables.range) ? variables.range[0]! : (variables.range as string);
    const data = await getCellRange(client, { range });
    return {
      contents: [
        { uri: uri.href, mimeType: "application/json", text: JSON.stringify(data, null, 2) },
      ],
    };
  },
);

async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // Never write to stdout — that channel is the MCP protocol stream. Diagnostics go to stderr.
  process.stderr.write(`fluxsheets-mcp ready (base=${BASE_URL}, token=${TOKEN ? "set" : "MISSING"})\n`);
}

main().catch((err) => {
  process.stderr.write(`fluxsheets-mcp fatal: ${err instanceof Error ? err.stack : String(err)}\n`);
  process.exit(1);
});
