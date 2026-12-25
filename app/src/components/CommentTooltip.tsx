import { useLayoutEffect, useRef, useState } from "react";
import { useAppStore } from "../store/appStore";

export function clampTooltipTop(y: number, measuredHeight: number, viewportHeight: number): number {
  return Math.max(8, Math.min(y, viewportHeight - measuredHeight - 8));
}

interface CommentTooltipProps {
  x: number;
  y: number;
  comment: string;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
}

export function CommentTooltip({ x, y, comment, onMouseEnter, onMouseLeave }: CommentTooltipProps) {
  const isDark = useAppStore((s) => s.settings.theme === "dark");
  const tooltipRef = useRef<HTMLDivElement>(null);
  const [measuredHeight, setMeasuredHeight] = useState(0);

  useLayoutEffect(() => {
    if (tooltipRef.current) setMeasuredHeight(tooltipRef.current.getBoundingClientRect().height);
  }, [comment]);

  // Position: prefer right of the triangle, but clamp to viewport
  const maxWidth = 280;
  const adjustedX = Math.min(x + 4, window.innerWidth - maxWidth - 16);
  const adjustedY = measuredHeight ? clampTooltipTop(y, measuredHeight, window.innerHeight) : y;

  return (
    <div
      ref={tooltipRef}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      style={{
        position: "fixed",
        left: adjustedX,
        top: adjustedY,
        maxWidth,
        minWidth: 120,
        padding: "8px 10px",
        borderRadius: 6,
        fontSize: 12,
        lineHeight: "16px",
        whiteSpace: "pre-wrap",
        wordBreak: "break-word",
        zIndex: 150,
        pointerEvents: "auto",
        background: isDark ? "#2a2a48" : "#fff",
        color: isDark ? "#ededf5" : "#1a1a2e",
        border: `1px solid ${isDark ? "#3a3a58" : "#d0d0e0"}`,
        boxShadow: isDark
          ? "0 4px 16px rgba(0,0,0,0.5)"
          : "0 4px 16px rgba(0,0,0,0.15)",
      }}
    >
      <div style={{
        display: "flex",
        alignItems: "center",
        gap: 4,
        marginBottom: 4,
        fontSize: 10,
        fontWeight: 600,
        color: "var(--fs-accent)",
        textTransform: "uppercase",
        letterSpacing: "0.5px",
      }}>
        Comment
      </div>
      {comment}
    </div>
  );
}
