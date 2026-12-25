/**
 * FluxSheets custom icon set — "Precision Instrument" line glyphs.
 *
 * A bespoke, in-house replacement for the previous third-party icon library. Every
 * glyph is authored on a
 * strict 24×24 grid with a consistent 1.75 stroke, SQUARE line caps and mitred
 * joins — a crisp, engineered, data-instrument look that is deliberately NOT the
 * soft rounded lucide silhouette. "Dots" are rendered as zero-length square-capped
 * segments, giving them a tiny pixel-precise square terminal that reinforces the
 * measured, gridded identity of a spreadsheet tool.
 *
 * Each component keeps the SAME NAME lucide used, accepts { size, className,
 * strokeWidth } plus arbitrary SVG props (color, style, onClick, aria-*, …), and
 * carries a branded `fs-icon fs-icon-<kebab-name>` class alongside the caller's
 * className. No third-party icon-library classes are emitted.
 */
import type { SVGProps, ReactNode } from "react";

export type IconProps = Omit<SVGProps<SVGSVGElement>, "width" | "height"> & {
  size?: number | string;
  strokeWidth?: number | string;
};

function toKebab(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1-$2")
    .toLowerCase();
}

/** Factory: only the per-icon SVG body varies. */
function make(name: string, body: ReactNode) {
  const kebab = toKebab(name);
  const Icon = ({ size = 16, className, strokeWidth = 1.75, ...rest }: IconProps) => (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="square"
      strokeLinejoin="miter"
      strokeMiterlimit={2}
      className={`fs-icon fs-icon-${kebab}${className ? ` ${className}` : ""}`}
      aria-hidden={rest["aria-label"] || rest["aria-labelledby"] || (rest as { title?: string }).title ? undefined : "true"}
      focusable="false"
      {...rest}
    >
      {body}
    </svg>
  );
  Icon.displayName = name;
  return Icon;
}

/* ------------------------------------------------------------------ *
 * Status / feedback
 * ------------------------------------------------------------------ */
export const AlertCircle = make(
  "AlertCircle",
  <>
    <circle cx="12" cy="12" r="9" />
    <line x1="12" y1="7.5" x2="12" y2="13" />
    <line x1="12" y1="16.5" x2="12" y2="16.5" />
  </>,
);

export const AlertTriangle = make(
  "AlertTriangle",
  <>
    <path d="M12 4 L21.5 20 L2.5 20 Z" />
    <line x1="12" y1="10" x2="12" y2="14" />
    <line x1="12" y1="17" x2="12" y2="17" />
  </>,
);

export const CheckCircle2 = make(
  "CheckCircle2",
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M8 12 L11 15 L16.5 8.5" />
  </>,
);

export const Check = make("Check", <path d="M4 12.5 L9.5 18 L20 5.5" />);

export const CheckSquare = make(
  "CheckSquare",
  <>
    <rect x="4" y="4" width="16" height="16" rx="1" />
    <path d="M8 12 L11 15 L16 8.5" />
  </>,
);

export const Circle = make("Circle", <circle cx="12" cy="12" r="9" />);

export const Square = make("Square", <rect x="4" y="4" width="16" height="16" rx="1" />);

/* ------------------------------------------------------------------ *
 * Charts / data
 * ------------------------------------------------------------------ */
export const BarChart3 = make(
  "BarChart3",
  <>
    <path d="M4 3.5 V20.5 H21" />
    <line x1="8.5" y1="20.5" x2="8.5" y2="14" />
    <line x1="13" y1="20.5" x2="13" y2="9.5" />
    <line x1="17.5" y1="20.5" x2="17.5" y2="12" />
  </>,
);

export const LineChart = make(
  "LineChart",
  <>
    <path d="M4 3.5 V20.5 H21" />
    <path d="M4 15.5 L9 10.5 L13 13.5 L20 6" />
  </>,
);

export const AreaChart = make(
  "AreaChart",
  <>
    <path d="M4 3.5 V20.5 H21" />
    <path d="M4 16 L8.5 11.5 L12.5 14 L17 8.5 L20.5 11 V20.5 H4 Z" />
  </>,
);

export const ScatterChart = make(
  "ScatterChart",
  <>
    <path d="M4 3.5 V20.5 H21" />
    <line x1="8.5" y1="15" x2="8.5" y2="15" />
    <line x1="11.5" y1="9.5" x2="11.5" y2="9.5" />
    <line x1="15" y1="13.5" x2="15" y2="13.5" />
    <line x1="18" y1="7.5" x2="18" y2="7.5" />
    <line x1="13.5" y1="17" x2="13.5" y2="17" />
  </>,
);

