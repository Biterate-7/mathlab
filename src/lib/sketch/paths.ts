import { add, between, less, power, significant, times } from "@/lib/math/formula";
import type { MathJson } from "@/lib/math/types";
import { leastSquares } from "./solve";
import { heightsFor, pieceJson, pieces, splineThrough } from "./spline";
import { apart, sizeOf, type Dot, type Stroke } from "./stroke";

/**
 * Paths: curves that turn back on themselves, close up or leave the plane, so
 * that no y = f(x) can describe them. They are written as one formula for each
 * coordinate in terms of t, and the same code serves a flat graph and space.
 */
export interface Path {
  id: string;
  name: string;
  count: number;
  /** One for each coordinate, in terms of t. */
  parts: MathJson[];
  from: number;
  to: MathJson;
  at(t: number): number[];
  end: number;
  /** Where along t each dot of the drawing falls. */
  ts: number[];
}

/** Distance along the path, from 0 to 1. */
function along(dots: Stroke): number[] {
  const walked = [0];
  for (let i = 1; i < dots.length; i += 1) walked.push(walked[i - 1]! + apart(dots[i - 1]!, dots[i]!));
  const total = walked.at(-1)! || 1;
  return walked.map((w) => w / total);
}

const column = (dots: Stroke, axis: number) => Float64Array.from(dots, (dot) => dot[axis]!);
const axesOf = (dots: Stroke) => dots[0]!.map((_, axis) => axis);
const evenly = (n: number) => new Float64Array(n).fill(1);

export const worstOf = (dots: Stroke, path: Pick<Path, "at" | "ts">, unit: Dot): { typical: number; worst: number; where: number } => {
  let [total, worst, where] = [0, 0, 0];
  dots.forEach((dot, i) => {
    const place = path.at(path.ts[i]!);
    const away = Math.hypot(...dot.map((v, axis) => (v - place[axis]!) / unit[axis]!));
    total += away * away;
    if (away > worst) [worst, where] = [away, i];
  });
  return { typical: Math.sqrt(total / dots.length), worst, where };
};

/** One polynomial for each coordinate. */
export function polynomialPath(dots: Stroke, degree: number, unit: Dot): Path | null {
  const ts = along(dots);
  const basis = Array.from({ length: degree + 1 }, (_, n) => ts.map((t) => t ** n));
  const parts: number[][] = [];
  for (const axis of axesOf(dots)) {
    const found = leastSquares(basis, column(dots, axis), evenly(dots.length));
    if (!found) return null;
    const least = unit[axis]! * 0.05;
    parts.push(found.map((c) => (Math.abs(c) < least ? 0 : Number(c.toFixed(Math.max(0, Math.ceil(-Math.log10(least))))))));
  }
  return {
    id: `path-${degree}`, name: degree === 1 ? "Straight path" : "Path in powers of t", count: degree + 2,
    parts: parts.map((c) => add(...c.map((v, n) => (v === 0 ? 0 : n === 0 ? v : times(v, power("t", n)))).reverse())),
    from: 0, to: 1, end: 1, ts, at: (t) => parts.map((c) => c.reduceRight((sum, v) => sum * t + v, 0)),
  };
}

