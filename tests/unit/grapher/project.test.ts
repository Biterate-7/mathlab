import { afterEach, describe, expect, it, vi } from "vitest";
import { createGraphExpression } from "@/lib/notebook/block-definitions";
import { DEFAULT_GRAPH_SETTINGS } from "@/lib/notebook/model";
import type { StoredRecord } from "@/lib/persistence/records";
import { describeGraph } from "@/lib/grapher/project/describe";
import { diagramFrom, graphFromDiagram } from "@/lib/grapher/project/diagrams";
import { GraphLibrary, type GraphRepository } from "@/lib/grapher/project/library";
import { arranged, isConcealed, newColumn, newExpression, newGraph, readGraph, type Expression, type Graph, type Item } from "@/lib/grapher/project/model";
import { graphFromNotebook, notebookGraphOf } from "@/lib/grapher/project/notebook";
import { asNew, fileOf, fromFile, listText, packed, unpacked } from "@/lib/grapher/project/share";
import { GraphStore } from "@/lib/grapher/project/store";
import { curvesIn, shortName, STUDIES, studiesFor } from "@/lib/grapher/project/studies";
import { suggest } from "@/lib/grapher/project/suggest";
import { Session } from "@/lib/grapher/runtime/session";
import { pasteMany, readCells } from "@/components/grapher/commands";
import { addStudy } from "@/components/grapher/study-row";

const open: Session[] = [];
function start(lines: (string | Partial<Expression> | Item)[], given: Partial<Graph> = {}): Session {
  const items = lines.map((l, i) => (typeof l === "object" && "type" in l && l.type !== undefined ? (l as Item) : newExpression({ id: `i${i}`, ...(typeof l === "string" ? { latex: l } : l) })));
  const session = new Session(new GraphStore(newGraph({ items, view: { x: [-10, 10], y: [-10, 10] }, ...given })));
  session.setSize({ width: 1000, height: 1000 });
  open.push(session);
  return session;
}
const lines = (session: Session) => session.store.items.map((item) => (item.type === "expression" ? item.latex : item.type));
afterEach(() => {
  for (const session of open.splice(0)) session.dispose();
});

describe("editing and undoing", () => {
  it("undoes a run of typing in one go, and separate edits one at a time", () => {
    const { store } = start(["y=x"]);
    for (const latex of ["y=x+", "y=x+1", "y=x+12"]) store.update<Expression>("i0", { latex }, { tag: "i0/latex" });
    store.setSettings({ isDegrees: true });
    store.undo();
    expect([store.graph.settings.isDegrees, (store.item("i0") as Expression).latex]).toEqual([false, "y=x+12"]);
    store.undo();
    expect((store.item("i0") as Expression).latex).toBe("y=x");
    store.redo();
    expect((store.item("i0") as Expression).latex).toBe("y=x+12");
  });
  it("puts new lines after the one given, in its folder, and in place of an empty one", () => {
    const folder: Item = { type: "folder", id: "f", folder: null, title: "", isOpen: true, isHidden: false };
    const { store } = start([folder, { id: "a", latex: "y=1", folder: "f" }, { id: "b", latex: "" }]);
    store.add([newExpression({ id: "c", latex: "y=2" })], "a");
    expect(store.items.map((i) => [i.id, i.folder])).toEqual([["f", null], ["a", "f"], ["c", "f"], ["b", null]]);
    store.add([newExpression({ id: "d", latex: "y=3" })], "b");
    expect(store.items.map((i) => i.id)).toEqual(["f", "a", "c", "d"]);
    store.add([newExpression({ id: "e" })], "d");
    store.add([newExpression({ id: "g" })], "e");
    expect(store.items.map((i) => i.id)).toEqual(["f", "a", "c", "d", "e", "g"]);
  });
  it("hides and takes away what is in a folder along with it", () => {
    const folder: Item = { type: "folder", id: "f", folder: null, title: "", isOpen: true, isHidden: true };
    const { store } = start([folder, { id: "a", latex: "y=1", folder: "f" }, { id: "b", latex: "y=2" }]);
    expect(store.items.filter((i) => isConcealed(store.items, i)).map((i) => i.id)).toEqual(["f", "a"]);
    store.remove("f");
    expect(store.items.map((i) => i.id)).toEqual(["b"]);
    store.undo();
    store.remove("f", { keepsContents: true });
    expect(store.items.map((i) => [i.id, i.folder])).toEqual([["a", null], ["b", null]]);
  });
  it("mends folders that hold each other or are missing", () => {
    const folder = (id: string, inside: string | null): Item => ({ type: "folder", id, folder: inside, title: "", isOpen: true, isHidden: false });
    const mended = arranged([folder("a", "b"), folder("b", "a"), newExpression({ id: "c", folder: "gone" })]);
    expect(mended.map((i) => i.id).sort()).toEqual(["a", "b", "c"]);
    expect(mended.find((i) => i.id === "c")!.folder).toBeNull();
    expect(mended.some((i) => i.folder === null && i.type === "folder")).toBe(true);
  });
});

