import type { KeyboardEvent } from "react";
import type { Session } from "@/lib/grapher/runtime/session";
import type { Pad } from "@/lib/sketch/pad";
import { steps } from "@/lib/store";

/**
 * Takes back the last thing done on a graph. What was done to it by hand or in
 * words is also a step of the page, which is told, so that nothing is taken
 * back twice.
 */
export function undoHere(session: Session, blockId: string): void {
  if (session.store.undo()) steps.follow(blockId);
  else if (steps.store.getState().done.length > 0) steps.undo();
}
export function redoHere(session: Session, blockId: string): void {
  if (session.store.redo()) steps.follow(blockId);
  else if (steps.store.getState().undone.length > 0) steps.redo();
}
/** Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y. A drawing that has not become anything yet loses its last line first. */
export function undoKeyHere(event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">, session: Session, blockId: string, pad: Pad | null = null): boolean {
  const key = event.key.toLowerCase();
  if (event.altKey || !(event.ctrlKey || event.metaKey) || (key !== "z" && key !== "y")) return false;
  if (key === "y" || event.shiftKey) redoHere(session, blockId);
  else if (pad?.state === "inked") pad.back();
  else undoHere(session, blockId);
  return true;
}
