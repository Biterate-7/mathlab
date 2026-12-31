import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { construct, nameFor, placePoint, suits } from "@/lib/grapher/project/construct";
import { newColumn, newExpression, newGraph, type Expression, type Graph, type Item, type TableItem } from "@/lib/grapher/project/model";
import { GraphStore } from "@/lib/grapher/project/store";
import { fitLatex, MODELS, sortedBy, summaryOf, tableCsv, withBlock } from "@/lib/grapher/project/tables";
import { resultOf, type TestItem } from "@/lib/grapher/project/tests";
import { advance, Clock, smoothStep, stepped, type Runner } from "@/lib/grapher/runtime/clock";
import { curveAt, featureAt, markAt, shapeAt, startOn, stepAlong } from "@/lib/grapher/runtime/hits";
import { labelText, layersOf } from "@/lib/grapher/runtime/layers";
import { roundUp, Session } from "@/lib/grapher/runtime/session";
import { scaleOf } from "@/lib/grapher/runtime/view";

const open: Session[] = [];
/** A graph as it would be on screen: 1000 by 1000 pixels, from −10 to 10. */
function start(latex: (string | Partial<Expression>)[], given: Partial<Graph> = {}): { session: Session; ids: string[]; store: GraphStore } {
  const items = latex.map((l, i) => newExpression({ id: `i${i}`, ...(typeof l === "string" ? { latex: l } : l) }));
  const store = new GraphStore(newGraph({ items, view: { x: [-10, 10], y: [-10, 10] }, ...given }));
  const session = new Session(store);
  session.setSize({ width: 1000, height: 1000 });
  open.push(session);
  return { session, store, ids: items.map((i) => i.id) };
}
const latexOf = (item: Item | undefined) => (item?.type === "expression" ? item.latex : null);
const drawn = (session: Session, id: string) => vi.waitFor(() => {
  const found = session.drawing(id);
  if (!found) throw new Error("not drawn yet");
  return found;
});
afterEach(() => {
  for (const session of open.splice(0)) session.dispose();
});

describe("sliders", () => {
  it("offers one for every letter without a value, and makes them", () => {
    const { session, store, ids } = start(["y=ax^2+bx+c"]);
    expect(session.statement(ids[0]!)!.problem!.missing).toEqual(["a", "b", "c"]);
    session.makeSliders(["a", "b", "c"], ids[0]!);
    expect(store.items.map(latexOf)).toEqual(["y=ax^2+bx+c", "a=1", "b=1", "c=1"]);
    expect(session.statement(ids[0]!)!.problem).toBeNull();
    store.undo();
    expect(store.items).toHaveLength(1);
  });
  it("moves without touching the document until it is let go", () => {
    const { session, store } = start(["a=1", "y=ax"]);
    session.slide("i0", 3.2);
    expect(latexOf(store.item("i0"))).toBe("a=1");
    session.refresh();
    expect(session.engine.valueOf("a")!.value).toBeCloseTo(3.2, 10);
    session.settle(["i0"]);
    expect(latexOf(store.item("i0"))).toBe("a=3.2");
    store.undo();
    expect(latexOf(store.item("i0"))).toBe("a=1");
  });
  it("keeps to its ends and its step", () => {
    const { session } = start([{ latex: "a=1", fields: { min: "0", max: "2", step: "0.25" } }]);
    expect(session.slider("i0")).toMatchObject({ min: 0, max: 2, step: 0.25, nudge: 0.25 });
    session.slide("i0", 1.4);
    session.settle();
    session.refresh();
    expect(session.slider("i0")!.value).toBe(1.5);
    session.slide("i0", 99);
    session.settle();
    session.refresh();
    expect(session.slider("i0")!.value).toBe(2);
  });
  it("can have ends that depend on other letters", () => {
    const { session } = start(["n=4", { latex: "a=1", fields: { min: "-n", max: "2n" } }]);
    expect(session.slider("i1")).toMatchObject({ min: -4, max: 8 });
  });
  it("makes room for a value beyond the usual ends", () => {
    const { session } = start(["a=37"]);
    expect(session.slider("i0")).toMatchObject({ min: -50, max: 50 });
    expect([0.3, 7, 20, 21, 700].map(roundUp)).toEqual([0.5, 10, 20, 50, 1000]);
  });
  it("one letter drives several lines", () => {
    const { session } = start(["a=2", "y=ax", "y=a+x", "(a,a^2)"]);
    session.slide("i0", 3);
    session.refresh();
    expect(session.statement("i3")!.value).toEqual([3, 9]);
  });
});

