import { steps, workspace } from "@/lib/store";
import type { Editor } from "./editor";
import { Editors } from "./editors";

/** The editors of the diagrams in this notebook. */
export const desk = new Editors(workspace, steps);
export const editorFor = (blockId: string): Editor => desk.of(blockId);
