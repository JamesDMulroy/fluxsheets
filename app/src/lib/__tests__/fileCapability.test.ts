import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const cap = JSON.parse(readFileSync(join(process.cwd(), "src-tauri/capabilities/default.json"), "utf8"));

describe("file access capability", () => {
  it("the renderer has no fs or dialog plugin permission", () => {
    const ids = cap.permissions.map((p: unknown) => (typeof p === "string" ? p : (p as { identifier?: string }).identifier ?? ""));
    expect(ids.filter((id: string) => id.startsWith("fs:") || id.startsWith("dialog:"))).toEqual([]);
  });

  it("the approved-file list lives in Rust-owned local app data", () => {
    const rs = readFileSync(join(process.cwd(), "src-tauri/src/fs_commands.rs"), "utf8");
    const fn = rs.slice(rs.indexOf("fn approved_files_path"), rs.indexOf("fn load_files_file"));
    expect(fn).toContain("app_local_data_dir()");
  });
});
