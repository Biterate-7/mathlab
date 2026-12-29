import { fitGraph, showsWell } from "@/lib/graph/fit";
import { createPlot, type Plot } from "@/lib/math/plot";
import { blockDefinitions, createGraphExpression, GRAPH_COLORS } from "@/lib/notebook/block-definitions";
import { DEFAULT_SETTINGS, GRAPH_HEIGHT, type BlockContent, type GraphColor, type GraphExpression, type GraphSettings, type Viewport } from "@/lib/notebook/model";
import type { Calculate } from "@/lib/visualisation/worked";
import { already, fail } from "./planning";

/** The graphs that can be asked for in words. Whatever can't be drawn is refused with a reason. */

const MOST_DRAWN = 12;
const MOST_MARKED = 24;
export interface Curve {
  latex: string;
  plot: Plot;
}

export async function curveOf(latex: string, math: Calculate): Promise<Curve> {
  const parsed = await math("parse", { latex });
  if (parsed.status === "empty") return fail("There is nothing to draw.");
  const plot = parsed.status === "issue" ? parsed : createPlot(parsed.json);
  return plot.status === "issue" ? fail(`$${latex}$ can’t be graphed: ${plot.issue.message}`) : { latex, plot: plot.plot };
}
const curvesOf = (latex: string[], math: Calculate) => Promise.all([...new Set(latex)].map((l) => curveOf(l, math)));

/** Each has a colour of its own, except that points take the colour of a curve they lie on. */
function coloured(added: Curve[], existing: GraphExpression[], shown: Curve[]): GraphExpression[] {
  const all = [...existing];
  const curves = existing.flatMap(({ latex, color }) => {
    const plot = shown.find((s) => s.latex === latex)?.plot;
    return plot?.kind === "y-of-x" ? [{ color, f: plot.f }] : [];
  });
  const made = new Map<Curve, GraphExpression>();
  const put = (curve: Curve, color?: GraphExpression["color"]) => {
    const created = createGraphExpression(curve.latex, all);
    const expression = color ? { ...created, color } : created;
    all.push(expression);
    made.set(curve, expression);
    if (curve.plot.kind === "y-of-x") curves.push({ color: expression.color, f: curve.plot.f });
  };
  for (const curve of added) if (curve.plot.kind !== "point") put(curve);
  const loose = GRAPH_COLORS.find((c) => !all.some((e) => e.color === c)) ?? "graphite";
  for (const curve of added) {
    if (curve.plot.kind !== "point") continue;
    const { x, y } = curve.plot;
    put(curve, curves.find(({ f }) => Math.abs(f(x) - y) < 1e-4 * (1 + Math.abs(y)))?.color ?? loose);
  }
  return added.map((curve) => made.get(curve)!);
}

const marked = (expressions: GraphExpression[], marks: string[]): GraphExpression[] => expressions.map((e) => (marks.includes(e.latex) ? { ...e, isMarked: true } : e));

/** A graph of one expression or several, with a view chosen to suit them. */
export async function graphOf(latex: string[], range: [number, number] | null, math: Calculate, marks: string[] = []): Promise<BlockContent<"graph">> {
  const curves = await curvesOf([...latex, ...marks], math);
  if (latex.length > MOST_DRAWN) fail(`A graph can hold ${MOST_DRAWN} things.`);
  if (marks.length > MOST_MARKED) fail(`A graph can have ${MOST_MARKED} points marked on it.`);
  const { viewport, equalScale } = fitGraph(curves.map((c) => c.plot), range);
  const { settings } = blockDefinitions.graph.createContent(DEFAULT_SETTINGS);
  return { expressions: marked(coloured(curves, [], []), marks), viewport, settings: { ...settings, equalScale } };
}

/** A graph of one thing, showing something else instead. */
export async function redrawn(graph: BlockContent<"graph">, latex: string, math: Calculate): Promise<Partial<BlockContent<"graph">>> {
  const { plot } = await curveOf(latex, math);
  const { viewport, equalScale } = fitGraph([plot], null);
  const [drawn] = graph.expressions.filter((e) => e.latex.trim() !== "");
  return { expressions: [drawn ? { ...drawn, latex } : createGraphExpression(latex)], viewport, settings: { ...graph.settings, equalScale } };
}

