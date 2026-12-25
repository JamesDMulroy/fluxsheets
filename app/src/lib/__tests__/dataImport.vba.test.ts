import { describe, expect, it, vi } from "vitest";
import * as XLSX from "xlsx";
import { decompressVbaStream, inspectVbaProjectFromWorkbook } from "../dataImport";

describe("VBA stream inspection bounds", () => {
  it("decompressVbaStream rejects a chunk that expands past 4096 bytes", () => {
    // Flag 0x02: a literal 'A', then a copy token (offset 1, length 4,098) - more than one chunk may produce.
    // (The old flag 0x01 made the first item a copy before the start: malformed, not oversized.)
    const stream = Uint8Array.from([0x01, 0x03, 0xb0, 0x02, 0x41, 0xff, 0x0f]);
    expect(() => decompressVbaStream(stream)).toThrow("malformed or too large to inspect");
  });

  it("inspectVbaProject on crafted stream finishes under budget", () => {
    const hostile = new Uint8Array(160_000);
    for (let i = 0; i + 3 <= hostile.length; i += 3) hostile.set([0x01, 0x03, 0xb0], i);
    const cfb = { FullPaths: ["Root/VBA/Module1"], FileIndex: [{ name: "Root/VBA/Module1", content: hostile }] };
    vi.spyOn((XLSX as unknown as { CFB: { read: (...a: unknown[]) => unknown } }).CFB, "read").mockReturnValue(cfb);
    const start = performance.now();
    expect(() => inspectVbaProjectFromWorkbook({ vbaraw: new Uint8Array([1]) } as never))
      .toThrow("This workbook's macro project is malformed or too large to inspect.");
    expect(performance.now() - start).toBeLessThan(500);
    vi.restoreAllMocks();
  });

  it("decompresses a small valid stream", () => {
    const text = "Sub X()";
    const payload = Array.from(new TextEncoder().encode(text));
    const stream = Uint8Array.from([0x01, payload.length - 1, 0x30, ...payload]);
    expect(decompressVbaStream(stream)).toContain(text);
  });
});
