import type { Plot } from "@/lib/math/plot";
import type { Viewport } from "@/lib/notebook/model";
import type { Curve, GraphView } from "./types";

/**
 * What a graph has at or near a spot, for pointing that is less exact than a
 * mouse. The graph's own tracing decides what lies on a curve. Places where two
 * curves meet are added here, because those are what people most want to read.
 */
export interface Picked {
  /** Graph coordinates. */
  x: number;
  y: number;
  color: string;
  isCrossing: boolean;
  /** What it lies on. It means nothing once one of these has changed. */
  plots: Plot[];
}
interface Size {
  width: number;
  height: number;
}
interface Place {
  left: number;
  top: number;
}

const STEPS = 16;
const RINGS = [14, 26];
const DIRECTIONS = 8;

export const placeOf = (p: { x: number; y: number }, v: Viewport, { width, height }: Size): Place => ({
  left: ((p.x - v.xMin) / (v.xMax - v.xMin)) * width,
  top: ((v.yMax - p.y) / (v.yMax - v.yMin)) * height,
});
export const pointAt = ({ left, top }: Place, v: Viewport, { width, height }: Size) => ({
  x: v.xMin + ((v.xMax - v.xMin) * left) / width,
  y: v.yMax - ((v.yMax - v.yMin) * top) / height,
});

export function pick(view: Pick<GraphView, "trace" | "getViewport">, curves: Curve[], size: Size, at: Place): Picked | null {
  const near = traceNear(view, at);
  const on = near && curves.find((c) => c.id === near.curveId);
  const traced = near && on ? { x: near.x, y: near.y, color: near.color, isCrossing: false, plots: [on.plot] } : null;
  // A point the person plotted is exactly what it says it is, so nothing beats it.
  if (on?.plot.kind === "point") return traced;
  return crossingNear(curves, view.getViewport(), size, at, RINGS.at(-1)!) ?? traced;
}

/** Tracing reaches only as far as a mouse needs, so it is asked again around the spot. */
function traceNear(view: Pick<GraphView, "trace">, at: Place) {
  const exact = view.trace(at.left, at.top);
  if (exact) return exact;
  for (const ring of RINGS) {
    const found = Array.from({ length: DIRECTIONS }, (_, i) => {
      const angle = (i / DIRECTIONS) * 2 * Math.PI;
      return view.trace(at.left + ring * Math.cos(angle), at.top + ring * Math.sin(angle));
    }).filter((p) => p !== null);
    const away = (p: Place) => Math.hypot(p.left - at.left, p.top - at.top);
    if (found.length > 0) return found.reduce((best, p) => (away(p) < away(best) ? p : best));
  }
  return null;
}

type Line = Extract<Plot, { kind: "y-of-x" | "x-of-y" }>;
export const isLine = (plot: Plot): plot is Line => plot.kind === "y-of-x" || plot.kind === "x-of-y";

/** The nearest place within `reach` pixels where two curves meet. */
export function crossingNear(curves: Curve[], v: Viewport, size: Size, at: Place, reach: number): Picked | null {
  let best: Picked | null = null;
  let distance = reach;
  curves.forEach((first, i) => {
    for (const second of curves.slice(i + 1)) {
      // One of the two has to be followed along its length.
      const [along, other] = isLine(first.plot) ? [first, second] : [second, first];
      if (!isLine(along.plot) || other.plot.kind === "point") continue;
      for (const p of meetings(along.plot, other.plot, v, size, at, reach)) {
        const place = placeOf(p, v, size);
        const away = Math.hypot(place.left - at.left, place.top - at.top);
        if (!(away < distance)) continue;
        distance = away;
        best = { ...p, color: along.color, isCrossing: true, plots: [first.plot, second.plot] };
      }
    }
  });
  return best;
}

/** Where two curves meet, within `reach` pixels along the first of them from a spot. */
export function meetings(line: Line, other: Plot, v: Viewport, size: Size, at: Place, reach: number): { x: number; y: number }[] {
  const on = (t: number) => (line.kind === "y-of-x" ? { x: t, y: line.f(t) } : { x: line.f(t), y: t });
  /** Zero where the line meets the other curve, with a different sign on either side of it. */
  const gap = (t: number) => {
    const { x, y } = on(t);
    if (other.kind === "y-of-x") return y - other.f(x);
    if (other.kind === "x-of-y") return x - other.f(y);
    return other.kind === "implicit" ? other.f(x, y) : NaN;
  };
  const here = pointAt(at, v, size);
  const [middle, half] = line.kind === "y-of-x" ? [here.x, (reach / size.width) * (v.xMax - v.xMin)] : [here.y, (reach / size.height) * (v.yMax - v.yMin)];
  const ts = Array.from({ length: STEPS + 1 }, (_, i) => middle - half + (2 * half * i) / STEPS);
  const gaps = ts.map(gap);
  // Two curves that run together meet everywhere, which is no crossing.
  if (gaps.filter((g) => g === 0).length > 2) return [];

  const found: number[] = [];
  for (let i = 0; i < STEPS; i += 1) {
    const [a, b] = [gaps[i]!, gaps[i + 1]!];
    if (a === 0) found.push(ts[i]!);
    else if (a * b < 0) {
      const t = bisect(gap, ts[i]!, ts[i + 1]!, a);
      // At a pole or a jump the sign changes too, but the gap doesn't close.
      if (Math.abs(gap(t)) < 1e-3 * Math.min(Math.abs(a), Math.abs(b)) || Math.abs(gap(t)) < 1e-12) found.push(t);
    } else if (i > 0 && a * b > 0 && a * gaps[i - 1]! > 0 && Math.abs(a) <= Math.abs(b) && Math.abs(a) <= Math.abs(gaps[i - 1]!)) {
      // Curves that touch without crossing, as a tangent does.
      const t = lowest((s) => Math.abs(gap(s)), ts[i - 1]!, ts[i + 1]!);
      if (Math.abs(gap(t)) < 1e-9 * Math.max(Math.abs(b), Math.abs(gaps[i - 1]!))) found.push(t);
    }
  }
  return found.map(on).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
}

function bisect(f: (t: number) => number, low: number, high: number, atLow: number): number {
  for (let i = 0; i < 60; i += 1) {
    const middle = (low + high) / 2;
    if (middle === low || middle === high) break;
    if (f(middle) * atLow > 0) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}

/** Where a function with one dip is lowest, by golden section. */
function lowest(f: (t: number) => number, low: number, high: number): number {
  const ratio = (Math.sqrt(5) - 1) / 2;
  for (let i = 0; i < 80; i += 1) {
    const [a, b] = [high - ratio * (high - low), low + ratio * (high - low)];
    if (f(a) < f(b)) high = b;
    else low = a;
  }
  return (low + high) / 2;
}
