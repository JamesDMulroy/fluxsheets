import { beforeEach, describe, expect, it, vi } from "vitest";

const refusal = "This file was not opened with Open file in this app (C:/Old/book.fxs). Use Open file to choose it again.";
vi.mock("../../lib/safeTauri", async (orig) => ({
  ...(await orig<typeof import("../../lib/safeTauri")>()),
  isTauri: () => true,
  invoke: vi.fn(async (cmd: string) => {
    if (cmd === "read_text_spreadsheet_file" || cmd === "write_text_spreadsheet_file") throw new Error(refusal);
    return null;
  }),
}));

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { useAppStore } from "../appStore";
import { fileNoticeActionLabel } from "../../components/FileNoticeBar";

describe("files remembered from an earlier version", () => {
  beforeEach(() => useAppStore.setState({ fileNotice: null, filePath: null }));

  it("a recent file that was never picked here is refused with an Open file notice, not trusted", async () => {
    await useAppStore.getState().openRecentFile("C:/Old/book.fxs");
    expect(useAppStore.getState().fileNotice).toEqual({ message: refusal, action: "open-file" });
    expect(useAppStore.getState().filePath).toBeNull();
  });

  it("saving to such a path keeps the work and offers Save as", async () => {
    useAppStore.setState({ filePath: "C:/Old/book.fxs", isDirty: true });
    const result = await useAppStore.getState().saveFile();
    expect(result.ok).toBe(false);
    expect(useAppStore.getState().isDirty).toBe(true);
    expect(useAppStore.getState().fileNotice?.action).toBe("save-as");
  });

  it("the notice is mounted and names its one-click recovery", () => {
    expect(readFileSync(join(process.cwd(), "src/App.tsx"), "utf8")).toContain("<FileNoticeBar />");
    expect(fileNoticeActionLabel("open-file")).toBe("Open file…");
    expect(fileNoticeActionLabel("save-as")).toBe("Save as…");
  });
});
