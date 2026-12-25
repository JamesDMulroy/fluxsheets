import { useSheetStore } from "../store/sheetStore";
import SlicerWidget from "./SlicerWidget";

/**
 * SlicerContainer renders all active slicers as floating panels
 * positioned absolutely over the sheet grid.
 */
export default function SlicerContainer() {
  const slicers = useSheetStore((s) => s.slicers);
  const activeSheetId = useSheetStore((s) => s.activeSheetId);

  // Only show slicers that belong to the active sheet
  const visibleSlicers = slicers.filter(
    (s) => s.sourceSheetId === activeSheetId
  );

  if (visibleSlicers.length === 0) return null;

  return (
    <>
      {visibleSlicers.map((slicer) => (
        <SlicerWidget key={slicer.id} slicer={slicer} />
      ))}
    </>
  );
}