describe("the clock", () => {
  const runner = (given: Partial<Runner> = {}, mode: Runner["motion"]["mode"] = "bounce", isReversed = false): Runner => ({ value: 0, min: 0, max: 10, step: 0, motion: { speed: 1, mode, isReversed }, ...given });
  it("crosses the whole range in ten seconds", () => expect(advance(runner(), 1, 5)).toEqual({ value: 5, way: 1, isOver: false }));
  it("turns round at the ends", () => {
    expect(advance(runner({ value: 9 }), 1, 3)).toEqual({ value: 8, way: -1, isOver: false });
    expect(advance(runner({ value: 1 }), -1, 3)).toEqual({ value: 2, way: 1, isOver: false });
  });
  it("starts again from the other end", () => {
    expect(advance(runner({ value: 9 }, "loop"), 1, 3).value).toBeCloseTo(2, 12);
    expect(advance(runner({ value: 1 }, "loop"), -1, 3).value).toBeCloseTo(8, 12);
  });
  it("stops at the end", () => expect(advance(runner({ value: 9 }, "once"), 1, 3)).toEqual({ value: 10, way: 1, isOver: true }));
  it("goes on for ever", () => expect(advance(runner({ value: 9 }, "forever"), 1, 3)).toEqual({ value: 12, way: 1, isOver: false }));
  it("leaves no crumbs", () => {
    expect(stepped(0.30000000000000004, 0, 0.1)).toBe(0.3);
    expect(stepped(1.23456, -1, 0.25)).toBe(1.25);
    expect(smoothStep(-10, 10)).toBe(0.02);
  });
  it("runs several at once from one timer, and tells of each as it ends", () => {
    const values = new Map([["a", 0], ["b", 0]]);
    const frames: ((now: number) => void)[] = [];
    const settled: string[][] = [];
    const clock = new Clock((id) => runner({ value: values.get(id)!, max: id === "a" ? 1 : 10 }, id === "a" ? "once" : "loop"), (next) => next.forEach((v, id) => values.set(id, v)), (ids) => settled.push(ids), (run) => frames.push(run), () => {});
    clock.play("a");
    clock.play("b");
    expect(frames).toHaveLength(1);
    for (let ms = 100; frames.length > 0 && ms < 11_500; ms += 100) frames.shift()!(ms);
    expect(settled).toEqual([["a"]]);
    expect(values.get("a")).toBe(1);
    expect(clock.isRunning("b")).toBe(true);
    clock.stop();
    expect(settled).toEqual([["a"], ["b"]]);
  });
});

describe("moving points", () => {
  it("rewrites coordinates that are numbers", () => {
    const { session, store } = start(["A=(1,2)", "y=x"]);
    session.movePoint({ kind: "point", id: "i0" }, 3.001, -4.2);
    session.settle();
    expect(latexOf(store.item("i0"))).toBe("A=\\left(3,-4.2\\right)");
  });
  it("moves the letters that coordinates are made of", () => {
    const { session, store } = start(["a=1", "b=2", "(a,2b)"]);
    session.movePoint({ kind: "point", id: "i2" }, 5, 6);
    session.settle();
    expect(store.items.map(latexOf)).toEqual(["a=5", "b=3", "(a,2b)"]);
  });
  it("keeps a point on its curve", () => {
    const { session } = start(["a=1", "(a,a^2)"]);
    expect(session.movable({ kind: "point", id: "i1" })).toEqual([true, false]);
    session.movePoint({ kind: "point", id: "i1" }, 2, 100);
    session.refresh();
    expect(session.statement("i1")!.value).toEqual([2, 4]);
  });
  it("leaves alone what is worked out", () => {
    const { session } = start(["(\\sin2,4!)", "\\operatorname{midpoint}((0,0),(2,2))"]);
    expect(session.statement("i1")!.movers).toBeNull();
  });
  it("changes the cells of a table", () => {
    const table: TableItem = { type: "table", id: "t", folder: null, isHidden: false, hasStatistics: false, columns: [newColumn({ id: "x", header: "x_1", cells: ["1", "2"] }), newColumn({ id: "y", header: "y_1", cells: ["3", "4"] })] };
    const { session, store } = start([], { items: [table] });
    session.movePoint({ kind: "cell", id: "t", column: "y", row: 1 }, 7, 8);
    expect((store.item("t") as TableItem).columns.map((c) => c.cells)).toEqual([["1", "7"], ["3", "8"]]);
  });
});

