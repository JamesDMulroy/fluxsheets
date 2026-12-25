import { memo } from "react";
import { SheetGrid } from "./SheetGrid";

/**
 * Phase 2 grid surface.
 * Keeps the existing virtualized renderer as the implementation source of truth.
 */
export const Grid = memo(function Grid() {
  return <SheetGrid />;
});

