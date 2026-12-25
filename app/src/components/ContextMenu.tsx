import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ContextMenuItem } from "../types";

export function contextMenuWidth(minimum: number, viewportWidth: number): number {
  return Math.min(minimum, viewportWidth);
}

export function activateContextMenuItem(item: ContextMenuItem, key: string, onAction: (action: string) => void): boolean {
  if ((key !== "Enter" && key !== " ") || item.disabled) return false;
  onAction(item.action);
  return true;
}

interface ContextMenuProps {
  x: number;
  y: number;
  items: ContextMenuItem[];
  onAction: (action: string) => void;
  onClose: () => void;
}

export function ContextMenu({ x, y, items, onAction, onClose }: ContextMenuProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  // Long menus opened near the bottom/right edge would otherwise render partly (or
  // entirely) off-screen with no way to scroll to the clipped items — clamp the
  // origin to the viewport once the real menu size is known.
  const [pos, setPos] = useState({ left: x, top: y });

  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const { offsetWidth: w, offsetHeight: h } = node;
    const margin = 4;
    const clampedLeft = Math.max(margin, Math.min(x, window.innerWidth - w - margin));
    const clampedTop = Math.max(margin, Math.min(y, window.innerHeight - h - margin));
    setPos({ left: clampedLeft, top: clampedTop });
  }, [x, y, items]);

  useEffect(() => {
    const handle = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose();
      }
    };
    document.addEventListener("mousedown", handle);
    return () => document.removeEventListener("mousedown", handle);
  }, [onClose]);

  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handle);
    return () => document.removeEventListener("keydown", handle);
  }, [onClose]);

  return (
    <div
      ref={ref}
      style={{
        position: "fixed",
        left: pos.left,
        top: pos.top,
        minWidth: contextMenuWidth(180, window.innerWidth - 8),
        maxHeight: "calc(100vh - 8px)",
        overflowY: "auto",
        background: "var(--fs-surface)",
        border: "1px solid var(--fs-border)",
        borderRadius: 6,
        padding: "4px 0",
        zIndex: 200,
        boxShadow: "0 4px 16px rgba(0,0,0,0.3)",
      }}
    >
      {items.map((item, i) => {
        if (item.divider) {
          return (
            <div
              key={i}
              style={{
                height: 1,
                background: "var(--fs-border)",
                margin: "4px 8px",
              }}
            />
          );
        }
        return (
          <button
            type="button"
            disabled={item.disabled}
            key={i}
            onClick={() => {
              if (!item.disabled) {
                onAction(item.action);
                onClose();
              }
            }}
            onKeyDown={e => {
              if (activateContextMenuItem(item, e.key, onAction)) {
                e.preventDefault();
                onClose();
              }
            }}
            style={{
              width: "100%",
              border: 0,
              background: "transparent",
              textAlign: "left",
              padding: "4px 16px",
              fontSize: 12,
              color: item.disabled ? "var(--fs-text-muted)" : "var(--fs-text)",
              cursor: item.disabled ? "default" : "pointer",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
            }}
            onMouseEnter={e => {
              if (!item.disabled) (e.currentTarget).style.background = "var(--fs-bg-tertiary)";
            }}
            onMouseLeave={e => {
              (e.currentTarget).style.background = "transparent";
            }}
          >
            <span>{item.label}</span>
            {item.shortcut && (
              <span style={{ fontSize: 10, color: "var(--fs-text-muted)", marginLeft: 16 }}>
                {item.shortcut}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
