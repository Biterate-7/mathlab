import "fake-indexeddb/auto";
import Dexie from "dexie";
import { describe, expect, it } from "vitest";
import { Draft } from "@/lib/diagram/edit";
import { newDiagram } from "@/lib/diagram/model";
import { newExpression } from "@/lib/grapher/project/model";
import { newVisualisation } from "@/lib/notebook/figure-definitions";
import type { FigureOf } from "@/lib/notebook/figures";
import type { BlockOf } from "@/lib/notebook/model";
import { IndexedDbRepository } from "@/lib/persistence/repository";
import { Workspace } from "@/lib/store/workspace";
import { diffContents, isUnchanged, summarise } from "@/lib/versions/diff";
import { History } from "@/lib/versions/history";

let count = 0;
async function open(name = `versions-${(count += 1)}`) {
  const repository = new IndexedDbRepository(name);
  const ws = new Workspace({ repository, debounceMs: 5, retryMs: 20 });
  await ws.load();
  return { name, ws, repository, history: new History({ repository, workspace: ws }) };
}
async function raw<T>(name: string, run: (db: Dexie) => Promise<T>): Promise<T> {
  const db = await new Dexie(name).open();
  const result = await run(db);
  db.close();
  return result;
}
async function sample() {
  const book = await open();
  const { notebookId, pageId } = book.ws.createNotebook("Calculus");
  book.ws.updatePage(pageId, { title: "Areas" });
  const eq = book.ws.insertBlock(pageId, { type: "equation", content: { latex: "x^2" } })!;
  const fig = book.ws.insertBlock(pageId, { type: "visualisation", content: newVisualisation("solid"), links: [{ relation: "visualises", blockId: eq }] })!;
  const graph = book.ws.insertBlock(pageId, { type: "graph" })!;
  return { ...book, notebookId, pageId, eq, fig, graph };
}
const latexOf = (ws: Workspace, id: string) => (ws.state.blocks[id] as BlockOf<"equation"> | undefined)?.content.latex;

describe("commits", () => {
  it("keeps everything, names its parent, and lists newest first", async () => {
    const { history, ws, notebookId, pageId, eq } = await sample();
    const first = await history.commit(notebookId, "  Start ", "Before the lecture");
    expect(first).toMatchObject({ name: "Start", description: "Before the lecture", kind: "manual", parentId: null, changes: null, pages: 1, blocks: 3 });
    ws.updateBlock(eq, "equation", { latex: "x^3" });
    ws.insertBlock(pageId, { type: "heading", content: { text: "New", level: 2 } });
    const second = await history.commit(notebookId, "Cubed");
    expect(second).toMatchObject({ parentId: first.id, changes: { added: 1, changed: 1, removed: 0, moved: 0 } });
    expect(summarise(second.changes!)).toBe("1 block added, 1 changed");
    expect((await history.list(notebookId)).commits.map((c) => c.id)).toEqual([second.id, first.id]);
    const { notebook, pages } = await history.contentsOf(first.id);
    expect(notebook.title).toBe("Calculus");
    expect(pages[0]!.page.title).toBe("Areas");
    expect(pages[0]!.blocks.map((b) => b.type)).toEqual(["equation", "visualisation", "graph"]);
    expect(pages[0]!.blocks[1]!.links).toEqual([{ relation: "visualises", blockId: eq }]);
  });
  it("includes an edit made a moment before, on a page that isn’t open too", async () => {
    const { history, ws, name, notebookId, eq } = await sample();
    ws.updateBlock(eq, "equation", { latex: "\\sin(x)" });
    await history.commit(notebookId, "Now");
    const again = await open(name);
    const { commits } = await again.history.list(notebookId);
    expect((await again.history.contentsOf(commits[0]!.id)).pages[0]!.blocks[0]).toMatchObject({ content: { latex: "\\sin(x)" } });
    // Nothing has been opened in this tab, and the commit is still complete.
    expect(await again.history.commit(notebookId, "Unopened")).toMatchObject({ blocks: 3, changes: { added: 0, removed: 0, changed: 0, moved: 0 } });
  });
  it("needs a name, and stops if the latest work can’t be saved", async () => {
    const { history, ws, repository, notebookId, eq } = await sample();
    await expect(history.commit(notebookId, " ")).rejects.toThrow("name");
    await ws.autosaver.flush();
    repository.write = () => Promise.reject(new Error("full"));
    ws.updateBlock(eq, "equation", { latex: "y" });
    await expect(history.commit(notebookId, "Lost?")).rejects.toThrow("haven’t been saved");
    expect((await history.list(notebookId)).commits).toEqual([]);
    ws.autosaver.dispose();
  });
  it("never changes a snapshot, whatever happens to the notebook", async () => {
    const { history, ws, name, notebookId, eq, fig } = await sample();
    const commit = await history.commit(notebookId, "Fixed");
    const before = await raw(name, async (db) => JSON.stringify([await db.table("commits").get(commit.id), await db.table("snapshots").get(commit.id)]));
    ws.updateBlock(eq, "equation", { latex: "changed" });
    ws.deleteBlock(fig);
    await history.restore(commit.id);
    ws.updateBlock(eq, "equation", { latex: "again" });
    await history.commit(notebookId, "Later");
    const after = await raw(name, async (db) => JSON.stringify([await db.table("commits").get(commit.id), await db.table("snapshots").get(commit.id)]));
    expect(after).toBe(before);
  });
});

