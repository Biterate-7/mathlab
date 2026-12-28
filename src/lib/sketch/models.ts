import { add, less, polynomial, power, times } from "@/lib/math/formula";
import type { MathJson } from "@/lib/math/types";
import { leastSquares, minimise } from "./solve";

/** Points to be described by a function, with how much each one counts. */
export interface Samples {
  xs: Float64Array;
  ys: Float64Array;
  weights: Float64Array;
}

/** Numbers that can be rounded one at a time without changing what kind of curve it is. */
export interface Fitted {
  parameters: { symbol: string; value: number }[];
  f(p: number[]): (x: number) => number;
  /** The right-hand side, written with the given letter. */
  json(p: number[], variable: MathJson): MathJson;
}

/** A kind of curve people draw and have a name for. */
export interface Family {
  id: string;
  name: string;
  /** How many numbers it takes to say which one it is. Fewer is simpler. */
  count: number;
  /** Added to `count` for kinds that should need a clearer reason to be chosen. */
  caution?: number;
  /**
   * How far off one may be drawn before another kind is thought of, beside the
   * size of the drawing. A wrist turns about the elbow, so what is meant to be
   * straight comes out bowed, by more than any tremble.
   */
  ease?: number;
  fit(samples: Samples): Fitted | null;
}

const named = (symbols: string, values: number[]) => values.map((value, i) => ({ symbol: symbols[i]!, value }));
const map = (xs: Float64Array, f: (x: number) => number) => Float64Array.from(xs, f);
const rangeOf = (xs: Float64Array): [number, number] => [xs[0]!, xs.at(-1)!];
const steps = (from: number, to: number, count: number) => Array.from({ length: count }, (_, i) => from + ((to - from) * i) / (count - 1));

/** Fits a·shape(x; s) + c for every s on offer and keeps the best. The two outer numbers follow from s by least squares. */
function bestShape(samples: Samples, shape: (x: number, s: number) => number, places: number[]): { s: number; a: number; c: number } | null {
  const { xs, ys, weights } = samples;
  const ones = map(xs, () => 1);
  const inner = (s: number) => leastSquares([map(xs, (x) => shape(x, s)), ones], ys, weights);
  const cost = (s: number) => {
    const found = inner(s);
    if (!found) return Infinity;
    let total = 0;
    for (let i = 0; i < xs.length; i += 1) total += weights[i]! * (found[0]! * shape(xs[i]!, s) + found[1]! - ys[i]!) ** 2;
    return Number.isFinite(total) ? total : Infinity;
  };
  const { at, cost: least } = minimise(cost, places);
  const found = least < Infinity ? inner(at) : null;
  return found && { s: at, a: found[0]!, c: found[1]! };
}

/** Least squares in powers of x, worked out about the middle of the data, where it is steady. */
export function polynomialThrough({ xs, ys, weights }: Samples, degree: number): number[] | null {
  const [low, high] = rangeOf(xs);
  const [middle, half] = [(low + high) / 2, (high - low) / 2];
  const found = leastSquares(Array.from({ length: degree + 1 }, (_, n) => map(xs, (x) => ((x - middle) / half) ** n)), ys, weights);
  if (!found) return null;
  // Multiplied out again in powers of x itself.
  let result = [0];
  for (let n = degree; n >= 0; n -= 1) {
    const next = new Array<number>(result.length + 1).fill(0);
    result.forEach((c, i) => {
      next[i + 1]! += c / half;
      next[i]! -= (c * middle) / half;
    });
    next[0]! += found[n]!;
    result = next;
  }
  return result.slice(0, degree + 1);
}
export const evaluate = (coefficients: number[], x: number): number => coefficients.reduceRight((total, c) => total * x + c, 0);

const LETTERS = "abcdefgh";
const polynomialFamily = (id: string, name: string, degree: number): Family => ({
  id,
  name,
  count: degree + 1,
  // Each further power is a less likely thing to have meant.
  caution: (degree - 2) * 0.5,
  fit(samples) {
    const found = polynomialThrough(samples, degree);
    return found && {
      parameters: named(LETTERS, [...found].reverse()),
      f: (p) => { const c = [...p].reverse(); return (x) => evaluate(c, x); },
      json: (p, v) => polynomial([...p].reverse(), v),
    };
  },
});

