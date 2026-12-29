"use client";

import { chosenName } from "@/lib/diagram/editors";
import type { Diagram } from "@/lib/diagram/model";
import { useEditor, useEditorState } from "./use-editor";

/** Names what is chosen on a diagram, which is what "this" means in an instruction. */
export default function Chosen({ blockId, diagram }: { blockId: string; diagram: Diagram }) {
  const selection = useEditorState(useEditor(blockId), (s) => s.selection);
  return chosenName(diagram, selection) || diagram.title;
}
