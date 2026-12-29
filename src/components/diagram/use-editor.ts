"use client";

import { useMemo } from "react";
import { useStore } from "zustand";
import { useShallow } from "zustand/shallow";
import { editorFor } from "@/lib/diagram/desk";
import type { Editor, EditorState } from "@/lib/diagram/editor";
import type { Diagram, Parts, View } from "@/lib/diagram/model";
import type { Resolved } from "@/lib/diagram/resolve";

export const useEditor = (blockId: string): Editor => useMemo(() => editorFor(blockId), [blockId]);

/** Reads part of what the editor is doing. Drawn again only when that part changes. */
export const useEditorState = <T>(editor: Editor, read: (state: EditorState) => T): T => useStore(editor.store, useShallow(read));

export interface Shown {
  parts: Parts;
  resolved: Resolved;
  view: View;
}
/** The diagram as it is on the screen: with whatever is being dragged or drawn, and where it has been moved to. */
export function useShown(editor: Editor, diagram: Diagram): Shown {
  const [draft, view] = useEditorState(editor, (s) => [s.draft, s.view] as const);
  const parts = draft ?? diagram;
  const { objects, constraints } = parts;
  return {
    parts,
    // The editor goes on from what it worked out last, so whatever hasn’t moved keeps its value and isn’t drawn again.
    resolved: useMemo(() => editor.resolved({ objects, constraints }), [editor, objects, constraints]),
    view: view ?? diagram.view,
  };
}