export const constant: Family = {
  id: "constant", name: "Horizontal line", count: 1, ease: 0.03,
  fit: ({ ys, weights }) => {
    const total = weights.reduce((a, b) => a + b, 0);
    const c = ys.reduce((sum, y, i) => sum + y * weights[i]!, 0) / total;
    return { parameters: named("c", [c]), f: ([p]) => () => p!, json: ([p]) => p! };
  },
};
export const line: Family = {
  id: "line", name: "Straight line", count: 2, ease: 0.03,
  fit(samples) {
    const found = polynomialThrough(samples, 1);
    return found && { parameters: named("mc", [found[1]!, found[0]!]), f: ([m, c]) => (x) => m! * x + c!, json: ([m, c], v) => add(times(m!, v), c!) };
  },
};
export const parabola: Family = {
  id: "quadratic", name: "Parabola", count: 3, ease: 0.024,
  fit(samples) {
    const found = polynomialThrough(samples, 2);
    if (!found || found[2] === 0) return null;
    const [c, b, a] = found as [number, number, number];
    const h = -b / (2 * a);
    return {
      parameters: named("ahk", [a, h, c - a * h * h]),
      f: ([p, q, r]) => (x) => p! * (x - q!) ** 2 + r!,
      json: ([p, q, r], v) => add(times(p!, power(less(v, q!), 2)), r!),
    };
  },
};

const absolute: Family = {
  id: "absolute", name: "Absolute value", count: 3,
  fit(samples) {
    const found = bestShape(samples, (x, h) => Math.abs(x - h), steps(...rangeOf(samples.xs), 41).slice(2, -2));
    return found && {
      parameters: named("ahk", [found.a, found.s, found.c]),
      f: ([a, h, k]) => (x) => a! * Math.abs(x - h!) + k!,
      json: ([a, h, k], v) => add(times(a!, ["Abs", less(v, h!)]), k!),
    };
  },
};

const exponential: Family = {
  id: "exponential", name: "Exponential", count: 3, caution: 0.2,
  fit(samples) {
    const [low, high] = rangeOf(samples.xs);
    const width = high - low;
    // Very gentle growth is a parabola and very steep growth is a corner. Neither would be recognised as an exponential.
    const rates = steps(Math.log(0.6), Math.log(14), 24).map(Math.exp);
    // Measured from the end where it is largest, so that nothing overflows.
    const shape = (x: number, s: number) => Math.exp((s * (x - (s > 0 ? high : low))) / width);
    const sides = [rates.map((r) => -r).reverse(), rates].map((places) => bestShape(samples, shape, places));
    const error = (found: { s: number; a: number; c: number } | null) => (found ? samples.xs.reduce((sum, x, i) => sum + samples.weights[i]! * (found.a * shape(x, found.s) + found.c - samples.ys[i]!) ** 2, 0) : Infinity);
    const found = error(sides[0]!) < error(sides[1]!) ? sides[0]! : sides[1]!;
    if (!found) return null;
    const b = found.s / width;
    const a = found.a * Math.exp(-b * (found.s > 0 ? high : low));
    return {
      parameters: named("abc", [a, b, found.c]),
      f: ([p, q, r]) => (x) => p! * Math.exp(q! * x) + r!,
      json: ([p, q, r], v) => add(times(p!, ["Power", "e", times(q!, v)]), r!),
    };
  },
};