describe("actions", () => {
  it("carries out every change from the values before it", () => {
    const { session, store } = start(["a=1", "b=2", "a\\to b,b\\to a"]);
    session.perform("i2");
    expect(store.items.map(latexOf).slice(0, 2)).toEqual(["a=2", "b=1"]);
    store.undo();
    expect(store.items.map(latexOf).slice(0, 2)).toEqual(["a=1", "b=2"]);
  });
  it("runs from a click", () => {
    const { session } = start(["a=1", { latex: "(0,0)", onClick: "a\\to a+1" }]);
    expect(layersOf(session).find((l) => l.id === "i1")!.isButton).toBe(true);
    session.perform("i1:click");
    session.perform("i1:click");
    expect(session.engine.valueOf("a")!.value).toBe(3);
  });
  it("grows a list", () => {
    const { session } = start(["L=[1]", "L\\to\\operatorname{join}(L,[2])"]);
    session.perform("i1");
    expect(session.engine.valueOf("L")!.value).toEqual([1, 2]);
  });
});

describe("what is under the pointer", () => {
  it("finds places on a curve, exactly", async () => {
    const { session } = start(["y=x^2"]);
    await drawn(session, "i0");
    const scale = scaleOf(session.view, session.size);
    const hit = curveAt(session, layersOf(session), scale, scale.toX(1.5) + 3, scale.toY(2.25), 8)!;
    expect(hit.y).toBe(hit.x ** 2);
    expect(Math.abs(hit.x - 1.5)).toBeLessThan(0.07);
    expect(curveAt(session, layersOf(session), scale, scale.toX(0), scale.toY(5), 8)).toBeNull();
  });
  it("follows a curve from one place to the next", async () => {
    const { session } = start(["(3\\cos t,3\\sin t)"]);
    await drawn(session, "i0");
    const scale = scaleOf(session.view, session.size);
    const layers = layersOf(session);
    let at = startOn(session, layers, scale, "i0", 1000, 1000)!;
    for (let k = 0; k < 20; k += 1) {
      const next = stepAlong(session, layers, scale, at, 10)!;
      expect(Math.hypot(next.x, next.y)).toBeCloseTo(3, 10);
      at = next;
    }
  });
  it("finds points and features", () => {
    const { session } = start(["A=(1,2)", "(1,2)"]);
    const scale = scaleOf(session.view, session.size);
    expect(markAt(layersOf(session), scale, scale.toX(1) + 5, scale.toY(2), 14)!.layer.id).toBe("i1");
    expect(featureAt([{ kind: "max", x: 1, y: 1, of: "a", with: null }], scale, scale.toX(1), scale.toY(1) + 4, 12)!.kind).toBe("max");
  });
  it("finds shapes by their sides, and then by their insides", () => {
    const { session } = start(["\\operatorname{circle}((0,0),3)", "\\operatorname{polygon}((5,5),(8,5),(5,8))", "\\operatorname{line}((0,-5),(1,-5))"]);
    const scale = scaleOf(session.view, session.size);
    const at = (x: number, y: number) => shapeAt(layersOf(session), scale, scale.toX(x), scale.toY(y), 8)?.id;
    expect([at(3, 0), at(1, 1), at(6, 6), at(-9, -5), at(-8, 8)]).toEqual(["i0", "i0", "i1", "i2", undefined]);
  });
});

