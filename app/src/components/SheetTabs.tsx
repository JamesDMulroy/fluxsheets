import { memo } from "react";
import { SheetTabBar } from "./SheetTabBar";

/**
 * Workbook tab strip for multi-sheet navigation.
 */
export const SheetTabs = memo(function SheetTabs() {
  return <SheetTabBar />;
});

