import "fake-indexeddb/auto";
import Dexie from "dexie";
import { describe, expect, it, vi } from "vitest";
import { Draft } from "@/lib/diagram/edit";
import { newDiagram } from "@/lib/diagram/model";
import { newExpression } from "@/lib/grapher/project/model";
import { createWorkspaceApi } from "@/lib/notebook/workspace-api";
import type { Block, BlockOf } from "@/lib/notebook/model";
import { createJournal, replayJournals } from "@/lib/persistence/journal";
import { migrateRecord } from "@/lib/persistence/records";
import { IndexedDbRepository, type WriteBatch } from "@/lib/persistence/repository";
import { Workspace } from "@/lib/store/workspace";

let count = 0;
const dbName = () => `test-${(count += 1)}`;

async function open(name: string, extra = {}) {
  const repository = new IndexedDbRepository(name);
  const ws = new Workspace({ repository, debounceMs: 5, retryMs: 20, ...extra });
  await ws.load();
  return { ws, repository };
}

/** Writes straight to the database, as a damaged or foreign record would be. */
async function rawPut(name: string, table: string, rows: object[]) {
  const db = await new Dexie(name).open();
  await db.table(table).bulkPut(rows);
  db.close();
}

const emptyBatch: WriteBatch = {
  notebooks: [], pages: [], blocks: [], deletedNotebooks: [], deletedPages: [], deletedBlocks: [], settings: null,
};

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() { return this.map.size; }
  clear() { this.map.clear(); }
  getItem(key: string) { return this.map.get(key) ?? null; }
  key(i: number) { return [...this.map.keys()][i] ?? null; }
  removeItem(key: string) { this.map.delete(key); }
  setItem(key: string, value: string) { this.map.set(key, value); }
}

describe("saving and restoring", () => {
  it("restores every block type, order, graph settings and ids after reopening", async () => {
    const name = dbName();
    const { ws } = await open(name);
    const { notebookId, pageId } = ws.createNotebook("Limits");
    ws.updatePage(pageId, { title: "Page A", description: "About" });
    const heading = ws.insertBlock(pageId, { type: "heading", content: { text: "H", level: 1 } })!;
    const eq = ws.insertBlock(pageId, { type: "equation", content: { latex: "\\frac{1}{2}" } })!;
    const calc = ws.insertBlock(pageId, { type: "calculation" })!;
    const text = ws.insertBlock(pageId, { type: "text" })!;
    const note = ws.insertBlock(pageId, { type: "note" })!;
    const diagram = ws.insertBlock(pageId, { type: "diagram" })!;
    const draft = new Draft(newDiagram());
    const rectangle = draft.polygon([[0, 0], [4, 0], [4, 3], [0, 3]], "rectangle");
    draft.add({ kind: "region", inside: [rectangle], outside: [], style: { fill: "blue" } });
    ws.updateBlock(diagram, "diagram", { title: "Sketch", objects: draft.objects, constraints: draft.constraints, view: { x: 1, y: 2, scale: 30 } });
    const graph = ws.insertBlock(pageId, { type: "graph" }, 0)!;
    ws.updateBlock(graph, "graph", { view: { x: [-1, 2], y: [-3, 4] }, items: [newExpression({ latex: "y=ax", color: "rose" }), newExpression({ latex: "a=2", fields: { min: "0", max: "5", step: "0.5" }, motion: { speed: 2, mode: "loop", isReversed: true } })], hasList: false, height: 520 });
    ws.moveBlock(note, 1);
    await ws.autosaver.flush();
    expect(ws.state.save.status).toBe("saved");

    const { ws: again } = await open(name);
    await again.loadPage(pageId);
    expect(again.state.notebooks[notebookId]?.title).toBe("Limits");
    expect(again.state.pages[pageId]).toEqual(ws.state.pages[pageId]);
    expect(again.state.pages[pageId]?.blockIds).toEqual([graph, note, heading, eq, calc, text, diagram]);
    expect(again.state.blocks).toEqual(ws.state.blocks);
  });

  it("keeps notebooks separate and cascades deletion to unopened pages", async () => {
    const name = dbName();
    const { ws } = await open(name);
    const a = ws.createNotebook("A");
    const b = ws.createNotebook("B");
    ws.insertBlock(a.pageId, { type: "equation", content: { latex: "a" } });
    const kept = ws.insertBlock(b.pageId, { type: "equation", content: { latex: "b" } })!;
    await ws.autosaver.flush();

    const { ws: second, repository } = await open(name);
    second.deleteNotebook(a.notebookId);
    await second.autosaver.flush();
    expect(await repository.loadBlocks(a.pageId)).toEqual([]);
    expect((await repository.loadBlocks(b.pageId)).map((x) => x.id)).toEqual([kept]);
    expect((await repository.loadWorkspace()).notebooks.map((n) => n.title)).toEqual(["B"]);
  });

  it("replaces the last page of a notebook instead of leaving it empty", async () => {
    const { ws } = await open(dbName());
    const { notebookId, pageId } = ws.createNotebook();
    const next = ws.deletePage(pageId);
    expect(next).not.toBe(pageId);
    expect(ws.state.notebooks[notebookId]?.pageIds).toEqual([next]);
  });

  it("restores a deleted block in place with the same id", async () => {
    const { ws } = await open(dbName());
    const { pageId } = ws.createNotebook();
    const ids = [1, 2, 3].map((n) => ws.insertBlock(pageId, { type: "equation", content: { latex: `${n}` } })!);
    const deleted = ws.deleteBlock(ids[1]!)!;
    expect(ws.state.pages[pageId]?.blockIds).toEqual([ids[0], ids[2]]);
    ws.restoreBlock(deleted);
    expect(ws.state.pages[pageId]?.blockIds).toEqual(ids);
  });

  it("gives duplicates new identities, including graph expressions", async () => {
    const { ws } = await open(dbName());
    const { pageId } = ws.createNotebook();
    const id = ws.insertBlock(pageId, { type: "graph" })!;
    ws.setBlockMetadata(id, { name: "1" });
    const copy = ws.duplicateBlock(id)!;
    expect(ws.state.blocks[id]!.metadata.name).toBe("1");
    // Two equations can't both be equation one.
    expect(ws.state.blocks[copy]!.metadata.name).toBeUndefined();
    const [a, b] = [ws.state.blocks[id], ws.state.blocks[copy]] as BlockOf<"graph">[];
    expect(copy).not.toBe(id);
    expect(b!.content.items[0]!.id).not.toBe(a!.content.items[0]!.id);
    ws.updateBlock(copy, "graph", { view: { x: [0, 1], y: [0, 1] } });
    expect((ws.state.blocks[id] as BlockOf<"graph">).content.view.x[0]).toBe(-10);
  });
});

