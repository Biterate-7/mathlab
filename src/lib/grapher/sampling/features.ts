import { limitFrom, limitOf, lowestBetween, rootBetween, tidy } from "../engine/numerics";
import type { Piece, Window } from "./curve";

export type FeatureKind = "zero" | "intercept" | "max" | "min" | "inflection" | "hole" | "end" | "crossing";
/** A point worth knowing about. */
export interface Feature {
  kind: FeatureKind;
  x: number;
  y: number;
  of: string;
  /** The other curve, where two cross. */
  with: string | null;
}
export interface Asymptote {
  /** x = at, or y = m x + c. */
  kind: "vertical" | "horizontal" | "oblique";
  at: number;
  m: number;
  c: number;
}
/** What is known about a curve once it has been drawn. */
export type Track = { id: string; pieces: readonly Piece[] } & (
  | { by: "x" | "y"; f: (t: number) => number }
  | { by: "path"; f: (t: number) => readonly number[] }
  | { by: "level"; f: (x: number, y: number) => number }
);
type Fn = (t: number) => number;

const MOST = 80;
const isIn = (v: number, [low, high]: readonly [number, number]): boolean => v >= low - (high - low) * 1e-9 && v <= high + (high - low) * 1e-9;
/** 1.4142135623730951 stays as it is, while 0.9999999999998 is 1. */
const neat = (v: number, span: number): number => (Math.abs(v) < span * 1e-11 ? 0 : tidy(v, Math.max(1e-9 * span, 1e-13)));

/** Everywhere a function is zero between the inputs it was sampled at, touching included. */
export function zerosAlong(g: Fn, at: ArrayLike<number>): number[] {
  const found: number[] = [];
  const n = at.length;
  const values = Array.from({ length: n }, (_, i) => g(at[i]!));
  const size = values.reduce((most, v) => (Number.isFinite(v) && Math.abs(v) < 1e6 ? Math.max(most, Math.abs(v)) : most), 0);
  if (size === 0) return [];
  for (let i = 0; i < n && found.length < MOST; i += 1) {
    const v = values[i]!;
    if (v === 0) {
      // A stretch of zeros isn't a list of points.
      if (values[i - 1] !== 0 && values[i + 1] !== 0) found.push(at[i]!);
      continue;
    }
    const w = values[i + 1];
    if (w !== undefined && v * w < 0) {
      const root = rootBetween(g, at[i]!, at[i + 1]!);
      if (Math.abs(g(root)) < 1e-6 * Math.max(1e-3 * size, Math.min(Math.abs(v), Math.abs(w)))) found.push(root);
      continue;
    }
    const u = values[i - 1];
    if (u !== undefined && w !== undefined && u * v > 0 && v * w > 0 && Math.abs(v) <= Math.abs(u) && Math.abs(v) <= Math.abs(w) && Math.abs(v) < 0.2 * size) {
      const lowest = lowestBetween((t) => Math.abs(g(t)), at[i - 1]!, at[i + 1]!);
      if (Math.abs(g(lowest)) < 1e-11 * Math.max(size, 1e-3)) found.push(settledRoot(lowest));
    }
  }
  return found;
}
/** Where a curve only touches zero, rounding hides the last few digits. */
const settledRoot = (t: number): number => tidy(t, 2e-6);

