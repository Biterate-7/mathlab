import "fake-indexeddb/auto";
import Dexie from "dexie";
import { describe, expect, it, vi } from "vitest";
import { newExpression, type Graph } from "@/lib/grapher/project/model";
import type { Block, BlockOf } from "@/lib/notebook/model";
import { GRAPHS_NOTEBOOK_ID, pageOfGraph } from "@/lib/persistence/graphs";
import { adoptGraphs, parseBatch } from "@/lib/persistence/journal";
import { readBlock } from "@/lib/persistence/records";
import { IndexedDbRepository } from "@/lib/persistence/repository";
import { addOpenGraph, saveOpenGraphs, selectedLine } from "@/lib/store/open-graphs";
import { UndoStack } from "@/lib/store/undo";
import { Workspace } from "@/lib/store/workspace";

/** Graphs as blocks of a page: how those from before are brought over, and how a page holds several. */

let count = 0;
async function open(name = `graphs-${(count += 1)}`) {
  const repository = new IndexedDbRepository(name);
  const ws = new Workspace({ repository, debounceMs: 5, retryMs: 20 });
  await ws.load();
  return { name, repository, ws };
}
async function table<T>(name: string, which: string, run: (rows: Dexie.Table) => PromiseLike<T>): Promise<T> {
  const db = await new Dexie(name).open();
  try {
    return await run(db.table(which));
  } finally {
    db.close();
  }
}
const contentOf = (block: Block | undefined): Graph => {
  if (block?.type !== "graph") throw new Error("That isn't a graph");
  return block.content;
};

describe("graphs of a page from before", () => {
  const old = (content: unknown): Block | null => readBlock({ v: 3, id: "blk_1", pageId: "pg_1", type: "graph", links: [{ relation: "graphs", blockId: "blk_0" }], metadata: { name: "1" }, createdAt: 1, updatedAt: 2, content });
  const content = {
    expressions: [
      { id: "expr_1", latex: "y=x^2", color: "red", visible: true, isMarked: true },
      { id: "expr_2", latex: "y=\\sin(x)", color: "graphite", visible: false },
    ],
    viewport: { xMin: -2, xMax: 4, yMin: -1, yMax: 5 },
    settings: { showGrid: false, showAxes: false, showLabels: true, equalScale: false, height: 500 },
  };
  it("keep their curves, colours, view, settings, links and name", () => {
    const block = old(content)!;
    expect(block).toMatchObject({ id: "blk_1", links: [{ blockId: "blk_0" }], metadata: { name: "1" } });
    expect(contentOf(block)).toMatchObject({
      items: [{ id: "expr_1", latex: "y=x^2", color: "orange", isHidden: false, hasLabel: true }, { id: "expr_2", latex: "y=\\sin(x)", color: "graphite", isHidden: true, hasLabel: false }],
      view: { x: [-2, 4], y: [-1, 5] }, home: { x: [-2, 4], y: [-1, 5] },
      settings: { grid: "none", hasAxes: false, hasNumbers: true, isLocked: false, theme: "light" }, height: 500,
    });
  });
  it("are the same graph every time they are read", () => expect(old(content)).toEqual(old(structuredClone(content))));
  it("are kept as they were found if they can't be read", () => {
    const block = old({ expressions: "gone" })!;
    expect(block.type).toBe("unreadable");
    expect(block).toMatchObject({ content: { record: { v: 3, content: { expressions: "gone" } } } });
  });
});