describe("constructions", () => {
  it("writes ordinary lines that depend on their points", () => {
    const { session, store } = start([]);
    const names = [placePoint(session, 0, 0), placePoint(session, 4, 0), placePoint(session, 0, 3)];
    expect(names).toEqual(["A", "B", "C"]);
    const triangle = construct(session, "polygon", names)!;
    expect(latexOf(store.item(triangle))).toBe("p_{1}=\\operatorname{polygon}\\left(A,B,C\\right)");
    const area = construct(session, "area", ["p_1"])!;
    expect(layersOf(session).find((l) => l.id === area)!.label).toBe("6");
    session.movePoint({ kind: "point", id: store.items[1]!.id }, 8, 0);
    session.settle();
    session.refresh();
    expect(layersOf(session).find((l) => l.id === area)!.label).toBe("12");
  });
  it.each([
    ["segment", 2], ["line", 2], ["ray", 2], ["vector", 2], ["circle", 2], ["circle3", 3], ["arc", 3], ["midpoint", 2], ["perpbisector", 2], ["bisector", 3], ["incircle", 3], ["distance", 2], ["angle", 3],
  ] as const)("%s", (tool, count) => {
    const { session } = start([]);
    const names = [[0, 0], [4, 0], [0, 3]].slice(0, count).map(([x, y]) => placePoint(session, x!, y!));
    const made = session.statement(construct(session, tool, names)!)!;
    expect(made.problem).toBeNull();
    expect(made.plots.length).toBeGreaterThan(0);
  });
  it.each(["perpendicular", "parallel", "reflect", "rotate", "translate", "dilate", "intersection", "touching"] as const)("%s", (tool) => {
    const { session, store } = start(["l_1=\\operatorname{line}((0,0),(1,1))", "c_1=\\operatorname{circle}((0,0),2)", "P=(3,1)", "Q=(5,2)"]);
    const args = { perpendicular: ["l_1", "P"], parallel: ["l_1", "P"], reflect: ["c_1", "l_1"], rotate: ["c_1", "P"], translate: ["c_1", "P", "Q"], dilate: ["c_1", "P"], intersection: ["l_1", "c_1"], touching: ["c_1", "P"] }[tool];
    const made = session.statement(construct(session, tool, args)!)!;
    expect(made.problem).toBeNull();
    expect(store.items.length).toBeGreaterThan(4);
  });
  it("gives a name to what is pressed without one", () => {
    const { session, store } = start(["(1,2)", "\\operatorname{segment}((0,0),(1,1))"]);
    expect(nameFor(session, "i0")).toBe("A");
    expect(latexOf(store.item("i0"))).toBe("A=(1,2)");
    expect(nameFor(session, "i1")).toBe("s_1");
    expect(suits(session, "i1", "line")).toBe(true);
    expect(suits(session, "i1", "round")).toBe(false);
  });
  it("labels can hold values", () => {
    const { session } = start(["a=2", "A=(1,2)"]);
    expect(labelText(session, "a is ${a}, and A is ${A}. ${nothing(}")).toBe("a is 2, and A is (1, 2). ${nothing(}");
  });
});

describe("tables", () => {
  const table = (x: string[], y: string[]): TableItem => ({ type: "table", id: "t", folder: null, isHidden: false, hasStatistics: false, columns: [newColumn({ id: "x", header: "x_{1}", cells: x }), newColumn({ id: "y", header: "y_{1}", cells: y })] });
  /** Data that each model should be able to follow exactly. */
  const MADE: Record<(typeof MODELS)[number]["id"], (x: number) => number> = {
    linear: (x) => 2 * x - 3, quadratic: (x) => 0.5 * x * x - 2 * x + 1, cubic: (x) => 0.1 * x ** 3 - x + 2, quartic: (x) => 0.01 * x ** 4 - x * x + 3, exponential: (x) => 3 * 1.4 ** x,
    logarithmic: (x) => 2 + 3 * Math.log(x), power: (x) => 1.5 * x ** 1.7, sinusoidal: (x) => 4 * Math.sin(0.9 * x + 0.5) + 2, logistic: (x) => 20 / (1 + 30 * Math.exp(-0.8 * x)),
  };
  it.each(MODELS.map((m) => m.id))("a line of best fit that follows its data: %s", (model) => {
    const xs = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const { session, store } = start([], { items: [table(xs.map(String), xs.map((x) => String(MADE[model](x))))] });
    const [x, y] = (store.item("t") as TableItem).columns;
    const id = session.addLine(fitLatex(session, model, x!, y!));
    const made = session.statement(id)!;
    expect(made.problem).toBeNull();
    expect(made.fit!.r2).toBeGreaterThan(0.999999);
  });
  it("finds the line that data was made from", () => {
    const { session, store } = start([], { items: [table(["0", "1", "2", "3"], ["1", "3", "5", "7"])] });
    const [x, y] = (store.item("t") as TableItem).columns;
    const fit = session.statement(session.addLine(fitLatex(session, "linear", x!, y!)))!.fit!;
    expect(fit.params.map((p) => p.value)).toEqual([expect.closeTo(2, 10), expect.closeTo(1, 10)]);
    expect(fit.r2).toBeCloseTo(1, 12);
  });
  it("uses letters that are free", () => {
    const { session, store } = start([], { items: [table(["0", "1"], ["1", "3"]), newExpression({ id: "m", latex: "m=5" })] });
    const [x, y] = (store.item("t") as TableItem).columns;
    expect(fitLatex(session, "linear", x!, y!)).toBe("y_{1}\\sim m_{1}x_{1}+b");
    session.addLine(fitLatex(session, "linear", x!, y!));
    expect(fitLatex(session, "linear", x!, y!)).toBe("y_{1}\\sim m_{2}x_{1}+b_{1}");
  });
  it("sorts whole rows, with empty ones last", () => {
    const next = sortedBy(table(["3", "1", "", "2"], ["c", "a", "", "b"]), [3, 1, NaN, 2], false).columns!;
    expect(next.map((c) => c.cells)).toEqual([["1", "2", "3", ""], ["a", "b", "c", ""]]);
  });
  it("takes in a block of cells", () => {
    expect(withBlock(table(["1"], ["2"]), 0, 1, [["5", "6"], ["7", "8"]]).columns!.map((c) => c.cells)).toEqual([["1", "5", "7"], ["2", "6", "8"]]);
  });
  it("writes a file a spreadsheet can read", () => {
    const { session, store } = start([], { items: [table(["1", "2", ""], ["1/2", "4", ""])] });
    expect(tableCsv(session, store.item("t") as TableItem)).toBe("x_1,y_1\r\n1,0.5\r\n2,4");
  });
  it("describes a column", () => {
    const rows = new Map(summaryOf([2, 4, 4, 4, 5, 5, 7, 9, NaN]).map((r) => [r.label, r.value]));
    expect(rows.get("Mean")).toBe(5);
    expect(rows.get("Median")).toBe(4.5);
    expect(rows.get("Mode")).toBe("4");
    expect(rows.get("Std deviation σ")).toBe(2);
    expect(rows.get("Count")).toBe(8);
  });
});