/** Straight from corner to corner. */
export function cornerPath(corners: Dot[], dots: Stroke, places: number[], name: string, unit: Dot): Path {
  const fixed = corners.map((dot) => dot.map((v, axis) => toStep(v, unit[axis]! * 0.2)));
  const last = fixed.length - 1;
  const at = (t: number) => {
    const i = Math.min(last - 1, Math.max(0, Math.floor(t)));
    return fixed[i]!.map((v, axis) => v + (fixed[i + 1]![axis]! - v) * (t - i));
  };
  const ts = dots.map((dot, k) => {
    const i = Math.max(0, places.findIndex((p, j) => j < last && k >= p && k <= places[j + 1]!));
    const [a, b] = [fixed[i]!, fixed[i + 1]!];
    const long = a.reduce((sum, v, axis) => sum + ((b[axis]! - v) / unit[axis]!) ** 2, 0);
    const share = a.reduce((sum, v, axis) => sum + ((dot[axis]! - v) * (b[axis]! - v)) / unit[axis]! ** 2, 0) / (long || 1);
    return i + Math.min(1, Math.max(0, share));
  });
  const parts = fixed[0]!.map((_, axis): MathJson => {
    const values = fixed.map((dot) => dot[axis]!);
    return ["Which", ...values.slice(0, -1).flatMap((v, i): MathJson[] => [between(i, "t", i + 1, i === last - 1), add(v, times(toStep(values[i + 1]! - v, unit[axis]! * 0.02), less("t", i)))])];
  });
  return { id: "corners", name, count: 2 * last + 1, parts, from: 0, to: last, end: last, ts, at };
}

export const toStep = (v: number, least: number): number => {
  const digits = Math.min(12, Math.max(0, Math.ceil(-Math.log10(least))));
  const rounded = Number(v.toFixed(digits));
  return rounded === 0 ? 0 : rounded;
};

const TAU = 2 * Math.PI;

/** Waves that all come back to where they began: a Fourier series for each coordinate of a closed curve. */
export function closedPath(dots: Stroke, waves: number, unit: Dot): Path {
  // The gap a hand leaves at the end is shared out along the whole curve.
  const gap = dots.at(-1)!.map((v, axis) => v - dots[0]![axis]!);
  const shares = along(dots);
  const ts = shares.map((t) => t * TAU);
  const basis = [ts.map(() => 1), ...Array.from({ length: waves }, (_, k) => [ts.map((t) => Math.cos((k + 1) * t)), ts.map((t) => Math.sin((k + 1) * t))]).flat()];
  const parts = axesOf(dots).map((axis) => {
    const least = unit[axis]! * 0.05;
    const values = dots.map((dot, i) => dot[axis]! - gap[axis]! * (shares[i]! - 0.5));
    const [mean = 0, ...rest] = leastSquares(basis, values, evenly(dots.length)) ?? [];
    return { mean: toStep(mean, least), terms: Array.from({ length: waves }, (_, k) => [toStep(rest[2 * k] ?? 0, least), toStep(rest[2 * k + 1] ?? 0, least)] as const) };
  });
  return {
    id: `closed-${waves}`, name: "Closed curve", count: 3 + 2 * waves,
    parts: parts.map(({ mean, terms }) => fourierJson(mean, terms)),
    from: 0, to: ["Multiply", 2, "Pi"], end: TAU, ts,
    at: (t) => parts.map(({ mean, terms }) => terms.reduce((sum, [c, s], k) => sum + c * Math.cos((k + 1) * t) + s * Math.sin((k + 1) * t), mean)),
  };
}
export const fourierJson = (mean: number, terms: readonly (readonly [number, number])[]): MathJson =>
  add(mean, ...terms.flatMap(([c, s], k) => [times(c, ["Cos", times(k + 1, "t")]), times(s, ["Sin", times(k + 1, "t")])]));

/** A spline for each coordinate, through the same few places. More are added where the fit is worst until it is close enough. */
export function splinePath(dots: Stroke, unit: Dot, near: number, most: number): Path {
  const ts = along(dots);
  const axes = axesOf(dots);
  const places = [0, 0.33, 0.67, 1];
  const weights = evenly(dots.length);
  for (;;) {
    // Written as 0, 1, 2, …, which is easier to read than shares of the length.
    const knots = axes.map((axis) => (heightsFor(places, ts, column(dots, axis), weights) ?? places.map((p) => dots[Math.round(p * (dots.length - 1))]![axis]!)).map((v) => toStep(v, unit[axis]! * 0.2)));
    const path = knotPath(places, knots, unit, ts);
    const { typical, where } = worstOf(dots, path, unit);
    if (typical <= near || places.length >= most) return path;
    const next = nextKnot(places, ts, where);
    if (next === null) return path;
    places.push(next);
    places.sort((a, b) => a - b);
  }
}