describe("restoring", () => {
  it("brings back contents, ids, order, links and settings, and keeps what was replaced", async () => {
    const { history, ws, name, notebookId, pageId, eq, fig, graph } = await sample();
    const first = await history.commit(notebookId, "Good");
    const original = ws.state.pages[pageId]!.blockIds;
    ws.updateBlock(eq, "equation", { latex: "wrong" });
    ws.deleteBlock(graph);
    const { figure } = (ws.state.blocks[fig] as BlockOf<"visualisation">).content;
    ws.updateBlock(fig, "visualisation", { figure: { ...(figure as FigureOf<"solid">), radius: 9 } });
    const extra = ws.createPage(notebookId, "Extra")!;
    const { commit, safety } = await history.restore(first.id);
    expect(commit).toMatchObject({ kind: "restored", restoredFrom: first.id, parentId: safety!.id });
    expect(safety).toMatchObject({ kind: "safety", parentId: first.id });

    for (const book of [ws, (await open(name)).ws]) {
      await book.loadPage(pageId);
      expect(book.state.notebooks[notebookId]!.pageIds).toEqual([pageId]);
      expect(book.state.pages[extra]).toBeUndefined();
      expect(book.state.pages[pageId]!.blockIds).toEqual(original);
      expect(latexOf(book, eq)).toBe("x^2");
      expect(book.state.blocks[fig]).toMatchObject({ links: [{ relation: "visualises", blockId: eq }], content: { figure: { radius: (figure as FigureOf<"solid">).radius } } });
      expect(book.state.blocks[graph]?.type).toBe("graph");
    }
    // The work that was replaced can be brought back in turn.
    await history.restore(safety!.id);
    expect(latexOf(ws, eq)).toBe("wrong");
    expect(ws.state.pages[extra]?.title).toBe("Extra");
    // It was unchanged since the last commit, so no second copy was needed.
    expect((await history.list(notebookId)).commits.map((c) => c.kind)).toEqual(["restored", "restored", "safety", "manual"]);
  });
  it("goes on saving normally afterwards", async () => {
    const { history, ws, name, notebookId, pageId, eq } = await sample();
    const first = await history.commit(notebookId, "Good");
    ws.updateBlock(eq, "equation", { latex: "b" });
    await history.restore(first.id);
    ws.updateBlock(eq, "equation", { latex: "c" });
    await ws.autosaver.flush();
    const again = await open(name);
    await again.ws.loadPage(pageId);
    expect(latexOf(again.ws, eq)).toBe("c");
  });
  it("refuses a damaged snapshot and leaves the notebook alone", async () => {
    const { history, ws, name, notebookId, eq } = await sample();
    const first = await history.commit(notebookId, "Good");
    ws.updateBlock(eq, "equation", { latex: "now" });
    await ws.autosaver.flush();
    await raw(name, async (db) => {
      const row = await db.table("snapshots").get(first.id);
      row.blocks[0].content.latex = "tampered";
      await db.table("snapshots").put(row);
    });
    await expect(history.restore(first.id)).rejects.toThrow("damaged");
    await expect(history.contentsOf(first.id)).rejects.toThrow("damaged");
    expect(latexOf(ws, eq)).toBe("now");
    expect((await history.list(notebookId)).commits).toHaveLength(1);
    // New commits still work on top of it.
    expect(await history.commit(notebookId, "Next")).toMatchObject({ parentId: first.id, changes: null });
  });
  it("undoes everything if it is interrupted part way", async () => {
    const { history, ws, name, notebookId, eq } = await sample();
    const first = await history.commit(notebookId, "Good");
    ws.updateBlock(eq, "equation", { latex: "now" });
    await ws.autosaver.flush();
    const { repository } = await open(name);
    const db = (repository as unknown as { db: { blocks: { bulkPut: unknown } } }).db;
    db.blocks.bulkPut = () => Dexie.Promise.reject(new Error("interrupted"));
    await expect(repository.restore(first.id)).rejects.toThrow("interrupted");
    const { pages } = await history.current(notebookId);
    expect(pages[0]!.blocks[0]).toMatchObject({ content: { latex: "now" } });
    expect((await history.list(notebookId)).commits).toHaveLength(1);
  });
  it("counts damaged entries, and goes when the notebook is deleted", async () => {
    const { history, ws, name, notebookId } = await sample();
    await history.commit(notebookId, "A");
    await raw(name, (db) => db.table("commits").put({ id: "cmt_bad", notebookId, name: 4 }));
    expect(await history.list(notebookId)).toMatchObject({ damaged: 1, commits: [{ name: "A" }] });
    const other = ws.createNotebook("Other").notebookId;
    await history.commit(other, "Kept");
    ws.deleteNotebook(notebookId);
    await ws.autosaver.flush();
    expect(await raw(name, async (db) => [await db.table("commits").count(), await db.table("snapshots").count()])).toEqual([1, 1]);
  });
});