describe("tests of significance on a graph", () => {
  const item = (given: Partial<TestItem>): TestItem => ({ type: "test", id: "q", folder: null, test: "mean-t", title: "", source: "data", tail: "two", fields: {}, rows: [], isOpen: true, ...given });
  it("reads a column, a list or a letter", () => {
    const { session } = start(["L=[1.9,0.8,1.1,0.1,-0.1,4.4,5.5,1.6,4.6,3.4]", "m=0"]);
    const result = resultOf(session, item({ fields: { a: "L", against: "m" } }));
    expect("outcome" in result && result.outcome.p).toBeCloseTo(0.005076, 5);
  });
  it("says what is missing", () => {
    const { session } = start([]);
    expect(resultOf(session, item({ source: "summary", fields: { m1: "3" } }))).toEqual({ problem: "Still to fill in: Std deviation s, Size n.", isUnfinished: true });
    expect(resultOf(session, item({ fields: { a: "3" } }))).toMatchObject({ isUnfinished: false });
    expect(resultOf(session, item({ fields: { a: "nosuchthing(" } }))).toMatchObject({ isUnfinished: false });
  });
  it("compares pairs row by row", () => {
    const { session } = start(["A=[1,2,3]", "B=[2,4,4]"]);
    const result = resultOf(session, item({ test: "paired-t", fields: { a: "A", b: "B" } }));
    expect("outcome" in result && result.samples[0]).toMatchObject({ n: 3, mean: expect.closeTo(4 / 3, 12) });
  });
  it("takes a table of counts", () => {
    const { session } = start([]);
    const result = resultOf(session, item({ test: "independence", rows: [["20", "30"], ["30", "20"]] }));
    expect("outcome" in result && result.outcome.statistic).toBeCloseTo(4, 12);
  });
});

describe("closing", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  it("saves where the graph was being looked at", () => {
    const { session, store } = start(["y=x"]);
    session.setView({ x: [0, 4], y: [0, 4] });
    expect(store.graph.view.x).toEqual([-10, 10]);
    session.dispose();
    expect(store.graph.view.x).toEqual([0, 4]);
  });
  it("stops what was repeating", () => {
    const { session } = start(["a=0", "a\\to a+1"]);
    session.repeat("i1", 100);
    vi.advanceTimersByTime(350);
    expect(session.engine.valueOf("a")!.value).toBe(3);
    session.dispose();
    expect(vi.getTimerCount()).toBe(0);
  });
});
