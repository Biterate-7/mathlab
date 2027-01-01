import { createStore, type StoreApi } from "zustand/vanilla";
import type { Figure } from "@/lib/notebook/figures";
import type { Block } from "@/lib/notebook/model";
import type { Workspace } from "./workspace";

/** One change that was made on a graph or a diagram itself, by a mouse, a pen or a finger, or to a diagram in words. */
export interface Step {
  blockId: string;
  /** “Vertex moved”. */
  label: string;
  /** False if the graph has since been changed some other way, so that taking this back would undo that as well. */
  undo(): boolean;
  redo(): boolean;
  /** Whether the block is now as it was before this, or as it was after. A block that was added is neither. */
  isAt(which: "before" | "after"): boolean;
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
  if (block?.type === "graph") return { items: block.content.items, settings: block.content.settings };
  if (block?.type === "diagram") return { objects: block.content.objects, constraints: block.content.constraints, settings: block.content.settings };
  if (block?.type === "visualisation") return Object.fromEntries(Object.entries(block.content.figure).filter(([key]) => !LOOKING.has(key)));
  return {};
}
/** The last step there is, or the last on one block. */
export const lastOf = (steps: readonly Step[], blockId?: string): Step | undefined => (blockId === undefined ? steps.at(-1) : steps.findLast((step) => step.blockId === blockId));

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/**
 * Takes back, and does again, what is done on graphs and diagrams. A step remembers only the
 * parts of a block it changed, so moving the view in between loses nothing.
 */
export class UndoStack {
  readonly store: StoreApi<UndoState> = createStore(() => ({ done: [], undone: [] }));

  constructor(
    private readonly workspace: Workspace,
    private readonly notify: (message: string) => void,
  ) {}

  /** Makes a change to a block and remembers it. Nothing is remembered if nothing changed. */
  change(blockId: string, label: string, make: () => void): Step | null {
    const before = partsOf(this.workspace.state.blocks[blockId]);
    make();
    const after = partsOf(this.workspace.state.blocks[blockId]);
    const keys = Object.keys(after).filter((key) => !same(before[key], after[key]));
    if (keys.length === 0) return null;
    const only = (parts: Parts): Parts => Object.fromEntries(keys.map((key) => [key, parts[key]]));
    const step: Step = {
      blockId, label,
      undo: () => this.swap(blockId, only(after), only(before)),
      redo: () => this.swap(blockId, only(before), only(after)),
      isAt: (which) => this.isAt(blockId, only(which === "before" ? before : after)),
    };
    this.push(step);
    return step;
  }

  /** Remembers that a block was added. `show` brings one of the two into view: the new one, or the one it was made on. */
  added(blockId: string, label: string, show: (isThere: boolean) => void): void {
    let removed: ReturnType<Workspace["deleteBlock"]> = null;
    this.push({
      blockId, label,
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
      isAt: () => false,
    });
  }

  /** Takes back the last step, or with a block given the last one on that block. Whether it could be. */
  undo(blockId?: string): boolean {
    const { done, undone } = this.store.getState();
    const step = lastOf(done, blockId);
    if (!step) return false;
    const isUndone = step.undo();
    this.store.setState({ done: done.filter((other) => other !== step), undone: isUndone ? [...undone, step] : undone });
    if (!isUndone) this.notify("That has been changed since, so it was left as it is.");
    return isUndone;
  }

  redo(blockId?: string): boolean {
    const { done, undone } = this.store.getState();
    const step = lastOf(undone, blockId);
    if (!step) return false;
    const isRedone = step.redo();
    this.store.setState({ undone: undone.filter((other) => other !== step), done: isRedone ? [...done, step] : done });
    if (!isRedone) this.notify("That has been changed since, so it was left as it is.");
    return isRedone;
  }

  /** A graph has an undoing of its own. What it takes back, or does again, is then no longer waiting to be here. */
  follow(blockId: string): void {
    const { done, undone } = this.store.getState();
    const [last, next] = [lastOf(done, blockId), lastOf(undone, blockId)];
    if (last?.isAt("before")) this.store.setState({ done: done.filter((step) => step !== last), undone: [...undone, last] });
    else if (next?.isAt("after")) this.store.setState({ done: [...done, next], undone: undone.filter((step) => step !== next) });
  }

  /** Takes back one step in particular, unless something else has been done to its block since. */
  takeBack(step: Step): boolean {
    const { done, undone } = this.store.getState();
    return undone.includes(step) || (lastOf(done, step.blockId) === step && this.undo(step.blockId));
  }
  doAgain(step: Step): boolean {
    const { done, undone } = this.store.getState();
    return done.includes(step) || (lastOf(undone, step.blockId) === step && this.redo(step.blockId));
  }

  private push(step: Step): void {
    this.store.setState(({ done }) => ({ done: [...done, step].slice(-MOST), undone: [] }));
  }

  private isAt(blockId: string, parts: Parts): boolean {
    const now = partsOf(this.workspace.state.blocks[blockId]);
    return Object.keys(parts).every((key) => same(now[key], parts[key]));
  }

  private swap(blockId: string, from: Parts, to: Parts): boolean {
    const block = this.workspace.state.blocks[blockId];
    if (!block || !this.isAt(blockId, from)) return false;
    if (block.type === "graph") this.workspace.updateBlock(blockId, "graph", to);
    else if (block.type === "diagram") this.workspace.updateBlock(blockId, "diagram", to);
    else if (block.type === "visualisation") this.workspace.updateBlock(blockId, "visualisation", { figure: { ...block.content.figure, ...to } as Figure });
    return true;
  }
}
