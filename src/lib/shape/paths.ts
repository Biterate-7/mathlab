import { compile } from "@/lib/math/compile";
import { between, significant } from "@/lib/math/formula";
import type { MathJson } from "@/lib/math/types";
import { fourierJson } from "@/lib/sketch/paths";
import { leastSquares, solve } from "@/lib/sketch/solve";
import { pieceJson, pieces, splineThrough } from "@/lib/sketch/spline";
import { knotsOf, rulesOf } from "./pieces";
import { outside, polynomialOf, restored } from "./read";
import { snap } from "./types";

/**
 * Paths: one formula in t for each coordinate. The same code serves a path on a
 * flat graph and one in space, so places here are lists of two or three numbers.
 */
export interface PathPoint {
  id: string;
  label: string;
  at: number[];
  /** The one coordinate it changes, if it doesn’t go everywhere. */
  axis?: number;
}

export interface PathShape {
  name: string;
  parts: MathJson[];
  /** Points that can be moved one at a time. Empty if only the whole can be. */
  points: PathPoint[];
  at(t: number): number[];
  /** `spans` is how much of each axis is on screen. */
  drag(id: string, to: number[], spans: number[]): PathShape;
  shift(by: number[], spans: number[]): PathShape;
  /** Made larger or smaller about its middle. */
  scale(by: number): PathShape;
}

const slack = (spans: number[], axis: number) => spans[axis]! / 20_000;

function pointsPath(kind: "spline" | "corners", ts: number[], points: number[][], parameter: string, spans: number[]): PathShape {
  const axes = points[0]!.map((_, axis) => axis);
  // Sums of rounded numbers can come out a rounding apart.
  const isClosed = points.length > 2 && points[0]!.every((v, axis) => Math.abs(v - points.at(-1)![axis]!) <= slack(spans, axis));
  const column = (axis: number) => points.map((p) => p[axis]!);
  const parts = axes.map((axis): MathJson => {
    const ys = column(axis);
    const rows = kind === "spline" ? pieces({ xs: ts, ys }) : ts.slice(0, -1).map((t, i) => [ys[i]!, (ys[i + 1]! - ys[i]!) / (ts[i + 1]! - t)]);
    return ["Which", ...rows.flatMap((row, i): MathJson[] => [between(ts[i]!, parameter, ts[i + 1]!, i === ts.length - 2), pieceJson(row, parameter, ts[i]!, ts[i + 1]! - ts[i]!, slack(spans, axis))])];
  });
  const lines = axes.map((axis) => (kind === "spline" ? splineThrough({ xs: ts, ys: column(axis) }) : polyline(ts, column(axis))));
  const remade = (next: number[][]) => pointsPath(kind, ts, next, parameter, spans);
  return {
    name: kind === "spline" ? "Freeform path" : "Straight pieces",
    parts,
    points: (isClosed ? points.slice(0, -1) : points).map((at, i) => ({ id: `k${i}`, label: kind === "spline" ? "Path point" : "Corner", at })),
    at: (t) => lines.map((f) => f(t)),
    drag(id, to, view) {
      const i = Number(id.slice(1));
      if (points[i] === undefined) return this;
      const place = to.map((v, axis) => snap(v, view[axis]!));
      const next = points.with(i, place);
      return pointsPath(kind, ts, isClosed && i === 0 ? next.with(-1, place) : next, parameter, view);
    },
    shift: (by, view) => remade(points.map((p) => p.map((v, axis) => significant(v + snap(by[axis]!, view[axis]!), 10)))),
    scale(by) {
      const middle = axes.map((axis) => { const c = column(axis); return (Math.max(...c) + Math.min(...c)) / 2; });
      return remade(points.map((p) => p.map((v, axis) => significant(middle[axis]! + (v - middle[axis]!) * by, 5))));
    },
  };
}
const polyline = (xs: number[], ys: number[]) => (x: number) => {
  const at = xs.findIndex((v) => v > x);
  const i = at < 0 ? xs.length - 2 : Math.max(0, at - 1);
  return ys[i]! + ((ys[i + 1]! - ys[i]!) * (x - xs[i]!)) / (xs[i + 1]! - xs[i]!);
};

const TAU = 2 * Math.PI;
interface Series {
  mean: number;
  terms: (readonly [number, number])[];
}

