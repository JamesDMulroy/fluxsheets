import { useState } from "react";
import { X, Shield } from "../lib/icons";
import { useSheetStore } from "../store/sheetStore";
import { hashSecret } from "../utils/crypto";
import type { SheetProtection } from "../types";
import { useDialogA11y } from "../hooks/useDialogA11y";

interface Props {
  onClose: () => void;
}

export default function ProtectSheetDialog({ onClose }: Props) {
  const sheet = useSheetStore(s => s.activeSheet());
  const setSheetProtection = useSheetStore(s => s.setSheetProtection);
  const unprotectSheet = useSheetStore(s => s.unprotectSheet);
  const existing = sheet.protection;
  const isProtected = existing?.enabled ?? false;

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [allowFormatCells, setAllowFormatCells] = useState(existing?.allowFormatCells ?? false);
  const [allowInsertColumns, setAllowInsertColumns] = useState(existing?.allowInsertColumns ?? false);
  const [allowInsertRows, setAllowInsertRows] = useState(existing?.allowInsertRows ?? false);
  const [allowDeleteColumns, setAllowDeleteColumns] = useState(existing?.allowDeleteColumns ?? false);
  const [allowDeleteRows, setAllowDeleteRows] = useState(existing?.allowDeleteRows ?? false);
  const [allowSort, setAllowSort] = useState(existing?.allowSort ?? false);
  const [allowFilter, setAllowFilter] = useState(existing?.allowFilter ?? true);
  const [error, setError] = useState("");
  const [unlockPassword, setUnlockPassword] = useState("");

  const handleProtect = async () => {
    if (password && password !== confirmPassword) {
      setError("Passwords do not match");
      return;
    }

    // The four never-enforced keys are no longer written (optional in SheetProtection for stored files).
    const protection = {
      enabled: true,
      passwordHash: password ? await hashSecret(password) : undefined,
      allowFormatCells,
      allowInsertColumns,
      allowInsertRows,
      allowDeleteColumns,
      allowDeleteRows,
      allowSort,
      allowFilter,
    };

    setSheetProtection(sheet.id, protection);
    onClose();
  };

  const handleUnprotect = async () => {
    // Single verification path: the store verifies the password (salted PBKDF2) and only
    // disables protection on success. Same gate the REST route uses.
    const ok = await unprotectSheet(sheet.id, unlockPassword);
    if (!ok) {
      setError("Incorrect password");
      return;
    }
    onClose();
  };

  const labelStyle: React.CSSProperties = {
    fontSize: 11,
    color: "var(--fs-text-secondary)",
    display: "flex",
    alignItems: "center",
    gap: 6,
    cursor: "pointer",
    padding: "3px 0",
    minHeight: 24,
    boxSizing: "border-box",
  };

  const { dialogRef, dialogProps } = useDialogA11y(true);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center"
      style={{ background: "rgba(0,0,0,0.5)" }}
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        {...dialogProps}
        aria-label={isProtected ? "Unprotect Sheet" : "Protect Sheet"}
        className="rounded-xl shadow-2xl"
        style={{
          background: "var(--fs-bg-secondary)",
          border: "1px solid var(--fs-border)",
          width: 380,
          maxHeight: "80vh",
          display: "flex",
          flexDirection: "column",
        }}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-4 py-3"
          style={{ borderBottom: "1px solid var(--fs-border)" }}
        >
          <div className="flex items-center gap-2">
            <Shield size={16} style={{ color: "var(--fs-accent)" }} />
            <span style={{ fontSize: 13, fontWeight: 600, color: "var(--fs-text)" }}>
              {isProtected ? "Unprotect Sheet" : "Protect Sheet"}
            </span>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            style={{ background: "none", border: "none", color: "var(--fs-text-muted)", cursor: "pointer" }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {isProtected ? (
            <>
              <p style={{ fontSize: 12, color: "var(--fs-text-secondary)" }}>
                Sheet "{sheet.name}" is currently protected.
                {existing?.passwordHash ? " Enter password to unprotect." : " Click Unprotect to remove protection."}
              </p>
              {existing?.passwordHash && (
                <div>
                  <label style={{ fontSize: 11, color: "var(--fs-text-secondary)", display: "block", marginBottom: 4 }}>
                    Password
                  </label>
                  <input
                    type="password"
                    value={unlockPassword}
                    onChange={e => { setUnlockPassword(e.target.value); setError(""); }}
                    style={{
                      width: "100%",
                      padding: "6px 8px",
                      borderRadius: 4,
                      border: "1px solid var(--fs-border)",
                      background: "var(--fs-bg)",
                      color: "var(--fs-text)",
                      fontSize: 12,
                      outline: "none",
                    }}
                  />
                </div>
              )}
            </>
          ) : (
            <>
              <p style={{ fontSize: 12, color: "var(--fs-text-secondary)" }}>
                Protect sheet "{sheet.name}" to prevent unwanted changes. Optionally set a password.
              </p>

              <div>
                <label style={{ fontSize: 11, color: "var(--fs-text-secondary)", display: "block", marginBottom: 4 }}>
                  Password (optional)
                </label>
                <input
                  type="password"
                  value={password}
                  onChange={e => { setPassword(e.target.value); setError(""); }}
                  placeholder="Leave empty for no password"
                  style={{
                    width: "100%",
                    padding: "6px 8px",
                    borderRadius: 4,
                    border: "1px solid var(--fs-border)",
                    background: "var(--fs-bg)",
                    color: "var(--fs-text)",
                    fontSize: 12,
                    outline: "none",
                  }}
                />
              </div>

              {password && (
                <div>
                  <label style={{ fontSize: 11, color: "var(--fs-text-secondary)", display: "block", marginBottom: 4 }}>
                    Confirm Password
                  </label>
                  <input
                    type="password"
                    value={confirmPassword}
                    onChange={e => { setConfirmPassword(e.target.value); setError(""); }}
                    style={{
                      width: "100%",
                      padding: "6px 8px",
                      borderRadius: 4,
                      border: "1px solid var(--fs-border)",
                      background: "var(--fs-bg)",
                      color: "var(--fs-text)",
                      fontSize: 12,
                      outline: "none",
                    }}
                  />
                </div>
              )}

              <div style={{ borderTop: "1px solid var(--fs-border)", paddingTop: 10 }}>
                <label style={{ fontSize: 11, fontWeight: 600, color: "var(--fs-text)", display: "block", marginBottom: 6 }}>
                  Allow users to:
                </label>
                <label style={labelStyle}>
                  <input type="checkbox" checked={allowFormatCells} onChange={e => setAllowFormatCells(e.target.checked)} />
                  Format cells
                </label>
                <label style={labelStyle}>
                  <input type="checkbox" checked={allowInsertColumns} onChange={e => setAllowInsertColumns(e.target.checked)} />
                  Insert columns
                </label>
                <label style={labelStyle}>
                  <input type="checkbox" checked={allowInsertRows} onChange={e => setAllowInsertRows(e.target.checked)} />
                  Insert rows
                </label>
                <label style={labelStyle}>
                  <input type="checkbox" checked={allowDeleteColumns} onChange={e => setAllowDeleteColumns(e.target.checked)} />
                  Delete columns
                </label>
                <label style={labelStyle}>
                  <input type="checkbox" checked={allowDeleteRows} onChange={e => setAllowDeleteRows(e.target.checked)} />
                  Delete rows
                </label>
                <label style={labelStyle}>
                  <input type="checkbox" checked={allowSort} onChange={e => setAllowSort(e.target.checked)} />
                  Sort
                </label>
                <label style={labelStyle}>
                  <input type="checkbox" checked={allowFilter} onChange={e => setAllowFilter(e.target.checked)} />
                  Use AutoFilter
                </label>
              </div>
            </>
          )}

          {error && (
            <p style={{ fontSize: 11, color: "#ef4444", fontWeight: 500 }}>{error}</p>
          )}
        </div>

        {/* Footer */}
        <div
          className="flex justify-end gap-2 px-4 py-3"
          style={{ borderTop: "1px solid var(--fs-border)" }}
        >
          <button
            onClick={onClose}
            style={{
              padding: "6px 16px",
              borderRadius: 4,
              border: "1px solid var(--fs-border)",
              background: "transparent",
              color: "var(--fs-text-secondary)",
              cursor: "pointer",
              fontSize: 12,
            }}
          >
            Cancel
          </button>
          <button
            onClick={isProtected ? handleUnprotect : handleProtect}
            style={{
              padding: "6px 16px",
              borderRadius: 4,
              border: "none",
              background: isProtected ? "#ef4444" : "var(--fs-accent)",
              color: isProtected ? "#fff" : "var(--fs-accent-foreground)",
              cursor: "pointer",
              fontSize: 12,
              fontWeight: 600,
            }}
          >
            {isProtected ? "Unprotect" : "Protect Sheet"}
          </button>
        </div>
      </div>
    </div>
  );
}