describe("older databases", () => {
  it("opens one from before history existed, with every record as it was", async () => {
    const name = `versions-${(count += 1)}`;
    const old = new Dexie(name);
    old.version(1).stores({ notebooks: "id", pages: "id, notebookId", blocks: "id, pageId", settings: "key" });
    const at = { createdAt: 1, updatedAt: 1, metadata: {} };
    await old.table("notebooks").put({ ...at, v: 1, id: "nb_1", title: "Old", description: "", pageIds: ["pg_1"] });
    await old.table("pages").put({ ...at, v: 1, id: "pg_1", notebookId: "nb_1", title: "P", description: "", blockIds: ["blk_1", "blk_2"] });
    await old.table("blocks").bulkPut([
      { ...at, v: 1, id: "blk_1", pageId: "pg_1", links: [], type: "equation", content: { latex: "a" } },
      { ...at, v: 1, id: "blk_2", pageId: "pg_1", links: [], type: "from-the-future", content: { x: 1 } },
    ]);
    old.close();
    const { ws, history } = await open(name);
    await ws.loadPage("pg_1");
    expect(latexOf(ws, "blk_1")).toBe("a");
    const commit = await history.commit("nb_1", "First");
    ws.updateBlock("blk_1", "equation", { latex: "b" });
    await history.restore(commit.id);
    expect(latexOf(ws, "blk_1")).toBe("a");
    // A block this version can't read goes through history untouched.
    expect(await raw(name, (db) => db.table("blocks").get("blk_2"))).toMatchObject({ v: 1, type: "from-the-future", content: { x: 1 } });
  });
});

