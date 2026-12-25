import { useEffect } from "react";
import { useAppStore } from "../store/appStore";
import { takeAppStateNotice } from "../lib/appState";

export function fileNoticeActionLabel(action: "open-file" | "save-as" | "allow-workbook" | "info"): string {
  if (action === "info") return "";
  if (action === "allow-workbook") return "Allow this workbook…";
  return action === "open-file" ? "Open file…" : "Save as…";
}

/** A refused open or save (files from an earlier version must be chosen again once). Never silent. */
export function FileNoticeBar() {
  const notice = useAppStore((s) => s.fileNotice);
  // Saved settings that were corrupt or too large are reported once (the app started with defaults).
  useEffect(() => {
    takeAppStateNotice()
      .then((message) => { if (message && !useAppStore.getState().fileNotice) useAppStore.setState({ fileNotice: { message, action: "info" } }); })
      .catch(() => {});
  }, []);
  if (!notice) return null;
  const dismiss = () => useAppStore.setState({ fileNotice: null });
  const act = () => {
    dismiss();
    if (notice.action === "open-file") void useAppStore.getState().openFile();
    else if (notice.action === "save-as") void useAppStore.getState().saveFileAs();
    else void import("../store/sheetStore").then((m) => m.allowLinkedWorkbook());
  };
  return (
    <div role="alert" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12, padding: "8px 16px", borderBottom: "1px solid var(--fs-border)", background: "var(--fs-surface)", color: "var(--fs-text)", fontSize: 13 }}>
      <style>{".fs-notice-dismiss:focus-visible{outline:2px solid var(--fs-accent, #2563eb);outline-offset:2px;border-radius:6px}"}</style>
      <span style={{ flex: 1, minWidth: 0 }}>{notice.message}</span>
      {notice.action !== "info" && <button type="button" onClick={act} style={{ minHeight: 44, padding: "4px 12px", border: "1px solid var(--fs-border)", borderRadius: 6, background: "transparent", color: "inherit" }}>
        {fileNoticeActionLabel(notice.action)}
      </button>}
      <button type="button" onClick={dismiss} aria-label="Dismiss" className="fs-notice-dismiss" style={{ minWidth: 44, minHeight: 44, border: 0, background: "transparent", color: "inherit", fontSize: 18 }}>×</button>
    </div>
  );
}
