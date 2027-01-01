import { tick } from "./guard";

/** Numerical methods on plain functions. Each says NaN, never a guess, where it has no answer. */
export type Fn = (x: number) => number;

// ------------------------------------------------------------ integration

const KRONROD_X = [0.991455371120812639206854697526329, 0.949107912342758524526189684047851, 0.864864423359769072789712788640926, 0.741531185599394439863864773280788, 0.58608723546769113029414483825873, 0.405845151377397166906606412076961, 0.207784955007898467600689403773245, 0];
const KRONROD_W = [0.02293532201052922496373200805897, 0.063092092629978553290700663189204, 0.104790010322250183839876322541518, 0.140653259715525918745189590510238, 0.16900472663926790282829543385276, 0.190350578064785409913256402421014, 0.204432940075298892414161999234649, 0.209482141084727828012999174891714];
const GAUSS_W = [0.129484966168869693270611432679082, 0.27970539148927666790146777142378, 0.381830050505118944950369775488975, 0.417959183673469387755102040816327];

function kronrod(f: Fn, a: number, b: number): { value: number; error: number } {
  const middle = (a + b) / 2;
  const half = (b - a) / 2;
  const centre = f(middle);
  let wide = centre * KRONROD_W[7]!;
  let narrow = centre * GAUSS_W[3]!;
  for (let j = 0; j < 7; j += 1) {
    const step = half * KRONROD_X[j]!;
    const pair = f(middle - step) + f(middle + step);
    wide += pair * KRONROD_W[j]!;
    if (j % 2 === 1) narrow += pair * GAUSS_W[(j - 1) / 2]!;
  }
  tick(15);
  return { value: wide * half, error: Math.abs(wide - narrow) * Math.abs(half) };
}

/**
 * ∫ f from a to b, by adaptive Gauss–Kronrod quadrature. The worst piece is
 * halved until the estimate is good, so sharp features get the attention.
 * NaN if it doesn't settle, as for an area without end.
 */
export function integrate(f: Fn, a: number, b: number, tolerance = 1e-10): number {
  if (a === b) return 0;
  if (Number.isNaN(a) || Number.isNaN(b)) return NaN;
  if (a > b) return -integrate(f, b, a, tolerance);
  if (!Number.isFinite(a) || !Number.isFinite(b)) {
    // The whole line, or half of it, folded into a finite stretch.
    if (!Number.isFinite(a) && !Number.isFinite(b)) return integrate(f, -Infinity, 0, tolerance) + integrate(f, 0, Infinity, tolerance);
    const [end, way] = Number.isFinite(a) ? [a, 1] : [b, -1];
    return integrate((t) => f(end + way * (t / (1 - t))) / (1 - t) ** 2, 0, 1, tolerance);
  }
  type Piece = { a: number; b: number; value: number; error: number };
  const first: Piece = { a, b, ...kronrod(f, a, b) };
  const pieces: Piece[] = [first];
  let { value, error } = first;
  for (let step = 0; step < 400; step += 1) {
    if (Number.isNaN(value)) return NaN;
    if (error <= Math.max(1e-13, tolerance * Math.abs(value))) return value;
    let worst = 0;
    for (let k = 1; k < pieces.length; k += 1) if (pieces[k]!.error > pieces[worst]!.error) worst = k;
    const piece = pieces[worst]!;
    const middle = (piece.a + piece.b) / 2;
    if (middle <= piece.a || middle >= piece.b) break;
    const left: Piece = { a: piece.a, b: middle, ...kronrod(f, piece.a, middle) };
    const right: Piece = { a: middle, b: piece.b, ...kronrod(f, middle, piece.b) };
    pieces[worst] = left;
    pieces.push(right);
    value = 0;
    error = 0;
    for (const p of pieces) {
      value += p.value;
      error += p.error;
    }
  }
  return error <= 1e-6 * Math.max(1, Math.abs(value)) && Number.isFinite(value) ? value : NaN;
}

// ---------------------------------------------------------- derivatives