/** A closed curve made of waves can be held at one more point than twice its waves, and there is just one such curve through any that many. */
function seriesPath(series: Series[], waves: number, spans: number[]): PathShape {
  const count = 2 * waves + 1;
  const at = (t: number) => series.map(({ mean, terms }) => terms.reduce((sum, [c, s], k) => sum + c * Math.cos((k + 1) * t) + s * Math.sin((k + 1) * t), mean));
  const ts = Array.from({ length: count }, (_, i) => (i * TAU) / count);
  const points = ts.map(at);
  return {
    name: "Closed curve",
    parts: series.map(({ mean, terms }) => fourierJson(mean, terms)),
    points: points.map((place, i) => ({ id: `w${i}`, label: "Curve point", at: place })),
    at,
    drag(id, to, view) {
      const i = Number(id.slice(1));
      if (points[i] === undefined) return this;
      const next = points.with(i, to);
      return seriesPath(series.map((_, axis) => {
        const least = slack(view, axis);
        const round = (v: number) => (Math.abs(v) < least ? 0 : Number(v.toFixed(Math.max(0, Math.ceil(-Math.log10(least))))));
        const sum = (wave: (t: number) => number) => (next.reduce((total, p, j) => total + p[axis]! * wave(ts[j]!), 0) * 2) / count;
        return { mean: round(sum(() => 0.5)), terms: Array.from({ length: waves }, (__, k) => [round(sum((t) => Math.cos((k + 1) * t))), round(sum((t) => Math.sin((k + 1) * t)))] as const) };
      }), waves, view);
    },
    shift: (by, view) => seriesPath(series.map((s, axis) => ({ ...s, mean: significant(s.mean + snap(by[axis]!, view[axis]!), 10) })), waves, spans),
    scale: (by) => seriesPath(series.map((s) => ({ ...s, terms: s.terms.map(([c, d]) => [significant(c * by, 4), significant(d * by, 4)] as const) })), waves, spans),
  };
}

function readSeries(parts: MathJson[], parameter: string): { series: Series[]; waves: number } | null {
  const samples = 48;
  const ts = Array.from({ length: samples }, (_, i) => (i * TAU) / samples);
  const most = 9;
  const basis = [ts.map(() => 1), ...Array.from({ length: most }, (_, k) => [ts.map((t) => Math.cos((k + 1) * t)), ts.map((t) => Math.sin((k + 1) * t))]).flat()];
  let waves = 0;
  const series: Series[] = [];
  for (const part of parts) {
    const f = compile(part, [parameter]);
    const values = ts.map((t) => f(t));
    const found = values.every(Number.isFinite) ? leastSquares(basis, values, ts.map(() => 1)) : null;
    if (!found) return null;
    const size = Math.max(...values) - Math.min(...values) || Math.max(1, Math.abs(values[0]!));
    const isExact = [0.3, 1.7, 2.9, 4.4, 5.8].every((t) => Math.abs(basisAt(found, t, most) - f(t)) < size * 1e-7);
    if (!isExact) return null;
    const clean = found.map((v) => (Math.abs(v) < size * 1e-9 ? 0 : significant(v, 10)));
    const terms = Array.from({ length: most }, (_, k) => [clean[2 * k + 1]!, clean[2 * k + 2]!] as const);
    waves = Math.max(waves, terms.findLastIndex(([c, s]) => c !== 0 || s !== 0) + 1);
    series.push({ mean: clean[0]!, terms });
  }
  return waves > 0 ? { series: series.map((s) => ({ ...s, terms: s.terms.slice(0, waves) })), waves } : null;
}
const basisAt = (c: number[], t: number, most: number) => Array.from({ length: most }, (_, k) => c[2 * k + 1]! * Math.cos((k + 1) * t) + c[2 * k + 2]! * Math.sin((k + 1) * t)).reduce((a, b) => a + b, c[0]!);

const HIGHEST_HELD = 5;
/** A path of polynomials up to the power n is held at n + 1 points, and there is just one such path through any that many. */
function polynomialPath(rows: number[][], parameter: string, from: number, to: number, spans: number[]): PathShape {
  const degree = Math.max(...rows.map((row) => row.length)) - 1;
  const length = Math.max(Math.abs(from), Math.abs(to));
  const parts = rows.map((row, axis) => pieceJson(row, parameter, 0, length, slack(spans, axis)));
  const lines = parts.map((part) => compile(part, [parameter]));
  const at = (t: number) => lines.map((f) => f(t));
  const ts = Array.from({ length: degree + 1 }, (_, i) => from + ((to - from) * i) / degree);
  const points = ts.map(at);
  return {
    name: degree === 1 ? "Straight path" : "Smooth path",
    parts,
    points: points.map((place, i) => ({ id: `p${i}`, label: i === 0 ? "Start" : i === degree ? "End" : "Curve point", at: place })),
    at,
    drag(id, place, view) {
      const i = Number(id.slice(1));
      if (points[i] === undefined) return this;
      const through = points.with(i, place.map((v, axis) => snap(v, view[axis]!)));
      const powers = () => ts.map((t) => ts.map((_, n) => (t / length) ** n));
      const next = rows.map((_, axis) => solve(powers(), through.map((p) => p[axis]!))?.map((c, n) => c / length ** n) ?? null);
      return next.every((row) => row !== null) ? polynomialPath(next, parameter, from, to, view) : this;
    },
    shift: (by, view) => polynomialPath(rows.map((row, axis) => row.with(0, significant(row[0]! + snap(by[axis]!, view[axis]!), 10))), parameter, from, to, spans),
    scale(by) {
      const all = Array.from({ length: 65 }, (_, i) => at(from + ((to - from) * i) / 64));
      return polynomialPath(rows.map((row, axis) => {
        const values = all.map((p) => p[axis]!);
        const middle = (Math.max(...values) + Math.min(...values)) / 2;
        return row.map((c, n) => significant(n === 0 ? middle + (c - middle) * by : c * by, 5));
      }), parameter, from, to, spans);
    },
  };
}

