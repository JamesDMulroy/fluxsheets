import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// SSRF-TRANSPORT REGRESSION.
//
// Both public-import paths (in-cell IMPORT*/WEBSERVICE and the Import-from-URL
// dialog) used netFetch → tauri-plugin-http, which performs whatever request it
// is handed from the Rust process with no address policy. A URL sourced from a
// spreadsheet cell was therefore a full SSRF primitive against loopback
// services, RFC1918 hosts and 169.254.169.254 — and the WebView CSP, which only
// governs WebView fetch, could not see the request, let alone block it.
//
// Production must route through the `fetch_public_text` Rust command
// (src-tauri/src/webfetch.rs), which screens RESOLVED addresses, pins them
// against DNS rebinding, disables proxies, re-validates every redirect hop and
// caps the body. These tests cover what the frontend is responsible for: the
// transport choice, and the syntax/body policy the WebView fallback can enforce.

const invokeMock = vi.fn();
let tauri = false;
vi.mock("./safeTauri", () => ({
  isTauri: () => tauri,
  invoke: (...args: unknown[]) => invokeMock(...args),
}));

import { assertPublicUrlSyntax, fetchPublicText, MAX_PUBLIC_FETCH_BYTES } from "./publicFetch";

const realFetch = globalThis.fetch;

