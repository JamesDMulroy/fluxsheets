import { describe, it, expect, vi, beforeEach } from "vitest";

const invokeMock = vi.fn();
vi.mock("../lib/safeTauri", () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));
// Keep Settings.tsx inert when imported in the node test environment.
vi.mock("../store/persistence", () => ({
  loadSettings: vi.fn().mockResolvedValue(null),
  saveSettings: vi.fn(),
  loadRecentFiles: vi.fn().mockResolvedValue([]),
  saveRecentFiles: vi.fn(),
  addRecentFile: vi.fn(),
  loadWorkbookState: vi.fn().mockResolvedValue(null),
  clearWorkbookState: vi.fn(),
  loadRecoveryState: vi.fn().mockResolvedValue(null),
  clearRecoveryState: vi.fn(),
  saveWorkbookState: vi.fn(),
  saveRecoveryState: vi.fn(),
}));

import { probeLocalRestHealth } from "./Settings";

beforeEach(() => {
  invokeMock.mockReset();
});

describe("probeLocalRestHealth", () => {
  it("returns true when the fixed Rust probe succeeds", async () => {
    invokeMock.mockResolvedValue(true);

    await expect(probeLocalRestHealth()).resolves.toBe(true);
    expect(invokeMock).toHaveBeenCalledExactlyOnceWith("probe_local_api");
  });

  it.each([false, undefined])("returns false when the probe resolves %s", async value => {
    invokeMock.mockResolvedValue(value);

    await expect(probeLocalRestHealth()).resolves.toBe(false);
    expect(invokeMock).toHaveBeenCalledExactlyOnceWith("probe_local_api");
  });

  it("returns false when the probe rejects", async () => {
    invokeMock.mockRejectedValue(new Error("probe failed"));

    await expect(probeLocalRestHealth()).resolves.toBe(false);
    expect(invokeMock).toHaveBeenCalledExactlyOnceWith("probe_local_api");
  });
});
