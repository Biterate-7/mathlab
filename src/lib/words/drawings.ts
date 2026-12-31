import { fitGraph, showsWell } from "@/lib/graph/fit";
import { viewFrom, viewportOf } from "@/lib/graph/viewport";
import type { LineReading, Shown } from "@/lib/grapher/project/outside";
import { DEFAULT_VIEW, GRAPH_HEIGHT, isConcealed, newExpression, newGraph, nextColor, type Expression, type Graph, type GraphSettings, type Item, type View } from "@/lib/grapher/project/model";
import { already, fail } from "./planning";
import { blankOn, curvesOf, isMark, sameCurve } from "./on-graph";

/**
 * The graphs that can be asked for in words. What is asked for becomes the
 * same lines that would be typed into the graph, and is read by the graph's own
 * engine first, so that whatever it can't draw is refused with a reason.
 */

const MOST_DRAWN = 12;
const MOST_MARKED = 24;
/** What one line draws. A line can hold several points. */
export interface Curve {
  latex: string;
  plots: Shown[];
}
const plotsOf = (curves: Curve[]): Shown[] => curves.flatMap((c) => c.plots);

/** The engine is only fetched once something is to be drawn. */
const reader = () => import("@/lib/grapher/project/outside");

/** The lines of a graph and what each comes to, with a slider for every letter among `ids` that has no value yet. */
async function readWith(graph: Pick<Graph, "settings" | "seed">, items: Item[], ids: ReadonlySet<string>): Promise<{ items: Item[]; read: Map<string, LineReading> }> {
  const { readLines, slidersFor } = await reader();
  let read = readLines({ ...graph, items });
  const missing = [...new Set([...ids].flatMap((id) => read.get(id)?.problem?.missing ?? []))];
  if (missing.length === 0) return { items, read };
  const all = [...items, ...slidersFor(missing, items)];
  read = readLines({ ...graph, items: all });
  return { items: all, read };
}

/** What each new line draws. Those that draw nothing are refused. */
function drawnBy(lines: Expression[], read: Map<string, LineReading>): Curve[] {
  return lines.map(({ id, latex }) => {
    const { shown, problem } = read.get(id)!;
    if (problem) return fail(`$${latex}$ can’t be graphed: ${problem.message}`);
    return shown.length > 0 ? { latex, plots: shown } : fail(`$${latex}$ gives a value rather than a curve, so there’s nothing to draw.`);
  });
}

/**
 * The lines for some formulas. A number on its own is drawn as the line at that
 * height, and each has a colour of its own, except that points take the colour
 * of a curve they lie on.
 */
async function linesFor(latex: string[], marks: string[], graph: Pick<Graph, "items" | "settings" | "seed">): Promise<{ made: Item[]; curves: Curve[] }> {
  if (latex.some((l) => l.trim() === "")) return fail("There is nothing to draw.");
  const { readLines } = await reader();
  const asked = [...new Set([...latex, ...marks])].map((l) => newExpression({ latex: l, hasLabel: marks.includes(l) }));
  const alone = readLines({ ...graph, items: [...graph.items, ...asked] });
  const lines = asked.map((line) => (alone.get(line.id)?.isNumber && !alone.get(line.id)?.defines ? { ...line, latex: `y=${line.latex}` } : line));
  const ids = new Set(lines.map((l) => l.id));
  const { items, read } = await readWith(graph, [...graph.items, ...lines], ids);
  const curves = drawnBy(lines, read);

  const colored = new Map<string, Expression["color"]>();
  const on = items.flatMap((item) => (item.type === "expression" && !ids.has(item.id) ? (read.get(item.id)?.shown ?? []).flatMap((s) => (s.kind === "y-of-x" ? [{ color: item.color, f: s.f }] : [])) : []));
  const isPoints = (curve: Curve) => curve.plots.every((p) => p.kind === "point");
  let all: Item[] = graph.items;
  curves.forEach((curve, i) => {
    if (isPoints(curve)) return;
    const color = nextColor(all);
    all = [...all, { ...lines[i]!, color }];
    colored.set(lines[i]!.id, color);
    for (const plot of curve.plots) if (plot.kind === "y-of-x") on.push({ color, f: plot.f });
  });
  const loose = nextColor(all);
  curves.forEach((curve, i) => {
    if (!isPoints(curve)) return;
    const [point] = curve.plots;
    colored.set(lines[i]!.id, (point?.kind === "point" ? on.find(({ f }) => Math.abs(f(point.x) - point.y) < 1e-4 * (1 + Math.abs(point.y)))?.color : undefined) ?? loose);
  });
  const known = new Set(graph.items.map((item) => item.id));
  return { made: items.filter((item) => !known.has(item.id)).map((item) => (item.type === "expression" && colored.has(item.id) ? { ...item, color: colored.get(item.id)! } : item)), curves };
}

