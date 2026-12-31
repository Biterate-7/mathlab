import { unlessSlow } from "../engine/guard";
import { branch, type Plot } from "../engine/plots";
import type { Program } from "../engine/compile";
import type { Shape } from "../engine/values";
import type { Feature } from "../sampling/features";
import type { Layer, Mark } from "./layers";
import type { Session } from "./session";
import type { Scale } from "./view";

/** What is under the pointer. Distances are in pixels throughout, so that it feels the same however far in the graph is zoomed. */
export interface MarkHit {
  layer: Layer;
  mark: Mark;
}
/** A place on a curve or on the side of a shape. */
export interface CurveHit {
  id: string;
  item: string;
  x: number;
  y: number;
  /** The letter a parametric or polar curve is followed by, and what it stands at. */
  t: number | null;
  stroke: number;
  /** How far along the stroke, in points of its line. */
  along: number;
}

export function markAt(layers: readonly Layer[], scale: Scale, px: number, py: number, radius: number, onlyMovable = false): MarkHit | null {
  let best: MarkHit | null = null;
  let nearest = radius;
  // From the front backwards, so that what is on top wins where two are equally near.
  for (let i = layers.length - 1; i >= 0; i -= 1) {
    const layer = layers[i]!;
    for (let k = layer.marks.length - 1; k >= 0; k -= 1) {
      const mark = layer.marks[k]!;
      if (onlyMovable && !mark.handle) continue;
      const away = Math.hypot(scale.toX(mark.at[0]!) - px, scale.toY(mark.at[1]!) - py) - (layer.style.size - 9) / 2;
      if (away < nearest) [best, nearest] = [{ layer, mark }, away];
    }
  }
  return best;
}
export function featureAt(features: readonly Feature[], scale: Scale, px: number, py: number, radius: number): Feature | null {
  let best: Feature | null = null;
  let nearest = radius;
  for (const feature of features) {
    const away = Math.hypot(scale.toX(feature.x) - px, scale.toY(feature.y) - py);
    if (away < nearest) [best, nearest] = [feature, away];
  }
  return best;
}

/** How far a point is from a run of points, and where on it. */
function nearestOn(points: ArrayLike<number>, scale: Scale, px: number, py: number, limit: number): { away: number; along: number } | null {
  let best: { away: number; along: number } | null = null;
  let nearest = limit;
  let [x0, y0] = [scale.toX(points[0] ?? NaN), scale.toY(points[1] ?? NaN)];
  for (let i = 2; i < points.length; i += 2) {
    const [x1, y1] = [scale.toX(points[i]!), scale.toY(points[i + 1]!)];
    // Most pieces are nowhere near, and this rules them out cheaply.
    if (Math.min(x0, x1) - nearest < px && Math.max(x0, x1) + nearest > px && Math.min(y0, y1) - nearest < py && Math.max(y0, y1) + nearest > py) {
      const [dx, dy] = [x1 - x0, y1 - y0];
      const size = dx * dx + dy * dy;
      const s = size === 0 ? 0 : Math.min(1, Math.max(0, ((px - x0) * dx + (py - y0) * dy) / size));
      const away = Math.hypot(x0 + s * dx - px, y0 + s * dy - py);
      if (away < nearest) [best, nearest] = [{ away, along: i / 2 - 1 + s }, away];
    }
    [x0, y0] = [x1, y1];
  }
  return best;
}
/** The sides of a shape as a run of points. Lines without an end go well past the edge. */
function runOf(shape: Shape, scale: Scale): number[] {
  if (shape.s === "polygon") return [...shape.pts, shape.pts[0] ?? []].flatMap((p) => [p[0] ?? NaN, p[1] ?? NaN]);
  if ("c" in shape) {
    const [from, by] = shape.s === "arc" ? [shape.from, shape.by] : [0, 2 * Math.PI];
    return Array.from({ length: 97 }, (_, i) => from + (by * i) / 96).flatMap((a) => [shape.c[0]! + shape.r * Math.cos(a), shape.c[1]! + shape.r * Math.sin(a)]);
  }
  const [a, b] = [shape.a, shape.b];
  if (shape.s === "segment" || shape.s === "vector") return [a[0]!, a[1]!, b[0]!, b[1]!];
  const long = 8000 / Math.max(1e-12, Math.hypot((b[0]! - a[0]!) * scale.kx, (b[1]! - a[1]!) * scale.ky));
  const at = (t: number) => [a[0]! + (b[0]! - a[0]!) * t, a[1]! + (b[1]! - a[1]!) * t];
  return [...at(shape.s === "line" ? -long : 0), ...at(long)];
}
export function shapeAt(layers: readonly Layer[], scale: Scale, px: number, py: number, radius: number): Layer | null {
  let best: Layer | null = null;
  let nearest = radius;
  for (let i = layers.length - 1; i >= 0; i -= 1) for (const shape of layers[i]!.shapes) {
    const found = nearestOn(runOf(shape, scale), scale, px, py, nearest);
    if (found) [best, nearest] = [layers[i]!, found.away];
  }
  if (best) return best;
  // Inside something filled counts too, once nothing is nearer.
  const [x, y] = [scale.fromX(px), scale.fromY(py)];
  for (let i = layers.length - 1; i >= 0; i -= 1) for (const shape of layers[i]!.shapes) {
    if (shape.s === "circle" && Math.hypot(shape.c[0]! - x, shape.c[1]! - y) < shape.r) return layers[i]!;
    if (shape.s === "polygon" && isInside(runOf(shape, scale), x, y)) return layers[i]!;
  }
  return null;
}
function isInside(run: readonly number[], x: number, y: number): boolean {
  let is = false;
  for (let i = 2; i < run.length; i += 2) {
    const [x0, y0, x1, y1] = [run[i - 2]!, run[i - 1]!, run[i]!, run[i + 1]!];
    if (y0 > y !== y1 > y && x < ((x1 - x0) * (y - y0)) / (y1 - y0) + x0) is = !is;
  }
  return is;
}

