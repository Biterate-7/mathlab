import { compile } from "@/lib/math/compile";
import { between, latexOf, polynomial, significant, trimmed } from "@/lib/math/formula";
import type { MathJson } from "@/lib/math/types";
import { FAMILIES, evaluate, type Fitted, type Samples } from "./models";
import { closedPath, cornerPath, nextKnot, polynomialPath, roundJson, roundThrough, splinePath, toStep, worstOf, type Path, type Round } from "./paths";
import { leastSquares } from "./solve";
import { heightsFor, splineJson, splineThrough } from "./spline";
import { apart, extent, lengthOf, prepare, sizeOf, type Dot, type Prepared, type Stroke } from "./stroke";

/**
 * Turns a drawing into mathematics. Every kind of curve that might describe it
 * is fitted and measured against the drawing, and the simplest one that is close
 * enough is offered first. If no simple one is, the drawing is described by a
 * spline or a path in t instead, never by a formula that doesn’t follow it.
 */
export interface Drawing {
  strokes: Stroke[];
  /** Graph units to a pixel along each axis when it was drawn, so that closeness is judged by eye and not by units. */
  unit: number[];
}

/** What closed outlines are when they are one of the shapes with a name. */
export type Outline = ({ kind: "round" } & Round) | { kind: "rectangle"; center: [number, number]; width: number; height: number };

export interface Candidate {
  id: string;
  /** What people call it: “Parabola”. */
  name: string;
  /**
   * How it is described. `formula` is one expression, `pieces` several with
   * ranges, `path` one for each coordinate, `equation` relates x and y.
   */
  form: "formula" | "pieces" | "path" | "equation";
  json: MathJson;
  latex: string;
  /** The same, only as far as it was drawn. Null where the curve already ends by itself. */
  drawn: { json: MathJson; latex: string } | null;
  parameters: { symbol: string; value: number }[];
  /** Typical distance from the drawing, and the greatest, as shares of the drawing’s size. */
  error: number;
  worst: number;
  /** Typical distance in units of the graph’s vertical axis. */
  deviation: number;
  /** Whether it is close enough to stand for the drawing. */
  isClose: boolean;
  outline?: Outline;
}

/** Drawings smaller than this, in pixels, are taken for slips. */
export const SMALLEST = 24;
/** A simple curve this close to a drawing, beside its size, describes it. Hands seldom draw better than that. */
export const CLOSE = 0.015;
const WORST = 0.055;
const MOST_CANDIDATES = 7;
/** Splines are given knots until they are this close. */
const FOLLOWS = 0.006;
const MOST_KNOTS = 14;

/** The best description comes first. Empty if there is too little to go on. */
export function reconstruct({ strokes, unit }: Drawing): Candidate[] {
  const toPixels = (stroke: Stroke): Stroke => stroke.map((dot) => dot.map((v, axis) => v / unit[axis]!));
  const joined = joinStrokes(strokes.map(toPixels));
  const prepared = joined.map((stroke) => prepare(stroke, SMALLEST)).filter((p) => p !== null);
  if (prepared.length === 0) return [];
  if (unit.length === 3) return prepared.length === 1 ? sorted(pathsFor(prepared[0]!, unit)) : [];
  if (prepared.length === 1) return single(prepared[0]!, unit);
  const several = severalPieces(prepared, unit);
  return several ? [several] : [];
}

/** Whether several strokes are one function drawn in parts. Otherwise each is a curve of its own. */
export function isOneFunction({ strokes, unit }: Drawing): boolean {
  const joined = joinStrokes(strokes.map((s) => s.map((dot) => dot.map((v, axis) => v / unit[axis]!)))).map((s) => prepare(s, SMALLEST)).filter((p) => p !== null);
  return joined.length < 2 || inOrder(joined) !== null;
}

/** A finger lifted for a moment and put back in the same place didn’t mean to start something new. */
export function joinStrokes(strokes: Stroke[]): Stroke[] {
  const result: Stroke[] = [];
  for (const stroke of strokes) {
    if (stroke.length === 0) continue;
    const last = result.at(-1);
    if (last && apart(last.at(-1)!, stroke[0]!) < 18) last.push(...stroke);
    else result.push([...stroke]);
  }
  return result;
}