export const PieChart = make(
  "PieChart",
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 12 V3 M12 12 L19.8 8.5" />
  </>,
);

export const Donut = make(
  "Donut",
  <>
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="12" r="4" />
    <line x1="12" y1="3" x2="12" y2="8" />
  </>,
);

export const Radar = make(
  "Radar",
  <>
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="12" r="4.5" />
    <path d="M12 3 V21 M3 12 H21" />
    <line x1="16" y1="8" x2="16" y2="8" />
  </>,
);

export const CandlestickChart = make(
  "CandlestickChart",
  <>
    <path d="M8 3 V7 M8 15 V19" />
    <rect x="6" y="7" width="4" height="8" />
    <path d="M16 5 V8 M16 17 V20" />
    <rect x="14" y="8" width="4" height="9" />
  </>,
);

export const Bubbles = make(
  "Bubbles",
  <>
    <circle cx="8.5" cy="15" r="4" />
    <circle cx="16" cy="9" r="3" />
    <circle cx="17" cy="17" r="1.75" />
  </>,
);

export const Waves = make(
  "Waves",
  <>
    <path d="M3 8 q3 -3.2 6 0 t6 0 t6 0" />
    <path d="M3 13 q3 -3.2 6 0 t6 0 t6 0" />
    <path d="M3 18 q3 -3.2 6 0 t6 0 t6 0" />
  </>,
);

export const TrendingUp = make(
  "TrendingUp",
  <>
    <path d="M3 17 L9 11 L13 15 L21 7" />
    <path d="M15 7 H21 V13" />
  </>,
);

export const TrendingDown = make(
  "TrendingDown",
  <>
    <path d="M3 7 L9 13 L13 9 L21 17" />
    <path d="M15 17 H21 V11" />
  </>,
);

export const ArrowDownNarrowWide = make(
  "ArrowDownNarrowWide",
  <>
    <path d="M6 4 V18 M3 15 L6 18.5 L9 15" />
    <path d="M12 6 H15 M12 11 H18 M12 16 H21" />
  </>,
);

export const Combine = make(
  "Combine",
  <>
    <path d="M9 3 H5 a2 2 0 0 0 -2 2 V9" />
    <path d="M3 15 V19 a2 2 0 0 0 2 2 H9" />
    <path d="M15 3 H19 a2 2 0 0 1 2 2 V9" />
    <path d="M21 15 V19 a2 2 0 0 1 -2 2 H15" />
    <rect x="9" y="9" width="6" height="6" rx="1" />
  </>,
);

/* ------------------------------------------------------------------ *
 * Grid / layout
 * ------------------------------------------------------------------ */
export const Grid3x3 = make(
  "Grid3x3",
  <>
    <rect x="3" y="3" width="18" height="18" rx="1" />
    <path d="M9 3 V21 M15 3 V21 M3 9 H21 M3 15 H21" />
  </>,
);

export const LayoutGrid = make(
  "LayoutGrid",
  <>
    <rect x="3" y="3" width="7" height="7" rx="1" />
    <rect x="14" y="3" width="7" height="7" rx="1" />
    <rect x="3" y="14" width="7" height="7" rx="1" />
    <rect x="14" y="14" width="7" height="7" rx="1" />
  </>,
);

export const Table2 = make(
  "Table2",
  <>
    <rect x="3" y="3" width="18" height="18" rx="1" />
    <path d="M3 9 H21 M9 9 V21" />
  </>,
);

export const GripVertical = make(
  "GripVertical",
  <>
    <line x1="9" y1="6" x2="9" y2="6" />
    <line x1="9" y1="12" x2="9" y2="12" />
    <line x1="9" y1="18" x2="9" y2="18" />
    <line x1="15" y1="6" x2="15" y2="6" />
    <line x1="15" y1="12" x2="15" y2="12" />
    <line x1="15" y1="18" x2="15" y2="18" />
  </>,
);

/* ------------------------------------------------------------------ *
 * Chevrons / direction
 * ------------------------------------------------------------------ */
export const ChevronDown = make("ChevronDown", <path d="M5 9 L12 16 L19 9" />);
export const ChevronUp = make("ChevronUp", <path d="M5 15 L12 8 L19 15" />);
export const ChevronLeft = make("ChevronLeft", <path d="M15 5 L8 12 L15 19" />);
export const ChevronRight = make("ChevronRight", <path d="M9 5 L16 12 L9 19" />);

/* ------------------------------------------------------------------ *
 * Add / remove / edit
 * ------------------------------------------------------------------ */
