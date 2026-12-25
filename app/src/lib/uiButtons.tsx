// Shared buttons and the soft accent colour (moved out of the removed licensing module lib/useEntitlements.tsx,
// where they lived only by accident; AccountUpdatesPanel uses them).
import type React from "react";

export const ACCENT_SOFT = "color-mix(in srgb, var(--fs-accent) 14%, transparent)";

/** Primary jade-green action button. */
export function PrimaryButton({
  onClick,
  disabled,
  children,
  style,
}: {
  onClick?: () => void;
  disabled?: boolean;
  children: React.ReactNode;
  style?: React.CSSProperties;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      onMouseEnter={(e) => {
        if (!disabled) (e.currentTarget as HTMLElement).style.background = "var(--fs-accent-hover, #22b981)";
      }}
      onMouseLeave={(e) => {
        (e.currentTarget as HTMLElement).style.background = "var(--fs-accent, #16a06d)";
      }}
      style={{
        width: "100%",
        padding: "10px 14px",
        borderRadius: 10,
        border: "none",
        background: "var(--fs-accent, #16a06d)",
        color: "var(--fs-accent-foreground, #000)",
        fontSize: 13,
        fontWeight: 600,
        cursor: disabled ? "default" : "pointer",
        opacity: disabled ? 0.6 : 1,
        transition: "background 120ms ease",
        ...style,
      }}
    >
      {children}
    </button>
  );
}

/** Quiet bordered button for secondary/decline actions. */
export function GhostButton({
  onClick,
  disabled,
  children,
  style,
}: {
  onClick?: () => void;
  disabled?: boolean;
  children: React.ReactNode;
  style?: React.CSSProperties;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      onMouseEnter={(e) => {
        if (!disabled) (e.currentTarget as HTMLElement).style.background = "var(--fs-bg-tertiary)";
      }}
      onMouseLeave={(e) => {
        (e.currentTarget as HTMLElement).style.background = "transparent";
      }}
      style={{
        width: "100%",
        padding: "8px 14px",
        borderRadius: 10,
        border: "1px solid var(--fs-border)",
        background: "transparent",
        color: "var(--fs-text-secondary)",
        fontSize: 13,
        fontWeight: 500,
        cursor: disabled ? "default" : "pointer",
        opacity: disabled ? 0.6 : 1,
        transition: "background 120ms ease",
        ...style,
      }}
    >
      {children}
    </button>
  );
}
