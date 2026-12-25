// externalContentTrust.ts — the external-content gate for the CURRENT workbook.
//
// Threat model: a `.fxs`/XLSX file is untrusted input. Opening one must never
// perform a side effect on the author's behalf. FluxSheets ships in-cell
// functions that DO have side effects — IMPORTDATA/IMPORTHTML/
// IMPORTCSV/IMPORTTEXT/WEBSERVICE (network egress), IMPORTRANGE (reads a
// SIBLING workbook off the user's disk through an IPC command), =AI() (ships
// the prompt AND surrounding cell context to an LLM endpoint) and =JS()
// (executes attacker-authored code). A hostile workbook that merely sits in a
// cell is enough to fire all of them on load/recalc, so every one of them is
// BLOCKED until the user explicitly enables external content for THIS workbook.
//
// Properties this module guarantees:
//  • Fail closed. The initial state is untrusted; `loadSheets` defaults to the
//    external (untrusted) call path, so a caller that forgets to classify gets
//    the safe behavior.
//  • Ephemeral. Trust lives in module memory only. It is never written to
//    settings, the .fxs file, localStorage or anywhere else, and it is reset by
//    `markWorkbookUntrusted()` on EVERY external open/load. Closing and
//    reopening the same hostile file re-blocks it.
//  • Per workbook. Only the trusted-source call paths (new blank workbook, the
//    bundled =AI() demo, bundled templates) may call `markWorkbookTrusted()`.
//  • Observable. Blocked attempts are recorded so the UI can raise an honest
//    warning that names exactly what enabling would permit. There is no
//    `window.confirm` anywhere in this flow — the consent surface is an in-app
//    control the user can read, ignore, and dismiss.
//
// This module is a LEAF: it imports nothing, so the formula/async engines and
// the React layer can all depend on it without an import cycle. Cache clearing
// and recalculation on enable are the caller's job (see
// `sheetStore.enableExternalContent`), which keeps this file free of store and
// engine coupling.

/** The value an in-cell external function evaluates to while blocked. */
export const BLOCKED_SENTINEL = "#BLOCKED!";

/**
 * The capability classes a workbook can ask for. Kept as a closed union so the
 * warning copy and the blocked-attempt log cannot drift apart.
 */
export type ExternalCapability = "network" | "ai" | "workbook-read" | "code";

export interface ExternalContentTrustSnapshot {
  /** True only after an explicit user opt-in (or a trusted-source load). */
  readonly trusted: boolean;
  /** Capability classes this workbook actually tried to use while blocked. */
  readonly blocked: readonly ExternalCapability[];
  /**
   * Blocked attempts since the current workbook was loaded, SATURATING at
   * {@link MAX_TRACKED_BLOCKED_CALLS}. It is a diagnostic, not a total: past the
   * cap it stops rising (see `noteBlockedExternalCall`).
   */
  readonly blockedCount: number;
}

/**
 * Ceiling on the blocked-attempt counter.
 *
 * A blocked call is generated per gated formula per recalc, and a hostile
 * workbook can hold hundreds of thousands of them — every one of which used to
 * bump an unbounded counter, rebuild the snapshot and notify every subscriber,
 * i.e. re-render the banner, on a value the banner does not even display. The
 * counter saturates here and the notification is deduped to the only thing that
 * changes what is on screen: the set of capabilities.
 */
export const MAX_TRACKED_BLOCKED_CALLS = 1000;

/** Human-readable description of each capability, used verbatim by the banner. */
export const CAPABILITY_LABELS: Readonly<Record<ExternalCapability, string>> = {
  network: "make network requests to servers this file chooses (IMPORTDATA, IMPORTHTML, IMPORTCSV, IMPORTTEXT, WEBSERVICE)",
  ai: "send this workbook's prompts and surrounding cell context to your configured AI provider (=AI)",
  "workbook-read": "read data out of other workbook files next to this one on your disk (IMPORTRANGE)",
  code: "execute code contained in this file on your computer (=JS)",
};

let trusted = false;
let blocked: ExternalCapability[] = [];
let blockedCount = 0;

/**
 * Prefix identifying the token format. Bumping it invalidates every persisted
 * stamp at once (none of them can compare equal any more), which is the correct
 * fail-closed behaviour if the token's meaning ever changes.
 */
const WORKBOOK_TOKEN_VERSION = "wbt1";

/** Hex-encode bytes. Small and allocation-light; called once per app process. */
function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, "0");
  return out;
}