export const Plus = make("Plus", <path d="M12 5 V19 M5 12 H19" />);
export const Minus = make("Minus", <line x1="5" y1="12" x2="19" y2="12" />);
export const X = make("X", <path d="M5 5 L19 19 M19 5 L5 19" />);

export const Copy = make(
  "Copy",
  <>
    <rect x="8" y="8" width="12" height="12" rx="1" />
    <path d="M4 16 V5 a1 1 0 0 1 1 -1 H16" />
  </>,
);

export const Trash2 = make(
  "Trash2",
  <>
    <path d="M4 6 H20" />
    <path d="M9 6 V4 H15 V6" />
    <path d="M6 6 L7 20 H17 L18 6" />
    <path d="M10 10 V16 M14 10 V16" />
  </>,
);

/* ------------------------------------------------------------------ *
 * Media / playback
 * ------------------------------------------------------------------ */
export const Play = make("Play", <path d="M7 4 L20 12 L7 20 Z" />);
export const Pause = make(
  "Pause",
  <>
    <rect x="6.5" y="5" width="3.5" height="14" rx="0.5" />
    <rect x="14" y="5" width="3.5" height="14" rx="0.5" />
  </>,
);

export const Loader2 = make("Loader2", <path d="M12 3 a9 9 0 1 0 9 9" />);

export const RotateCcw = make(
  "RotateCcw",
  <>
    <path d="M3 4 V9 H8" />
    <path d="M3.5 9 A9 9 0 1 1 4 15" />
  </>,
);

export const History = make(
  "History",
  <>
    <path d="M3 4 V9 H8" />
    <path d="M3.5 9 A9 9 0 1 1 4 15" />
    <path d="M12 8 V12 L15 14.5" />
  </>,
);

/* ------------------------------------------------------------------ *
 * Files / IO
 * ------------------------------------------------------------------ */
const fileBody = (
  <path d="M13 3 H6 a1 1 0 0 0 -1 1 V20 a1 1 0 0 0 1 1 H18 a1 1 0 0 0 1 -1 V9 Z" />
);
const fileFold = <path d="M13 3 V9 H19" />;

export const FileText = make(
  "FileText",
  <>
    {fileBody}
    {fileFold}
    <path d="M8.5 13 H15 M8.5 16.5 H15 M8.5 20 H12.5" />
  </>,
);

export const FileSpreadsheet = make(
  "FileSpreadsheet",
  <>
    {fileBody}
    {fileFold}
    <path d="M8 14 H16 M8 18 H16 M12 12 V20" />
  </>,
);

export const FileJson = make(
  "FileJson",
  <>
    {fileBody}
    {fileFold}
    <path d="M10 12 a1.5 1.5 0 0 0 -1.5 1.5 V15 a1.5 1.5 0 0 1 -1.5 1.5 a1.5 1.5 0 0 1 1.5 1.5 V19.5 a1.5 1.5 0 0 0 1.5 1.5" />
    <path d="M14 12 a1.5 1.5 0 0 1 1.5 1.5 V15 a1.5 1.5 0 0 0 1.5 1.5 a1.5 1.5 0 0 0 -1.5 1.5 V19.5 a1.5 1.5 0 0 1 -1.5 1.5" />
  </>,
);

export const Download = make(
  "Download",
  <>
    <path d="M12 3 V14" />
    <path d="M7.5 10 L12 14.5 L16.5 10" />
    <path d="M4 20 H20" />
  </>,
);

export const Upload = make(
  "Upload",
  <>
    <path d="M12 20.5 V9.5" />
    <path d="M7.5 14 L12 9.5 L16.5 14" />
    <path d="M4 4 H20" />
  </>,
);

export const Save = make(
  "Save",
  <>
    <path d="M5 3 H16 L19 6 V19 a1 1 0 0 1 -1 1 H6 a1 1 0 0 1 -1 -1 V4 a1 1 0 0 1 1 -1 Z" />
    <path d="M8 3 V8 H14 V3" />
    <rect x="8" y="13" width="8" height="7" />
  </>,
);

export const Printer = make(
  "Printer",
  <>
    <path d="M6 9 V3.5 H18 V9" />
    <path d="M6 18 H4.5 a1 1 0 0 1 -1 -1 V11 a1 1 0 0 1 1 -1 H19.5 a1 1 0 0 1 1 1 V17 a1 1 0 0 1 -1 1 H18" />
    <rect x="7" y="15" width="10" height="5.5" />
    <line x1="16.5" y1="12.5" x2="16.5" y2="12.5" />
  </>,
);