// --------------------------------------------------------------- functions

interface Line extends Samples {
  /** Which axis it is a function of: 0 for y = f(x), 1 for x = f(y). */
  axis: 0 | 1;
  unit: Dot;
  /** Pixels. */
  size: number;
  /** Between which places the corners are. */
  corners: number[];
}

const RETURNS = 0.04;

/** The drawing as a function of one coordinate, or null if it doubles back along it. */
function lineAlong({ dots, corners }: Prepared, axis: 0 | 1, unit: Dot): Line | null {
  const across = axis === 0 ? 1 : 0;
  let [forward, back] = [0, 0];
  for (let i = 1; i < dots.length; i += 1) {
    const step = dots[i]![axis]! - dots[i - 1]![axis]!;
    if (step > 0) forward += step;
    else back -= step;
  }
  if (Math.min(forward, back) > (forward + back) * RETURNS) return null;
  const [low, high] = extent(dots, axis);
  const size = sizeOf(dots);
  if (high - low < size * 0.05) return null;
  const isReversed = back > forward;
  const ordered = isReversed ? [...dots].reverse() : dots;
  const marked = corners.map((c) => dots[c]![axis]!).sort((a, b) => a - b);
  const kept: Dot[] = [];
  for (const dot of ordered) if (kept.length === 0 || dot[axis]! > kept.at(-1)![axis]!) kept.push(dot);
  if (kept.length < 5) return null;
  // Where the drawing is steep, a distance measured straight up is longer than the real one.
  const weights = Float64Array.from(kept, (_, i) => {
    const [a, b] = [kept[Math.max(0, i - 2)]!, kept[Math.min(kept.length - 1, i + 2)]!];
    const slope = (b[across]! - a[across]!) / (b[axis]! - a[axis]!);
    return 1 / (1 + slope * slope);
  });
  return {
    axis, unit, size, weights,
    xs: Float64Array.from(kept, (dot) => dot[axis]! * unit[axis]!),
    ys: Float64Array.from(kept, (dot) => dot[across]! * unit[across]!),
    corners: marked.map((v) => v * unit[axis]!),
  };
}

function measure(line: Line, f: (x: number) => number): { error: number; worst: number } {
  const unit = line.unit[line.axis === 0 ? 1 : 0]!;
  let [total, worst] = [0, 0];
  for (let i = 0; i < line.xs.length; i += 1) {
    const away = (Math.abs(f(line.xs[i]!) - line.ys[i]!) / unit) * Math.sqrt(line.weights[i]!);
    if (!Number.isFinite(away)) return { error: Infinity, worst: Infinity };
    total += away * away;
    worst = Math.max(worst, away);
  }
  return { error: Math.sqrt(total / line.xs.length) / line.size, worst: worst / line.size };
}

/**
 * Rounds each number as far as can be done without the curve visibly leaving the
 * drawing. What a hand draws is never exact, so more digits would only pretend to be.
 */
export function tidied(values: number[], errorOf: (values: number[]) => number): number[] {
  const base = errorOf(values);
  const spare = Math.max(base * 0.25, 0.0025);
  const result = [...values];
  values.forEach((value, i) => {
    const allowed = base + (spare * (i + 1)) / values.length;
    for (const figures of [0, 1, 2, 3, 4, 5, 6, 8, 10]) {
      const rounded = figures === 0 ? 0 : significant(value, figures);
      const trial = result.with(i, rounded);
      if (errorOf(trial) <= allowed) {
        result[i] = rounded;
        return;
      }
    }
  });
  return result;
}

const variableOf = (line: Line) => (line.axis === 0 ? "x" : "y");
const equationOf = (line: Line, right: MathJson): MathJson => ["Equal", line.axis === 0 ? "y" : "x", right];
const only = (line: Line, right: MathJson): MathJson => {
  const step = line.unit[line.axis]! * 0.5;
  return ["Which", between(toStep(line.xs[0]!, step), variableOf(line), toStep(line.xs.at(-1)!, step)), right];
};

