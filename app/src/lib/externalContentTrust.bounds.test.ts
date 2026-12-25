import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  CAPABILITY_LABELS,
  MAX_TRACKED_BLOCKED_CALLS,
  getExternalContentTrustSnapshot,
  getWorkbookToken,
  grantExternalContentTrust,
  markWorkbookTrusted,
  markWorkbookUntrusted,
  noteBlockedExternalCall,
  snapshotRestoreTrust,
  subscribeExternalContentTrust,
  __resetExternalContentTrust,
  type ExternalCapability,
} from "./externalContentTrust";

const ALL_CAPABILITIES: ExternalCapability[] = ["network", "ai", "workbook-read", "code"];

beforeEach(() => {
  __resetExternalContentTrust();
});

// BLOCKED-STATE FLOOD REGRESSION.
//
// noteBlockedExternalCall() ran once per gated formula per recalc, and every
// single call incremented an unbounded counter, rebuilt the snapshot object and
// notified every subscriber — i.e. scheduled a React render of the banner. A
// workbook holding 200k `=JS()` cells therefore produced 200k renders per
// recalc pass, for a banner whose rendered content stops changing after the
// first block of each of the four capability classes.
describe("blocked-call accounting is bounded", () => {
  it("saturates the counter instead of growing without limit", () => {
    markWorkbookUntrusted();

    for (let i = 0; i < MAX_TRACKED_BLOCKED_CALLS * 5; i++) noteBlockedExternalCall("code");

    expect(getExternalContentTrustSnapshot().blockedCount).toBe(MAX_TRACKED_BLOCKED_CALLS);
  });

  it("dedupes capabilities however many cells ask for them", () => {
    markWorkbookUntrusted();

    for (let i = 0; i < 5000; i++) {
      for (const cap of ALL_CAPABILITIES) noteBlockedExternalCall(cap);
    }

    const { blocked } = getExternalContentTrustSnapshot();
    expect(blocked).toHaveLength(4);
    expect([...blocked].sort()).toEqual(["ai", "code", "network", "workbook-read"]);
  });

  it("wakes subscribers once per capability, not once per blocked call", () => {
    let notifications = 0;
    const unsubscribe = subscribeExternalContentTrust(() => { notifications++; });
    markWorkbookUntrusted();
    notifications = 0; // ignore the load-boundary publish

    for (let i = 0; i < 5000; i++) {
      for (const cap of ALL_CAPABILITIES) noteBlockedExternalCall(cap);
    }

    expect(notifications).toBe(ALL_CAPABILITIES.length);
    unsubscribe();
  });

  it("keeps reporting the capability the user needs to see, even past the cap", () => {
    markWorkbookUntrusted();
    for (let i = 0; i < MAX_TRACKED_BLOCKED_CALLS + 500; i++) noteBlockedExternalCall("network");

    // A capability first seen AFTER saturation must still reach the banner.
    let notified = false;
    const unsubscribe = subscribeExternalContentTrust(() => { notified = true; });
    noteBlockedExternalCall("ai");
    unsubscribe();

    const { blocked } = getExternalContentTrustSnapshot();
    expect(notified).toBe(true);
    expect([...blocked].sort()).toEqual(["ai", "network"]);
    for (const cap of blocked) expect(CAPABILITY_LABELS[cap].length).toBeGreaterThan(0);
  });

  it("starts the report over for the next workbook", () => {
    markWorkbookUntrusted();
    for (let i = 0; i < 3000; i++) noteBlockedExternalCall("code");

    markWorkbookUntrusted();

    expect(getExternalContentTrustSnapshot()).toEqual({ trusted: false, blocked: [], blockedCount: 0 });
  });
});