/** Any path at all, moved as a whole and made larger along each axis. */
function wholePath(parts: MathJson[], parameter: string, from: number, to: number): PathShape {
  const split = parts.map((part) => outside(part, parameter));
  const lines = parts.map((part) => compile(part, [parameter]));
  const remade = (next: typeof split) => wholePath(next.map(({ a, core, k }) => restored(a, core, k)), parameter, from, to);
  const samples = Array.from({ length: 65 }, (_, i) => lines.map((f) => f(from + ((to - from) * i) / 64))).filter((p) => p.every(Number.isFinite));
  /** Where each coordinate is furthest from what it varies about. For a helix that gives its radius, twice, and how high it climbs. */
  const points = split.flatMap(({ k }, axis): PathPoint[] => {
    const away = (p: number[]) => Math.abs(p[axis]! - k);
    const furthest = samples.reduce<number[] | null>((best, p) => (best === null || away(p) > away(best) * (1 + 1e-9) ? p : best), null);
    return furthest && away(furthest) > 1e-9 ? [{ id: `s${axis}`, label: `Size in ${"xyz"[axis]!}`, at: furthest, axis }] : [];
  });
  return {
    name: "Path", parts, points,
    at: (t) => lines.map((f) => f(t)),
    drag(id, place, view) {
      const point = points.find((p) => p.id === id);
      if (!point) return this;
      const axis = point.axis!;
      const { a, k } = split[axis]!;
      const by = (snap(place[axis]!, view[axis]!) - k) / (point.at[axis]! - k);
      return Math.abs(by) < 0.01 ? this : remade(split.with(axis, { ...split[axis]!, a: significant(a * by, 4) }));
    },
    shift: (by, view) => remade(split.map((s, axis) => ({ ...s, k: significant(s.k + snap(by[axis]!, view[axis]!), 10) }))),
    scale(by) {
      return remade(split.map((s, axis) => {
        const values = samples.map((p) => p[axis]!);
        const middle = (Math.max(...values) + Math.min(...values)) / 2;
        return { ...s, a: significant(s.a * by, 4), k: significant(middle + (s.k - middle) * by, 5) };
      }));
    },
  };
}

export function pathShape(parts: MathJson[], parameter: string, from: number, to: number, spans: number[]): PathShape {
  const knots = parts.map((part) => { const rules = rulesOf(part, parameter); return rules && knotsOf(rules, parameter); });
  const [first] = knots;
  if (first && knots.every((k) => k !== null && k.xs.length === first.xs.length && k.xs.every((t, i) => t === first.xs[i]))) {
    const kind = knots.some((k) => k!.kind === "spline") ? "spline" : "corners";
    // A spline can have one coordinate that happens to be straight, but a straight part is no reason to bend another that isn’t.
    if (knots.every((k) => k!.kind === kind || kind === "spline")) return pointsPath(kind, first.xs, first.xs.map((_, i) => knots.map((k) => k!.ys[i]!)), parameter, spans);
  }
  const isTurn = Math.abs(from) < 1e-9 && Math.abs(to - TAU) < 1e-6;
  const found = isTurn ? readSeries(parts, parameter) : null;
  if (found) return seriesPath(found.series, found.waves, spans);
  const rows = parts.map((part) => polynomialOf(part, parameter));
  const degree = Math.max(...rows.map((row) => row?.length ?? Infinity)) - 1;
  // Far from 0 the powers of t are too large to be written with few digits.
  const isNear = Math.max(Math.abs(from), Math.abs(to)) <= 4 * (to - from);
  return degree >= 1 && degree <= HIGHEST_HELD && isNear ? polynomialPath(rows as number[][], parameter, from, to, spans) : wholePath(parts, parameter, from, to);
}

/** The formula of a path with the range its parameter goes through. */
export const pathJson = (parts: MathJson[], parameter: string, range: readonly [MathJson, MathJson] | null): MathJson =>
  range ? ["Path", ["Tuple", ...parts], ["LessEqual", range[0], parameter, range[1]]] : ["Tuple", ...parts];