describe("comparing", () => {
  it("describes blocks added, removed, changed and moved, and nothing else", async () => {
    const { history, ws, notebookId, pageId, eq, fig, graph } = await sample();
    const note = ws.insertBlock(pageId, { type: "heading", content: { text: "Gone", level: 1 } })!;
    const before = await history.current(notebookId);
    expect(isUnchanged(diffContents(before, before))).toBe(true);
    ws.updateBlock(eq, "equation", { latex: "x^4" });
    const solid = ws.state.blocks[fig] as BlockOf<"visualisation">;
    ws.updateBlock(fig, "visualisation", { figure: { ...(solid.content.figure as FigureOf<"solid">), radius: 6 } });
    const plotted = ws.state.blocks[graph] as BlockOf<"graph">;
    ws.updateBlock(graph, "graph", { items: [newExpression({ ...plotted.content.items[0], type: "expression", latex: "y=x" })], view: { x: [0, 1], y: [0, 1] } });
    ws.moveBlock(graph, 0);
    ws.deleteBlock(note);
    const added = ws.insertBlock(pageId, { type: "text" })!;
    ws.updateNotebook(notebookId, { title: "Analysis" });
    const diff = diffContents(before, await history.current(notebookId));
    expect(diff.notebook).toEqual(["Renamed from “Calculus” to “Analysis”."]);
    const changes = Object.fromEntries(diff.pages[0]!.blocks.map((b) => [b.id, b]));
    expect(changes[eq]).toMatchObject({ change: "changed", details: ["Expression changed from $x^2$ to $x^4$."] });
    expect(changes[fig]).toMatchObject({ change: "changed", details: ["Radius changed from 2 to 6."] });
    expect(changes[graph]!.details).toEqual(["Line changed from nothing to $y=x$.", "The part of the graph shown was changed.", "Moved to another place on the page."]);
    expect(changes[note]!.change).toBe("removed");
    expect(changes[added]!.change).toBe("added");
    expect(diff.counts).toEqual({ added: 1, removed: 1, changed: 3, moved: 0 });
  });
  it("says what was drawn on a diagram, or taken off it", async () => {
    const { history, ws, notebookId, pageId } = await sample();
    const id = ws.insertBlock(pageId, { type: "diagram" })!;
    const states = [await history.current(notebookId)];
    const change = async (content: object) => {
      ws.updateBlock(id, "diagram", content);
      states.push(await history.current(notebookId));
      const [from, to] = states.slice(-2) as [(typeof states)[number], (typeof states)[number]];
      return diffContents(from, to).pages[0]!.blocks.find((b) => b.id === id)!.details;
    };
    const draft = new Draft(newDiagram());
    draft.polygon([[0, 0], [4, 0], [4, 3]]);
    expect(await change({ objects: draft.objects })).toEqual(["Added one triangle."]);
    expect(await change({ objects: draft.objects.map((o) => (o.name === "A" ? { ...o, at: { by: "free", x: -1, y: 0 } } : o)) })).toEqual(["What is drawn was changed."]);
    expect(await change({ settings: { ...newDiagram().settings, unit: "cm" }, view: { x: 1, y: 1, scale: 50 } })).toEqual(["Its grid, axes or units were changed.", "The part of it in view was changed."]);
    expect(await change({ objects: [] })).toEqual(["Removed one triangle."]);
  });
  it("counts one block moved to the end as one move", async () => {
    const { history, ws, notebookId, eq } = await sample();
    const before = await history.current(notebookId);
    ws.moveBlock(eq, 2);
    const { pages, counts } = diffContents(before, await history.current(notebookId));
    expect(pages[0]!.blocks.map((b) => [b.id, b.change])).toEqual([[eq, "moved"]]);
    expect(counts.moved).toBe(1);
  });
  it("sees pages added and removed", async () => {
    const { history, ws, notebookId, pageId } = await sample();
    const before = await history.current(notebookId);
    const extra = ws.createPage(notebookId, "B")!;
    ws.deletePage(pageId);
    const { pages, counts } = diffContents(before, await history.current(notebookId));
    expect(pages.map((p) => [p.id, p.change])).toEqual([[extra, "added"], [pageId, "removed"]]);
    expect(counts.removed).toBe(3);
  });
});