/** A derivative worked out from nearby values, for what has no rule. */
export function slope(f: Fn, x: number, order = 1): number {
  if (order > 1) return slope((t) => slope(f, t, order - 1), x);
  // Ridders' method: differences over shrinking steps, extrapolated to none.
  const scale = Math.max(1, Math.abs(x));
  let best = NaN;
  let error = Infinity;
  let h = 0.02 * scale;
  let previous: number[] = [];
  for (let i = 0; i < 9; i += 1) {
    const row = [(f(x + h) - f(x - h)) / (2 * h)];
    let factor = 1;
    for (let j = 1; j <= i; j += 1) {
      factor *= 3.24;
      row.push((factor * row[j - 1]! - previous[j - 1]!) / (factor - 1));
      const off = Math.max(Math.abs(row[j]! - row[j - 1]!), Math.abs(row[j]! - previous[j - 1]!));
      if (off < error) {
        error = off;
        best = row[j]!;
      }
    }
    previous = row;
    h /= 1.8;
  }
  // Slopes that differ on the two sides belong to a corner, where there is none.
  const e = 1e-6 * scale;
  const middle = f(x);
  const [left, right] = [(middle - f(x - e)) / e, (f(x + e) - middle) / e];
  if (Math.abs(left - right) > 1e-2 * Math.max(1, Math.abs(left), Math.abs(right))) return NaN;
  return best;
}

// ----------------------------------------------------------------- limits

/** Where f is heading as its input closes in on `at` from one side: a number, ±∞, or NaN if it settles on nothing. */
export function limitFrom(f: Fn, at: number, side: -1 | 1): number {
  const isFar = !Number.isFinite(at);
  const scale = isFar ? 1 : Math.max(1, Math.abs(at));
  const g = (h: number) => (isFar ? f((at > 0 ? 1 : -1) / h) : f(at + side * h * scale));
  const values: number[] = [];
  const steps: number[] = [];
  for (let k = 2; k <= 26; k += 1) {
    const h = 2 ** -k;
    const v = g(h);
    if (Number.isNaN(v)) {
      if (k > 12) return NaN;
      values.length = 0;
      steps.length = 0;
      continue;
    }
    values.push(v);
    steps.push(h);
  }
  if (values.length < 6) return NaN;
  const [last, before, earlier] = [values.at(-1)!, values.at(-2)!, values.at(-6)!];
  if (!Number.isFinite(last)) return last;
  // Growing without end: by a steady factor for a power, or a steady amount for a logarithm.
  const isGrowing = values.slice(-6).every((v, i, all) => i === 0 || (Math.sign(v) === Math.sign(all[0]!) && Math.abs(v) > Math.abs(all[i - 1]!)));
  if (isGrowing) {
    if (Math.abs(last) > 1.3 * Math.abs(before) || Math.abs(last) > 1e8) return Math.sign(last) * Infinity;
    const jumps = values.slice(-6).map((v, i, all) => (i === 0 ? 0 : Math.abs(v - all[i - 1]!))).slice(1);
    if (jumps.at(-1)! > 1e-3 && jumps.every((j) => Math.abs(j / jumps[0]! - 1) < 0.2 || j > jumps[0]!)) return Math.sign(last) * Infinity;
  }
  // Neville's scheme takes a run of values down to a step of zero.
  let best = NaN;
  let error = Infinity;
  for (let from = 0; from + 5 <= values.length; from += 1) {
    const row = values.slice(from, from + 5);
    const h = steps.slice(from, from + 5);
    let estimate = NaN;
    for (let j = 1; j < row.length; j += 1) {
      for (let i = row.length - 1; i >= j; i -= 1) row[i] = (h[i - j]! * row[i]! - h[i]! * row[i - 1]!) / (h[i - j]! - h[i]!);
      const next = row[row.length - 1]!;
      if (Math.abs(next - estimate) < error) {
        error = Math.abs(next - estimate);
        best = next;
      }
      estimate = next;
    }
  }
  const size = Math.max(1, Math.abs(best));
  // Roots approach their limit too slowly for that, but the last values already agree.
  if (!(error < 1e-6 * size) || Math.abs(best - last) > 1e-2 * size) {
    if (Math.abs(last - before) < 1e-3 * Math.max(1, Math.abs(last)) && Math.abs(last - earlier) < 1e-2 * Math.max(1, Math.abs(last))) {
      const direct = g(1e-13);
      const nearby = g(4e-13);
      return Number.isFinite(direct) && Math.abs(direct - nearby) < 1e-5 * Math.max(1, Math.abs(direct)) ? tidy(direct, 1e-6) : NaN;
    }
    return NaN;
  }
  // Something that swings about can look settled between two steps.
  for (const h of [3.1e-5, 1.7e-6, 7.3e-7]) if (Math.abs(g(h) - best) > 0.05 * size) return NaN;
  return tidy(best, Math.max(1e-10, error));
}

export function limitOf(f: Fn, at: number, side: -1 | 0 | 1): number {
  if (!Number.isFinite(at)) return limitFrom(f, at, at > 0 ? -1 : 1);
  if (side !== 0) return limitFrom(f, at, side);
  const [left, right] = [limitFrom(f, at, -1), limitFrom(f, at, 1)];
  if (left === right) return left;
  return Math.abs(left - right) <= 1e-6 * Math.max(1, Math.abs(left)) ? (left + right) / 2 : NaN;
}

