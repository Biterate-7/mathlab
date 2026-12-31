import {
  areaOf, around, centroid, circlesMeet, crossing, distance, enlarged, foot, heading, lineMeetsCircle, plus, positive, quarter, reflected, rotated, signedArea, unit, minus, times, TURN, type Pt as Pair,
} from "@/lib/diagram/geometry";
import { tick } from "./guard";
import { MeaningProblem, type Pt, type Shape } from "./values";

/** Geometry on shapes, with the same arithmetic that diagrams use. */
const flat = (p: Pt): Pair => {
  if (p.length !== 2) throw new MeaningProblem("This works on shapes in the plane only.");
  return p as unknown as Pair;
};
type LineLike = Extract<Shape, { a: Pt }>;
const isLine = (shape: Shape): shape is LineLike => "a" in shape;
export function asLine(shape: Shape, what: string): [Pair, Pair] {
  if (!isLine(shape)) throw new MeaningProblem(`${what} needs a line, a segment, a ray or a vector.`);
  return [flat(shape.a), flat(shape.b)];
}

/** Both ends, however many coordinates they have. */
export const lengthOf = (shape: Shape): number => {
  if (shape.s === "segment" || shape.s === "vector") return Math.hypot(...shape.a.map((v, i) => v - shape.b[i]!));
  if (shape.s === "arc") return Math.abs(shape.by) * shape.r;
  if (shape.s === "circle") return TURN * shape.r;
  if (shape.s === "polygon") return perimeterOf(shape);
  return Infinity;
};
export function perimeterOf(shape: Shape): number {
  if (shape.s === "polygon") return shape.pts[0]?.length === 3 ? shape.pts.reduce((sum, p, i) => sum + Math.hypot(...p.map((v, k) => v - shape.pts[(i + 1) % shape.pts.length]![k]!)), 0) : around(shape.pts as readonly Pair[]);
  if (shape.s === "circle") return TURN * shape.r;
  throw new MeaningProblem("Only a polygon or a circle has a perimeter.");
}
export function enclosedBy(shape: Shape): number {
  if (shape.s === "circle") return Math.PI * shape.r ** 2;
  if (shape.s === "sphere") return 4 * Math.PI * shape.r ** 2;
  if (shape.s === "polygon") return areaOf(shape.pts.map(flat));
  if (shape.s === "arc") return (Math.abs(shape.by) * shape.r ** 2) / 2;
  throw new MeaningProblem("A line has no area.");
}
export function centreOf(shape: Shape): Pt {
  if ("c" in shape) return shape.c;
  if (shape.s === "polygon") return centroid(shape.pts.map(flat));
  if (shape.s === "segment" || shape.s === "vector") return shape.a.map((v, i) => (v + shape.b[i]!) / 2);
  throw new MeaningProblem("A line has no centre.");
}
export function radiusOf(shape: Shape): number {
  if ("r" in shape) return shape.r;
  throw new MeaningProblem("Only a circle has a radius.");
}
export const slopeOf = (shape: Shape): number => {
  const [a, b] = asLine(shape, "A gradient");
  return (b[1] - a[1]) / (b[0] - a[0]);
};