class Memory implements GraphRepository {
  readonly rows = new Map<string, StoredRecord>();
  isBroken = false;
  async allGraphs() { return [...this.rows.values()]; }
  async loadGraph(id: string) { return this.rows.get(id) ?? null; }
  async saveGraph(record: StoredRecord) {
    if (this.isBroken) throw new Error("The disk is full");
    this.rows.set(String(record.id), structuredClone(record));
    return true;
  }
  async deleteGraph(id: string) { this.rows.delete(id); }
}

describe("the library", () => {
  it("saves a graph as it changes, and opens it as it was", async () => {
    const repository = new Memory();
    const library = new GraphLibrary({ repository, delayMs: 1 });
    await library.load();
    const id = library.create({ title: "First", items: [newExpression({ latex: "y=x^2", fields: { from: "0" }, motion: { speed: 2, mode: "loop", isReversed: true } })] });
    const opened = await library.acquire(id);
    if (typeof opened === "string") throw new Error(opened);
    opened.store.setSettings({ isDegrees: true, theme: "contrast" });
    opened.store.setSpace({ turn: 1.25 });
    await library.flush();
    expect(library.state.getState().save.status).toBe("saved");

    const again = new GraphLibrary({ repository, delayMs: 1 });
    await again.load();
    expect(again.state.getState().list.map((g) => g.title)).toEqual(["First"]);
    const same = await again.acquire(id);
    if (typeof same === "string") throw new Error(same);
    expect(same.store.graph).toEqual(opened.store.graph);
  });
  it("copies, renames and removes", async () => {
    const repository = new Memory();
    const library = new GraphLibrary({ repository, delayMs: 1 });
    await library.load();
    const id = library.create({ title: "One" });
    const copy = await library.duplicate(id);
    await library.rename(id, "Two");
    await library.flush();
    expect(library.state.getState().list.map((g) => g.title).sort()).toEqual(["One copy", "Two"]);
    await library.remove(id);
    expect([...repository.rows.keys()]).toEqual([copy]);
    expect(await library.acquire(id)).toBe("missing");
  });
  it("says when it couldn’t save, keeps the change and tries again", async () => {
    const repository = new Memory();
    const library = new GraphLibrary({ repository, delayMs: 1 });
    await library.load();
    repository.isBroken = true;
    const id = library.create({ title: "Kept" });
    await library.flush();
    expect(library.state.getState().save.status).toBe("error");
    expect(library.hasUnsaved).toBe(true);
    repository.isBroken = false;
    await library.flush();
    expect(repository.rows.get(id)).toMatchObject({ title: "Kept" });
  });
  it("opens what it can of a damaged graph", () => {
    const { graph } = asNew(newGraph({ items: [newExpression({ latex: "y=x" })] }))!;
    const read = readGraph({ ...graph, items: [...graph.items, { type: "nonsense" }, null], settings: { theme: "purple", precision: "lots" } })!;
    expect(read.graph.items).toHaveLength(1);
    expect(read.skipped).toBe(2);
    expect(read.graph.settings.theme).toBe("dark");
    expect(readGraph("nothing")).toBeNull();
  });
});

describe("links and files", () => {
  const full = newGraph({ title: "Waves", items: [newExpression({ latex: "y=a\\sin(x)" }), newExpression({ latex: "a=2", fields: { min: "0", max: "5" } }), { type: "table", id: "t", folder: null, isHidden: false, hasStatistics: true, columns: [newColumn({ header: "x_{1}", cells: ["1", "2"] })] }], view: { x: [-3, 3], y: [-2, 2] } });
  it("carries everything but pictures in a link", async () => {
    const picture: Item = { type: "image", id: "p", folder: null, title: "", isHidden: false, source: "data:image/png;base64,AAAA", opacity: 1, isBehind: true, fields: {} };
    const { text, dropped } = await packed({ ...full, items: [...full.items, picture] });
    expect(dropped).toBe(1);
    expect(text).toMatch(/^g1\.[\w-]+$/);
    const back = (await unpacked(text))!.graph;
    expect(back).toMatchObject({ title: "Waves", items: full.items, view: full.view, settings: full.settings });
    expect(back.id).not.toBe(full.id);
  });
  it.each(["", "g1.", "g1.@@@", "g1.AAAA", "g2.abcd", "hello"])("finds nothing in the link %s", async (text) => expect(await unpacked(text)).toBeNull());
  it("reads back a file, and nothing else", () => {
    expect(fromFile(fileOf(full))!.graph.items).toEqual(full.items);
    for (const text of ["", "{}", "[1]", "null", '{"kind":"other","graph":{}}']) expect(fromFile(text)).toBeNull();
  });
  it("lists its lines so that they can be pasted back in", () => {
    const session = start(["f(x)=x^2", "a=2", "y=af(x)"]);
    expect(listText(session).split("\n")).toEqual(["f(x)=x^2", "a=2", "y=af(x)"]);
  });
});