function candidate(line: Line, parts: Pick<Candidate, "id" | "name" | "form" | "parameters"> & { right: MathJson; ends: boolean; allowance: number }): Candidate | null {
  const { right, ends, allowance, ...rest } = parts;
  // Measured from the formula itself, so that the closeness reported is that of what is written.
  const { error, worst } = measure(line, compile(right, [variableOf(line)]));
  if (error === Infinity) return null;
  const json = equationOf(line, right);
  const limited = ends ? null : equationOf(line, only(line, right));
  return {
    ...rest, json, latex: latexOf(json), error, worst, deviation: error * line.size * line.unit[1]!,
    drawn: limited === null ? null : { json: limited, latex: latexOf(limited) },
    isClose: error <= Math.max(CLOSE, allowance) && worst <= Math.max(WORST, allowance * 3),
  };
}

/** The ends of a drawing may lie a rounding outside the ends of its curve. */
const inside = (line: Line, low: number, high: number): Line => ({ ...line, xs: line.xs.map((x) => Math.min(high, Math.max(low, x))) });

const name = (line: Line, base: string) => (line.axis === 1 && base !== "Straight line" ? (base === "Horizontal line" ? "Vertical line" : `Sideways ${base.charAt(0).toLowerCase()}${base.slice(1)}`) : base);

function formulasFor(line: Line, allowance: number): { candidate: Candidate; cost: number }[] {
  return FAMILIES.flatMap((family) => {
    if (line.xs.length <= family.count + 1) return [];
    const fitted: Fitted | null = family.fit(line);
    if (!fitted || !fitted.parameters.every((p) => Number.isFinite(p.value))) return [];
    const values = tidied(fitted.parameters.map((p) => p.value), (p) => measure(line, fitted.f(p)).error);
    const found = candidate(line, {
      id: family.id, name: name(line, family.name), form: "formula", right: fitted.json(values, variableOf(line)), ends: false, allowance,
      parameters: values.map((value, i) => ({ symbol: fitted.parameters[i]!.symbol, value })),
    });
    // A smooth formula rounds off the corners of a drawing. Where it passes well clear of one, it isn’t what was meant.
    const f = fitted.f(values);
    const up = line.unit[line.axis === 0 ? 1 : 0]!;
    const missed = line.corners.filter((at) => {
      const i = line.xs.findIndex((x) => x >= at);
      return i >= 0 && (Math.abs(f(line.xs[i]!) - line.ys[i]!) / up) * Math.sqrt(line.weights[i]!) > line.size * CLOSE;
    }).length * 2;
    return found ? [{ candidate: found, cost: costOf(found, family.count + (family.caution ?? 0) + missed) }] : [];
  });
}
/** Simplicity against closeness. Being right at the edge of close enough costs as much as three more numbers. */
const costOf = (c: Candidate, count: number) => count + 3 * (c.error / CLOSE) ** 2;

/** A few polynomials that meet at the corners. */
function cornersFor(line: Line, allowance: number): { candidate: Candidate; cost: number } | null {
  const [low, high] = [line.xs[0]!, line.xs.at(-1)!];
  const step = line.unit[line.axis]! * 0.5;
  const breaks = [low, ...line.corners.filter((c) => c > low + (high - low) * 0.04 && c < high - (high - low) * 0.04), high].map((v) => toStep(v, step));
  if (breaks.length < 3) return null;
  const degrees = breaks.slice(1).map(() => 1);
  for (;;) {
    const found = meetingAt(line, breaks, degrees);
    if (!found) return null;
    // Bend only the pieces that need it.
    const poor = degrees.map((degree, i) => {
      const held = Array.from(line.xs).flatMap((x, k) => (x >= breaks[i]! && x <= breaks[i + 1]! ? [k] : []));
      const part: Line = { ...line, xs: Float64Array.from(held, (k) => line.xs[k]!), ys: Float64Array.from(held, (k) => line.ys[k]!), weights: Float64Array.from(held, (k) => line.weights[k]!) };
      return degree < 3 && held.length > degree + 2 && measure(part, (x) => evaluate(found[i]!, x)).error > CLOSE * 0.7;
    });
    if (poor.some(Boolean)) {
      poor.forEach((isPoor, i) => {
        if (isPoor) degrees[i]! += 1;
      });
      continue;
    }
    const right = polynomialPieces(found, breaks, variableOf(line), line.unit[line.axis === 0 ? 1 : 0]! * 0.05);
    const straight = degrees.every((d) => d === 1);
    const result = candidate(inside(line, breaks[0]!, breaks.at(-1)!), { id: "corners", name: name(line, straight ? "Straight pieces" : "Pieces that meet"), form: "pieces", right, ends: true, allowance, parameters: [] });
    return result && { candidate: result, cost: costOf(result, breaks.length + degrees.reduce((a, b) => a + b, 0) - 0.5) };
  }
}