/** A path through known points, reached at known values of t. */
export function knotPath(places: number[], knots: number[][], unit: Dot, ts: number[]): Path {
  const rounded = places.map((p) => Number(p.toFixed(3)));
  const through = knots.map((ys) => splineThrough({ xs: rounded, ys }));
  return {
    id: "spline-path", name: "Freeform path", count: places.length + 4,
    parts: knots.map((ys, axis): MathJson => ["Which", ...pieces({ xs: rounded, ys }).flatMap((piece, i): MathJson[] => [between(rounded[i]!, "t", rounded[i + 1]!, i === rounded.length - 2), pieceJson(piece, "t", rounded[i]!, rounded[i + 1]! - rounded[i]!, unit[axis]! * 0.05)])]),
    from: 0, to: 1, end: 1, ts, at: (t) => through.map((f) => f(t)),
  };
}

/** The middle of the gap between knots where a drawing is furthest from its curve, or null once they are too close to add another. */
export function nextKnot(places: number[], ts: ArrayLike<number>, where: number): number | null {
  const wanted = ts[where]!;
  const width = places.at(-1)! - places[0]!;
  const gaps = places.slice(1).map((p, i) => ({ middle: (p + places[i]!) / 2, size: p - places[i]!, holds: wanted >= places[i]! && wanted <= p }));
  const gap = gaps.find((g) => g.holds && g.size > width * 0.05) ?? gaps.filter((g) => g.size > width * 0.1).sort((a, b) => b.size - a.size)[0];
  return gap?.middle ?? null;
}

export interface Round {
  center: [number, number];
  radii: [number, number];
}

/** The ellipse, or the circle, nearest to a closed drawing. Its axes are upright, as they are in the equation. */
export function roundThrough(dots: Stroke, isCircle: boolean): Round | null {
  const [mx, my] = [0, 1].map((axis) => dots.reduce((sum, dot) => sum + dot[axis]!, 0) / dots.length) as [number, number];
  const scale = sizeOf(dots) / 2;
  const [xs, ys] = [dots.map((d) => (d[0]! - mx) / scale), dots.map((d) => (d[1]! - my) / scale)];
  const ones = evenly(dots.length);
  if (isCircle) {
    const found = leastSquares([xs, ys, ones], xs.map((x, i) => x * x + ys[i]! ** 2), ones);
    if (!found) return null;
    const [a, b, c] = found as [number, number, number];
    const r = Math.sqrt(c + (a * a + b * b) / 4) * scale;
    return Number.isFinite(r) ? { center: [mx + (a / 2) * scale, my + (b / 2) * scale], radii: [r, r] } : null;
  }
  const found = leastSquares([ys.map((y) => y * y), xs, ys, ones], xs.map((x) => -x * x), ones);
  if (!found || !(found[0]! > 0)) return null;
  const [b, c, d, e] = found as [number, number, number, number];
  const [h, k] = [-c / 2, -d / (2 * b)];
  const level = h * h + b * k * k - e;
  if (!(level > 0)) return null;
  return { center: [mx + h * scale, my + k * scale], radii: [Math.sqrt(level) * scale, Math.sqrt(level / b) * scale] };
}

/** (x − h)² + (y − k)² = r², or the same divided through for an ellipse. */
export function roundJson({ center: [h, k], radii: [rx, ry] }: Round): MathJson {
  const [x, y] = [power(less("x", h), 2), power(less("y", k), 2)];
  const square = (r: number) => significant(r * r, 10);
  return rx === ry ? ["Equal", ["Add", x, y], square(rx)] : ["Equal", ["Add", ["Divide", x, square(rx)], ["Divide", y, square(ry)]], 1];
}
