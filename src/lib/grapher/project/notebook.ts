import { createId } from "@/lib/id";
import type { GraphColor } from "@/lib/notebook/colors";
import { DEFAULT_GRAPH_SETTINGS, type BlockContent } from "@/lib/notebook/model";
import { unlessSlow } from "../engine/guard";
import { branch } from "../engine/plots";
import type { Pt, Shape } from "../engine/values";
import { mentions, num, replace, name } from "../language/ast";
import { numberLatex, toLatex } from "../language/latex";
import type { Session } from "../runtime/session";
import { spanOf } from "../runtime/view";
import type { CurveColor } from "./colors";
import { DEFAULT_SETTINGS, isConcealed, newExpression, newGraph, type Graph } from "./model";

/** Carries graphs between a page of a notebook and the graphing workspace. */

const TO_NOTEBOOK: Record<CurveColor, GraphColor> = { blue: "blue", orange: "red", green: "green", violet: "violet", ochre: "ochre", rose: "red", graphite: "graphite" };
export const FROM_NOTEBOOK: Record<GraphColor, CurveColor> = { blue: "blue", red: "orange", green: "green", violet: "violet", ochre: "ochre", graphite: "graphite" };

export function graphFromNotebook({ expressions, viewport, settings }: BlockContent<"graph">, title = ""): Graph {
  const view = { x: [viewport.xMin, viewport.xMax] as [number, number], y: [viewport.yMin, viewport.yMax] as [number, number] };
  const items = expressions.filter((e) => e.latex.trim()).map((e) => newExpression({ latex: e.latex, color: FROM_NOTEBOOK[e.color], isHidden: !e.visible, hasLabel: e.isMarked ?? false }));
  return newGraph({
    title, items: items.length > 0 ? items : [newExpression()], view, home: view,
    settings: { ...DEFAULT_SETTINGS, grid: settings.showGrid ? "major" : "none", hasAxes: settings.showAxes, hasNumbers: settings.showLabels, isLocked: settings.equalScale },
  });
}

/**
 * The curves and points as a notebook's graph can draw them. It has no letters
 * of its own, so they go in with the values they have now. `left` counts what
 * could be seen here and has no place there.
 */
export function notebookGraphOf(session: Session): { content: BlockContent<"graph">; left: number } {
  const { items } = session.store;
  const { view, size } = session;
  const expressions: BlockContent<"graph">["expressions"] = [];
  let left = 0;
  for (const item of items) {
    if (isConcealed(items, item)) continue;
    if (item.type === "table" || item.type === "image") left += 1;
    if (item.type !== "expression" && item.type !== "study") continue;
    const statement = session.statement(item.id);
    if (!statement || statement.problem || statement.plots.length === 0) continue;
    const found = item.type === "expression" ? written(session, item.id) : null;
    if (!found) left += 1;
    else for (const latex of found) expressions.push({ id: createId("expr"), latex, color: TO_NOTEBOOK[item.color], visible: true, ...(latex.startsWith("\\left(") && item.type === "expression" && item.hasLabel ? { isMarked: true } : {}) });
  }
  const { settings } = session.store.graph;
  return {
    content: {
      expressions,
      viewport: { xMin: view.x[0], xMax: view.x[1], yMin: view.y[0], yMax: view.y[1] },
      settings: { ...DEFAULT_GRAPH_SETTINGS, showGrid: settings.grid !== "none", showAxes: settings.hasAxes, showLabels: settings.hasNumbers, equalScale: settings.isLocked && size.width > 0 },
    },
    left,
  };
}
const MOST_POINTS = 40;
const PATIENCE = 400;
function written(session: Session, id: string): string[] | null {
  const { engine } = session;
  const statement = engine.statement(id)!;
  const { type, value } = statement;
  if (type?.kind === "point" && value) {
    const points = (type.list ? value : [value]) as readonly Pt[];
    return points.length > 0 && points.length <= MOST_POINTS && points.every((p) => p.length === 2 && p.every(Number.isFinite)) ? points.map((p) => `\\left(${p.map((v) => numberLatex(Number(v.toPrecision(12)))).join(",")}\\right)`) : null;
  }
  if (type?.kind === "shape" && !type.list && value) return shapeEquation(value as Shape);
  const source = engine.source(id);
  if (source?.type === "explicit") {
    // A curve that stops somewhere would run on without its ends.
    const [curve] = statement.plots;
    if (statement.plots.length !== 1 || curve?.p !== "explicit" || curve.range?.().some(Number.isFinite)) return null;
    // A level that has no value, such as y = 1/0, is nowhere.
    if (!mentions(source.body, source.letter) && !Number.isFinite(unlessSlow(PATIENCE, () => branch(curve.f, 0)(0), NaN))) return null;
    const body = engine.writtenOut(replace(source.body, source.letter, name(source.axis === "y" ? "x" : "y")), ["x", "y"]);
    return body && [`${source.axis}=${toLatex(body)}`];
  }
  const [plot] = statement.plots;
  const node = statement.node;
  if (!node || statement.plots.length !== 1) return null;
  if (plot?.p === "parametric" && node.t === "tuple" && node.items.length === 2) {
    const letter = statement.letters[0] ?? "t";
    const body = engine.writtenOut(replace(node, letter, name("t")), ["t"]);
    const [from, to] = plot.range().map((v) => num(Number(v.toPrecision(12)))) as [ReturnType<typeof num>, ReturnType<typeof num>];
    return body && [`\\left(${toLatex(body)},${toLatex(from)}\\le t\\le ${toLatex(to)}\\right)`];
  }
  if (plot?.p === "implicit" && node.t === "rel" && node.signs.length === 1 && node.signs[0] === "=") {
    const body = engine.writtenOut(node, ["x", "y"]);
    return body && [toLatex(body)];
  }
  return null;
}
function shapeEquation(shape: Shape): string[] | null {
  const n = (v: number) => toLatex(num(Number(v.toPrecision(12))));
  const less = (letter: string, v: number) => (v === 0 ? letter : `\\left(${letter}-${v < 0 ? `\\left(${n(v)}\\right)` : n(v)}\\right)`);
  if (shape.s === "circle") return [`${less("x", shape.c[0]!)}^{2}+${less("y", shape.c[1]!)}^{2}=${n(shape.r ** 2)}`];
  if (shape.s === "line") {
    const [dx, dy] = [shape.b[0]! - shape.a[0]!, shape.b[1]! - shape.a[1]!];
    if (Math.abs(dx) < 1e-12 * Math.abs(dy)) return [`x=${n(shape.a[0]!)}`];
    const m = dy / dx;
    const c = shape.a[1]! - m * shape.a[0]!;
    return [`y=${n(m)}x${c === 0 ? "" : c < 0 ? n(c) : `+${n(c)}`}`];
  }
  if (shape.s === "segment") {
    const [a, b] = [shape.a, shape.b];
    const part = (i: 0 | 1) => `${n(a[i]!)}+\\left(${n(b[i]! - a[i]!)}\\right)t`;
    return [`\\left(\\left(${part(0)},${part(1)}\\right),0\\le t\\le 1\\right)`];
  }
  return null;
}
/** How tall a block for the graph is, so that it keeps its proportions as far as it can. */
export const heightFor = (session: Session, wide: number): number => Math.round(Math.min(600, Math.max(280, (wide * spanOf(session.view.y)) / spanOf(session.view.x))));
