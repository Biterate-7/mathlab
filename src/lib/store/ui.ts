"use client";

import type { Editor } from "@tiptap/core";
import { create } from "zustand";
import type { Notation } from "@/lib/notation/types";

/** What the tool strip acts on: whichever editor was used last. */
export type ActiveTool =
  | { kind: "math"; owner: string; insert(latex: string): void; isOffered?(notation: Notation): boolean }
  | { kind: "text"; owner: string; editor: Editor };

export interface InsertMenuState {
  pageId: string;
  /** Where the new block goes, as an index into the page's blocks. */
  index: number;
  anchor: Element | DOMRect;
  /** An empty block the new one takes the place of. */
  replaces?: string;
}

/** Transient interface state. Nothing here is persisted. */
interface UiState {
  activeBlockId: string | null;
  drawerOpen: boolean;
  insertMenu: InsertMenuState | null;
  toast: { id: number; message: string; action?: { label: string; run(): void } } | null;
  tool: ActiveTool | null;
}

export const useUi = create<UiState>(() => ({
  activeBlockId: null,
  drawerOpen: false,
  insertMenu: null,
  toast: null,
  tool: null,
}));

export const setTool = (tool: ActiveTool | null) => useUi.setState({ tool });

/** Lets go of the strip when its editor unmounts, unless another took over. */
export const releaseTool = (owner: string) => {
  if (useUi.getState().tool?.owner === owner) setTool(null);
};

let toastCount = 0;
export function showToast(message: string, action?: { label: string; run(): void }): void {
  toastCount += 1;
  useUi.setState({ toast: { id: toastCount, message, action } });
}
export const dismissToast = () => useUi.setState({ toast: null });

// ------------------------------------------------------------------ focus

export type FocusEdge = "start" | "end";
type FocusHandler = (edge: FocusEdge) => void;

/** Focus for things that may not be on screen yet, keyed by id. */
export class FocusRegistry {
  private readonly handlers = new Map<string, FocusHandler>();
  private waiting: { id: string; edge: FocusEdge } | null = null;

  /** Editors register how to focus themselves, and are given any request that came first. */
  register(id: string, handler: FocusHandler): () => void {
    this.handlers.set(id, handler);
    // Handed over once effects have settled: in development React mounts
    // twice, and an editor about to be discarded must not use up the request.
    queueMicrotask(() => {
      if (this.waiting?.id !== id || this.handlers.get(id) !== handler) return;
      const { edge } = this.waiting;
      this.waiting = null;
      handler(edge);
    });
    return () => {
      if (this.handlers.get(id) === handler) this.handlers.delete(id);
    };
  }

  focus(id: string, edge: FocusEdge = "end"): void {
    const handler = this.handlers.get(id);
    if (handler) {
      this.waiting = null;
      handler(edge);
      return;
    }
    this.waiting = { id, edge };
    // Otherwise keys pressed meanwhile would go to the button that asked.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }
}

const blockFocus = new FocusRegistry();
export const registerFocus = blockFocus.register.bind(blockFocus);
export const focusBlock = blockFocus.focus.bind(blockFocus);