/** A value within the error of a round number is that number. */
export function tidy(v: number, error = 1e-10): number {
  if (!Number.isFinite(v)) return v;
  for (const places of [0, 1, 2, 3, 4, 5, 6]) {
    const round = Number(v.toFixed(places));
    if (Math.abs(round - v) <= error) return round === 0 ? 0 : round;
  }
  return v;
}

// ------------------------------------------------------------------ roots

/** The root between two inputs whose values differ in sign, by Brent's method. */
export function rootBetween(f: Fn, low: number, high: number, tolerance = 0): number {
  let [a, b, fa, fb] = [low, high, f(low), f(high)];
  if (fa === 0) return a;
  if (fb === 0) return b;
  let [c, fc] = [a, fa];
  let d = b - a;
  let e = d;
  for (let i = 0; i < 120; i += 1) {
    if (Math.sign(fb) === Math.sign(fc)) {
      [c, fc] = [a, fa];
      d = b - a;
      e = d;
    }
    if (Math.abs(fc) < Math.abs(fb)) {
      [a, b, c] = [b, c, b];
      [fa, fb, fc] = [fb, fc, fb];
    }
    const least = 2 * Number.EPSILON * Math.abs(b) + tolerance / 2;
    const m = (c - b) / 2;
    if (Math.abs(m) <= least || fb === 0) return b;
    if (Math.abs(e) >= least && Math.abs(fa) > Math.abs(fb)) {
      const s = fb / fa;
      let p: number;
      let q: number;
      if (a === c) {
        p = 2 * m * s;
        q = 1 - s;
      } else {
        const r = fb / fc;
        q = fa / fc;
        p = s * (2 * m * q * (q - r) - (b - a) * (r - 1));
        q = (q - 1) * (r - 1) * (s - 1);
      }
      if (p > 0) q = -q;
      else p = -p;
      if (2 * p < Math.min(3 * m * q - Math.abs(least * q), Math.abs(e * q))) {
        e = d;
        d = p / q;
      } else {
        d = m;
        e = m;
      }
    } else {
      d = m;
      e = m;
    }
    a = b;
    fa = fb;
    b += Math.abs(d) > least ? d : m > 0 ? least : -least;
    fb = f(b);
    if (Number.isNaN(fb)) return NaN;
  }
  return b;
}

/** The lowest point between two inputs, by golden section. */
export function lowestBetween(f: Fn, low: number, high: number): number {
  const golden = (Math.sqrt(5) - 1) / 2;
  let [a, b] = [low, high];
  let c = b - golden * (b - a);
  let d = a + golden * (b - a);
  let [fc, fd] = [f(c), f(d)];
  for (let i = 0; i < 90 && b - a > 1e-10 * (1 + Math.abs(a)); i += 1) {
    if (fc < fd) {
      [b, d, fd] = [d, c, fc];
      c = b - golden * (b - a);
      fc = f(c);
    } else {
      [a, c, fc] = [c, d, fd];
      d = a + golden * (b - a);
      fd = f(d);
    }
  }
  return (a + b) / 2;
}

/** The input nearest zero at which f takes a value, for the inverse of a function. */
export function inverseAt(f: Fn, value: number): number {
  const g = (x: number) => f(x) - value;
  let found = NaN;
  const consider = (x: number) => {
    if (Number.isFinite(x) && (Number.isNaN(found) || Math.abs(x) < Math.abs(found) - 1e-12 || (Math.abs(Math.abs(x) - Math.abs(found)) <= 1e-12 && x > found))) found = x;
  };
  // Outwards from zero, in steps that lengthen.
  for (const way of [1, -1]) {
    let [x, v] = [0, g(0)];
    if (v === 0) return 0;
    for (let step = 0.05; Math.abs(x) < 1e6; step *= 1.06) {
      const next = x + way * step;
      const w = g(next);
      if (w === 0) consider(next);
      else if (Number.isFinite(v) && Number.isFinite(w) && Math.sign(v) !== Math.sign(w)) {
        const root = rootBetween(g, Math.min(x, next), Math.max(x, next));
        // A jump across the value isn't a root.
        if (Math.abs(g(root)) < 1e-6 * Math.max(1, Math.abs(value))) consider(root);
      }
      if (!Number.isNaN(found) && Math.sign(found) === way) break;
      [x, v] = [next, w];
    }
    tick(200);
  }
  return found;
}