/* ------------------------------------------------------------------ *
 * Tools / actions
 * ------------------------------------------------------------------ */
export const Calculator = make(
  "Calculator",
  <>
    <rect x="5" y="3" width="14" height="18" rx="1.5" />
    <path d="M8.5 7 H15.5" />
    <line x1="9" y1="11.5" x2="9" y2="11.5" />
    <line x1="12" y1="11.5" x2="12" y2="11.5" />
    <line x1="15" y1="11.5" x2="15" y2="11.5" />
    <line x1="9" y1="14.5" x2="9" y2="14.5" />
    <line x1="12" y1="14.5" x2="12" y2="14.5" />
    <line x1="15" y1="14.5" x2="15" y2="14.5" />
    <line x1="9" y1="17.5" x2="9" y2="17.5" />
    <line x1="12" y1="17.5" x2="12" y2="17.5" />
    <line x1="15" y1="17.5" x2="15" y2="17.5" />
  </>,
);

export const Filter = make("Filter", <path d="M3 5 H21 L14 13 V19.5 L10 17.5 V13 Z" />);

export const Search = make(
  "Search",
  <>
    <circle cx="10" cy="10" r="6" />
    <line x1="14.5" y1="14.5" x2="20.5" y2="20.5" />
  </>,
);

export const ZoomIn = make(
  "ZoomIn",
  <>
    <circle cx="10" cy="10" r="6" />
    <line x1="14.5" y1="14.5" x2="20.5" y2="20.5" />
    <path d="M10 7 V13 M7 10 H13" />
  </>,
);

export const ZoomOut = make(
  "ZoomOut",
  <>
    <circle cx="10" cy="10" r="6" />
    <line x1="14.5" y1="14.5" x2="20.5" y2="20.5" />
    <path d="M7 10 H13" />
  </>,
);

export const Settings = make(
  "Settings",
  <>
    <circle cx="12" cy="12" r="3.25" />
    <path d="M12 2.5 V5.5 M12 18.5 V21.5 M2.5 12 H5.5 M18.5 12 H21.5 M5.1 5.1 L7.2 7.2 M16.8 16.8 L18.9 18.9 M18.9 5.1 L16.8 7.2 M7.2 16.8 L5.1 18.9" />
  </>,
);

export const Palette = make(
  "Palette",
  <>
    <path d="M12 3 a9 9 0 1 0 0 18 a1.6 1.6 0 0 0 1.5 -2.2 a1.6 1.6 0 0 1 1.5 -2.3 H17 a3 3 0 0 0 3 -3 A9 9 0 0 0 12 3 Z" />
    <line x1="8" y1="9.5" x2="8" y2="9.5" />
    <line x1="12" y1="7.5" x2="12" y2="7.5" />
    <line x1="16" y1="9.5" x2="16" y2="9.5" />
  </>,
);

export const Wand2 = make(
  "Wand2",
  <>
    <path d="M4 20 L15.5 8.5" />
    <path d="M13.5 6.5 L17.5 10.5" />
    <path d="M18 3 L18.8 5.2 L21 6 L18.8 6.8 L18 9 L17.2 6.8 L15 6 L17.2 5.2 Z" />
    <line x1="6" y1="4" x2="6" y2="4" />
    <line x1="21" y1="13" x2="21" y2="13" />
  </>,
);

export const Sparkles = make(
  "Sparkles",
  <>
    <path d="M11 3 L12.6 8.4 L18 10 L12.6 11.6 L11 17 L9.4 11.6 L4 10 L9.4 8.4 Z" />
    <path d="M18 14 L18.8 16.2 L21 17 L18.8 17.8 L18 20 L17.2 17.8 L15 17 L17.2 16.2 Z" />
  </>,
);

export const Brain = make(
  "Brain",
  <>
    <path d="M12 5.5 a3.5 3.5 0 0 0 -5.2 1.8 a3 3 0 0 0 -1 5 a3 3 0 0 0 1.7 4 a3 3 0 0 0 4.5 1.5 Z" />
    <path d="M12 5.5 a3.5 3.5 0 0 1 5.2 1.8 a3 3 0 0 1 1 5 a3 3 0 0 1 -1.7 4 a3 3 0 0 1 -4.5 1.5" />
    <path d="M12 5.5 V19.3" />
    <path d="M8.5 10.5 h2 M13.5 13.5 h2" />
  </>,
);

/* ------------------------------------------------------------------ *
 * Security / identity
 * ------------------------------------------------------------------ */