type Seen = Pick<Graph, "view" | "home" | "settings">;
/** A view chosen to suit what is drawn, which is also the one to go back to. */
function fitted(settings: GraphSettings, plots: Shown[], range: [number, number] | null): Seen {
  const { viewport, equalScale } = fitGraph(plots, range);
  const view = viewFrom(viewport);
  return { view, home: view, settings: { ...settings, isLocked: equalScale } };
}

/** A graph of one expression or several, with a view chosen to suit them. */
export async function graphOf(latex: string[], range: [number, number] | null, marks: string[] = [], sliders: string[] = []): Promise<Graph> {
  if (latex.length > MOST_DRAWN) fail(`A graph can be given ${MOST_DRAWN} things at once.`);
  if (marks.length > MOST_MARKED) fail(`A graph can be given ${MOST_MARKED} points at once.`);
  const graph = newGraph({ items: [] });
  const { made, curves } = await linesFor(latex, marks, graph);
  return { ...graph, items: await withSliders({ ...graph, items: made }, sliders), ...fitted(graph.settings, plotsOf(curves), range) };
}

/** The lines of a graph with sliders for letters that have none yet. */
async function withSliders(graph: Pick<Graph, "items" | "settings" | "seed">, names: string[]): Promise<Item[]> {
  const { readLines, slidersFor } = await reader();
  const known = new Set([...readLines(graph).values()].map((line) => line.defines));
  const wanted = names.filter((n) => !known.has(n));
  return wanted.length === 0 ? [...graph.items] : [...graph.items, ...slidersFor(wanted, graph.items)];
}
/** A graph with a slider for each of some letters, which run from one number to another if that was said. */
export async function sliding(graph: Graph, names: string[], range: [number, number] | null): Promise<Partial<Graph>> {
  if (names.length === 0) {
    // "Add sliders" is for whatever letters are waiting for a value.
    const { items } = await readWith(graph, graph.items, new Set(graph.items.map((item) => item.id)));
    return items === graph.items ? fail("No letter on this graph is waiting for a value. Write a curve with one in it, such as $y=ax^2$.") : { items };
  }
  const items = await withSliders(graph, names);
  const isOne = (item: Item) => item.type === "expression" && names.some((n) => item.latex.replace(/\\left|\\right|\s|\\(?=[a-z])/g, "").startsWith(`${n}=`));
  if (items.length === graph.items.length && !range) already(names.length === 1 ? `$${names[0]}$ already has a ${graph.items.some((item) => isOne(item) && item.type === "expression" && /=\s*-?[\d.]+\s*$/.test(item.latex)) ? "slider" : "value"} on this graph.` : "Those letters already have values on this graph.");
  return { items: range ? items.map((item) => (item.type === "expression" && isOne(item) ? { ...item, fields: { ...item.fields, min: String(range[0]), max: String(range[1]) } } : item)) : items };
}

/** A graph of one thing, showing something else instead. */
export async function redrawn(graph: Graph, latex: string): Promise<Partial<Graph>> {
  const [drawn] = curvesOf(graph);
  const others = graph.items.filter((item) => item.id !== drawn?.id && item.id !== blankOn(graph)?.id && !isMark(item));
  const { made, curves } = await linesFor([latex], [], { ...graph, items: others });
  const [line, ...sliders] = made;
  const now = drawn && line?.type === "expression" ? { ...drawn, latex: line.latex } : line!;
  const items = drawn ? graph.items.flatMap((item) => (item.id === drawn.id ? [now] : others.includes(item) ? [item] : [])) : [...others, now];
  return { items: [...items, ...sliders], ...fitted(graph.settings, plotsOf(curves), null) };
}