/** Where a function turns from rising to falling or back, corners included. */
function turningPoints(f: Fn, df: Fn | null, piece: Piece, isAcross: boolean): { t: number; kind: "max" | "min" }[] {
  const { at, points } = piece;
  const out: { t: number; kind: "max" | "min" }[] = [];
  const v = (i: number) => points[2 * i + (isAcross ? 0 : 1)]!;
  for (let i = 1; i < at.length - 1 && out.length < MOST; i += 1) {
    // Level stretches are stepped over, so that a flat top counts once and a constant not at all.
    let j = i;
    while (j < at.length - 1 && v(j) === v(i)) j += 1;
    const [a, b, c] = [v(i - 1), v(i), v(j)];
    const isTop = b > a && b > c;
    const isBottom = b < a && b < c;
    const rise = Math.min(Math.abs(b - a), Math.abs(b - c));
    if ((isTop || isBottom) && rise > 1e-12 * Math.max(1e-6, Math.abs(b))) {
      const [low, high] = [at[i - 1]!, at[j]!];
      let t = lowestBetween(isTop ? (x) => -f(x) : f, low, high);
      if (df) {
        const [p, q] = [df(low), df(high)];
        if (p * q < 0) {
          const root = rootBetween(df, low, high);
          if (Number.isFinite(root) && Math.abs(root - t) < (high - low) * 0.05 && Math.abs(df(root)) < 1e-3 * Math.max(Math.abs(p), Math.abs(q))) t = root;
        }
      }
      // A flat stretch has no single highest point.
      if (j === i + 1 || j - i < 3) out.push({ t, kind: isTop ? "max" : "min" });
    }
    i = Math.max(i, j - 1);
  }
  return out;
}

/** The points on one curve: where it meets the axes, turns, bends the other way, stops, or has a hole. */
export function featuresOf(track: Track, window: Window, more: { d1: Fn | null; d2: Fn | null; divisors: readonly Fn[]; range: readonly [number, number] | null }): Feature[] {
  const out: Feature[] = [];
  const spanX = window.x[1] - window.x[0];
  const spanY = window.y[1] - window.y[0];
  const add = (kind: FeatureKind, x: number, y: number): void => {
    if (!isIn(x, window.x) || !isIn(y, window.y)) return;
    const [nx, ny] = [neat(x, spanX), neat(y, spanY)];
    if (out.some((f) => f.kind === kind && Math.abs(f.x - nx) < spanX * 1e-6 && Math.abs(f.y - ny) < spanY * 1e-6)) return;
    out.push({ kind, x: nx, y: ny, of: track.id, with: null });
  };

  if (track.by === "level") {
    const across = (length: number, [low, high]: readonly [number, number]) => Array.from({ length: length + 1 }, (_, i) => low + ((high - low) * (i + 0.013)) / length);
    for (const x of zerosAlong((t) => track.f(t, 0), across(900, window.x))) add("zero", x, 0);
    for (const y of zerosAlong((t) => track.f(0, t), across(700, window.y))) add("intercept", 0, y);
    return out;
  }
  if (track.by === "path") {
    const { f } = track;
    for (const { at } of track.pieces) {
      for (const t of zerosAlong((s) => f(s)[1]!, at)) add("zero", f(t)[0]!, 0);
      for (const t of zerosAlong((s) => f(s)[0]!, at)) add("intercept", 0, f(t)[1]!);
    }
    for (const piece of track.pieces) for (const { t, kind } of turningPoints((s) => f(s)[1]!, null, piece, false)) add(kind, f(t)[0]!, f(t)[1]!);
    return out;
  }

  const { f } = track;
  const isAcross = track.by === "y";
  const place = (kind: FeatureKind, t: number, v: number) => (isAcross ? add(kind, v, t) : add(kind, t, v));
  for (const piece of track.pieces) {
    for (const t of zerosAlong(f, piece.at)) place(isAcross ? "intercept" : "zero", neat(t, spanX), 0);
    if (!isAcross) for (const { t, kind } of turningPoints(f, more.d1, piece, false)) place(kind, t, f(neat(t, spanX)));
    if (more.d2 && !isAcross) for (const t of inflections(more.d2, piece, window)) place("inflection", t, f(neat(t, spanX)));
  }
  const start = f(0);
  if (Number.isFinite(start)) place(isAcross ? "zero" : "intercept", 0, start);
  if (more.range) for (const t of more.range) if (Number.isFinite(f(t))) place("end", t, f(t));
  if (!isAcross) for (const x of brokenAt(more.divisors, window)) {
    if (Number.isFinite(f(x))) continue;
    const [left, right] = [limitFrom(f, x, -1), limitFrom(f, x, 1)];
    if (Number.isFinite(left) && Math.abs(left - right) < 1e-6 * Math.max(1, Math.abs(left))) add("hole", x, left);
  }
  return out;
}

