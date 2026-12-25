import { describe, expect, it } from "vitest";
import { AuthError, ConnectionError, FluxClient, RestError } from "../src/client.js";
import { makeFetch } from "./helpers.js";

const BASE = "http://127.0.0.1:18428";
const TOKEN = "deadbeef".repeat(8);

function client(routes: Parameters<typeof makeFetch>[0]) {
  const mock = makeFetch(routes);
  return { c: new FluxClient({ baseUrl: BASE, token: TOKEN, fetchImpl: mock.fetchImpl }), mock };
}

describe("FluxClient", () => {
  it("listSheets hits GET /api/sheets and sends the token header", async () => {
    const { c, mock } = client({
      "GET /api/sheets": { json: { result: [{ id: "s1", name: "Sheet1" }] } },
    });
    const sheets = await c.listSheets();
    expect(sheets).toEqual([{ id: "s1", name: "Sheet1" }]);
    expect(mock.calls).toHaveLength(1);
    expect(mock.calls[0]!.method).toBe("GET");
    expect(mock.calls[0]!.pathname).toBe("/api/sheets");
    expect(mock.calls[0]!.headers["x-api-token"]).toBe(TOKEN);
  });

  it("getCells forwards the range as a query param", async () => {
    const { c, mock } = client({
      "GET /api/cells": { json: { result: [{ ref: "A1", value: "x", formula: null, computedValue: "x" }] } },
    });
    await c.getCells("A1:C5");
    expect(mock.calls[0]!.query.range).toBe("A1:C5");
    expect(mock.calls[0]!.headers["x-api-token"]).toBe(TOKEN);
  });

  it("setCells posts a JSON body with the cells array + token header", async () => {
    const { c, mock } = client({ "POST /api/cells": { json: { result: { ok: true } } } });
    await c.setCells([{ row: 2, col: 1, value: "hi" }]);
    const call = mock.calls[0]!;
    expect(call.method).toBe("POST");
    expect(call.pathname).toBe("/api/cells");
    expect(call.headers["content-type"]).toBe("application/json");
    expect(call.headers["x-api-token"]).toBe(TOKEN);
    expect(call.body).toEqual({ cells: [{ row: 2, col: 1, value: "hi" }] });
  });

  it("setActiveSheet dispatches through the generic /api round-trip", async () => {
    const { c, mock } = client({
      "POST /api": { json: { id: 1, result: { ok: true }, error: null } },
    });
    await c.setActiveSheet("s2");
    const call = mock.calls[0]!;
    expect(call.pathname).toBe("/api");
    expect(call.body).toMatchObject({ method: "set_active_sheet", params: { id: "s2" } });
  });

  it("setActiveSheet throws when the frontend replies with an error", async () => {
    const { c } = client({
      "POST /api": { json: { id: 1, result: null, error: "frontend did not respond within 10s" } },
    });
    const promise = c.setActiveSheet("s2");
    await expect(promise).rejects.toBeInstanceOf(RestError);
    await expect(promise).rejects.toThrow(/did not respond/);
  });

  it("setActiveSheet throws when the reply id does not match the request id", async () => {
    const { c } = client({
      "POST /api": { json: { id: 999, result: { ok: true }, error: null } },
    });
    const promise = c.setActiveSheet("s2");
    await expect(promise).rejects.toBeInstanceOf(RestError);
    await expect(promise).rejects.toThrow(/did not match/);
  });

  it("setActiveSheet throws on a malformed envelope (not a JSON object)", async () => {
    const { c } = client({ "POST /api": { json: "nope" } });
    const promise = c.setActiveSheet("s2");
    await expect(promise).rejects.toBeInstanceOf(RestError);
    await expect(promise).rejects.toThrow(/not a JSON object/);
  });

  it("setActiveSheet throws when the envelope has neither result nor error", async () => {
    const { c } = client({ "POST /api": { json: { id: 1 } } });
    const promise = c.setActiveSheet("s2");
    await expect(promise).rejects.toBeInstanceOf(RestError);
    await expect(promise).rejects.toThrow(/neither a result nor an error/);
  });

  it("setActiveSheet throws when the frontend result is not the {ok:true} success shape", async () => {
    const { c } = client({
      "POST /api": { json: { id: 1, result: { status: "dispatched" }, error: null } },
    });
    const promise = c.setActiveSheet("s2");
    await expect(promise).rejects.toBeInstanceOf(RestError);
    await expect(promise).rejects.toThrow(/did not report success/);
  });

  it("maps HTTP 401 to AuthError naming FLUXSHEETS_API_TOKEN", async () => {
    const { c } = client({
      "GET /api/sheets": { status: 401, text: "Missing or invalid X-Api-Token header" },
    });
    await expect(c.listSheets()).rejects.toBeInstanceOf(AuthError);
    await expect(c.listSheets()).rejects.toThrow(/FLUXSHEETS_API_TOKEN/);
  });

  it("maps a refused connection to ConnectionError naming FLUXSHEETS_API=1", async () => {
    const { c } = client({ "GET /api/sheets": { connRefused: true } });
    await expect(c.listSheets()).rejects.toBeInstanceOf(ConnectionError);
    await expect(c.listSheets()).rejects.toThrow(/FLUXSHEETS_API=1/);
  });

  it("maps a named-route 500 error envelope to RestError with the server message", async () => {
    const { c } = client({
      "GET /api/stats": { status: 500, json: { error: "frontend did not respond within 10s" } },
    });
    await expect(c.getStats()).rejects.toBeInstanceOf(RestError);
    await expect(c.getStats()).rejects.toThrow(/did not respond/);
  });
});