/** Kinds that start or stop somewhere on the x-axis, h, looked for just outside the drawing on either side. */
function beside(id: string, name: string, shape: (u: number) => number, json: (from: MathJson) => MathJson, caution: number): Family {
  return {
    id, name, count: 3, caution,
    fit(samples) {
      const [low, high] = rangeOf(samples.xs);
      const width = high - low;
      const away = steps(Math.log(0.0008), Math.log(2.5), 36).map((v) => Math.exp(v) * width);
      const found = bestShape(samples, (x, d) => shape(x - low + d), away);
      return found && {
        parameters: named("ahk", [found.a, low - found.s, found.c]),
        f: ([a, h, k]) => (x) => a! * shape(x - h!) + k!,
        json: ([a, h, k], v) => add(times(a!, json(less(v, h!))), k!),
      };
    },
  };
}
const logarithm = beside("logarithm", "Logarithm", (u) => (u > 0 ? Math.log(u) : NaN), (u) => ["Ln", u], 0.2);
const root = beside("root", "Square root", (u) => (u >= 0 ? Math.sqrt(u) : NaN), (u) => ["Sqrt", u], 0.5);

const reciprocal: Family = {
  id: "reciprocal", name: "Reciprocal", count: 3, caution: 0.6,
  fit(samples) {
    const [low, high] = rangeOf(samples.xs);
    const width = high - low;
    const away = steps(Math.log(0.01), Math.log(1.5), 30).map((v) => Math.exp(v) * width);
    const tries = [bestShape(samples, (x, d) => 1 / (x - low + d), away), bestShape(samples, (x, d) => 1 / (x - high - d), away)];
    const hs = [low - (tries[0]?.s ?? 0), high + (tries[1]?.s ?? 0)];
    const error = (i: number) => { const t = tries[i]; return t ? samples.xs.reduce((sum, x, k) => sum + samples.weights[k]! * (t.a / (x - hs[i]!) + t.c - samples.ys[k]!) ** 2, 0) : Infinity; };
    const side = error(0) <= error(1) ? 0 : 1;
    const found = tries[side];
    return found
      ? {
          parameters: named("ahk", [found.a, hs[side]!, found.c]),
          f: ([a, h, k]) => (x) => a! / (x - h!) + k!,
          json: ([a, h, k], v) => add(["Divide", a!, less(v, h!)], k!),
        }
      : null;
  },
};

const wave: Family = {
  id: "sine", name: "Sine wave", count: 4,
  fit(samples) {
    const { xs, ys, weights } = samples;
    const [low, high] = rangeOf(xs);
    const [width, middle] = [high - low, (low + high) / 2];
    const ones = map(xs, () => 1);
    const inner = (b: number) => leastSquares([map(xs, (x) => Math.sin(b * (x - middle))), map(xs, (x) => Math.cos(b * (x - middle))), ones], ys, weights);
    const cost = (b: number) => {
      const p = inner(b);
      return p ? xs.reduce((sum, x, i) => sum + weights[i]! * (p[0]! * Math.sin(b * (x - middle)) + p[1]! * Math.cos(b * (x - middle)) + p[2]! - ys[i]!) ** 2, 0) : Infinity;
    };
    // Less than most of a turn shows a hill and no wave, and more than twenty turns can’t be drawn with a finger.
    const { at: b } = minimise(cost, steps((0.85 * 2 * Math.PI) / width, (20 * 2 * Math.PI) / width, 320));
    const p = inner(b);
    if (!p) return null;
    const a = Math.hypot(p[0]!, p[1]!);
    // a sin(b(x − h)) + k, with the h nearest to zero that keeps a positive.
    const period = (2 * Math.PI) / b;
    let h = middle - Math.atan2(p[1]!, p[0]!) / b;
    h -= Math.round(h / period) * period;
    return {
      parameters: named("abhk", [a, b, h, p[2]!]),
      f: ([q, r, s, t]) => (x) => q! * Math.sin(r! * (x - s!)) + t!,
      json: ([q, r, s, t], v) => add(times(q!, ["Sin", s === 0 ? times(r!, v) : r === 1 ? less(v, s!) : ["Multiply", r!, less(v, s!)]]), t!),
    };
  },
};

