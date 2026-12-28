import { createStore, type StoreApi } from "zustand/vanilla";
import type { Figure } from "@/lib/notebook/figures";
import type { Block } from "@/lib/notebook/model";
import type { Workspace } from "./workspace";

/** One change that was made on a graph itself, by a hand, a mouse or a finger. */
interface Step {
  /** “Vertex moved”. */
  label: string;
  /** False if the graph has since been changed some other way, so that taking this back would undo that as well. */
  undo(): boolean;
  redo(): boolean;
}
interface UndoState {
  done: Step[];
  undone: Step[];
}
const MOST = 100;

/** What a change on a graph can alter. Where it is looked at from isn’t part of it. */
type Parts = Record<string, unknown>;
const LOOKING = new Set(["camera", "viewport"]);
function partsOf(block: Block | undefined): Parts {
  if (block?.type === "graph") return { expressions: block.content.expressions };
  if (block?.type === "visualisation") return Object.fromEntries(Object.entries(block.content.figure).filter(([key]) => !LOOKING.has(key)));
  return {};
}
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/**
 * Takes back, and does again, what is done on graphs. A step remembers only the
 * parts of a block it changed, so moving the view in between loses nothing.
 */
export class UndoStack {
  readonly store: StoreApi<UndoState> = createStore(() => ({ done: [], undone: [] }));

  constructor(
    private readonly workspace: Workspace,
    private readonly notify: (message: string) => void,
  ) {}

  /** Makes a change to a block and remembers it. Nothing is remembered if nothing changed. */
  change(blockId: string, label: string, make: () => void): void {
    const before = partsOf(this.workspace.state.blocks[blockId]);
    make();
    const after = partsOf(this.workspace.state.blocks[blockId]);
    const keys = Object.keys(after).filter((key) => !same(before[key], after[key]));
    if (keys.length === 0) return;
    const only = (parts: Parts): Parts => Object.fromEntries(keys.map((key) => [key, parts[key]]));
    this.push({
      label,
      undo: () => this.swap(blockId, only(after), only(before)),
      redo: () => this.swap(blockId, only(before), only(after)),
    });
  }

  /** Remembers that a block was added. `show` brings one of the two into view: the new one, or the one it was made on. */
  added(blockId: string, label: string, show: (isThere: boolean) => void): void {
    let removed: ReturnType<Workspace["deleteBlock"]> = null;
    this.push({
      label,
      undo: () => {
        show(false);
        removed = this.workspace.deleteBlock(blockId);
        return removed !== null;
      },
      redo: () => {
        const isBack = removed !== null && this.workspace.restoreBlock(removed);
        if (isBack) show(true);
        return isBack;
      },
    });
  }

  undo(): void {
    const { done, undone } = this.store.getState();
    const step = done.at(-1);
    if (!step) return;
    const isUndone = step.undo();
    this.store.setState({ done: done.slice(0, -1), undone: isUndone ? [...undone, step] : undone });
    if (!isUndone) this.notify("That has been changed since, so it was left as it is.");
  }

  redo(): void {
    const { done, undone } = this.store.getState();
    const step = undone.at(-1);
    if (!step) return;
    const isRedone = step.redo();
    this.store.setState({ undone: undone.slice(0, -1), done: isRedone ? [...done, step] : done });
    if (!isRedone) this.notify("That has been changed since, so it was left as it is.");
  }

  private push(step: Step): void {
    this.store.setState(({ done }) => ({ done: [...done, step].slice(-MOST), undone: [] }));
  }

  private swap(blockId: string, from: Parts, to: Parts): boolean {
    const block = this.workspace.state.blocks[blockId];
    const now = partsOf(block);
    if (!block || !Object.keys(from).every((key) => same(now[key], from[key]))) return false;
    if (block.type === "graph") this.workspace.updateBlock(blockId, "graph", to);
    else if (block.type === "visualisation") this.workspace.updateBlock(blockId, "visualisation", { figure: { ...block.content.figure, ...to } as Figure });
    return true;
  }
}