describe("autosave", () => {
  it("batches rapid edits into few writes", async () => {
    const { ws, repository } = await open(dbName(), { debounceMs: 20 });
    const { pageId } = ws.createNotebook();
    const id = ws.insertBlock(pageId, { type: "equation" })!;
    await ws.autosaver.flush();
    const write = vi.spyOn(repository, "write");
    for (let i = 0; i < 50; i += 1) ws.updateBlock(id, "equation", { latex: `${i}` });
    expect(ws.state.save.status).toBe("saving");
    await vi.waitFor(() => expect(ws.state.save.status).toBe("saved"));
    expect(write).toHaveBeenCalledTimes(1);
    expect(write.mock.calls[0]![0].blocks[0]).toMatchObject({ content: { latex: "49" } });
  });

  it("never reports saved while a write is failing, then recovers", async () => {
    const { ws, repository } = await open(dbName());
    const write = vi.spyOn(repository, "write").mockRejectedValueOnce(new Error("disk"));
    const seen: string[] = [];
    ws.store.subscribe((s, prev) => s.save !== prev.save && seen.push(s.save.status));
    const { notebookId } = ws.createNotebook("Kept");
    await vi.waitFor(() => expect(ws.state.save.status).toBe("saved"));
    expect(seen).toEqual(["saving", "error", "saving", "saved"]);
    expect(write).toHaveBeenCalledTimes(2);
    expect((await repository.loadWorkspace()).notebooks.map((n) => n.id)).toEqual([notebookId]);
  });

  it("does not lose an edit made while a save is in progress", async () => {
    const { ws, repository } = await open(dbName());
    const { pageId } = ws.createNotebook();
    const id = ws.insertBlock(pageId, { type: "equation", content: { latex: "old" } })!;
    const first = ws.autosaver.flush();
    ws.updateBlock(id, "equation", { latex: "new" });
    await first;
    expect(ws.autosaver.hasUnsaved).toBe(true);
    await ws.autosaver.flush();
    expect((await repository.loadBlocks(pageId))[0]).toMatchObject({ content: { latex: "new" } });
  });
});