function inflections(d2: Fn, { at }: Piece, window: Window): number[] {
  const [low, high] = [Math.max(at[0]!, window.x[0]), Math.min(at[at.length - 1]!, window.x[1])];
  if (!(low < high)) return [];
  const xs = Array.from({ length: 401 }, (_, i) => low + ((high - low) * (i + 0.0137)) / 401.1);
  const values = xs.map(d2);
  // Bending too slight to see is only rounding.
  const least = ((window.y[1] - window.y[0]) / (window.x[1] - window.x[0]) ** 2) * 1e-7;
  const out: number[] = [];
  for (let i = 1; i < xs.length && out.length < MOST; i += 1) {
    const [a, b] = [values[i - 1]!, values[i]!];
    if (!(a * b < 0) || Math.max(Math.abs(a), Math.abs(b)) < least) continue;
    const root = rootBetween(d2, xs[i - 1]!, xs[i]!);
    if (Number.isFinite(root) && Math.abs(d2(root)) < 1e-3 * Math.max(Math.abs(a), Math.abs(b), least)) out.push(root);
  }
  return out;
}

/** Where something a curve divides by comes to zero. */
function brokenAt(divisors: readonly Fn[], window: Window): number[] {
  const [low, high] = window.x;
  const xs = Array.from({ length: 1201 }, (_, i) => low + ((high - low) * (i + 0.0093)) / 1200.02);
  const all = divisors.flatMap((d) => zerosAlong(d, xs)).map((x) => neat(x, high - low)).filter((x) => isIn(x, window.x));
  return all.filter((x, i) => all.findIndex((y) => Math.abs(x - y) < 1e-9 * (high - low)) === i).slice(0, MOST);
}

/** The lines a curve y = f(x) closes in on. */
export function asymptotesOf(f: Fn, window: Window, divisors: readonly Fn[], breaks: readonly { at: number; before: number; after: number }[]): Asymptote[] {
  const out: Asymptote[] = [];
  const span = window.x[1] - window.x[0];
  const huge = 1e4 * (window.y[1] - window.y[0]);
  const upright = [...brokenAt(divisors, window), ...breaks.filter((b) => Math.abs(b.before) > huge || Math.abs(b.after) > huge).map((b) => neat(b.at, span))];
  for (const x of upright) {
    if (out.some((a) => Math.abs(a.at - x) < 1e-6 * span)) continue;
    const isBroken = [limitFrom(f, x, -1), limitFrom(f, x, 1)].some((v) => Math.abs(v) === Infinity) || breaks.some((b) => Math.abs(b.at - x) < 1e-6 * span && Math.max(Math.abs(b.before) || 0, Math.abs(b.after) || 0) > huge);
    if (isBroken) out.push({ kind: "vertical", at: x, m: Infinity, c: 0 });
  }
  for (const end of [Infinity, -Infinity]) {
    const level = limitOf(f, end, 0);
    let line: { m: number; c: number } | null = null;
    if (Number.isFinite(level)) line = { m: 0, c: neat(level, 1) };
    else if (Math.abs(level) === Infinity) {
      const m = limitOf((x) => f(x) / x, end, 0);
      const c = Number.isFinite(m) && Math.abs(m) > 1e-9 ? limitOf((x) => f(x) - tidy(m, 1e-7) * x, end, 0) : NaN;
      if (Number.isFinite(c)) line = { m: tidy(m, 1e-7), c: neat(c, 1) };
    }
    if (!line) continue;
    const { m, c } = line;
    // A straight line is not its own asymptote.
    if ([1.3, 7.7, -4.1, 23.9].every((x) => !(Math.abs(f(x) - m * x - c) > 1e-9 * Math.max(1, Math.abs(c))))) continue;
    if (out.some((a) => a.kind !== "vertical" && Math.abs(a.m - m) < 1e-7 && Math.abs(a.c - c) < 1e-6)) continue;
    out.push({ kind: m === 0 ? "horizontal" : "oblique", at: 0, m, c });
  }
  return out;
}

