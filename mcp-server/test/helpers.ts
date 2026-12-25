/**
 * Test helper: a programmable mock `fetch` that records calls and returns real
 * `Response` objects. No network is ever touched.
 */

export interface RecordedCall {
  method: string;
  url: string;
  pathname: string;
  query: Record<string, string>;
  headers: Record<string, string>;
  body: unknown;
}

export type RouteResult =
  | { status?: number; json?: unknown; text?: string }
  | { connRefused: true };

export type RouteHandler = RouteResult | ((call: RecordedCall) => RouteResult);

export interface MockFetch {
  fetchImpl: typeof fetch;
  calls: RecordedCall[];
}

/** Build a mock fetch from a `"METHOD /path"` -> handler routing table. */
export function makeFetch(routes: Record<string, RouteHandler>): MockFetch {
  const calls: RecordedCall[] = [];
  const fetchImpl = (async (input: string | URL, init?: RequestInit): Promise<Response> => {
    const urlStr = typeof input === "string" ? input : input.toString();
    const u = new URL(urlStr);
    const method = (init?.method ?? "GET").toUpperCase();
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries((init?.headers ?? {}) as Record<string, string>)) {
      headers[k.toLowerCase()] = v;
    }
    const query: Record<string, string> = {};
    u.searchParams.forEach((v, k) => (query[k] = v));
    let body: unknown = undefined;
    if (typeof init?.body === "string") {
      try {
        body = JSON.parse(init.body);
      } catch {
        body = init.body;
      }
    }
    const call: RecordedCall = { method, url: urlStr, pathname: u.pathname, query, headers, body };
    calls.push(call);

    const key = `${method} ${u.pathname}`;
    const handler = routes[key];
    if (!handler) throw new Error(`mock fetch: no route for "${key}"`);
    const result = typeof handler === "function" ? handler(call) : handler;

    if ("connRefused" in result && result.connRefused) {
      const err = new TypeError("fetch failed");
      (err as { cause?: unknown }).cause = Object.assign(new Error("connect ECONNREFUSED"), {
        code: "ECONNREFUSED",
      });
      throw err;
    }

    const status = result.status ?? 200;
    const text = result.text ?? (result.json !== undefined ? JSON.stringify(result.json) : "");
    return new Response(text, { status, statusText: status === 401 ? "Unauthorized" : "OK" });
  }) as typeof fetch;

  return { fetchImpl, calls };
}
