import { useSheetStore } from "./sheetStore";
import type { CellStyle } from "../types";

export const useWorkbookStore = useSheetStore;

export function useWorkbookSelection() {
  return useSheetStore((state) => state.selection);
}

export function useWorkbookActiveCell() {
  return useSheetStore((state) => state.activeCell());
}

export function useWorkbookFormulaBarState() {
  return {
    active: useSheetStore((state) => state.selection.active),
    isEditing: useSheetStore((state) => state.isEditing),
    editValue: useSheetStore((state) => state.editValue),
    activeCellDisplay: useSheetStore((state) => state.activeCellDisplay()),
  };
}

export function useWorkbookHistoryState() {
  return {
    undo: useSheetStore((state) => state.undo),
    redo: useSheetStore((state) => state.redo),
    canUndo: useSheetStore((state) => state.canUndo()),
    canRedo: useSheetStore((state) => state.canRedo()),
  };
}

export const workbookActions = {
  getState: () => useSheetStore.getState(),
  setActive: (row: number, col: number) => useSheetStore.getState().setActive(row, col),
  setEditValue: (value: string) => useSheetStore.getState().setEditValue(value),
  startEditing: (initialValue?: string) => useSheetStore.getState().startEditing(initialValue),
  commitEdit: () => useSheetStore.getState().commitEdit(),
  cancelEdit: () => useSheetStore.getState().cancelEdit(),
  applyStyle: (patch: Partial<CellStyle>) => useSheetStore.getState().applyStyle(patch),
  copy: () => useSheetStore.getState().copy(),
  paste: () => useSheetStore.getState().paste(),
};
