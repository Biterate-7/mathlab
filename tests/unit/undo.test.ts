import { beforeEach, describe, expect, it, vi } from "vitest";
import { UndoStack } from "@/lib/store/undo";
import { Workspace } from "@/lib/store/workspace";
import type { NotebookRepository } from "@/lib/persistence/repository";

const repository = { write: async () => undefined } as unknown as NotebookRepository;
let workspace: Workspace;
let steps: UndoStack;
const notify = vi.fn();
let pageId: string;
beforeEach(() => {
  notify.mockClear();
  workspace = new Workspace({ repository });
  steps = new UndoStack(workspace, notify);
  pageId = workspace.createNotebook().pageId;
});
const graph = () => {
  const id = workspace.insertBlock(pageId, { type: "graph" })!;
  const latex = () => { const block = workspace.state.blocks[id]; return block?.type === "graph" ? block.content.items.map((item) => (item.type === "expression" ? item.latex : "")) : null; };
  const write = (next: string) => { const block = workspace.state.blocks[id]!; if (block.type === "graph") workspace.updateBlock(id, "graph", { items: block.content.items.map((item, i) => (i === 0 && item.type === "expression" ? { ...item, latex: next } : item)) }); };
  return { id, latex, write };
};

describe("taking back what was done on a graph", () => {
  it("goes back and forward through changes", () => {
    const { id, latex, write } = graph();
    const first = latex()![0]!;
    steps.change(id, "One", () => write("y=1"));
    steps.change(id, "Two", () => write("y=2"));
    steps.undo();
    expect(latex()![0]).toBe("y=1");
    steps.undo();
    expect(latex()![0]).toBe(first);
    steps.redo();
    steps.redo();
    expect(latex()![0]).toBe("y=2");
    expect(steps.store.getState().undone).toEqual([]);
    steps.redo();
    steps.change(id, "Nothing", () => write("y=2"));
    expect(steps.store.getState().done).toHaveLength(2);
  });
  it("isn’t bothered by the view having moved, and leaves the view alone", () => {
    const { id, latex, write } = graph();
    steps.change(id, "One", () => write("y=1"));
    const view = { x: [0, 1] as [number, number], y: [0, 1] as [number, number] };
    workspace.updateBlock(id, "graph", { view });
    steps.undo();
    expect(latex()![0]).not.toBe("y=1");
    expect(workspace.state.blocks[id]).toMatchObject({ content: { view } });
  });
  it("won’t take back what was changed since", () => {
    const { id, latex, write } = graph();
    steps.change(id, "One", () => write("y=1"));
    write("y=typed");
    steps.undo();
    expect(latex()![0]).toBe("y=typed");
    expect(notify).toHaveBeenCalledOnce();
    expect(steps.store.getState()).toEqual({ done: [], undone: [] });
  });
  it("takes away what was made, and brings it back", () => {
    const { id } = graph();
    const show = vi.fn();
    steps.added(id, "Made", show);
    steps.undo();
    expect(workspace.state.blocks[id]).toBeUndefined();
    expect(show).toHaveBeenLastCalledWith(false);
    steps.redo();
    expect(workspace.state.blocks[id]).toBeDefined();
    expect(show).toHaveBeenLastCalledWith(true);
    steps.undo();
    expect(workspace.state.blocks[id]).toBeUndefined();
  });
  it("takes back one change in particular, only while it is the last on its block", () => {
    const { id, latex, write } = graph();
    const other = graph();
    const first = steps.change(id, "One", () => write("y=1"))!;
    steps.change(other.id, "Elsewhere", () => other.write("y=9"));
    const second = steps.change(id, "Two", () => write("y=2"))!;
    expect(steps.change(id, "Nothing", () => {})).toBeNull();
    expect(steps.takeBack(first)).toBe(false);
    expect(steps.takeBack(second)).toBe(true);
    // Asked again, it is already done.
    expect(steps.takeBack(second)).toBe(true);
    expect(steps.takeBack(first)).toBe(true);
    expect(steps.doAgain(second)).toBe(false);
    expect([steps.doAgain(first), steps.doAgain(second)]).toEqual([true, true]);
    expect([latex()![0], other.latex()![0]]).toEqual(["y=2", "y=9"]);
  });
  it("keeps the figure's other settings when one is taken back", () => {
    const id = workspace.insertBlock(pageId, { type: "visualisation" })!;
    const figure = () => { const block = workspace.state.blocks[id]!; if (block.type !== "visualisation") throw new Error(); return block.content.figure; };
    const patch = (change: object) => workspace.updateBlock(id, "visualisation", { figure: { ...figure(), ...change } as ReturnType<typeof figure> });
    const [key, was] = Object.entries(figure()).find(([, v]) => typeof v === "string" && v !== figure().kind)!;
    steps.change(id, "Changed", () => patch({ [key]: "x^3" }));
    patch({ camera: null });
    steps.undo();
    expect((figure() as unknown as Record<string, unknown>)[key]).toBe(was);
  });
});
