import { describe, it, expect, vi, beforeEach } from "vitest";

// STALE-RESOLUTION REGRESSION (workbook boundary).
//
// clearAsyncCellCaches() emptied the four caches and the in-flight set, but a
// resolve that was ALREADY RUNNING when the boundary was crossed kept its
// then/catch/finally callbacks. Those callbacks close over the cache Map and the
// key, not over the workbook, so an old workbook's resolver could still:
//
//   1. WRITE its value into the cache AFTER the new workbook had loaded — and
//      because the keys are url/prompt/code only, the next workbook that names
//      the same URL reads the previous workbook's data back out (the exact
//      cross-workbook leak clearAsyncCellCaches exists to prevent);
//   2. call onResolved(), forcing a recalc of a workbook that never asked for
//      the value;
//   3. run `inflight.delete(key)` in its finally, deleting the NEW workbook's
//      in-flight marker for the same key — after which the dedup is gone and
//      every subsequent recalc re-fires the resolver.
//
// The fix is a generation counter bumped by clearAsyncCellCaches(): every
// resolve captures the generation it started in and discards all three effects
// when it no longer matches.

import {
  configureAsyncCellEngine,
  getImport,
  getAI,
  clearAsyncCellCaches,
  __resetAsyncCellEngine,
} from "./asyncCellEngine";
import { markWorkbookTrusted, __resetExternalContentTrust } from "./externalContentTrust";
import type { CellValue } from "../types";

/** A promise whose settlement this test controls, so a resolve can be held open across a workbook switch. */
function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

/** Let every already-queued microtask (then/catch/finally chains) run. */
const flush = () => new Promise<void>(res => setTimeout(res, 0));

const URL_A = "https://old-workbook.example/secret.csv";

beforeEach(() => {
  __resetAsyncCellEngine();
  __resetExternalContentTrust();
  markWorkbookTrusted(); // gate is not what this file exercises
});

describe("async cell caches: a resolve started before a workbook switch", () => {
  it("never writes its value into the new workbook's cache", async () => {
    const first = deferred<CellValue>();
    const second = deferred<CellValue>();
    const importResolver = vi.fn()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    configureAsyncCellEngine({ importResolver, onResolved: () => {} });

    // Old workbook asks for the URL; the fetch is still in flight.
    expect(getImport(URL_A, "text")).toBeNull();
    expect(importResolver).toHaveBeenCalledTimes(1);

    // Workbook boundary (loadSheets / enableExternalContent).
    clearAsyncCellCaches();

    // The old fetch now completes with the PREVIOUS workbook's data.
    first.resolve("OLD-WORKBOOK-SECRET");
    await flush();

    // The new workbook asking for the same URL must NOT be served that value.
    expect(getImport(URL_A, "text")).toBeNull();
    expect(importResolver).toHaveBeenCalledTimes(2);
  });

  it("never re-triggers recalc for the workbook that replaced it", async () => {
    const first = deferred<CellValue>();
    const onResolved = vi.fn();
    configureAsyncCellEngine({ importResolver: () => first.promise, onResolved });

    getImport(URL_A, "text");
    clearAsyncCellCaches();
    onResolved.mockClear();

    first.resolve("late");
    await flush();

    expect(onResolved).not.toHaveBeenCalled();
  });

  it("never deletes the new workbook's in-flight marker for the same key", async () => {
    const first = deferred<CellValue>();
    const second = deferred<CellValue>();
    const importResolver = vi.fn()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    configureAsyncCellEngine({ importResolver, onResolved: () => {} });

    getImport(URL_A, "text");          // old workbook, in flight
    clearAsyncCellCaches();            // workbook boundary
    getImport(URL_A, "text");          // new workbook, its own in-flight resolve
    expect(importResolver).toHaveBeenCalledTimes(2);

    // The STALE resolve settles. Its finally must not clear the live marker.
    first.resolve("stale");
    await flush();

    // Both halves matter: the live resolve is still PENDING (so the stale value
    // was not written as a cache entry standing in for it) and it is still
    // DEDUPED (so the stale finally did not drop the in-flight marker and let
    // every later recalc re-fire the resolver).
    expect(getImport(URL_A, "text")).toBeNull();
    expect(getImport(URL_A, "text")).toBeNull();
    expect(importResolver).toHaveBeenCalledTimes(2);

    second.resolve("new workbook value");
    await flush();
    expect(getImport(URL_A, "text")).toBe("new workbook value");
  });

  it("discards a stale REJECTION instead of caching #ERROR! for the new workbook", async () => {
    const first = deferred<CellValue>();
    const second = deferred<CellValue>();
    const aiResolver = vi.fn()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    configureAsyncCellEngine({ aiResolver, onResolved: () => {} });

    getAI("prompt", "ctx");
    clearAsyncCellCaches();

    first.reject(new Error("old workbook's fetch failed"));
    await flush();

    // A cached "#ERROR!" here would show a failure the new workbook never had.
    expect(getAI("prompt", "ctx")).toBeNull();
    expect(aiResolver).toHaveBeenCalledTimes(2);

    second.resolve("fresh answer");
    await flush();
    expect(getAI("prompt", "ctx")).toBe("fresh answer");
  });

  it("still caches and recalcs normally when no boundary was crossed", async () => {
    const d = deferred<CellValue>();
    const onResolved = vi.fn();
    const importResolver = vi.fn().mockReturnValue(d.promise);
    configureAsyncCellEngine({ importResolver, onResolved });

    expect(getImport(URL_A, "text")).toBeNull();
    d.resolve("fresh data");
    await flush();

    expect(getImport(URL_A, "text")).toBe("fresh data");
    expect(importResolver).toHaveBeenCalledTimes(1);
    expect(onResolved).toHaveBeenCalledTimes(1);
  });
});