// ----------------------------------------------------------- crossings

/** Zero on the curve, for curves that can say so. */
const levelOf = (track: Track): ((x: number, y: number) => number) | null => {
  if (track.by === "x") return (x, y) => y - track.f(x);
  if (track.by === "y") return (x, y) => x - track.f(y);
  return track.by === "level" ? track.f : null;
};
const pointOf = (track: Track): ((t: number) => readonly number[]) | null => {
  if (track.by === "x") return (t) => [t, track.f(t)];
  if (track.by === "y") return (t) => [track.f(t), t];
  return track.by === "path" ? track.f : null;
};

/** Where two curves meet, whichever kinds of curve they are. */
export function crossingsOf(a: Track, b: Track, window: Window): Feature[] {
  const [spanX, spanY] = [window.x[1] - window.x[0], window.y[1] - window.y[0]];
  const found: [number, number][] = [];
  const add = (x: number, y: number): void => {
    if (!Number.isFinite(x + y) || !isIn(x, window.x) || !isIn(y, window.y) || found.length >= MOST) return;
    if (!found.some(([u, v]) => Math.abs(u - x) < spanX * 1e-5 && Math.abs(v - y) < spanY * 1e-5)) found.push([x, y]);
  };
  const [path, level] = pointOf(a) && levelOf(b) ? [a, b] : [b, a];
  const [point, field] = [pointOf(path), levelOf(level)];
  if (point && field) {
    for (const { at } of path.pieces) {
      for (const t of zerosAlong((s) => { const [x, y] = point(s) as [number, number]; return field(x, y); }, at)) {
        const p = point(t);
        add(p[0]!, p[1]!);
      }
    }
  } else {
    // Two moving points, or two levels: near crossings are read off the lines, and then closed in on.
    const solve = pointOf(a) && pointOf(b) ? meetOnPaths(pointOf(a)!, pointOf(b)!) : meetOnLevels(levelOf(a)!, levelOf(b)!, spanX, spanY);
    for (const near of nearCrossings(a.pieces, b.pieces, window)) {
      const p = solve(near);
      if (p && Math.abs(p[0] - near.x) < spanX * 0.02 && Math.abs(p[1] - near.y) < spanY * 0.02) add(...p);
    }
  }
  return found.map(([x, y]) => ({ kind: "crossing", x: neat(x, spanX), y: neat(y, spanY), of: a.id, with: b.id }));
}

interface Near {
  x: number;
  y: number;
  s: number;
  t: number;
}
/** Where drawn lines cross, found by sorting their steps into squares. */
function nearCrossings(one: readonly Piece[], other: readonly Piece[], window: Window): Near[] {
  const N = 64;
  const [x0, y0] = [window.x[0], window.y[0]];
  const [w, h] = [(window.x[1] - x0) / N, (window.y[1] - y0) / N];
  const squares = new Map<number, [Piece, number][]>();
  const cover = (p: Piece, i: number, visit: (key: number) => void): void => {
    const [ax, ay, bx, by] = [p.points[i]!, p.points[i + 1]!, p.points[i + 2]!, p.points[i + 3]!];
    const [l, r] = [Math.floor((Math.min(ax, bx) - x0) / w), Math.floor((Math.max(ax, bx) - x0) / w)];
    const [d, u] = [Math.floor((Math.min(ay, by) - y0) / h), Math.floor((Math.max(ay, by) - y0) / h)];
    for (let i2 = Math.max(0, l); i2 <= Math.min(N, r); i2 += 1) for (let j = Math.max(0, d); j <= Math.min(N, u); j += 1) visit(j * (N + 1) + i2);
  };
  for (const p of other) for (let i = 0; i + 3 < p.points.length; i += 2) cover(p, i, (key) => {
    const list = squares.get(key);
    if (list) list.push([p, i]);
    else squares.set(key, [[p, i]]);
  });
  const out: Near[] = [];
  for (const p of one) for (let i = 0; i + 3 < p.points.length; i += 2) {
    const [ax, ay] = [p.points[i]!, p.points[i + 1]!];
    const [dx, dy] = [p.points[i + 2]! - ax, p.points[i + 3]! - ay];
    const met = new Set<string>();
    cover(p, i, (key) => {
      for (const [q, j] of squares.get(key) ?? []) {
        if (met.has(`${j}/${q.points[0]}`) || out.length > 400) continue;
        met.add(`${j}/${q.points[0]}`);
        const [cx, cy] = [q.points[j]!, q.points[j + 1]!];
        const [ex, ey] = [q.points[j + 2]! - cx, q.points[j + 3]! - cy];
        const cross = dx * ey - dy * ex;
        if (cross === 0) continue;
        const s = ((cx - ax) * ey - (cy - ay) * ex) / cross;
        const t = ((cx - ax) * dy - (cy - ay) * dx) / cross;
        if (s < -1e-9 || s > 1 + 1e-9 || t < -1e-9 || t > 1 + 1e-9) continue;
        const between = (piece: Piece, k: number, share: number) => (piece.at.length ? piece.at[k / 2]! + (piece.at[k / 2 + 1]! - piece.at[k / 2]!) * share : 0);
        out.push({ x: ax + dx * s, y: ay + dy * s, s: between(p, i, s), t: between(q, j, t) });
      }
    });
  }
  return out;
}

