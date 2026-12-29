import type { Step, UndoStack } from "@/lib/store/undo";
import type { Workspace } from "@/lib/store/workspace";
import { findIn, shortName, titleOf } from "./describe";
import { Editor, type Carried, type Host } from "./editor";
import { idIn, sideIn, type Diagram } from "./model";
import { endsOf } from "./pick";

/** What is chosen on a diagram, as far as it decides what can be done to it. "empty" is for one with nothing on it, and "corner" for two sides that meet. */
export type Chosen = "empty" | "nothing" | "sides" | "corner" | "shapes" | "several" | "triangle" | "quadrilateral" | "polygon" | "image" | "circle" | "side" | "point" | "angle" | "divided" | "number-line" | "other";

interface Opened {
  diagram: Diagram;
  selection: string[];
  /** What was made last. */
  recent: string[];
  /** How large the drawing is on the page, in pixels. */
  size: { width: number; height: number };
}

/**
 * The editor of each diagram, for as long as the app is open. The canvas, the
 * panel beside it and the line for instructions all go through the same one, so
 * that "this side" means the side that is chosen.
 */
export class Editors {
  private readonly editors = new Map<string, Editor>();

  constructor(private readonly workspace: Workspace, private readonly steps: UndoStack) {}

  private diagramOf(blockId: string): Diagram | null {
    const block = this.workspace.state.blocks[blockId];
    return block?.type === "diagram" ? block.content : null;
  }
  private hostOf(blockId: string): Host {
    const { workspace, steps } = this;
    return {
      read: () => this.diagramOf(blockId),
      write: (label, change) => steps.change(blockId, label, () => workspace.updateBlock(blockId, "diagram", change)),
      look: (view) => {
        if (this.diagramOf(blockId)) workspace.updateBlock(blockId, "diagram", { view });
      },
      undo: () => steps.undo(blockId),
      redo: () => steps.redo(blockId),
    };
  }

  of(blockId: string): Editor {
    const known = this.editors.get(blockId);
    if (known) return known;
    const made = new Editor(this.hostOf(blockId));
    this.editors.set(blockId, made);
    return made;
  }

  /** A diagram as it is on the screen, with what is chosen on it. Null when there isn't one. */
  open(blockId: string): Opened | null {
    if (!this.diagramOf(blockId)) return null;
    const { diagram, selection, recent, size } = this.of(blockId);
    return { diagram, selection, recent, size };
  }
  /** Keeps what written instructions made of a diagram, as one step on it. Null if they only changed what is in view. */
  carry(blockId: string, label: string, carried: Carried): Step | null {
    const before = this.lastStep(blockId);
    this.of(blockId).carry(label, carried);
    const after = this.lastStep(blockId);
    return after === before ? null : after;
  }
  /** Chooses what was made on a diagram that has just been put on the page. */
  begin(blockId: string, { selection, recent }: Carried): void {
    const editor = this.of(blockId);
    editor.recent = [...recent];
    editor.select(selection);
  }
  lastStep(blockId: string): Step | null {
    return this.steps.store.getState().done.findLast((step) => step.blockId === blockId) ?? null;
  }
  takeBack = (step: Step): boolean => this.steps.takeBack(step);
  doAgain = (step: Step): boolean => this.steps.doAgain(step);
  undo = (blockId: string): boolean => this.steps.undo(blockId);

  /** What kind of thing is chosen on a diagram, for offering what can be done to it. */
  chosenOn(blockId: string): Chosen {
    const opened = this.open(blockId);
    if (!opened || opened.diagram.objects.length === 0) return "empty";
    const { diagram, selection } = opened;
    const kinds = selection.map((ref) => kindOf(diagram, ref));
    if (kinds.length < 2) return kinds[0] ?? "nothing";
    if (kinds.length > 2) return "several";
    if (kinds.every((kind) => kind === "side")) {
      const ends = selection.flatMap((ref) => [...(endsOf(diagram, ref) ?? [])]);
      return new Set(ends).size < ends.length ? "corner" : "sides";
    }
    return kinds.every((kind) => ["triangle", "quadrilateral", "polygon", "circle"].includes(kind)) ? "shapes" : "several";
  }
}

function kindOf(diagram: Diagram, ref: string): Chosen {
  if (sideIn(ref) !== null) return "side";
  const object = findIn(diagram, idIn(ref));
  switch (object?.kind) {
    case undefined: return "nothing";
    case "polygon": return object.points.length === 3 ? "triangle" : object.points.length === 4 ? "quadrilateral" : "polygon";
    case "line": return object.extent === "segment" ? "side" : "other";
    case "image": return findIn(diagram, object.of)?.kind === "polygon" ? "image" : "other";
    case "partition": case "bars": return "divided";
    case "circle": case "point": case "angle": case "number-line": return object.kind;
    default: return "other";
  }
}

/** What to call the things that are chosen: "triangle ABC", "side AB", "3 things". */
export function chosenName(diagram: Pick<Diagram, "objects" | "constraints">, selection: readonly string[]): string {
  const [ref] = selection;
  if (ref === undefined) return "";
  if (selection.length > 1) return `${selection.length} things`;
  const object = findIn(diagram, idIn(ref));
  return sideIn(ref) !== null ? `side ${shortName(diagram, ref)}` : object ? titleOf(diagram, object) : "";
}
