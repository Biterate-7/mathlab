import { afterEach, describe, expect, it, vi } from "vitest";
import { describeGraph } from "@/lib/grapher/project/describe";
import { diagramFrom, graphFromDiagram } from "@/lib/grapher/project/diagrams";
import { linkGraph } from "@/lib/grapher/project/link";
import { GRAPH_VERSION, arranged, copiesOf, graphSchema, isConcealed, newColumn, newExpression, newGraph, readGraph, type Expression, type Graph, type Item } from "@/lib/grapher/project/model";
import { asNew, fileOf, fromFile, listText, packed, unpacked } from "@/lib/grapher/project/share";
import { GraphStore } from "@/lib/grapher/project/store";
import { curvesIn, shortName, STUDIES, studiesFor } from "@/lib/grapher/project/studies";
import { graphNotation } from "@/lib/grapher/project/suggest";
import { Session } from "@/lib/grapher/runtime/session";
import { suggestionsFor } from "@/lib/notation/search";
import { completed } from "@/lib/notation/typing";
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

describe("what is stored", () => {
  it("opens what it can of a damaged graph from a link or a file", () => {
    const { graph } = asNew({ ...newGraph({ items: [newExpression({ latex: "y=x" })] }), version: GRAPH_VERSION })!;
    const read = readGraph({ ...graph, version: GRAPH_VERSION, items: [...graph.items, { type: "nonsense" }, null], settings: { theme: "purple", precision: "lots" } })!;
    expect(read.graph.items).toHaveLength(1);
    expect(read.skipped).toBe(2);
    expect(read.graph.settings.theme).toBe("app");
    expect(readGraph("nothing")).toBeNull();
  });
  it("never holds two lines with the same id, whatever is stored", () => {
    const twice = graphSchema.parse(newGraph({ items: [newExpression({ id: "a", latex: "y=1" }), newExpression({ id: "a", latex: "y=2" })] }));
    expect(new Set(twice.items.map((i) => i.id)).size).toBe(2);
    expect(twice.items).toHaveLength(2);
  });
  it("copies lines under new ids, with what refers to another referring to its copy", () => {
    const session = start([{ type: "folder", id: "f", folder: null, title: "", isOpen: true, isHidden: false }, { id: "a", latex: "y=x^2", folder: "f" }]);
    addStudy(session, "a", STUDIES.find((s) => s.kind === "tangent")!);
    const copies = copiesOf(session.store.items);
    const [folder, curve, study] = copies;
    expect(copies.some((c) => session.store.items.some((i) => i.id === c.id))).toBe(false);
    expect(curve!.folder).toBe(folder!.id);
    expect(study).toMatchObject({ type: "study", of: curve!.id });
  });
});