beforeEach(() => {
  invokeMock.mockReset();
  tauri = false;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("public-import URL policy (syntax layer, enforced in both runtimes)", () => {
  it("rejects every private, loopback, link-local and special-use IPv4 literal", () => {
    const hostile = [
      "http://127.0.0.1/",
      "http://127.1.2.3:8080/admin",
      "http://10.0.0.5/",
      "http://172.16.0.1/",
      "http://172.31.255.254/",
      "http://192.168.1.1/",
      "http://169.254.169.254/latest/meta-data", // cloud metadata
      "http://0.0.0.0/",
      "http://255.255.255.255/",
      "http://224.0.0.1/",
      "http://100.64.0.1/", // CGNAT
      "http://192.0.0.8/",
      "http://192.0.2.1/",
      "http://192.88.99.1/",
      "http://198.18.0.1/",
      "http://198.51.100.1/",
      "http://203.0.113.1/",
      "http://240.0.0.1/",
    ];
    for (const url of hostile) {
      expect(() => assertPublicUrlSyntax(url), url).toThrow(/non-public|private/i);
    }
  });

  it("rejects IPv6 literals outright (they can embed private v4 space)", () => {
    for (const url of ["http://[::1]/", "http://[::ffff:127.0.0.1]/", "http://[2002:7f00:1::]/", "https://[2606:4700:4700::1111]/"]) {
      expect(() => assertPublicUrlSyntax(url), url).toThrow(/IPv6 literal/);
    }
  });

  it("rejects hostnames that resolve to the local machine", () => {
    for (const url of ["http://localhost:11434/v1", "http://app.localhost/", "http://printer.local/"]) {
      expect(() => assertPublicUrlSyntax(url), url).toThrow(/local addresses/);
    }
  });

  it("rejects non-http(s) schemes, missing hosts and embedded credentials", () => {
    expect(() => assertPublicUrlSyntax("file:///C:/Windows/win.ini")).toThrow(/only http\(s\)/);
    expect(() => assertPublicUrlSyntax("gopher://example.com/")).toThrow(/only http\(s\)/);
    expect(() => assertPublicUrlSyntax("not a url")).toThrow(/Invalid URL/);
    expect(() => assertPublicUrlSyntax("http://user:pass@example.com/")).toThrow(/credentials/);
    expect(() => assertPublicUrlSyntax("http://user@example.com/")).toThrow(/credentials/);
  });

  it("accepts ordinary public hosts and public IPv4 literals", () => {
    expect(assertPublicUrlSyntax("https://example.com/data.csv").hostname).toBe("example.com");
    expect(assertPublicUrlSyntax("http://93.184.216.34/page").hostname).toBe("93.184.216.34");
    expect(assertPublicUrlSyntax("https://8.8.8.8/x").hostname).toBe("8.8.8.8");
  });
});

describe("transport selection", () => {
  it("uses the SSRF-hardened Rust command inside Tauri, never plugin-http", async () => {
    tauri = true;
    invokeMock.mockResolvedValue("a,b\n1,2\n");

    await expect(fetchPublicText("https://example.com/data.csv")).resolves.toBe("a,b\n1,2\n");

    expect(invokeMock).toHaveBeenCalledTimes(1);
    expect(invokeMock).toHaveBeenCalledWith("fetch_public_text", { url: "https://example.com/data.csv" });
  });

  it("propagates the Rust guard's refusal instead of falling back to an unguarded fetch", async () => {
    tauri = true;
    invokeMock.mockRejectedValue("URL targets a private or otherwise non-public address");
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    await expect(fetchPublicText("https://rebind.example/")).rejects.toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("blocks a hostile URL before any IPC round trip", async () => {
    tauri = true;

    await expect(fetchPublicText("http://169.254.169.254/latest/meta-data")).rejects.toThrow(/non-public/);
    expect(invokeMock).not.toHaveBeenCalled();
  });

  it("uses globalThis.fetch outside Tauri and never invokes IPC", async () => {
    const fetchSpy = vi.fn().mockResolvedValue(new Response("x,y\n", { status: 200 }));
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    await expect(fetchPublicText("https://example.com/a.csv")).resolves.toBe("x,y\n");
    expect(invokeMock).not.toHaveBeenCalled();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  // REDIRECT REGRESSION (WebView fallback).
  //
  // The fallback used `redirect: "follow"`, which hands redirect-chasing to the
  // WebView. assertPublicUrlSyntax() only ever sees the URL the caller typed, so
  // a public host answering 302 → http://127.0.0.1:8080/... had its redirect
  // followed and the GET delivered to loopback BEFORE any policy could look at
  // the new target — the syntax guard was validating one URL while the runtime
  // fetched another. Fail closed instead: refuse redirects outright. Native
  // Tauri stays the production path (the Rust command re-validates and re-pins
  // every hop); the fallback simply has no safe way to inspect the chain.
  it("asks the browser NOT to follow redirects", async () => {
    const fetchSpy = vi.fn().mockResolvedValue(new Response("ok", { status: 200 }));
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    await fetchPublicText("https://example.com/a.csv");

    expect(fetchSpy).toHaveBeenCalledWith(
      "https://example.com/a.csv",
      expect.objectContaining({ redirect: "manual" }),
    );
  });

  it("refuses a hostile redirect to loopback instead of chasing it", async () => {
    const fetchSpy = vi.fn().mockResolvedValue(
      new Response(null, { status: 302, headers: { location: "http://127.0.0.1:8080/admin" } }),
    );
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    await expect(fetchPublicText("https://public.example/data.csv")).rejects.toThrow(/redirect/i);
    // One request only: nothing was sent to the redirect target.
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("refuses every 3xx, including ones whose target looks public", async () => {
    for (const status of [301, 302, 303, 307, 308]) {
      const fetchSpy = vi.fn().mockResolvedValue(
        new Response(null, { status, headers: { location: "https://elsewhere.example/x" } }),
      );
      globalThis.fetch = fetchSpy as unknown as typeof fetch;
      await expect(fetchPublicText("https://public.example/data.csv"), String(status)).rejects.toThrow(/redirect/i);
    }
  });

  it("refuses an opaque redirect, where the browser hides the target entirely", async () => {
    // What a real WebView returns for a cross-origin redirect under
    // `redirect: "manual"`: status 0, no headers, no readable Location.
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 0,
      statusText: "",
      type: "opaqueredirect",
      headers: new Headers(),
      body: null,
      text: async () => "",
    }) as unknown as typeof fetch;

    await expect(fetchPublicText("https://public.example/data.csv")).rejects.toThrow(/redirect/i);
  });

  it("reports a non-2xx status rather than returning the error body", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response("nope", { status: 404, statusText: "Not Found" }),
    ) as unknown as typeof fetch;

    await expect(fetchPublicText("https://example.com/missing.csv")).rejects.toThrow("HTTP 404: Not Found");
  });
});

describe("body cap (fallback transport)", () => {
  /** A streaming Response that emits `chunks` of `size` bytes each. */
  function streamingResponse(chunkSize: number, chunks: number, headers?: Record<string, string>): Response {
    let emitted = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (emitted >= chunks) { controller.close(); return; }
        emitted++;
        controller.enqueue(new Uint8Array(chunkSize));
      },
    });
    return new Response(body, { status: 200, headers });
  }

  it("matches the 8 MiB cap the Rust command enforces", () => {
    expect(MAX_PUBLIC_FETCH_BYTES).toBe(8 * 1024 * 1024);
  });

  it("rejects up front when the server advertises an oversized Content-Length", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response("small", { status: 200, headers: { "content-length": String(MAX_PUBLIC_FETCH_BYTES + 1) } }),
    ) as unknown as typeof fetch;

    await expect(fetchPublicText("https://example.com/big.csv")).rejects.toThrow(/too large/);
  });

  it("aborts a chunked response that has no Content-Length once it crosses the cap", async () => {
    const chunk = 1024 * 1024;
    globalThis.fetch = vi.fn().mockResolvedValue(
      streamingResponse(chunk, 16), // 16 MiB, streamed, no length header
    ) as unknown as typeof fetch;

    await expect(fetchPublicText("https://example.com/endless.csv")).rejects.toThrow(/exceeds the 8 MiB limit/);
  });

  it("accepts a body that stays under the cap", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      streamingResponse(1024, 4),
    ) as unknown as typeof fetch;

    await expect(fetchPublicText("https://example.com/ok.csv")).resolves.toHaveLength(4096);
  });
});
