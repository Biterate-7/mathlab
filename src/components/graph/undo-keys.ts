import type { KeyboardEvent } from "react";
import { steps } from "@/lib/store";
import type { Pad } from "@/lib/sketch/pad";

/** Ctrl+Z and Ctrl+Y on a graph itself take back what was done there. Returns whether the key was one of these. */
export function undoKey(event: KeyboardEvent, pad: Pad | null): boolean {
  const key = event.key.toLowerCase();
  if (event.altKey || !(event.ctrlKey || event.metaKey) || (key !== "z" && key !== "y")) return false;
  const isRedo = key === "y" || event.shiftKey;
  if (!isRedo && pad?.state === "inked") pad.back();
  else if (isRedo ? steps.store.getState().undone.length > 0 : steps.store.getState().done.length > 0) {
    if (isRedo) steps.redo();
    else steps.undo();
  } else return false;
  event.preventDefault();
  return true;
}

/** Enter finishes a drawing and Escape throws it away. */
export function padKey(event: KeyboardEvent, pad: Pad | null): boolean {
  if (!pad || pad.store.getState().phase === "none" || event.ctrlKey || event.metaKey || event.altKey) return false;
  if (event.key === "Enter") pad.finish();
  else if (event.key === "Escape") pad.clear();
  else return false;
  event.preventDefault();
  return true;
}