describe("a graph and its block", () => {
  /** A block of a page, as far as a graph knows. */
  function held(graph: Graph | null) {
    const listeners = new Set<() => void>();
    const set = (next: Graph | null) => {
      graph = next;
      for (const listener of listeners) listener();
    };
    const write = vi.fn((change: Partial<Graph>) => set({ ...graph!, ...change }));
    return { set, write, read: () => graph, subscribe: (listener: () => void) => (listeners.add(listener), () => void listeners.delete(listener)) };
  }
  const first = newGraph({ items: [newExpression({ id: "a", latex: "y=x" })] });
  it("writes what is done on the graph, and only the parts that changed", () => {
    const holder = held(first);
    const store = new GraphStore(first);
    const stop = linkGraph(store, holder);
    store.setView({ x: [0, 1], y: [0, 1] });
    store.update<Expression>("a", { latex: "y=2x" });
    expect(holder.write.mock.calls.map(([change]) => Object.keys(change))).toEqual([["view"], ["items"]]);
    expect(holder.read()).toMatchObject({ view: { x: [0, 1] }, items: [{ latex: "y=2x" }] });
    // Choosing a line isn't part of the graph.
    store.select("a");
    expect(holder.write).toHaveBeenCalledTimes(2);
    stop();
    store.rename("After");
    expect(holder.read()!.title).toBe("");
  });
  it("takes in what is done to the block without writing it back, and can undo it", () => {
    const holder = held(first);
    const store = new GraphStore(first);
    linkGraph(store, holder);
    store.select("a");
    holder.set({ ...first, items: [...first.items, newExpression({ id: "b", latex: "y=x^2" })] });
    expect(store.items.map((i) => i.id)).toEqual(["a", "b"]);
    expect(store.api.getState().selected).toBe("a");
    expect(holder.write).not.toHaveBeenCalled();
    store.undo();
    expect(store.items.map((i) => i.id)).toEqual(["a"]);
    expect(holder.read()!.items.map((i) => i.id)).toEqual(["a"]);
  });
  it("follows an undoing done on the page, rather than adding a step for it", () => {
    const store = new GraphStore(first);
    store.update<Expression>("a", { latex: "y=2x" });
    store.take(structuredClone(first));
    expect([store.api.getState().past.length, store.api.getState().future.length]).toEqual([0, 1]);
    expect(store.redo()).toBe(true);
    expect(store.item("a")).toMatchObject({ latex: "y=2x" });
  });
  it("keeps the very same lines when a copy of them comes back from another tab", () => {
    const store = new GraphStore(first);
    const { items } = store;
    store.take(structuredClone({ ...first, title: "Named" }));
    expect(store.items).toBe(items);
    expect(store.graph.title).toBe("Named");
    expect(store.api.getState().past).toEqual([]);
  });
  it("does nothing once the block has gone", () => {
    const holder = held(first);
    const store = new GraphStore(first);
    linkGraph(store, holder);
    holder.set(null);
    store.rename("Late");
    expect(holder.write).not.toHaveBeenCalled();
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
    const written = (items: readonly Item[]) => items.map((item) => (item.type === "expression" ? [item.latex, item.fields] : item.type === "table" ? item.columns.map((c) => c.cells) : null));
    expect(back).toMatchObject({ title: "Waves", view: full.view, settings: full.settings });
    expect(written(back.items)).toEqual(written(full.items));
    expect(back.items[0]!.id).not.toBe(full.items[0]!.id);
  });
  it.each(["", "g1.", "g1.@@@", "g1.AAAA", "g2.abcd", "hello"])("finds nothing in the link %s", async (text) => expect(await unpacked(text)).toBeNull());
  it("reads back a file, and nothing else", () => {
    expect(fromFile(fileOf(full))!.graph).toMatchObject({ title: "Waves", items: [{ latex: "y=a\\sin(x)" }, { latex: "a=2", fields: { min: "0", max: "5" } }, { type: "table" }] });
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

describe("drawings", () => {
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
    const none = graphNotation({ functions: [] });
    expect(suggestionsFor("perpb", none).found[0]).toMatchObject({ char: "perpbisector", insert: "\\operatorname{perpbisector}\\left(#?,#?\\right)" });
    expect(suggestionsFor("anormalc", none)).toMatchObject({ typed: 7, found: [{ char: "normalcdf" }] });
    expect(suggestionsFor("x", none).found).toEqual([]);
    expect(suggestionsFor("wa", graphNotation({ functions: [{ name: "wave", params: ["x"] }] })).found[0]).toMatchObject({ name: "wave(x)", means: "Defined in this graph" });
  });
  it("lets a function win over a symbol of the same name when it is used as one", () => {
    const words = new Map(graphNotation({ functions: [] }).flatMap((n) => n.words.map((word) => [word, n] as const)));
    const typed = (word: string, ending: "open" | "space" | "sign") => completed(word, { before: "nothing", isSpaced: false, ending }, words)?.latex ?? null;
    expect(typed("angle", "open")).toBe("\\operatorname{angle}");
    expect(typed("angle", "space")).toBe("\\angle");
    expect(typed("gamma", "open")).toBe("\\operatorname{gamma}");
    expect(typed("normalcdf", "sign")).toBe("\\operatorname{normalcdf}");
    expect(typed("dot", "space")).toBeNull();
    expect(typed("dot", "open")).toBe("\\operatorname{dot}");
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