describe("pasting", () => {
  it("knows a table from lines of mathematics", () => {
    expect(readCells("1\t2\n3\t4")).toEqual({ rows: [["1", "2"], ["3", "4"]], headers: [] });
    expect(readCells("a\tb\n1\t2")).toEqual({ rows: [["1", "2"]], headers: ["a", "b"] });
    expect(readCells("y=x\ny=x^2")).toBeNull();
  });
  it("starts from the first colour, as the empty line it replaces had none", () => {
    const session = start([""]);
    pasteMany(session, "i0", "y=x\ny=2x");
    expect(session.store.items.map((i) => (i as Expression).color)).toEqual(["blue", "orange"]);
    const other = start([""]);
    pasteMany(other, "i0", "1\t2\n3\t4");
    expect(other.store.items.at(-1)).toMatchObject({ type: "table", columns: [{}, { color: "blue" }] });
  });
  it("puts each line where the empty one was", () => {
    const session = start(["y=1", "", "y=2"]);
    expect(pasteMany(session, "i1", "f(x) = sqrt(x)\n\" A note\ny = f(x) + 1")).toBe(true);
    expect(lines(session)).toEqual(["y=1", "f(x)=\\sqrt{x}", "note", "y=f(x)+1", "y=2"]);
    session.store.undo();
    expect(lines(session)).toEqual(["y=1", "", "y=2"]);
    expect(pasteMany(session, "i0", "y=x")).toBe(false);
  });
});