/** The same graph with more on it, or seen over another range. The view stays where it is, unless a point would be out of sight. */
export async function drawnOn(graph: Graph, latex: string[], range: [number, number] | null, marks: string[] = []): Promise<Partial<Graph>> {
  // An empty line gives way to what is drawn.
  const blank = blankOn(graph);
  const existing = graph.items.filter((item) => item !== blank);
  const there = existing.filter((item): item is Expression => item.type === "expression");
  const isThere = (l: string) => there.some((e) => (marks.includes(l) ? e.latex === l : sameCurve(e.latex, l)));
  const [curvesAdded, marksAdded] = [latex, marks].map((list) => list.filter((l) => !isThere(l))) as [string[], string[]];
  if (curvesAdded.length + marksAdded.length === 0 && !range) already(marks.length > 0 ? "Those points are already marked." : "The graph already shows this.");
  if (curvesAdded.length > MOST_DRAWN) fail(`A graph can be given ${MOST_DRAWN} things at once.`);
  if (marksAdded.length > MOST_MARKED) fail(`A graph can be given ${MOST_MARKED} points at once.`);
  const { made, curves } = await linesFor(curvesAdded, marksAdded, { ...graph, items: existing });
  // A point that was there already, and is asked for as a mark, shows where it is from now on.
  const items = [...existing.map((item) => (item.type === "expression" && marks.includes(item.latex) ? { ...item, hasLabel: true } : item)), ...made];
  const { x, y } = graph.view;
  const isHidden = plotsOf(curves).some((p) => p.kind === "point" && (p.x < x[0] || p.x > x[1] || p.y < y[0] || p.y > y[1]));
  const isNew = curvesOf({ items: existing }).length === 0 && graph.view === graph.home;
  const isFitted = isHidden || range !== null || (isNew && isUsual(graph.view));
  return { items, ...(isFitted ? fitted(graph.settings, plotsOf([...(await shownOn({ ...graph, items: existing })), ...curves]), range) : {}) };
}
const isUsual = ({ x, y }: View): boolean => [...x, ...y].every((v, i) => v === [...DEFAULT_VIEW.x, ...DEFAULT_VIEW.y][i]);

/** Everything on a graph that is showing. Something that can't be drawn doesn't stop the rest. */
export async function shownOn(graph: Pick<Graph, "items" | "settings" | "seed">): Promise<Curve[]> {
  const { readLines } = await reader();
  const read = readLines(graph);
  return graph.items.flatMap((item) => {
    const shown = read.get(item.id)?.shown ?? [];
    return item.type === "expression" && shown.length > 0 && !isConcealed(graph.items, item) ? [{ latex: item.latex, plots: shown }] : [];
  });
}

/** How a formula goes on a graph, or null if it can't be drawn. Letters it needs count as having sliders. */
export async function asCurve(latex: string): Promise<string | null> {
  const line = newExpression({ latex });
  const { read } = await readWith(newGraph(), [line], new Set([line.id]));
  const { problem, shown, isNumber, defines } = read.get(line.id)!;
  if (problem) return null;
  return shown.length > 0 ? latex : isNumber && !defines ? `y=${latex}` : null;
}

// -------------------------------------------------- changing how it is shown

/** What to do to a graph as it then is. Everything that needs working out has been. */
export interface GraphEdit {
  view?: View;
  height?: number;
  settings?: Partial<GraphSettings>;
  /** Curves, by their ids on the graph. */
  curves?: { ids: string[]; change: "remove" | "hide" | "show" | { color: Expression["color"] } };
  /** Draws one formula in place of another. */
  swap?: { from: string; to: string };
  /** Takes off the points that were marked. */
  isUnmarked?: boolean;
}

export const heightFor = (height: number, size: number): number => Math.round(Math.min(GRAPH_HEIGHT.max, Math.max(GRAPH_HEIGHT.min, height * size)) / 10) * 10;

export function regraphed(graph: Graph, { view, height, settings, curves, swap, isUnmarked }: GraphEdit): Partial<Graph> {
  let { items } = graph;
  const changed = (ids: (item: Item) => boolean, change: (item: Expression) => Expression) => items.map((item) => (item.type === "expression" && ids(item) ? change(item) : item));
  if (curves) {
    const { ids, change } = curves;
    const isOne = (item: Item) => ids.includes(item.id);
    // What was found out about a curve goes with it.
    if (change === "remove") items = items.filter((item) => !isOne(item) && !(item.type === "study" && (ids.includes(item.of) || ids.includes(item.with))));
    else items = changed(isOne, (item) => (typeof change === "object" ? { ...item, color: change.color } : { ...item, isHidden: change === "hide" }));
  }
  if (swap) items = changed((item) => item.type === "expression" && item.latex === swap.from, (item) => ({ ...item, latex: swap.to }));
  if (isUnmarked) items = items.filter((item) => !isMark(item));
  return {
    ...(items === graph.items ? {} : { items }), ...(view ? { view } : {}), ...(height === undefined || height === graph.height ? {} : { height }),
    ...(settings ? { settings: { ...graph.settings, ...settings } } : {}),
  };
}

/** A graph whose curve has been changed, with a view that suits it. The view is left alone while it shows the curve well, or when there is more on the graph. */
export async function suited(graph: Graph): Promise<Partial<Graph>> {
  const lines = graph.items.filter((item) => item.type === "expression").map((item) => item.id);
  const { items } = await readWith(graph, graph.items, new Set(lines));
  const added = items === graph.items ? {} : { items };
  const shown = await shownOn({ ...graph, items });
  return shown.length !== 1 || showsWell(plotsOf(shown), viewportOf(graph.view)) ? added : { ...added, ...fitted(graph.settings, plotsOf(shown), null) };
}