export function curveAt(session: Session, layers: readonly Layer[], scale: Scale, px: number, py: number, radius: number, only: string | null = null): CurveHit | null {
  let best: { layer: Layer; stroke: number; along: number } | null = null;
  let nearest = radius;
  for (let i = layers.length - 1; i >= 0; i -= 1) {
    const layer = layers[i]!;
    if (only !== null && layer.id !== only) continue;
    layer.drawn?.strokes.forEach((stroke, k) => {
      const found = nearestOn(stroke.points, scale, px, py, nearest);
      if (found) [best, nearest] = [{ layer, stroke: k, along: found.along }, found.away];
    });
  }
  const found = best as { layer: Layer; stroke: number; along: number } | null;
  return found && placed(session, found.layer, found.stroke, found.along, scale.fromX(px), scale);
}

/** The one plot a line draws, if following it means following a letter. */
function followed(session: Session, id: string): Extract<Plot, { p: "explicit" | "parametric" | "polar" }> | null {
  const plots = session.statement(id)?.plots ?? [];
  const [plot] = plots;
  return plots.length === 1 && plot && (plot.p === "explicit" || plot.p === "parametric" || plot.p === "polar") ? plot : null;
}
/** For one value of a curve that is already drawn, which is far more than it took to draw it. */
const PATIENCE = 200;
const heightOf = (program: Program, k: number) => (v: number): number => unlessSlow(PATIENCE, () => branch(program, k)(v), NaN);

/** Works out a place exactly, where the drawn line alone would be a pixel or so off. */
function placed(session: Session, layer: Layer, k: number, along: number, x: number | null, scale: Scale): CurveHit | null {
  const stroke = layer.drawn?.strokes[k];
  if (!stroke) return null;
  const last = stroke.points.length / 2 - 1;
  const at = Math.min(last, Math.max(0, along));
  const [i, s] = [Math.min(last - 1, Math.floor(at)), at - Math.min(last - 1, Math.floor(at))];
  const mix = (list: ArrayLike<number>, a: number, b: number) => list[a]! + (list[b]! - list[a]!) * s;
  const near = { x: mix(stroke.points, 2 * i, 2 * i + 2), y: mix(stroke.points, 2 * i + 1, 2 * i + 3) };
  const base = { id: layer.id, item: layer.item, stroke: k, along: at, t: null };
  const plot = followed(session, layer.id);
  if (!plot || stroke.at.length < stroke.points.length / 2) return { ...base, ...near };
  const t = mix(stroke.at, i, i + 1);
  if (plot.p === "explicit") {
    const f = heightOf(plot.f, stroke.branch);
    // Along the axis, so that moving sideways gives round numbers. Where the curve is steep the nearest place is better.
    const wanted = plot.axis === "y" && x !== null ? tidyAt(x, scale.kx) : tidyAt(t, plot.axis === "y" ? scale.kx : scale.ky);
    for (const v of [wanted, t]) {
      const w = f(v);
      const [u, y] = plot.axis === "y" ? [v, w] : [w, v];
      if (Number.isFinite(w) && Math.hypot((u - near.x) * scale.kx, (y - near.y) * scale.ky) < 14) return { ...base, x: u, y };
    }
    return { ...base, ...near };
  }
  if (plot.p === "polar") {
    const r = heightOf(plot.f, stroke.branch)(t);
    const angle = session.engine.settings.degrees ? (t * Math.PI) / 180 : t;
    return { ...base, x: r * Math.cos(angle), y: r * Math.sin(angle), t };
  }
  const point = plot.f.list ? null : unlessSlow(PATIENCE, () => (plot.f.run as unknown as (t: number) => readonly number[])(t), null);
  return point && point.every(Number.isFinite) ? { ...base, x: point[0]!, y: point[1]!, t } : { ...base, ...near, t };
}
/** To about a fifth of a pixel, and never to more figures than that needs. */
function tidyAt(v: number, perUnit: number): number {
  const digits = Math.min(14, Math.max(0, Math.ceil(Math.log10(perUnit * 5)) - 1));
  return Number(v.toFixed(digits));
}