describe("notebooks and drawings", () => {
  it("opens a page’s graph with its curves, colours and view", () => {
    const [a, b] = [{ ...createGraphExpression("y=x^2"), color: "red" as const }, { ...createGraphExpression("y=x"), visible: false }];
    const graph = graphFromNotebook({ expressions: [a, b, createGraphExpression("")], viewport: { xMin: -2, xMax: 4, yMin: -1, yMax: 5 }, settings: { ...DEFAULT_GRAPH_SETTINGS, showGrid: false } });
    expect(graph.view).toEqual({ x: [-2, 4], y: [-1, 5] });
    expect(graph.items).toMatchObject([{ latex: "y=x^2", color: "orange", isHidden: false }, { latex: "y=x", isHidden: true }]);
    expect(graph.settings.grid).toBe("none");
  });
  it("gives a page curves with their letters’ values put in, and counts what it leaves out", () => {
    const session = start(["a=3", "f(x)=ax^2", "y=f(x)+1", "P=(1,a)", { type: "table", id: "t", folder: null, isHidden: false, hasStatistics: false, columns: [newColumn({ cells: ["1"] })] }]);
    const { content, left } = notebookGraphOf(session);
    const latex = content.expressions.map((e) => e.latex.replace(/\s/g, ""));
    expect(latex.some((l) => /3x\^\{?2/.test(l) && /\+1/.test(l))).toBe(true);
    expect(latex.join().replace(/\\(left|right|frac)/g, "")).not.toMatch(/[af]/);
    expect(left).toBe(1);
  });
  it("leaves out a line that is nowhere", () => {
    const { content, left } = notebookGraphOf(start(["y=1/0", "y=2"]));
    expect(content.expressions.map((e) => e.latex)).toEqual(["y=2"]);
    expect(left).toBe(1);
  });
  it("takes points and shapes to a drawing and back to the same places", () => {
    const session = start(["A=(1,2)", "B=(4,-2)", "\\operatorname{segment}(A,B)", "\\operatorname{circle}(A,B)", "y=x^2"]);
    const { diagram, left } = diagramFrom(session);
    expect(left).toBe(1);
    expect(diagram.objects.map((o) => o.kind)).toEqual(["point", "point", "line", "circle"]);
    const back = graphFromDiagram(diagram);
    expect(back.left).toBe(0);
    const again = start(back.graph.items);
    expect(again.engine.valueOf("A")!.value).toEqual([1, 2]);
    const circle = again.store.items.map((i) => again.statement(i.id)?.value).find((v) => typeof v === "object" && v !== null && "s" in v && v.s === "circle");
    expect(circle).toMatchObject({ c: [1, 2], r: 5 });
  });
});

describe("words", () => {
  it("describes the graph for someone who can’t see it", () => {
    const session = start(["y=x^2", { latex: "y=x", isHidden: true }], { title: "Parabola" });
    expect(describeGraph(session)).toBe("Parabola. It shows x from −10 to 10 and y from −10 to 10. Drawn: 1: y=x^2.");
    expect(describeGraph(start([""]))).toContain("Nothing is drawn yet.");
  });
  it("suggests functions from their first letters, and the graph’s own", () => {
    const none = { functions: [] };
    expect(suggest("y=perpb", none).found.map((s) => s.name)).toEqual(["perpbisector"]);
    expect(suggest("2asin", none).typed).toBeGreaterThan(0);
    expect(suggest("y=x", none).found).toEqual([]);
    expect(suggest("\\sin", none).found).toEqual([]);
    expect(suggest("y=wa", { functions: [{ name: "wave", params: ["x"] }] }).found[0]).toMatchObject({ name: "wave", does: "Defined in this graph" });
  });
  it("shortens a line for a list of lines", () => {
    const session = start(["y=\\frac{1}{x-2}", "y=\\frac{x}{2}"]);
    expect([shortName(session, "i0"), shortName(session, "i1")]).toEqual(["1: y=1/(x-2)", "2: y=x/2"]);
  });
});

describe("studies of a curve", () => {
  const add = (session: Session, of: string, kind: string) => addStudy(session, of, STUDIES.find((s) => s.kind === kind)!);
  it("offers what suits each kind of line", () => {
    const session = start(["y=x^2", "(\\cos t,\\sin t)", "a=1", "x^2+y^2=1", "x=y^2"]);
    const kinds = (id: string) => studiesFor(session, id).map((s) => s.kind);
    expect(kinds("i0")).toEqual(expect.arrayContaining(["tangent", "normal", "derivative", "area", "between", "sum", "limit"]));
    expect(kinds("i1")).toContain("motion");
    expect(kinds("i2")).toEqual([]);
    expect(kinds("i4")).toEqual(["tangent", "normal"]);
    expect(curvesIn(session, "explicit").map((i) => i.id)).toEqual(["i0"]);
  });
  it("finds the tangent to x² at 2, and the area under it from 0 to 3", () => {
    const session = start(["y=x^2"]);
    const tangent = add(session, "i0", "tangent");
    session.store.setField(tangent, "a", "2");
    const area = add(session, "i0", "area");
    session.store.setField(area, "a", "0");
    session.store.setField(area, "b", "3");
    session.refresh();
    const read = (id: string) => Object.fromEntries(session.statement(id)!.readings.map((r) => [r.label, r.value]));
    expect(read(tangent)).toMatchObject({ Gradient: 4 });
    expect(session.statement(tangent)!.readings.find((r) => r.label === "Equation")!.latex).toBe("y=4x-4");
    expect(read(area).Integral as number).toBeCloseTo(9, 9);
  });
  it("turns a curve into a solid in 3D, where y = f(x) is also a sheet", () => {
    const session = start(["y=\\sqrt{x}", "z=x^2", "x=y^2"]);
    const solid = add(session, "i0", "revolve");
    const tangent = add(session, "i0", "tangent");
    session.store.setSettings({ dimension: 3 });
    session.refresh();
    expect(session.statement("i0")!.plots.map((p) => p.p)).toEqual(["surface"]);
    expect(session.statement(solid)).toMatchObject({ problem: null, note: null, plots: [{ p: "revolved", about: "x" }] });
    expect(session.statement(solid)!.readings.find((r) => r.label === "Volume")!.value as number).toBeCloseTo(4.5 * Math.PI, 8);
    expect(session.statement(tangent)!.problem).toBeNull();
    const kinds = (id: string) => studiesFor(session, id).map((s) => s.kind);
    expect(kinds("i0")).toEqual(["revolve", "slice", "meet"]);
    expect(kinds("i1")).toEqual(["slice", "meet"]);
    expect(kinds("i2")).toEqual(["slice", "meet"]);
  });
  it("shows the points of interest of the curve that a chosen study is about", async () => {
    const session = start(["y=x^2-4"]);
    const study = add(session, "i0", "tangent");
    session.store.select(study);
    expect(session.subject).toBe("i0");
    const found = await vi.waitFor(() => {
      if (!session.findings) throw new Error("not yet");
      return session.findings;
    });
    expect(found.id).toBe("i0");
    expect(found.found.features.filter((f) => f.kind === "zero").map((f) => f.x)).toEqual([expect.closeTo(-2, 9), expect.closeTo(2, 9)]);
  });
});