/** The same graph with more on it, or seen over another range. The view stays where it is, unless a point would be out of sight. */
export async function drawnOn(graph: BlockContent<"graph">, latex: string[], range: [number, number] | null, math: Calculate, marks: string[] = []): Promise<Partial<BlockContent<"graph">>> {
  const existing = graph.expressions.filter((e) => e.latex.trim() !== "");
  const added = (await curvesOf([...latex, ...marks], math)).filter((c) => !existing.some((e) => e.latex === c.latex));
  if (added.length === 0 && !range) already(marks.length > 0 ? "Those points are already marked." : "The graph already shows this.");
  const drawn = existing.filter((e) => !e.isMarked).length;
  if (drawn + added.filter((c) => !marks.includes(c.latex)).length > MOST_DRAWN) fail(`A graph can hold ${MOST_DRAWN} things, and this one has ${drawn}.`);
  if (existing.length - drawn + marks.length > MOST_MARKED) fail(`A graph can have ${MOST_MARKED} points marked on it.`);
  const shown = await shownOn(graph, math);
  const { viewport: v } = graph;
  const isHidden = added.some(({ plot: p }) => p.kind === "point" && (p.x < v.xMin || p.x > v.xMax || p.y < v.yMin || p.y > v.yMax));
  const fitted = isHidden || range ? fitGraph([...shown, ...added].map((c) => c.plot), range) : null;
  return { expressions: [...existing, ...marked(coloured(added, existing, shown), marks)], ...(fitted ? { viewport: fitted.viewport, settings: { ...graph.settings, equalScale: fitted.equalScale } } : {}) };
}

/** Everything on a graph that can be drawn. Something that can't be doesn't stop the rest. */
export async function shownOn(graph: BlockContent<"graph">, math: Calculate): Promise<Curve[]> {
  return (await Promise.all(graph.expressions.filter((e) => e.latex.trim() !== "").map((e) => curveOf(e.latex, math).catch(() => null)))).filter((c) => c !== null);
}

// -------------------------------------------------- changing how it is shown

/** What to do to a graph as it then is. Everything that needs working out has been. */
export interface GraphEdit {
  viewport?: Viewport;
  settings?: Partial<GraphSettings>;
  /** Curves, by their ids on the graph. */
  curves?: { ids: string[]; change: "remove" | "hide" | "show" | { color: GraphColor } };
  /** Draws one formula in place of another. */
  swap?: { from: string; to: string };
  /** Takes off the points that were marked. */
  isUnmarked?: boolean;
}

export const heightFor = (height: number, size: number): number => Math.round(Math.min(GRAPH_HEIGHT.max, Math.max(GRAPH_HEIGHT.min, height * size)) / 10) * 10;

export function regraphed(graph: BlockContent<"graph">, { viewport, settings, curves, swap, isUnmarked }: GraphEdit): Partial<BlockContent<"graph">> {
  let { expressions } = graph;
  if (curves) {
    const { ids, change } = curves;
    if (change === "remove") expressions = expressions.filter((e) => !ids.includes(e.id));
    else expressions = expressions.map((e) => (!ids.includes(e.id) ? e : typeof change === "object" ? { ...e, color: change.color } : { ...e, visible: change === "show" }));
  }
  if (swap) expressions = expressions.map((e) => (e.latex === swap.from ? { ...e, latex: swap.to } : e));
  if (isUnmarked) expressions = expressions.filter((e) => !e.isMarked);
  return { ...(expressions === graph.expressions ? {} : { expressions }), ...(viewport ? { viewport } : {}), ...(settings ? { settings: { ...graph.settings, ...settings } } : {}) };
}

/** The view that suits a graph of one curve. It is left alone while it shows the curve well, or when there is more on the graph. */
export async function viewOf(graph: BlockContent<"graph">, math: Calculate): Promise<Partial<BlockContent<"graph">>> {
  const shown = await shownOn(graph, math);
  if (shown.length !== 1 || showsWell(shown.map((c) => c.plot), graph.viewport)) return {};
  const { viewport, equalScale } = fitGraph(shown.map((c) => c.plot), null);
  return { viewport, settings: { ...graph.settings, equalScale } };
}
