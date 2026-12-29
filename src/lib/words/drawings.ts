import { fitGraph } from "@/lib/graph/fit";
import { createPlot, type Plot } from "@/lib/math/plot";
import { blockDefinitions, createGraphExpression, GRAPH_COLORS } from "@/lib/notebook/block-definitions";
import { DEFAULT_SETTINGS, type BlockContent, type GraphExpression } from "@/lib/notebook/model";
import type { Calculate } from "@/lib/visualisation/worked";
import { fail } from "./planning";

/** The graphs that can be asked for in words. Whatever can't be drawn is refused with a reason. */

const MOST_DRAWN = 12;
interface Curve {
  latex: string;
  plot: Plot;
}

async function curveOf(latex: string, math: Calculate): Promise<Curve> {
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

/** A graph of one expression or several, with a view chosen to suit them. */
export async function graphOf(latex: string[], range: [number, number] | null, math: Calculate): Promise<BlockContent<"graph">> {
  const curves = await curvesOf(latex, math);
  if (curves.length > MOST_DRAWN) fail(`A graph can hold ${MOST_DRAWN} things.`);
  const { viewport, equalScale } = fitGraph(curves.map((c) => c.plot), range);
  const { settings } = blockDefinitions.graph.createContent(DEFAULT_SETTINGS);
  return { expressions: coloured(curves, [], []), viewport, settings: { ...settings, equalScale } };
}

/** A graph of one thing, showing something else instead. */
export async function redrawn(graph: BlockContent<"graph">, latex: string, math: Calculate): Promise<Partial<BlockContent<"graph">>> {
  const { plot } = await curveOf(latex, math);
  const { viewport, equalScale } = fitGraph([plot], null);
  const [drawn] = graph.expressions.filter((e) => e.latex.trim() !== "");
  return { expressions: [drawn ? { ...drawn, latex } : createGraphExpression(latex)], viewport, settings: { ...graph.settings, equalScale } };
}

/** The same graph with more on it, or seen over another range. The view stays where it is, unless a point would be out of sight. */
export async function drawnOn(graph: BlockContent<"graph">, latex: string[], range: [number, number] | null, math: Calculate): Promise<Partial<BlockContent<"graph">>> {
  const existing = graph.expressions.filter((e) => e.latex.trim() !== "");
  const added = (await curvesOf(latex, math)).filter((c) => !existing.some((e) => e.latex === c.latex));
  if (added.length === 0 && !range) fail("The graph already shows this.");
  if (existing.length + added.length > MOST_DRAWN) fail(`A graph can hold ${MOST_DRAWN} things, and this one has ${existing.length}.`);
  // Something on the graph that can't be drawn doesn't stop more being added.
  const shown = (await Promise.all(existing.map((e) => curveOf(e.latex, math).catch(() => null)))).filter((c) => c !== null);
  const { viewport: v } = graph;
  const isHidden = added.some(({ plot: p }) => p.kind === "point" && (p.x < v.xMin || p.x > v.xMax || p.y < v.yMin || p.y > v.yMax));
  const fitted = isHidden || range ? fitGraph([...shown, ...added].map((c) => c.plot), range) : null;
  return { expressions: [...existing, ...coloured(added, existing, shown)], ...(fitted ? { viewport: fitted.viewport, settings: { ...graph.settings, equalScale: fitted.equalScale } } : {}) };
}
