// publicFetch.ts — the ONLY transport for URLs that a workbook or the
// Import-from-URL dialog supplies.
//
// Why this is not netFetch: netFetch routes through `tauri-plugin-http`, which
// issues whatever request it is handed from the Rust process, with no address
// policy. A URL that arrives from a spreadsheet cell (IMPORTDATA/IMPORTHTML/
// IMPORTFEED/IMPORTCSV/IMPORTTEXT/WEBSERVICE) or from a pasted link is
// ATTACKER-INFLUENCED input, so that transport is a straight SSRF primitive
// against loopback services, RFC1918 hosts and 169.254.169.254. The WebView CSP
// is no defence at all here — the request never goes through the WebView.
//
// In the Tauri app this delegates to the `fetch_public_text` Rust command
// (src-tauri/src/webfetch.rs), which enforces the real policy: http(s) only, no
// embedded credentials, every RESOLVED address must be globally routable,
// approved addresses pinned against DNS rebinding, proxies disabled, automatic
// redirects disabled with every hop re-validated and re-pinned, bounded
// redirects and timeout, and an 8 MiB cap on both the advertised
// Content-Length and the streamed body.
//
// Outside Tauri (browser/dev/tests) there is no way to see resolved addresses,
// so the fallback enforces everything that IS decidable in the WebView — the
// same http(s)/credential/public-host SYNTAX policy — streams the body with the
// same cap, and REFUSES redirects outright (`redirect: "manual"`), because a
// followed redirect is a request to a target the syntax policy never saw. That
// gap is why production must go through the Rust command; the fallback exists
// so dev and unit tests behave the same for every case the syntax layer can
// decide.

import { isTauri, invoke } from "./safeTauri";

/** Same cap as MAX_RESPONSE_BYTES in src-tauri/src/webfetch.rs. */
export const MAX_PUBLIC_FETCH_BYTES = 8 * 1024 * 1024;

/** Literal IPv4 in dotted-quad form. */
function parseIpv4(host: string): number[] | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return null;
  const octets = m.slice(1).map(Number);
  return octets.every(o => o >= 0 && o <= 255) ? octets : null;
}

/**
 * Mirrors `is_public_ipv4` in webfetch.rs. Kept as a parallel implementation on
 * purpose: the fallback must refuse the same literals the Rust guard refuses,
 * and there is no way to share the code across the language boundary.
 */
function isPublicIpv4(o: number[]): boolean {
  if (o[0] === 0) return false;                                  // 0/8
  if (o[0] === 10) return false;                                 // 10/8
  if (o[0] === 127) return false;                                // loopback
  if (o[0] === 100 && (o[1] & 0xc0) === 64) return false;        // 100.64/10 CGNAT
  if (o[0] === 169 && o[1] === 254) return false;                // link-local incl. metadata
  if (o[0] === 172 && o[1] >= 16 && o[1] <= 31) return false;    // 172.16/12
  if (o[0] === 192 && o[1] === 0 && o[2] === 0) return false;    // 192.0.0/24
  if (o[0] === 192 && o[1] === 0 && o[2] === 2) return false;    // 192.0.2/24 doc
  if (o[0] === 192 && o[1] === 88 && o[2] === 99) return false;  // 6to4 relay
  if (o[0] === 192 && o[1] === 168) return false;                // 192.168/16
  if (o[0] === 198 && (o[1] & 0xfe) === 18) return false;        // 198.18/15 benchmarking
  if (o[0] === 198 && o[1] === 51 && o[2] === 100) return false; // 198.51.100/24 doc
  if (o[0] === 203 && o[1] === 0 && o[2] === 113) return false;  // 203.0.113/24 doc
  if (o[0] >= 224) return false;                                 // multicast + 240/4 reserved
  return true;
}

/**
 * Hostname policy the WebView fallback CAN decide without a resolver.
 * IPv6 literals are refused wholesale: `[::ffff:127.0.0.1]`, `[2002:7f00:1::]`
 * and friends all embed private v4 space, and reimplementing the full IANA
 * special-purpose table here would be a second place to get it wrong. The Rust
 * command handles public IPv6 correctly; the fallback is dev/test only.
 */