/** Polynomials of the given degrees with shared heights where they meet, fitted together. Coefficients in powers of x. */
function meetingAt(line: Line, breaks: number[], degrees: number[]): number[][] | null {
  const { xs, ys, weights } = line;
  const holds = (i: number, x: number) => x >= breaks[i]! && (x < breaks[i + 1]! || i === breaks.length - 2);
  const basis: Float64Array[] = breaks.map((at, k) =>
    Float64Array.from(xs, (x) => (k > 0 && holds(k - 1, x) ? (x - breaks[k - 1]!) / (at - breaks[k - 1]!) : k < breaks.length - 1 && holds(k, x) ? (breaks[k + 1]! - x) / (breaks[k + 1]! - at) : 0)),
  );
  // Bends that vanish at both ends of their piece, so that they never pull the pieces apart.
  const bends = degrees.flatMap((degree, i) => Array.from({ length: degree - 1 }, (_, n) => ({ i, n })));
  for (const { i, n } of bends) {
    const [a, b] = [breaks[i]!, breaks[i + 1]!];
    basis.push(Float64Array.from(xs, (x) => (holds(i, x) ? (((x - a) * (x - b)) / ((b - a) ** 2 / 4)) * ((x - (a + b) / 2) / ((b - a) / 2)) ** n : 0)));
  }
  const found = leastSquares(basis, ys, weights);
  if (!found) return null;
  const heights = found.slice(0, breaks.length).map((v) => toStep(v, line.unit[line.axis === 0 ? 1 : 0]! * 0.2));
  return degrees.map((_, i) => {
    const [a, b] = [breaks[i]!, breaks[i + 1]!];
    const slope = (heights[i + 1]! - heights[i]!) / (b - a);
    let total = [heights[i]! - slope * a, slope, 0, 0];
    bends.forEach((bend, k) => {
      if (bend.i !== i) return;
      const by = (found[breaks.length + k]! * 4) / (b - a) ** 2;
      const arch = [a * b * by, -(a + b) * by, by];
      const [middle, half] = [(a + b) / 2, (b - a) / 2];
      const term = bend.n === 0 ? [...arch, 0] : [(-middle * arch[0]!) / half, (arch[0]! - middle * arch[1]!) / half, (arch[1]! - middle * arch[2]!) / half, arch[2]! / half];
      total = total.map((v, n) => v + term[n]!);
    });
    return total;
  });
}

function polynomialPieces(coefficients: number[][], breaks: number[], variable: string, slack: number): MathJson {
  return ["Which", ...coefficients.flatMap((c, i): MathJson[] => {
    const furthest = Math.max(Math.abs(breaks[i]!), Math.abs(breaks[i + 1]!));
    return [between(breaks[i]!, variable, breaks[i + 1]!, i === coefficients.length - 1), polynomial(trimmed(c, furthest, slack), variable)];
  })];
}