// VERSION-HISTORY TRUST REGRESSION.
//
// Restore called loadSheets(..., { trust: "inherit" }) unconditionally, on the
// premise "same workbook, earlier revision". Snapshots live in localStorage and
// outlive both the workbook and the session, so that premise fails exactly where
// it matters: snapshot a hostile file, close it, open a new blank (trusted)
// workbook, restore — and the hostile formulas land in a trusted workbook and
// run with no prompt.
describe("version-history restore trust", () => {
  it("inherits only inside the same workbook, and only while it is trusted", () => {
    markWorkbookTrusted();                       // new blank workbook
    const stamp = getWorkbookToken();

    expect(snapshotRestoreTrust(stamp)).toBe("inherit");
  });

  it("re-arms the gate for a snapshot captured in a DIFFERENT workbook", () => {
    markWorkbookUntrusted();                     // the hostile file is opened
    const hostileStamp = getWorkbookToken();
    grantExternalContentTrust();                 // user enables it for that file
    expect(snapshotRestoreTrust(hostileStamp)).toBe("inherit"); // still that workbook

    markWorkbookTrusted();                       // ...now a NEW blank workbook

    // Restoring the hostile snapshot here must NOT ride the new workbook's trust.
    expect(snapshotRestoreTrust(hostileStamp)).toBe("external");
  });

  it("re-arms the gate for a legacy snapshot that carries no stamp", () => {
    markWorkbookTrusted();
    expect(snapshotRestoreTrust(undefined)).toBe("external");
  });

  it("re-arms the gate when the current workbook is not trusted", () => {
    markWorkbookUntrusted();
    expect(snapshotRestoreTrust(getWorkbookToken())).toBe("external");
  });

  it("does not treat the user's opt-in as a new workbook", () => {
    markWorkbookUntrusted();
    const stamp = getWorkbookToken();

    grantExternalContentTrust();

    expect(getWorkbookToken()).toBe(stamp);
    expect(snapshotRestoreTrust(stamp)).toBe("inherit");
  });

  it("gives every workbook boundary a distinct stamp", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 5; i++) {
      markWorkbookUntrusted();
      seen.add(getWorkbookToken());
      markWorkbookTrusted();
      seen.add(getWorkbookToken());
    }
    expect(seen.size).toBe(10);
  });
});

// CROSS-SESSION STAMP COLLISION REGRESSION.
//
// The first version of this stamp was a module-local integer `workbookEpoch`,
// starting at 0 in every app process. Version History snapshots are persisted in
// localStorage and outlive the process that wrote them, so the comparison
// `capturedEpoch === workbookEpoch` was satisfied by two workbooks that had
// nothing to do with each other, as long as they happened to occupy the same
// position in their respective sessions:
//
//   session 1: open hostile.fxs, enable external content, snapshot  -> stamp 1
//   (quit the app; the integer resets)
//   session 2: new blank workbook (trusted by construction)         -> epoch 1
//               restore the session-1 snapshot -> 1 === 1 -> "inherit"
//
// ...and the hostile formulas ran in a trusted workbook with no prompt. The
// stamp is now an opaque token carrying a per-process random nonce, so stamps
// minted by different sessions can never compare equal however their counters
// line up. Equality remains the ONLY invariant — nothing here depends on the
// token being secret.
const nonceOf = (token: string) => token.split(":")[1];
const counterOf = (token: string) => token.split(":")[2];

describe("workbook stamps cannot collide across app sessions", () => {
  it("refuses a stamp minted by another session even when the counters align", async () => {
    // Two independent module registries = two independent app processes. This is
    // the only way to observe the defect: within one process the old integer
    // never repeated either.
    vi.resetModules();
    const sessionA = await import("./externalContentTrust");
    vi.resetModules();
    const sessionB = await import("./externalContentTrust");

    expect(sessionA).not.toBe(sessionB);

    sessionA.markWorkbookUntrusted();            // session 1 opens the hostile file
    const hostileStamp = sessionA.getWorkbookToken();
    sessionA.grantExternalContentTrust();        // ...and the user enables it
    expect(sessionA.snapshotRestoreTrust(hostileStamp)).toBe("inherit");

    sessionB.markWorkbookTrusted();              // session 2 opens a blank workbook
    const freshStamp = sessionB.getWorkbookToken();

    // The counters DO align — exactly the condition the integer epoch could not
    // survive — and only the nonce distinguishes the two stamps.
    expect(counterOf(hostileStamp)).toBe(counterOf(freshStamp));
    expect(nonceOf(hostileStamp)).not.toBe(nonceOf(freshStamp));
    expect(hostileStamp).not.toBe(freshStamp);

    // Restoring session 1's snapshot inside session 2 must re-arm the gate.
    expect(sessionB.snapshotRestoreTrust(hostileStamp)).toBe("external");
    // ...while the equality invariant still holds inside session 2 itself.
    expect(sessionB.snapshotRestoreTrust(freshStamp)).toBe("inherit");
  });

  it("fails closed for a legacy numeric epoch stamp", () => {
    markWorkbookTrusted();

    // Every value the old schema could have written, including the one that
    // collided. None of them is a token, so none can inherit trust.
    for (const legacy of [0, 1, 2, 42, -1, Number.NaN]) {
      expect(snapshotRestoreTrust(legacy)).toBe("external");
    }
  });

  it("fails closed for anything else localStorage might hand back", () => {
    markWorkbookTrusted();

    for (const junk of [null, undefined, "", {}, [], true, { token: getWorkbookToken() }]) {
      expect(snapshotRestoreTrust(junk)).toBe("external");
    }
  });

  it("mints stamps that are opaque, not a bare session-local counter", () => {
    markWorkbookUntrusted();
    const token = getWorkbookToken();

    expect(token).toMatch(/^wbt1:[0-9a-f]{16,}:[0-9]+$/);
    expect(Number.isNaN(Number(token))).toBe(true);
  });
});