export function assertPublicUrlSyntax(rawUrl: string): URL {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid URL: ${rawUrl}`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`Unsupported URL scheme "${url.protocol}" — only http(s) URLs can be imported`);
  }
  if (url.username || url.password) {
    throw new Error("URLs with embedded credentials are not allowed");
  }
  const host = url.hostname;
  if (!host) throw new Error("URL must include a host");
  if (host.startsWith("[")) {
    throw new Error(`Refusing IPv6 literal host "${host}" — import URLs must name a public host`);
  }
  const v4 = parseIpv4(host);
  if (v4) {
    if (!isPublicIpv4(v4)) {
      throw new Error(`Refusing "${host}" — import URLs may not target private or otherwise non-public addresses`);
    }
    return url;
  }
  // Names that resolve to loopback on essentially every machine. The Rust guard
  // screens the actual DNS answer; this catches the obvious cases in the WebView.
  const lower = host.toLowerCase();
  if (lower === "localhost" || lower.endsWith(".localhost") || lower.endsWith(".local")) {
    throw new Error(`Refusing "${host}" — import URLs may not target local addresses`);
  }
  return url;
}

/** Read a Response body with the cap enforced as it streams. */
async function readCappedText(res: Response, limit: number): Promise<string> {
  const advertised = Number(res.headers.get("content-length") ?? NaN);
  if (Number.isFinite(advertised) && advertised > limit) {
    throw new Error(`Response too large (${advertised} bytes; limit is ${limit / (1024 * 1024)} MiB)`);
  }
  const body = res.body;
  // No streaming body (older runtimes, mocked Responses in tests): fall back to
  // text() and cap after the fact — still bounded, just less eagerly.
  if (!body?.getReader) {
    const text = await res.text();
    if (text.length > limit) throw new Error(`Response exceeds the ${limit / (1024 * 1024)} MiB limit`);
    return text;
  }
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      throw new Error(`Response exceeds the ${limit / (1024 * 1024)} MiB limit`);
    }
    chunks.push(value);
  }
  const joined = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) { joined.set(c, offset); offset += c.byteLength; }
  return new TextDecoder().decode(joined);
}

/**
 * Did the fallback transport get handed a redirect rather than a real response?
 *
 * Under `redirect: "manual"` a WebView answers a cross-origin redirect with an
 * OPAQUE response — status 0, `type: "opaqueredirect"`, no readable Location —
 * while a same-origin redirect (and Node's undici, which the tests run on)
 * surfaces the raw 3xx. Both shapes count.
 */
function isRedirectResponse(res: Response): boolean {
  return res.type === "opaqueredirect" || res.redirected || (res.status >= 300 && res.status <= 399);
}

/**
 * GET a public URL and return its body as text. Rejects (never returns a
 * partial body) on any policy violation, redirect, non-2xx status, or oversized
 * body.
 */
export async function fetchPublicText(url: string): Promise<string> {
  // Syntax policy runs in BOTH runtimes: it fails fast with a message the user
  // can act on, before an IPC round trip.
  assertPublicUrlSyntax(url);
  if (isTauri()) {
    // The Rust command returns Err(String) for every failure, which `invoke`
    // surfaces as a rejection — so there is no success path that skips the guard.
    return await invoke<string>("fetch_public_text", { url });
  }
  // `manual`, never `follow`. assertPublicUrlSyntax() above only ever sees the
  // URL the CALLER supplied; with `follow` the WebView chases the chain itself,
  // so a public host answering 302 → http://127.0.0.1:8080/... gets the GET
  // delivered to loopback (or RFC1918, or 169.254.169.254) before anything can
  // inspect the new target. The Rust command re-validates and re-pins every hop
  // and remains the production path; the fallback cannot see resolved addresses
  // at all, so its only safe answer to a redirect is to refuse it.
  const res = await globalThis.fetch(url, { redirect: "manual" });
  if (isRedirectResponse(res)) {
    throw new Error(
      `Refusing to follow a redirect from ${url} — redirected imports are only supported in the desktop app, where every hop is re-validated`,
    );
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
  return await readCappedText(res, MAX_PUBLIC_FETCH_BYTES);
}