function randomSessionNonce(): string {
  const webcrypto = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (webcrypto && typeof webcrypto.getRandomValues === "function") {
    const bytes = new Uint8Array(16);
    webcrypto.getRandomValues(bytes);
    return bytesToHex(bytes);
  }
  // Both supported targets (the WebView, and Node >= 19 which the test env runs
  // on) provide Web Crypto, so this branch is unreachable there. It exists so an
  // exotic host degrades to a weaker-but-usable nonce instead of throwing: the
  // check downstream is EQUALITY, not unpredictability.
  let out = "";
  for (let i = 0; i < 16; i++) out += Math.floor(Math.random() * 256).toString(16).padStart(2, "0");
  return out + "f" + Date.now().toString(16);
}

/**
 * A random value generated ONCE per app process and mixed into every workbook
 * token this process mints.
 *
 * This is the part a counter cannot supply, and the reason the previous
 * module-local integer epoch was unsound. An integer restarts at the same value
 * in every process, so a Version History snapshot stamped `1` by a session three
 * days ago compares EQUAL to the first workbook of the session running now — and
 * a hostile file snapshotted then would inherit the trust of a blank workbook
 * today. That is exactly the inheritance the stamp exists to prevent. The nonce
 * makes tokens minted by two different app sessions unequal even when their
 * counters line up precisely.
 *
 * It is NOT a secret and nothing here depends on it being unguessable. The
 * invariant this module enforces is EQUALITY — "is this stamp the one I minted
 * for the workbook that is open right now?" — so learning a token buys an
 * attacker nothing: to inherit trust they would have to present the token of the
 * currently-open workbook, and anyone who can do that already controls it. The
 * randomness exists only to make accidental collision across processes
 * negligible.
 */
const SESSION_NONCE = randomSessionNonce();

/**
 * Monotonic within this process. Combined with {@link SESSION_NONCE} it gives
 * every workbook boundary — across every process, past and present — a distinct
 * token, with nothing to store or coordinate anywhere.
 */
let workbookCounter = 0;

function mintWorkbookToken(): string {
  workbookCounter += 1;
  return WORKBOOK_TOKEN_VERSION + ":" + SESSION_NONCE + ":" + workbookCounter;
}

/**
 * Opaque identifier for the workbook the current trust decision belongs to.
 * Re-minted on every workbook BOUNDARY (`markWorkbookTrusted` /
 * `markWorkbookUntrusted`) and never by the user's opt-in, which is a decision
 * about the workbook already open.
 *
 * It exists because trust is ephemeral and unnamed, while some state that can
 * ask to inherit it — Version History snapshots — is PERSISTENT and outlives
 * both the workbook it came from and the process that wrote it. Comparing tokens
 * is what lets a caller tell "the workbook I am still in" from "some workbook
 * from an earlier session".
 */
let workbookToken = mintWorkbookToken();

// Snapshot is cached and only replaced when something actually changes, because
// useSyncExternalStore compares snapshots by identity and would loop forever on
// a freshly-allocated object every render.
let snapshot: ExternalContentTrustSnapshot = { trusted: false, blocked: [], blockedCount: 0 };
const listeners = new Set<() => void>();

/** Rebuild the immutable snapshot readers see. Cheap; does NOT wake subscribers. */
function refreshSnapshot(): void {
  snapshot = { trusted, blocked: [...blocked], blockedCount };
}

function notify(): void {
  for (const l of listeners) l();
}

function publish(): void {
  refreshSnapshot();
  notify();
}

/** Is the current workbook allowed to run side-effecting external functions? */
export function isExternalContentTrusted(): boolean {
  return trusted;
}

/**
 * Record that a capability was refused for the current workbook. Called by the
 * async cell engine at the exact point a resolver would otherwise have run, so
 * the banner only appears for workbooks that genuinely asked for something.
 *
 * Bounded and deduped by design. This runs once per gated formula per recalc,
 * so a workbook with 200k `=JS()` cells calls it 200k times per pass:
 *  • the capability list is a SET over a 4-member closed union, so it can never
 *    grow past four entries however many cells ask;
 *  • the counter stops at MAX_TRACKED_BLOCKED_CALLS instead of climbing forever;
 *  • subscribers are woken only when a capability is seen for the FIRST time —
 *    the only change the banner can actually render. Repeat blocks still keep
 *    the snapshot's count current for anything reading it directly, but they no
 *    longer schedule a React render each.
 * Net effect: at most four notifications per workbook, and full capability
 * reporting is preserved.
 */