describe("interrupted sessions", () => {
  it("recovers changes whose write never finished", async () => {
    const name = dbName();
    const storage = new MemoryStorage();
    const { ws, repository } = await open(name, { journal: createJournal(storage, "tab"), debounceMs: 60_000 });
    vi.spyOn(repository, "write").mockReturnValue(new Promise(() => {}));
    const { pageId } = ws.createNotebook("Interrupted");
    ws.insertBlock(pageId, { type: "equation", content: { latex: "x" } });
    ws.autosaver.protect();
    expect(storage.length).toBe(1);

    const fresh = new IndexedDbRepository(name);
    expect(await replayJournals(storage, (b) => fresh.replay(b))).toBe(1);
    expect(storage.length).toBe(0);
    expect((await fresh.loadBlocks(pageId))[0]).toMatchObject({ content: { latex: "x" } });
  });

  it("does not let an old journal overwrite newer work", async () => {
    const { ws, repository } = await open(dbName());
    const { notebookId } = ws.createNotebook("Newer");
    await ws.autosaver.flush();
    await repository.replay({ ...emptyBatch, notebooks: [{ id: notebookId, title: "Older", updatedAt: 1 }] });
    expect((await repository.loadWorkspace()).notebooks[0]?.title).toBe("Newer");
  });

  it("discards a corrupt journal without failing", async () => {
    const storage = new MemoryStorage();
    storage.setItem("mathlab:journal:x", "{not json");
    storage.setItem("unrelated", "keep");
    expect(await replayJournals(storage, async () => {})).toBe(0);
    expect(storage.getItem("unrelated")).toBe("keep");
    expect(storage.length).toBe(1);
  });
});

describe("damaged data", () => {
  it("shows unreadable blocks as such and writes them back untouched", async () => {
    const name = dbName();
    const { ws } = await open(name);
    const { pageId } = ws.createNotebook();
    await ws.autosaver.flush();
    const future = { id: "blk_f", pageId, type: "hologram", v: 1, createdAt: 1, updatedAt: 1, content: { z: 1 } };
    const newer = { id: "blk_n", pageId, type: "text", v: 99, createdAt: 2, updatedAt: 1, content: {} };
    const broken = { id: "blk_b", pageId, type: "equation", v: 1, createdAt: 3, updatedAt: 1, content: { latex: 5 } };
    await rawPut(name, "blocks", [future, newer, broken]);

    const { ws: again, repository } = await open(name);
    await again.loadPage(pageId);
    expect(again.state.pages[pageId]?.blockIds).toEqual(["blk_f", "blk_n", "blk_b"]);
    expect(Object.values(again.state.blocks).map((b: Block) => b.type)).toEqual(Array(3).fill("unreadable"));
    const deleted = again.deleteBlock("blk_f")!;
    await again.autosaver.flush();
    again.restoreBlock(deleted);
    await again.autosaver.flush();
    const db = await new Dexie(name).open();
    expect(await db.table("blocks").get("blk_f")).toEqual(future);
    db.close();
    expect(await repository.loadBlocks(pageId)).toHaveLength(3);
  });

  it("repairs dangling references and re-homes orphans", async () => {
    const name = dbName();
    const { ws } = await open(name);
    const { notebookId, pageId } = ws.createNotebook("N");
    await ws.autosaver.flush();
    await rawPut(name, "notebooks", [{ id: notebookId, title: "N", pageIds: ["gone", pageId, pageId], v: 1 }]);
    await rawPut(name, "pages", [{ id: "pg_orphan", notebookId: "nb_gone", title: "Lost", blockIds: ["nope"], v: 1 }]);
    const { ws: again } = await open(name);
    expect(again.state.notebooks[notebookId]?.pageIds).toEqual([pageId]);
    expect(again.state.pages.pg_orphan?.notebookId).toBe("nb_recovered");
    await again.loadPage("pg_orphan");
    expect(again.state.pages.pg_orphan?.blockIds).toEqual([]);
  });

  it("falls back field by field when a graph's settings are invalid", async () => {
    const name = dbName();
    const { ws } = await open(name);
    const { pageId } = ws.createNotebook();
    await ws.autosaver.flush();
    await rawPut(name, "blocks", [{
      id: "blk_g", pageId, type: "graph", v: 1,
      content: { expressions: [{ id: "e", latex: "y=x" }], viewport: { xMin: 5, xMax: 1, yMin: 0, yMax: 1 }, settings: { height: 1e9 } },
    }]);
    const { ws: again } = await open(name);
    await again.loadPage(pageId);
    const graph = again.state.blocks.blk_g as BlockOf<"graph">;
    expect(graph.type).toBe("graph");
    expect(graph.content.items[0]).toMatchObject({ id: "e", latex: "y=x", color: "blue", isHidden: false });
    expect(graph.content.view.x[0]).toBe(-10);
    expect(graph.content.height).toBe(380);
  });

  it("puts right a diagram’s settings, and never drops something on it that it doesn’t know", async () => {
    const name = dbName();
    const { ws } = await open(name);
    const { pageId } = ws.createNotebook();
    const id = ws.insertBlock(pageId, { type: "diagram" })!;
    await ws.autosaver.flush();
    const { objects } = (() => { const draft = new Draft(newDiagram()); draft.polygon([[0, 0], [4, 0], [4, 3]]); return draft; })();
    const reopened = async (change: object) => {
      const db = await new Dexie(name).open();
      const record = (await db.table("blocks").get(id)) as { content: object };
      await db.table("blocks").put({ ...record, content: { ...record.content, ...change } });
      db.close();
      const { ws: again } = await open(name);
      await again.loadPage(pageId);
      return again.state.blocks[id]!;
    };
    expect(await reopened({ objects, settings: "none", view: { x: "a", y: 0, scale: -1 } })).toMatchObject({ type: "diagram", content: { objects, settings: newDiagram().settings, view: newDiagram().view } });
    expect(await reopened({ objects: [...objects, { id: "n99", kind: "hologram", name: "", labels: {} }] })).toMatchObject({ type: "unreadable", content: { record: { content: { objects: { length: 5 } } } } });
  });

  it("runs migrations in order", () => {
    const migrations = {
      1: (r: Record<string, unknown>) => ({ ...r, a: 1 }),
      2: (r: Record<string, unknown>) => ({ ...r, b: Number(r.a) + 1 }),
    };
    expect(migrateRecord({ v: 1 }, "block", migrations, 3)).toMatchObject({ a: 1, b: 2 });
    expect(() => migrateRecord({ v: 4 }, "block", migrations, 3)).toThrow(/newer version/);
  });
});