const bell: Family = {
  id: "bell", name: "Bell curve", count: 4, caution: 0.4,
  fit(samples) {
    const [low, high] = rangeOf(samples.xs);
    const width = high - low;
    const shape = (m: number, s: number) => (x: number) => Math.exp(-(((x - m) / s) ** 2));
    let best: { m: number; s: number; a: number; c: number; cost: number } | null = null;
    const tryAt = (m: number, s: number) => {
      const found = leastSquares([map(samples.xs, shape(m, s)), map(samples.xs, () => 1)], samples.ys, samples.weights);
      if (!found) return;
      const f = shape(m, s);
      const cost = samples.xs.reduce((sum, x, i) => sum + samples.weights[i]! * (found[0]! * f(x) + found[1]! - samples.ys[i]!) ** 2, 0);
      if (!best || cost < best.cost) best = { m, s, a: found[0]!, c: found[1]!, cost };
    };
    for (const m of steps(low + width * 0.15, high - width * 0.15, 21)) for (const s of steps(width * 0.06, width * 0.5, 18)) tryAt(m, s);
    let [dm, ds] = [width * 0.035, width * 0.026];
    for (let i = 0; i < 40 && best; i += 1) {
      const { m, s } = best as { m: number; s: number };
      const before = (best as { cost: number }).cost;
      for (const [p, q] of [[dm, 0], [-dm, 0], [0, ds], [0, -ds]] as const) if (s + q > 0) tryAt(m + p, s + q);
      if ((best as { cost: number }).cost === before) [dm, ds] = [dm / 2, ds / 2];
    }
    if (!best) return null;
    const { a, m, s, c } = best as { a: number; m: number; s: number; c: number };
    return {
      parameters: named("ahsk", [a, m, s, c]),
      f: ([p, q, r, t]) => (x) => p! * Math.exp(-(((x - q!) / r!) ** 2)) + t!,
      json: ([p, q, r, t], v) => add(times(p!, ["Power", "e", ["Negate", ["Power", r === 1 ? less(v, q!) : ["Divide", less(v, q!), r!], 2]]]), t!),
    };
  },
};

/** Half a circle and more, or somewhat less. A flatter arc can’t be told from a parabola. */
const arc: Family = {
  id: "arc", name: "Circular arc", count: 3, caution: 0.2,
  fit({ xs, ys, weights }) {
    const [low, high] = rangeOf(xs);
    const ones = map(xs, () => 1);
    const [mx, my] = [(low + high) / 2, ys.reduce((a, b) => a + b, 0) / ys.length];
    const found = leastSquares([map(xs, (x) => x - mx), ys.map((y) => y - my), ones], xs.map((x, i) => (x - mx) ** 2 + (ys[i]! - my) ** 2), ones);
    if (!found) return null;
    const h = mx + found[0]! / 2;
    const exact = Math.sqrt(found[2]! + (found[0]! ** 2 + found[1]! ** 2) / 4);
    if (!(high - low > exact * 1.7)) return null;
    const r = Math.max(exact, high - h, h - low);
    const side = ys[Math.floor(ys.length / 2)]! > (ys[0]! + ys.at(-1)!) / 2 ? 1 : -1;
    const round = map(xs, (x) => side * Math.sqrt(Math.max(0, r * r - (x - h) ** 2)));
    const total = weights.reduce((a, b) => a + b, 0);
    const k = ys.reduce((sum, y, i) => sum + weights[i]! * (y - round[i]!), 0) / total;
    return {
      parameters: named("rhk", [r, h, k]),
      f: ([p, q, s]) => (x) => side * Math.sqrt(p! * p! - (x - q!) ** 2) + s!,
      json: ([p, q, s], v) => add(times(side, ["Sqrt", ["Subtract", Number((p! * p!).toPrecision(10)), power(less(v, q!), 2)]]), s!),
    };
  },
};

/** Tried in this order. Where two do equally well, the earlier is chosen. */
export const FAMILIES: Family[] = [
  constant, line, parabola, polynomialFamily("cubic", "Cubic", 3), wave, exponential, logarithm, absolute, root, reciprocal, bell, arc,
  polynomialFamily("quartic", "Quartic", 4), polynomialFamily("quintic", "Quintic", 5),
];