export function noteBlockedExternalCall(capability: ExternalCapability): void {
  const firstOfItsKind = !blocked.includes(capability);
  if (firstOfItsKind) blocked.push(capability);
  if (blockedCount < MAX_TRACKED_BLOCKED_CALLS) {
    blockedCount += 1;
  } else if (!firstOfItsKind) {
    return; // saturated and nothing new to say — do not even rebuild the snapshot
  }
  refreshSnapshot();
  if (firstOfItsKind) notify();
}

/**
 * Enter the untrusted state. MUST be called on every load of external content
 * (opening a .fxs, importing an XLSX, appending an imported sheet) — including
 * when the previous workbook was trusted, so trust never survives a workbook
 * boundary.
 */
export function markWorkbookUntrusted(): void {
  trusted = false;
  blocked = [];
  blockedCount = 0;
  workbookToken = mintWorkbookToken();
  publish();
}

/**
 * Enter the trusted state WITHOUT user interaction. Only legitimate for content
 * this app itself produced: a new blank workbook, the bundled demo workbook and
 * the bundled templates. Never call this from a file/URL/XLSX path.
 */
export function markWorkbookTrusted(): void {
  trusted = true;
  blocked = [];
  blockedCount = 0;
  workbookToken = mintWorkbookToken();
  publish();
}

/**
 * The user's explicit opt-in for the CURRENT workbook only. Returns true when
 * this call changed the state, so the caller knows it must clear the blocked
 * async caches and recalculate. Not persisted: reloading the file blocks again.
 */
export function grantExternalContentTrust(): boolean {
  if (trusted) return false;
  trusted = true;
  blocked = [];
  blockedCount = 0;
  publish();
  return true;
}

export function getExternalContentTrustSnapshot(): ExternalContentTrustSnapshot {
  return snapshot;
}

/**
 * Stamp for persisted state that may later ask to keep the CURRENT workbook's
 * trust. Store it alongside the state; hand it back to {@link snapshotRestoreTrust}.
 *
 * Treat the value as OPAQUE. Its internal shape is an implementation detail of
 * this module; callers may only persist it and compare it through
 * {@link snapshotRestoreTrust}. It is not ordered, not a count, and carries no
 * meaning outside the process that minted it.
 */
export function getWorkbookToken(): string {
  return workbookToken;
}

/**
 * THE VERSION-HISTORY TRUST INVARIANT.
 *
 * Restoring a snapshot re-loads workbook content, and that content can contain
 * externally supplied formulas. Version snapshots are persisted in localStorage
 * and survive both the workbook and the session, so "it is the same workbook,
 * just an earlier revision" — the assumption behind an unconditional
 * `trust: "inherit"` — is only sometimes true. It is false in exactly the case
 * that matters: snapshot a hostile file you opened, close it, start a new blank
 * (and therefore TRUSTED) workbook, restore that snapshot, and the hostile
 * formulas load straight into a trusted workbook and fire with no prompt.
 *
 * So inheriting is allowed only when BOTH hold, and otherwise the restore is
 * treated as external content and the gate re-arms:
 *   1. the snapshot was captured in the workbook that is still open
 *      (`capturedToken === workbookToken`). The token carries a per-process
 *      random nonce, so a stamp minted by ANOTHER app session can never compare
 *      equal however its counter happens to line up. A legacy snapshot — no
 *      stamp at all, or the old session-local integer epoch — cannot prove this
 *      and therefore fails closed, AND
 *   2. that workbook is trusted RIGHT NOW, so inheriting grants nothing the
 *      user has not already granted for this exact content.
 *
 * Failing closed costs a trusted user one extra click on the banner after a
 * restore. Failing open costs them the whole threat model.
 */
export function snapshotRestoreTrust(capturedToken: unknown): "inherit" | "external" {
  // `unknown` on purpose: this value comes back out of localStorage, so it is
  // whatever some past version of the app — or a hand-edited entry — put there.
  // Anything that is not a token string minted by THIS process (a legacy numeric
  // epoch, null, an object, a truncated string) proves nothing and fails closed
  // here, before the equality check runs.
  if (typeof capturedToken !== "string" || capturedToken.length === 0) return "external";
  return capturedToken === workbookToken && trusted ? "inherit" : "external";
}

export function subscribeExternalContentTrust(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Test-only: return to the pristine fail-closed state and drop subscribers. */
export function __resetExternalContentTrust(): void {
  trusted = false;
  blocked = [];
  blockedCount = 0;
  workbookToken = mintWorkbookToken(); // a reset is a workbook boundary too — never reuse a stamp
  snapshot = { trusted: false, blocked: [], blockedCount: 0 };
  listeners.clear();
}