function splineFor(line: Line, allowance: number): Candidate | null {
  const { xs, ys, weights } = line;
  const [low, high] = [xs[0]!, xs.at(-1)!];
  const [step, rise] = [line.unit[line.axis]! * 0.5, line.unit[line.axis === 0 ? 1 : 0]! * 0.2];
  let places = [0, 1 / 3, 2 / 3, 1].map((share) => low + (high - low) * share);
  for (;;) {
    const rounded = places.map((x) => toStep(x, step));
    const heights = heightsFor(rounded, xs, ys, weights);
    if (!heights) return null;
    const knots = { xs: rounded, ys: heights.map((y) => toStep(y, rise)) };
    const f = splineThrough(knots);
    const { error } = measure(line, f);
    if (error > FOLLOWS && places.length < MOST_KNOTS) {
      let [where, most] = [0, -1];
      xs.forEach((x, i) => {
        const away = Math.abs(f(x) - ys[i]!) * Math.sqrt(weights[i]!);
        if (away > most) [where, most] = [i, away];
      });
      const next = nextKnot(places, xs, where);
      if (next !== null) {
        places = [...places, next].sort((a, b) => a - b);
        continue;
      }
    }
    return candidate(inside(line, rounded[0]!, rounded.at(-1)!), { id: "spline", name: "Freeform curve", form: "pieces", right: splineJson(knots, variableOf(line), rise * 0.25), ends: true, allowance, parameters: [] });
  }
}

// -------------------------------------------------------------- everything

function single(prepared: Prepared, unit: Dot): Candidate[] {
  // Someone whose hand shakes more can’t be asked to draw closer than it lets them.
  const allowance = prepared.tremble * 1.8;
  const [across, up] = [lineAlong(prepared, 0, unit), prepared.isClosed ? null : lineAlong(prepared, 1, unit)];
  const [width, height] = [0, 1].map((axis) => { const [low, high] = extent(prepared.dots, axis); return high - low; }) as [number, number];
  const line = across && !(up && width < height * 0.07) ? across : up;
  if (!line) return sorted(pathsFor(prepared, unit));

  const found = formulasFor(line, allowance);
  const corners = line.corners.length > 0 ? cornersFor(line, allowance) : null;
  const spline = splineFor(line, allowance);
  // A tight bend can look like a corner. If a smooth curve follows it as well, it was a bend.
  const isBend = corners !== null && corners.candidate.name.endsWith("ieces that meet") && spline !== null && spline.error <= corners.candidate.error * 1.15;
  if (corners && !isBend) found.push(corners);
  const ranked = found.filter((f) => f.candidate.isClose).sort((a, b) => a.cost - b.cost).map((f) => f.candidate);
  // Whatever else there is, the drawing can always be followed as it is.
  const followed = corners && !isBend && (!spline || corners.candidate.error < spline.error) ? [corners.candidate, spline] : [spline];
  for (const c of followed) if (c && !ranked.includes(c)) ranked.push({ ...c, isClose: true });
  // A few that come near are worth offering, so that someone who meant one of them can say so.
  const near = found.filter((f) => !f.candidate.isClose && f.candidate.error < CLOSE * 4).sort((a, b) => a.cost - b.cost).map((f) => f.candidate);
  return [...ranked, ...near].slice(0, MOST_CANDIDATES);
}

const sorted = (all: { candidate: Candidate; cost: number }[]) =>
  all.sort((a, b) => Number(b.candidate.isClose) - Number(a.candidate.isClose) || a.cost - b.cost).map((c) => c.candidate).slice(0, MOST_CANDIDATES);

function pathsFor({ dots, corners, isClosed, tremble }: Prepared, unit: Dot): { candidate: Candidate; cost: number }[] {
  const allowance = tremble * 1.8;
  const size = sizeOf(dots);
  const real: Stroke = dots.map((dot) => dot.map((v, axis) => v * unit[axis]!));
  const found: { candidate: Candidate; cost: number }[] = [];
  const offer = (path: Path, extra: Partial<Candidate> = {}) => {
    const { typical, worst } = worstOf(real, path, unit);
    const json: MathJson = ["Path", ["Tuple", ...path.parts], ["LessEqual", path.from, "t", path.to]];
    const c: Candidate = {
      id: path.id, name: path.name, form: "path", json, latex: latexOf(json), drawn: null, parameters: [], error: typical / size, worst: worst / size, deviation: typical * unit[1]!,
      isClose: typical / size <= Math.max(CLOSE, allowance) && worst / size <= Math.max(WORST, allowance * 3), ...extra,
    };
    found.push({ candidate: c, cost: costOf(c, path.count) });
    return c;
  };

  if (isClosed) {
    if (unit.length === 2) for (const isCircle of [true, false]) offerRound(real, unit, size, allowance, isCircle, found);
    if (corners.length >= 3) offerPolygon(real, corners, unit, offer);
    for (let waves = 1; waves <= 9; waves += 1) {
      const c = offer(closedPath(real, waves, unit));
      if (c.error <= FOLLOWS) break;
      if (waves < 9) found.pop();
    }
    return found.map((f) => (f.candidate.id.startsWith("closed") ? { ...f, candidate: { ...f.candidate, isClose: true } } : f));
  }
  if (corners.length > 0) {
    const places = [0, ...corners, dots.length - 1];
    offer(cornerPath(places.map((p) => real[p]!), real, places, "Straight pieces", unit));
  }
  for (const degree of unit.length === 3 ? [1, 2, 3] : [2, 3]) {
    const path = polynomialPath(real, degree, unit);
    if (path) offer(path);
  }
  const spline = offer(splinePath(real, unit, FOLLOWS * size, MOST_KNOTS));
  spline.isClose = true;
  return found;
}