describe("several tabs", () => {
  it("takes in another tab's work but keeps local unsaved edits", async () => {
    const name = dbName();
    const { ws: a } = await open(name, { debounceMs: 60_000 });
    const { pageId } = a.createNotebook();
    const x = a.insertBlock(pageId, { type: "equation", content: { latex: "x" } })!;
    const y = a.insertBlock(pageId, { type: "equation", content: { latex: "y" } })!;
    await a.autosaver.flush();
    const { ws: b } = await open(name, { debounceMs: 60_000 });
    await b.loadPage(pageId);
    b.updateBlock(x, "equation", { latex: "from b" });
    await b.autosaver.flush();
    a.updateBlock(y, "equation", { latex: "unsaved in a" });
    await a.refresh();
    expect(a.state.blocks[x]).toMatchObject({ content: { latex: "from b" } });
    expect(a.state.blocks[y]).toMatchObject({ content: { latex: "unsaved in a" } });
  });
});

describe("workspace API", () => {
  it("reads and edits by id, validates input and follows links", async () => {
    const { ws } = await open(dbName());
    const api = createWorkspaceApi(ws);
    const { pageId } = ws.createNotebook();
    const eq = await api.addBlock(pageId, { type: "equation", content: { latex: "y=x^2" } });
    const last = await api.addBlock(pageId, { type: "heading", content: { text: "End", level: 2 } });
    const graph = await api.addBlock(
      pageId,
      { type: "graph", links: [{ relation: "graphs", blockId: eq }] },
      { afterBlockId: eq },
    );
    expect((await api.getPage(pageId))?.page.blockIds).toEqual([eq, graph, last]);
    expect(await api.getExpressions(pageId)).toEqual([{ blockId: eq, role: "equation", latex: "y=x^2" }]);
    expect(api.getRelatedBlocks(eq).referencedBy.map((b) => b.id)).toEqual([graph]);
    api.updateBlock(eq, "equation", { latex: "y=x^3" });
    expect(await api.getPlainText(pageId)).toContain("y=x^3");
    expect(() => api.updateBlock(eq, "equation", { latex: 3 as unknown as string })).toThrow(/Invalid/);
    api.deleteBlock(eq);
    expect(api.getBlock(eq)).toBeNull();
    expect(api.getRelatedBlocks(graph).references).toEqual([]);
  });
});