describe("graphs kept outside notebooks", () => {
  const row = (id: string, given: object = {}) => ({
    id, version: 1, title: "", createdAt: 10, updatedAt: 20, items: [newExpression({ id: `${id}_a`, latex: "y=ax" }), newExpression({ id: `${id}_b`, latex: "a=2", fields: { min: "0", max: "5" } })],
    view: { x: [-3, 3], y: [-2, 2] }, home: { x: [-3, 3], y: [-2, 2] }, space: {}, settings: { theme: "dark", isDegrees: true }, seed: 7, ...given,
  });
  const put = (name: string, ...rows: object[]) => table(name, "graphs", (t) => t.bulkPut(rows));
  const rest = (name: string) => table(name, "graphs", (t) => t.toArray());

  it("become a page each of a notebook, with everything they held", async () => {
    const { name, repository } = await open();
    await put(name, row("gr_1", { title: "Waves", createdAt: 10 }), row("gr_2", { createdAt: 30 }));
    expect(await repository.adoptGraphs()).toBe(2);
    expect(await rest(name)).toEqual([]);

    const { ws } = await open(name);
    const book = ws.state.notebooks[GRAPHS_NOTEBOOK_ID]!;
    expect(book.title).toBe("Graphs");
    // The newest is first, as it was.
    expect(book.pageIds).toEqual([pageOfGraph("gr_2"), pageOfGraph("gr_1")]);
    expect(ws.state.pages[pageOfGraph("gr_1")]!.title).toBe("Waves");
    await ws.loadPage(pageOfGraph("gr_1"));
    const [id] = ws.state.pages[pageOfGraph("gr_1")]!.blockIds;
    expect(contentOf(ws.state.blocks[id!])).toMatchObject({
      title: "Waves", items: [{ latex: "y=ax" }, { latex: "a=2", fields: { min: "0", max: "5" } }], view: { x: [-3, 3], y: [-2, 2] }, seed: 7,
      // Dark was what they all were unless it was changed. A page is white.
      settings: { isDegrees: true, theme: "light" },
    });
  });
  it("are only moved once", async () => {
    const { name, repository } = await open();
    await put(name, row("gr_1"));
    await repository.adoptGraphs();
    expect(await repository.adoptGraphs()).toBe(0);
    expect((await repository.loadWorkspace()).pages).toHaveLength(1);
  });
  it("join those that were moved before, even after one of them was changed", async () => {
    const { name, repository, ws } = await open();
    await put(name, row("gr_1"));
    await repository.adoptGraphs();
    const pageId = pageOfGraph("gr_1");
    const before = (await repository.loadBlocks(pageId))[0]!;
    // An older copy of MathLab, still open in another tab, saves the graph once more.
    await put(name, row("gr_1", { title: "Again" }));
    expect(await repository.adoptGraphs()).toBe(1);
    expect(await repository.loadBlocks(pageId)).toEqual([before]);
    await ws.refresh();
    expect(ws.state.notebooks[GRAPHS_NOTEBOOK_ID]!.pageIds).toHaveLength(2);
  });
  it("are left where they are if they can't be read, and counted", async () => {
    const { name, repository } = await open();
    await put(name, { id: "gr_bad", version: 99, updatedAt: 1 }, row("gr_1"));
    expect(await repository.adoptGraphs()).toBe(1);
    expect(await rest(name)).toEqual([{ id: "gr_bad", version: 99, updatedAt: 1 }]);
    expect((await repository.loadWorkspace()).skipped).toBe(1);
  });
  it("are kept as well as moved if a line of them can't be read", async () => {
    const { name, repository } = await open();
    const damaged = row("gr_1", { items: [newExpression({ latex: "y=x" }), { type: "unknown", precious: true }] });
    await put(name, damaged);
    expect(await repository.adoptGraphs()).toBe(1);
    expect(await rest(name)).toEqual([expect.objectContaining({ items: damaged.items })]);
    expect(await repository.adoptGraphs()).toBe(0);
    expect((await repository.loadWorkspace()).skipped).toBe(0);
  });
  it("stay where they are if they can't all be moved", async () => {
    const { name, repository } = await open();
    await put(name, row("gr_1"));
    // The last thing to be written, once the graph has already been taken from where it was.
    const failing = vi.spyOn(repository["db"].notebooks, "put").mockImplementationOnce(() => { throw new Error("The disk is full"); });
    await expect(repository.adoptGraphs()).rejects.toThrow("The disk is full");
    failing.mockRestore();
    expect(await rest(name)).toHaveLength(1);
    expect((await repository.loadWorkspace()).pages).toEqual([]);
    expect(await repository.adoptGraphs()).toBe(1);
  });
  it("include what a closed tab had not saved, unless what is stored is newer", async () => {
    const { name, repository } = await open();
    await put(name, row("gr_1", { title: "Stored", updatedAt: 100 }));
    const kept = new Map([["mathlab:graph:gr_1", JSON.stringify(row("gr_1", { title: "Older", updatedAt: 50 }))], ["mathlab:graph:gr_2", JSON.stringify(row("gr_2", { title: "Unsaved" }))], ["mathlab:graph:gr_3", "{"], ["mathlab:journal:x", "{}"]]);
    const storage = { get length() { return kept.size; }, key: (i: number) => [...kept.keys()][i] ?? null, getItem: (key: string) => kept.get(key) ?? null, removeItem: (key: string) => void kept.delete(key) } as unknown as Storage;
    await expect(adoptGraphs(storage, () => Promise.reject(new Error("Blocked")))).rejects.toThrow("Blocked");
    expect(kept.size).toBe(4);
    expect(await adoptGraphs(storage, (unsaved) => repository.adoptGraphs(unsaved))).toBe(2);
    expect((await repository.loadWorkspace()).pages.map((p) => p.title).sort()).toEqual(["Stored", "Unsaved"]);
    expect([...kept.keys()]).toEqual(["mathlab:graph:gr_3", "mathlab:journal:x"]);
  });
});