function offerRound(real: Stroke, unit: Dot, size: number, allowance: number, isCircle: boolean, found: { candidate: Candidate; cost: number }[]): void {
  const round = roundThrough(real, isCircle);
  if (!round) return;
  const errorOf = ([h, k, rx, ry]: number[]) => {
    const away = real.map(([x, y]) => {
      const [u, v] = [(x! - h!) / rx!, (y! - k!) / (ry ?? rx!)];
      const length = Math.hypot(u, v) || 1;
      // How far it is to the curve, straight out from the middle.
      return Math.hypot((u * rx! * (1 - 1 / length)) / unit[0]!, (v * (ry ?? rx!) * (1 - 1 / length)) / unit[1]!);
    });
    return { error: Math.sqrt(away.reduce((sum, a) => sum + a * a, 0) / away.length) / size, worst: Math.max(...away) / size };
  };
  const exact = [...round.center, round.radii[0], ...(isCircle ? [] : [round.radii[1]])];
  const values = tidied(exact, (p) => (p[2]! > 0 && (p[3] ?? 1) > 0 ? errorOf(p).error : Infinity));
  const [h, k, rx, ry = rx] = values as [number, number, number, number?];
  const tidy: Round = { center: [h, k], radii: [rx, ry] };
  const { error, worst } = errorOf(values);
  const json = roundJson(tidy);
  const c: Candidate = {
    id: isCircle ? "circle" : "ellipse", name: isCircle ? "Circle" : "Ellipse", form: "equation", json, latex: latexOf(json), drawn: null,
    parameters: isCircle ? [{ symbol: "h", value: h }, { symbol: "k", value: k }, { symbol: "r", value: rx }] : [{ symbol: "h", value: h }, { symbol: "k", value: k }, { symbol: "a", value: rx }, { symbol: "b", value: ry }],
    error, worst, deviation: error * size * unit[1]!, isClose: error <= Math.max(CLOSE * 1.4, allowance) && worst <= Math.max(WORST, allowance * 3), outline: { kind: "round", ...tidy },
  };
  found.push({ candidate: c, cost: costOf(c, isCircle ? 2 : 3.5) });
}

function offerPolygon(real: Stroke, corners: number[], unit: Dot, offer: (path: Path, extra?: Partial<Candidate>) => Candidate): void {
  const first = corners[0]!;
  const n = real.length - 1;
  // Starting at a corner, instead of wherever the finger happened to.
  const turned: Stroke = [...real.slice(first, n), ...real.slice(0, first + 1)];
  const places = [...corners.map((c) => c - first), n];
  const points = [...corners.map((c) => real[c]!), real[first]!];
  const upright = corners.length === 4 ? uprightBox(points, unit) : null;
  const path = cornerPath(upright?.points ?? points, turned, places, upright ? "Rectangle" : corners.length === 3 ? "Triangle" : "Polygon", unit);
  const { typical, worst } = worstOf(turned, path, unit);
  const size = sizeOf(real.map((dot) => dot.map((v, axis) => v / unit[axis]!)));
  offer(path, { error: typical / size, worst: worst / size, deviation: typical * unit[1]!, isClose: typical / size <= CLOSE * 1.6 && worst / size <= WORST * 1.2, ...(upright ? { outline: upright.outline } : {}) });
}