/** Through three points in turn. Points in a row make a straight segment. */
export function arcThrough(a: Pt, b: Pt, c: Pt): Shape {
  const circle = circumcircle(a, b, c);
  if (!Number.isFinite(circle.r)) return { s: "segment", a, b: c };
  const [from, mid, to] = [a, b, c].map((p) => heading(flat(circle.c), flat(p))) as [number, number, number];
  const whole = positive(to - from);
  return { s: "arc", c: circle.c, r: circle.r, from, by: positive(mid - from) < whole ? whole : whole - TURN };
}
export function circumcircle(p: Pt, q: Pt, r: Pt): { s: "circle"; c: Pt; r: number } {
  const [a, b, c] = [flat(p), flat(q), flat(r)];
  const [ab, ac] = [times(plus(a, b), 0.5), times(plus(a, c), 0.5)];
  const at = crossing(ab, plus(ab, quarter(minus(b, a))), ac, plus(ac, quarter(minus(c, a))));
  if (!at) return { s: "circle", c: [NaN, NaN], r: NaN };
  const centre = plus(ab, times(quarter(minus(b, a)), at.t));
  return { s: "circle", c: centre, r: distance(centre, a) };
}
export function incircle(p: Pt, q: Pt, r: Pt): Shape {
  const [a, b, c] = [flat(p), flat(q), flat(r)];
  const [x, y, z] = [distance(b, c), distance(c, a), distance(a, b)];
  const round = x + y + z;
  return { s: "circle", c: times(plus(plus(times(a, x), times(b, y)), times(c, z)), 1 / round), r: (2 * areaOf([a, b, c])) / round };
}
export function bisector(p: Pt, q: Pt, r: Pt): Shape {
  const [a, b, c] = [flat(p), flat(q), flat(r)];
  const way = plus(unit(minus(a, b)), unit(minus(c, b)));
  // A straight angle is halved by the line at right angles to it.
  return { s: "line", a: b, b: plus(b, Math.hypot(...way) < 1e-12 ? quarter(unit(minus(a, b))) : way) };
}
export const perpendicular = (line: Shape, p: Pt): Shape => {
  const [a, b] = asLine(line, "A perpendicular");
  return { s: "line", a: p, b: plus(flat(p), quarter(minus(b, a))) };
};
export const parallel = (line: Shape, p: Pt): Shape => {
  const [a, b] = asLine(line, "A parallel");
  return { s: "line", a: p, b: plus(flat(p), minus(b, a)) };
};
export const perpendicularBisector = (p: Pt, q: Pt): Shape => {
  const middle = times(plus(flat(p), flat(q)), 0.5);
  return { s: "line", a: middle, b: plus(middle, quarter(minus(flat(q), flat(p)))) };
};
export const footOn = (p: Pt, line: Shape): Pt => {
  const [a, b] = asLine(line, "The nearest point");
  return foot(flat(p), a, b);
};
export function tangentsFrom(circle: Shape, p: Pt): Shape[] {
  if (circle.s !== "circle") throw new MeaningProblem("Tangents from a point need a circle.");
  const [c, from] = [flat(circle.c), flat(p)];
  const away = distance(c, from);
  if (away < circle.r * (1 - 1e-9)) return [];
  if (away <= circle.r * (1 + 1e-9)) return [{ s: "line", a: from, b: plus(from, quarter(minus(from, c))) }];
  const middle = times(plus(c, from), 0.5);
  return circlesMeet(c, circle.r, middle, away / 2).map((touch) => ({ s: "line", a: from, b: touch }));
}
/** The angle at the middle point, never more than half a turn. */
export function angleAt(a: Pt, b: Pt, c: Pt): number {
  const [u, v] = [a.map((x, i) => x - b[i]!), c.map((x, i) => x - b[i]!)];
  const along = u.reduce((sum, x, i) => sum + x * v[i]!, 0);
  const across = u.length === 2 ? Math.abs(u[0]! * v[1]! - u[1]! * v[0]!) : Math.hypot(u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!);
  return Math.atan2(across, along);
}

// ------------------------------------------------------------- crossings

/** The straight pieces of a shape, with how far along each still belongs to it. */
const sidesOf = (shape: Shape): { a: Pair; b: Pair; low: number; high: number }[] => {
  if (isLine(shape)) return [{ a: flat(shape.a), b: flat(shape.b), low: shape.s === "line" ? -Infinity : 0, high: shape.s === "segment" || shape.s === "vector" ? 1 : Infinity }];
  if (shape.s === "polygon") return shape.pts.map((p, i) => ({ a: flat(p), b: flat(shape.pts[(i + 1) % shape.pts.length]!), low: 0, high: 1 }));
  return [];
};
const roundOf = (shape: Shape) => {
  if (shape.s === "arc") return { c: flat(shape.c), r: shape.r, has: (p: Pair) => isOnArc(shape, p) };
  return shape.s === "circle" ? { c: flat(shape.c), r: shape.r, has: () => true } : null;
};
const isOnArc = (arc: Extract<Shape, { s: "arc" }>, p: Pair): boolean => {
  const turn = heading(flat(arc.c), p) - arc.from;
  return arc.by >= 0 ? positive(turn + 1e-9) <= arc.by + 2e-9 : positive(-turn + 1e-9) <= -arc.by + 2e-9;
};
const isWithin = (t: number, { low, high }: { low: number; high: number }) => t >= low - 1e-9 && t <= high + 1e-9;