type Solve = (near: Near) => [number, number] | null;
const meetOnPaths = (p: (t: number) => readonly number[], q: (t: number) => readonly number[]): Solve => (near) => {
  let [s, t] = [near.s, near.t];
  for (let k = 0; k < 12; k += 1) {
    const [a, b] = [p(s), q(t)];
    const [e, g] = [a[0]! - b[0]!, a[1]! - b[1]!];
    const [hs, ht] = [1e-6 * Math.max(1, Math.abs(s)), 1e-6 * Math.max(1, Math.abs(t))];
    const [p1, p0, q1, q0] = [p(s + hs), p(s - hs), q(t + ht), q(t - ht)];
    const [pxs, pys, qxt, qyt] = [(p1[0]! - p0[0]!) / (2 * hs), (p1[1]! - p0[1]!) / (2 * hs), (q1[0]! - q0[0]!) / (2 * ht), (q1[1]! - q0[1]!) / (2 * ht)];
    const det = -pxs * qyt + qxt * pys;
    if (!Number.isFinite(det) || det === 0) break;
    const [ds, dt] = [(e * qyt - g * qxt) / det, (pys * e - pxs * g) / det];
    s += ds;
    t += dt;
    if (Math.abs(ds) < 1e-14 * Math.max(1, Math.abs(s)) && Math.abs(dt) < 1e-14 * Math.max(1, Math.abs(t))) break;
  }
  const [a, b] = [p(s), q(t)];
  return Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!) < 1e-7 * Math.max(1, Math.abs(a[0]!), Math.abs(a[1]!)) ? [a[0]!, a[1]!] : null;
};
const meetOnLevels = (f: (x: number, y: number) => number, g: (x: number, y: number) => number, spanX: number, spanY: number): Solve => (near) => {
  let { x, y } = near;
  const [hx, hy] = [spanX * 1e-6, spanY * 1e-6];
  let last = Infinity;
  for (let k = 0; k < 14; k += 1) {
    const [u, v] = [f(x, y), g(x, y)];
    const [fx, fy, gx, gy] = [(f(x + hx, y) - f(x - hx, y)) / (2 * hx), (f(x, y + hy) - f(x, y - hy)) / (2 * hy), (g(x + hx, y) - g(x - hx, y)) / (2 * hx), (g(x, y + hy) - g(x, y - hy)) / (2 * hy)];
    const det = fx * gy - fy * gx;
    if (!Number.isFinite(det) || det === 0) return null;
    const [dx, dy] = [(u * gy - v * fy) / det, (fx * v - gx * u) / det];
    x -= dx;
    y -= dy;
    last = Math.abs(dx) / spanX + Math.abs(dy) / spanY;
    if (last < 1e-14) break;
  }
  return last < 1e-9 ? [x, y] : null;
};