/** Follows the pointer along a curve: straight up or down to a curve y = f(x), and to the nearest place on any other. */
export function traceTo(session: Session, layers: readonly Layer[], scale: Scale, id: string, stroke: number, px: number, py: number): CurveHit | null {
  const layer = layers.find((l) => l.id === id);
  const plot = followed(session, id);
  const drawn = layer?.drawn?.strokes[Math.min(stroke, (layer.drawn?.strokes.length ?? 1) - 1)];
  if (layer && drawn && plot?.p === "explicit" && plot.axis === "y") {
    const x = tidyAt(scale.fromX(px), scale.kx);
    const y = heightOf(plot.f, drawn.branch)(x);
    const range = plot.range?.();
    if (Number.isFinite(y) && (!range || (x >= range[0] && x <= range[1]))) {
      const strokes = layer.drawn!.strokes;
      // Which stroke it is now on matters for stepping along with the keyboard.
      const at = strokes.findIndex((s) => s.branch === drawn.branch && x >= s.points[0]! && x <= s.points[s.points.length - 2]!);
      const k = at < 0 ? stroke : at;
      const { points } = strokes[k]!;
      let along = 0;
      while (2 * along + 2 < points.length && points[2 * along + 2]! < x) along += 1;
      return { id, item: layer.item, x, y, t: null, stroke: k, along };
    }
  }
  return curveAt(session, layers, scale, px, py, 1e6, id);
}

/** The next place along a curve, some pixels on. Goes to the next stroke at an end. */
export function stepAlong(session: Session, layers: readonly Layer[], scale: Scale, from: CurveHit, pixels: number): CurveHit | null {
  const layer = layers.find((l) => l.id === from.id);
  const strokes = layer?.drawn?.strokes;
  if (!layer || !strokes?.length) return null;
  let [k, at, left] = [Math.min(from.stroke, strokes.length - 1), from.along, Math.abs(pixels)];
  const way = Math.sign(pixels);
  for (let guard = 0; guard < 100_000 && left > 0; guard += 1) {
    const { points } = strokes[k]!;
    const last = points.length / 2 - 1;
    const next = way > 0 ? Math.min(last, Math.floor(at + 1e-9) + 1) : Math.max(0, Math.ceil(at - 1e-9) - 1);
    if (way > 0 ? at >= last - 1e-9 : at <= 1e-9) {
      const other = k + way;
      if (!strokes[other]) break;
      k = other;
      at = way > 0 ? 0 : strokes[k]!.points.length / 2 - 1;
      break;
    }
    const mix = (offset: number, u: number) => {
      const i = Math.min(last - 1, Math.floor(u));
      return points[2 * i + offset]! + (points[2 * i + 2 + offset]! - points[2 * i + offset]!) * (u - i);
    };
    const size = Math.hypot((mix(0, next) - mix(0, at)) * scale.kx, (mix(1, next) - mix(1, at)) * scale.ky);
    if (size >= left) {
      at += (next - at) * (left / size);
      left = 0;
    } else {
      left -= size;
      at = next;
    }
  }
  return placed(session, layer, k, at, null, scale);
}
/** Somewhere to start following a curve from: as near the middle of what is seen as it goes. */
export function startOn(session: Session, layers: readonly Layer[], scale: Scale, id: string, width: number, height: number): CurveHit | null {
  return curveAt(session, layers, scale, width / 2, height / 2, 1e6, id);
}