describe("several graphs on a page", () => {
  it("are saved apart, with everything about each, and copied without being joined", async () => {
    const { name, ws } = await open();
    const { pageId } = ws.createNotebook();
    const [a, b] = [ws.insertBlock(pageId, { type: "graph" })!, ws.insertBlock(pageId, { type: "graph" })!];
    const items = [newExpression({ latex: "y=ax", color: "rose", isHidden: true }), newExpression({ latex: "a=2.5", fields: { min: "0", max: "5", step: "0.5" }, motion: { speed: 2, mode: "loop", isReversed: true } })];
    const { settings } = contentOf(ws.state.blocks[a]);
    ws.updateBlock(a, "graph", { items, view: { x: [0, 1], y: [2, 3] }, settings: { ...settings, isDegrees: true, xLabel: "Time", xStep: "\\pi/2" }, title: "First", height: 640, hasList: false });
    const copy = ws.duplicateBlock(a)!;
    ws.updateBlock(copy, "graph", { title: "Copy" });
    ws.moveBlock(b, 0);
    await ws.autosaver.flush();

    const { ws: again } = await open(name);
    await again.loadPage(pageId);
    expect(again.state.pages[pageId]!.blockIds).toEqual([b, a, copy]);
    expect(contentOf(again.state.blocks[a])).toEqual({ ...contentOf(ws.state.blocks[a]), items, title: "First" });
    expect(contentOf(again.state.blocks[b])).toEqual(contentOf(ws.state.blocks[b]));
    expect(contentOf(again.state.blocks[copy]).items.map((i) => i.id)).not.toEqual(items.map((i) => i.id));
    again.deleteBlock(a);
    await again.autosaver.flush();
    const { ws: last } = await open(name);
    await last.loadPage(pageId);
    expect(last.state.pages[pageId]!.blockIds).toEqual([b, copy]);
  });
  it("hold nothing that can't be stored", async () => {
    const { ws } = await open();
    const { pageId } = ws.createNotebook();
    const id = ws.insertBlock(pageId, { type: "graph" })!;
    const block = ws.state.blocks[id] as BlockOf<"graph">;
    expect(JSON.parse(JSON.stringify(block))).toEqual(block);
    expect(parseBatch(JSON.stringify({ notebooks: [], pages: [], blocks: [block], deletedNotebooks: [], deletedPages: [], deletedBlocks: [] }))!.blocks).toEqual([block]);
  });
  it("say which line is chosen while they are open, and are all saved when the page goes", () => {
    const [save, other] = [vi.fn(), vi.fn()];
    const close = addOpenGraph("blk_a", { selected: () => "gi_1", save });
    const closeOther = addOpenGraph("blk_b", { selected: () => null, save: other });
    expect([selectedLine("blk_a"), selectedLine("blk_b"), selectedLine("blk_c")]).toEqual(["gi_1", null, null]);
    saveOpenGraphs();
    expect([save, other].map((f) => f.mock.calls.length)).toEqual([1, 1]);
    // Put back on the page before the one that was there is taken off it, as when a block is dragged.
    const closeAgain = addOpenGraph("blk_a", { selected: () => "gi_2", save });
    close();
    expect(selectedLine("blk_a")).toBe("gi_2");
    closeAgain();
    closeOther();
    expect(selectedLine("blk_a")).toBeNull();
  });
});

describe("a graph's own undoing and the page's", () => {
  it("agree on what has been taken back", () => {
    const ws = new Workspace({ repository: new IndexedDbRepository(`graphs-${(count += 1)}`) });
    const steps = new UndoStack(ws, vi.fn());
    const id = ws.insertBlock(ws.createNotebook().pageId, { type: "graph" })!;
    const write = (latex: string) => ws.updateBlock(id, "graph", { items: [newExpression({ id: "a", latex })] });
    write("y=1");
    steps.change(id, "Moved", () => write("y=2"));
    // The graph takes its own change back, and does it again.
    write("y=1");
    steps.follow(id);
    expect(steps.store.getState()).toMatchObject({ done: [], undone: [{ label: "Moved" }] });
    write("y=2");
    steps.follow(id);
    expect(steps.store.getState()).toMatchObject({ done: [{ label: "Moved" }], undone: [] });
    write("y=3");
    steps.follow(id);
    expect(steps.store.getState().done).toHaveLength(1);
  });
});