/** Four corners that are nearly a rectangle with level sides are meant as one. */
function uprightBox(points: Dot[], unit: Dot): { points: Dot[]; outline: Outline } | null {
  const four = points.slice(0, 4);
  const [cx, cy] = [0, 1].map((axis) => four.reduce((sum, p) => sum + p[axis]!, 0) / 4) as [number, number];
  const signs = four.map((p) => [Math.sign(p[0]! - cx), Math.sign(p[1]! - cy)] as const);
  if (new Set(signs.map(String)).size !== 4) return null;
  const half = [0, 1].map((axis) => four.reduce((sum, p) => sum + Math.abs(p[axis]! - [cx, cy][axis]!), 0) / 4) as [number, number];
  const tilt = Math.max(...four.map((p, i) => Math.hypot((p[0]! - cx - signs[i]![0] * half[0]) / unit[0]!, (p[1]! - cy - signs[i]![1] * half[1]) / unit[1]!)));
  if (tilt > Math.hypot(half[0] / unit[0]!, half[1] / unit[1]!) * 0.16) return null;
  const round = (v: number, axis: number) => toStep(v, unit[axis]! * 0.5);
  const box = { center: [round(cx, 0), round(cy, 1)] as [number, number], width: 2 * round(half[0], 0), height: 2 * round(half[1], 1) };
  const corner = (s: readonly [number, number]): Dot => [box.center[0] + (s[0] * box.width) / 2, box.center[1] + (s[1] * box.height) / 2];
  const placed = signs.map(corner);
  return { points: [...placed, placed[0]!], outline: { kind: "rectangle", ...box } };
}

/** Strokes from left to right that don’t overlap, or null if they do. */
function inOrder(prepared: Prepared[]): Prepared[] | null {
  const inline = [...prepared].sort((a, b) => extent(a.dots, 0)[0] - extent(b.dots, 0)[0]);
  const isApart = inline.every((p, i) => i === 0 || extent(p.dots, 0)[0] >= extent(inline[i - 1]!.dots, 0)[1] - 8);
  return isApart && inline.every((p) => lineAlong(p, 0, [1, 1]) !== null && lengthOf(p.dots) > 0) ? inline : null;
}

/** One function with a rule for each stroke. */
function severalPieces(prepared: Prepared[], unit: Dot): Candidate | null {
  const inline = inOrder(prepared);
  if (!inline) return null;
  const rules: MathJson[] = [];
  let [total, dots, worst, end] = [0, 0, 0, -Infinity];
  const sizes = inline.map((p) => sizeOf(p.dots));
  const size = sizeOf(inline.flatMap((p) => p.dots));
  for (const [i, p] of inline.entries()) {
    const line = lineAlong(p, 0, unit)!;
    const best = single(p, unit).find((c) => c.isClose && c.form !== "path" && c.form !== "equation");
    if (!best || !Array.isArray(best.json)) return null;
    const step = unit[0]! * 0.5;
    const low = Math.max(toStep(line.xs[0]!, step), end);
    const high = toStep(line.xs.at(-1)!, step);
    if (!(high > low)) return null;
    const right = (best.json as MathJson[])[2]!;
    if (best.form === "pieces") rules.push(...(right as MathJson[]).slice(1));
    else rules.push(between(low, "x", high, i === inline.length - 1 || extent(inline[i + 1]!.dots, 0)[0] * unit[0]! > high + step), right);
    end = high;
    total += (best.error * sizes[i]!) ** 2 * p.dots.length;
    dots += p.dots.length;
    worst = Math.max(worst, best.worst * sizes[i]!);
  }
  const json: MathJson = ["Equal", "y", ["Which", ...rules]];
  const error = Math.sqrt(total / dots) / size;
  return { id: "pieces", name: `${inline.length} pieces`, form: "pieces", json, latex: latexOf(json), drawn: null, parameters: [], error, worst: worst / size, deviation: error * size * unit[1]!, isClose: true };
}