export function crossingsOf(one: Shape, other: Shape): Pt[] {
  const found: Pair[] = [];
  const [round, second] = [roundOf(one), roundOf(other)];
  const [sides, others] = [sidesOf(one), sidesOf(other)];
  for (const s of sides) {
    tick(1 + others.length);
    for (const t of others) {
      const at = crossing(s.a, s.b, t.a, t.b);
      if (at && isWithin(at.t, s) && isWithin(at.u, t)) found.push(plus(s.a, times(minus(s.b, s.a), at.t)));
    }
    if (second) for (const t of lineMeetsCircle(s.a, s.b, second.c, second.r)) {
      const p = plus(s.a, times(minus(s.b, s.a), t));
      if (isWithin(t, s) && second.has(p)) found.push(p);
    }
  }
  if (round) {
    for (const t of sidesOf(other)) for (const at of lineMeetsCircle(t.a, t.b, round.c, round.r)) {
      const p = plus(t.a, times(minus(t.b, t.a), at));
      if (isWithin(at, t) && round.has(p)) found.push(p);
    }
    if (second) found.push(...circlesMeet(round.c, round.r, second.c, second.r).filter((p) => round.has(p) && second.has(p)));
  }
  // Corners are shared by two sides, and would count twice.
  return found.filter((p, i) => {
    tick(1 + i);
    return found.findIndex((q) => distance(p, q) < 1e-9 * (1 + Math.hypot(...p))) === i;
  });
}

// ------------------------------------------------------ transformations

/** Moves every point of a shape. `turn` and `scale` say what happens to angles and lengths, for what is round. */
function moved(shape: Shape, f: (p: Pt) => Pt, scale: number, turn: number | null, flip: ((angle: number) => number) | null = null): Shape {
  if (isLine(shape)) return { ...shape, a: f(shape.a), b: f(shape.b) };
  if (shape.s === "polygon") return { ...shape, pts: shape.pts.map(f) };
  if (shape.s !== "arc") return { ...shape, c: f(shape.c), r: shape.r * Math.abs(scale) };
  if (flip) return { ...shape, c: f(shape.c), from: flip(shape.from), by: -shape.by };
  return { ...shape, c: f(shape.c), r: shape.r * Math.abs(scale), from: shape.from + (turn ?? 0) + (scale < 0 ? Math.PI : 0) };
}
export type Movable = { f: (p: Pt) => Pt; shape: (shape: Shape) => Shape };
const movable = (f: (p: Pt) => Pt, scale = 1, turn = 0, flip: ((angle: number) => number) | null = null): Movable => ({ f, shape: (shape) => moved(shape, f, scale, turn, flip) });

export const translation = (by: Pt): Movable => movable((p) => p.map((v, i) => v + (by[i] ?? 0)));
export const rotation = (angle: number, about: Pt): Movable => movable((p) => (p.length === 3 ? [...rotated([p[0]!, p[1]!], [about[0]!, about[1]!], angle), p[2]!] : rotated(flat(p), flat(about), angle)), 1, angle);
export const enlargement = (factor: number, about: Pt): Movable => movable((p) => (p.length === 2 ? enlarged(flat(p), flat(about), factor) : p.map((v, i) => about[i]! + factor * (v - about[i]!))), factor);
export function reflection(line: Shape): Movable {
  const [a, b] = asLine(line, "A reflection");
  const tilt = 2 * heading(a, b);
  return movable((p) => reflected(flat(p), a, b), 1, 0, (angle) => tilt - angle);
}
/** A matrix acting on points as columns. What it does to a circle isn’t a circle, so those become polygons. */
export function transformed(shape: Shape, f: (p: Pt) => Pt): Shape {
  if (isLine(shape)) return { ...shape, a: f(shape.a), b: f(shape.b) };
  if (shape.s === "polygon") return { ...shape, pts: shape.pts.map(f) };
  if (shape.s === "sphere") throw new MeaningProblem("A matrix can’t be applied to a sphere here.");
  const [from, by] = shape.s === "arc" ? [shape.from, shape.by] : [0, TURN];
  return { s: "polygon", pts: Array.from({ length: 120 }, (_, i) => f([shape.c[0]! + shape.r * Math.cos(from + (by * i) / 120), shape.c[1]! + shape.r * Math.sin(from + (by * i) / 120)])) };
}
export { signedArea };