export const Lock = make(
  "Lock",
  <>
    <rect x="4" y="10" width="16" height="11" rx="1.5" />
    <path d="M7.5 10 V7 a4.5 4.5 0 0 1 9 0 V10" />
    <line x1="12" y1="14" x2="12" y2="17" />
  </>,
);

export const Unlock = make(
  "Unlock",
  <>
    <rect x="4" y="10" width="16" height="11" rx="1.5" />
    <path d="M7.5 10 V7 a4.5 4.5 0 0 1 8.7 -1.6" />
    <line x1="12" y1="14" x2="12" y2="17" />
  </>,
);

export const Shield = make(
  "Shield",
  <path d="M12 3 L20 6 V11.5 a10 10 0 0 1 -8 9.5 a10 10 0 0 1 -8 -9.5 V6 Z" />,
);

export const KeyRound = make(
  "KeyRound",
  <>
    <circle cx="8.5" cy="8.5" r="4.5" />
    <path d="M11.8 11.8 L20 20" />
    <path d="M17.5 17.5 L19.5 15.5 M15 15 L17 13" />
  </>,
);

export const Key = make(
  "Key",
  <>
    <circle cx="7.5" cy="15.5" r="4" />
    <path d="M10.4 12.6 L20 3" />
    <path d="M16.5 6.5 L18.5 8.5 M13.5 9.5 L15.5 11.5" />
  </>,
);

export const User = make(
  "User",
  <>
    <circle cx="12" cy="8" r="4" />
    <path d="M4 21 a8 8 0 0 1 16 0" />
  </>,
);

export const UserPlus = make(
  "UserPlus",
  <>
    <circle cx="9" cy="8" r="4" />
    <path d="M2 21 a7 7 0 0 1 13 -1.5" />
    <path d="M17 8 H23 M20 5 V11" />
  </>,
);

export const LogIn = make(
  "LogIn",
  <>
    <path d="M13 3 H18 a1 1 0 0 1 1 1 V20 a1 1 0 0 1 -1 1 H13" />
    <path d="M4 12 H15" />
    <path d="M11 8 L15 12 L11 16" />
  </>,
);

/* ------------------------------------------------------------------ *
 * Comms / social
 * ------------------------------------------------------------------ */
export const MessageSquare = make(
  "MessageSquare",
  <path d="M20 15 a1 1 0 0 1 -1 1 H8 L4 20 V5 a1 1 0 0 1 1 -1 H19 a1 1 0 0 1 1 1 Z" />,
);

export const Send = make(
  "Send",
  <>
    <path d="M21 3 L3 10.5 L10 13.5 L13 20.5 Z" />
    <path d="M10 13.5 L21 3" />
  </>,
);

export const AtSign = make(
  "AtSign",
  <>
    <circle cx="12" cy="12" r="4" />
    <path d="M16 12 V13.5 a3 3 0 0 0 6 0 V12 a10 10 0 1 0 -4 8" />
  </>,
);

export const SmilePlus = make(
  "SmilePlus",
  <>
    <path d="M20.5 11 A8.5 8.5 0 1 1 13 3.05" />
    <path d="M8.5 14 a4 4 0 0 0 6.5 0" />
    <circle cx="9" cy="10" r="0.5" />
    <circle cx="15" cy="10" r="0.5" />
    <path d="M17 4.5 H23 M20 1.5 V7.5" />
  </>,
);

export const Tag = make(
  "Tag",
  <>
    <path d="M3 12 V4 a1 1 0 0 1 1 -1 H12 L21 12 L12 21 Z" />
    <line x1="7" y1="7" x2="7" y2="7" />
  </>,
);

export const Target = make(
  "Target",
  <>
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="12" r="4.5" />
    <line x1="12" y1="12" x2="12" y2="12" />
  </>,
);

export const Clock = make(
  "Clock",
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7 V12 L16 14" />
  </>,
);

export const Code = make(
  "Code",
  <>
    <path d="M9 8 L4 12 L9 16" />
    <path d="M15 8 L20 12 L15 16" />
    <path d="M13 5.5 L11 18.5" />
  </>,
);

export const WifiOff = make(
  "WifiOff",
  <>
    <path d="M4 9 a13 13 0 0 1 4.5 -3" />
    <path d="M14.5 6 A13 13 0 0 1 20 9" />
    <path d="M7.5 12.5 a8 8 0 0 1 3 -1.8" />
    <path d="M14 11 a8 8 0 0 1 2.5 1.5" />
    <path d="M9.5 16 a4 4 0 0 1 5 0" />
    <line x1="12" y1="19.5" x2="12" y2="19.5" />
    <line x1="3" y1="3" x2="21" y2="21" />
  </>,
);
