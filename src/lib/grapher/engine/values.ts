import { tick } from "./guard";

/** What an expression can come to. */
export interface Complex {
  re: number;
  im: number;
}
/** Two coordinates, or three in space. */
export type Pt = readonly number[];
export type Matrix = readonly (readonly number[])[];
export type Shape =
  | { s: "segment" | "line" | "ray" | "vector"; a: Pt; b: Pt }
  | { s: "circle" | "sphere"; c: Pt; r: number }
  /** Starts at the angle `from` and turns through `by`, both in radians. */
  | { s: "arc"; c: Pt; r: number; from: number; by: number }
  | { s: "polygon"; pts: readonly Pt[] };
/** One letter's new value, ready to be carried out. */
export interface Change {
  n: string;
  value: Value;
  type: Type;
}
export type Scalar = number | boolean | Complex | Pt | Matrix | Shape | Change[];
export type Value = Scalar | readonly Scalar[];

export type Kind = "num" | "bool" | "complex" | "point" | "point3" | "matrix" | "shape" | "action";
export interface Type {
  kind: Kind;
  list: boolean;
}

const NAMES: Record<Kind, string> = {
  num: "a number", bool: "a condition", complex: "a complex number", point: "a point", point3: "a point in space", matrix: "a matrix", shape: "a shape", action: "an action",
};
const MANY: Record<Kind, string> = {
  num: "a list of numbers", bool: "a list of conditions", complex: "a list of complex numbers", point: "a list of points", point3: "a list of points", matrix: "a list of matrices", shape: "a list of shapes", action: "a list of actions",
};
export const describeType = ({ kind, list }: Type): string => (list ? MANY : NAMES)[kind];

/** Something doesn't make sense, though it could be read. */
export class MeaningProblem extends Error {
  /** Letters that have no value, for which sliders can be offered. */
  constructor(message: string, readonly missing: string[] = []) {
    super(message);
    this.name = "MeaningProblem";
  }
}

// ------------------------------------------------------------- complex

export const cx = (re: number, im = 0): Complex => ({ re, im });
/**
 * Sine and cosine that are exactly 0 where they should be. No number in the
 * computer is exactly π, and without this sin(π) would come to 1.2 × 10⁻¹⁶.
 */
const settledAt = (v: number, x: number): number => (Math.abs(v) <= 2.3e-16 * Math.abs(x) && Math.abs(x) > 1 ? 0 : v);
export const sine = (x: number): number => settledAt(Math.sin(x), x);
export const cosine = (x: number): number => settledAt(Math.cos(x), x);
export const cAdd = (a: Complex, b: Complex): Complex => ({ re: a.re + b.re, im: a.im + b.im });
export const cSub = (a: Complex, b: Complex): Complex => ({ re: a.re - b.re, im: a.im - b.im });
export const cMul = (a: Complex, b: Complex): Complex => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re });
/** Nothing can be divided by zero, though a computer’s own arithmetic says ∞. */
export const over = (a: number, b: number): number => (b === 0 ? NaN : a / b);
/** A power, where 0 to a negative one is a division by zero. */
export const raised = (x: number, y: number): number => (x === 0 && y < 0 ? NaN : x ** y);
export function cDiv(a: Complex, b: Complex): Complex {
  const size = b.re * b.re + b.im * b.im;
  return { re: (a.re * b.re + a.im * b.im) / size, im: (a.im * b.re - a.re * b.im) / size };
}
export const cAbs = (z: Complex): number => Math.hypot(z.re, z.im);
export const cArg = (z: Complex): number => Math.atan2(z.im, z.re);
export const cExp = (z: Complex): Complex => {
  const r = Math.exp(z.re);
  return { re: r * cosine(z.im), im: r * sine(z.im) };
};
export const cLn = (z: Complex): Complex => ({ re: Math.log(cAbs(z)), im: cArg(z) });
export function cPow(a: Complex, b: Complex): Complex {
  if (a.re === 0 && a.im === 0) return b.re > 0 ? cx(0) : b.re === 0 && b.im === 0 ? cx(1) : cx(NaN, NaN);
  // Whole powers are multiplied out, so that i² is exactly −1.
  if (b.im === 0 && Number.isInteger(b.re) && Math.abs(b.re) <= 64) {
    let result = cx(1);
    for (let k = 0; k < Math.abs(b.re); k += 1) result = cMul(result, a);
    return b.re < 0 ? cDiv(cx(1), result) : result;
  }
  return cExp(cMul(b, cLn(a)));
}
export function cSqrt(z: Complex): Complex {
  const r = cAbs(z);
  const re = Math.sqrt((r + z.re) / 2);
  const im = Math.sqrt((r - z.re) / 2);
  return { re, im: z.im < 0 ? -im : im };
}
const I = cx(0, 1);
const cSin = (z: Complex): Complex => cx(sine(z.re) * Math.cosh(z.im), cosine(z.re) * Math.sinh(z.im));
const cCos = (z: Complex): Complex => cx(cosine(z.re) * Math.cosh(z.im), -sine(z.re) * Math.sinh(z.im));
const cSinh = (z: Complex): Complex => cx(Math.sinh(z.re) * cosine(z.im), Math.cosh(z.re) * sine(z.im));
const cCosh = (z: Complex): Complex => cx(Math.cosh(z.re) * cosine(z.im), Math.sinh(z.re) * sine(z.im));
const one = cx(1);
export const COMPLEX_FUNCTIONS: Record<string, (z: Complex) => Complex> = {
  sqrt: cSqrt, exp: cExp, ln: cLn, sin: cSin, cos: cCos, tan: (z) => cDiv(cSin(z), cCos(z)), sinh: cSinh, cosh: cCosh, tanh: (z) => cDiv(cSinh(z), cCosh(z)),
  sec: (z) => cDiv(one, cCos(z)), csc: (z) => cDiv(one, cSin(z)), cot: (z) => cDiv(cCos(z), cSin(z)),
  // −i ln(iz + √(1 − z²))
  arcsin: (z) => cMul(cx(0, -1), cLn(cAdd(cMul(I, z), cSqrt(cSub(one, cMul(z, z)))))),
  arccos: (z) => cSub(cx(Math.PI / 2), cMul(cx(0, -1), cLn(cAdd(cMul(I, z), cSqrt(cSub(one, cMul(z, z))))))),
  arctan: (z) => cMul(cx(0, 0.5), cSub(cLn(cSub(one, cMul(I, z))), cLn(cAdd(one, cMul(I, z))))),
};
/** A complex number that is real but for rounding, or NaN. */
export const realOnly = (z: Complex): number => (Math.abs(z.im) <= 1e-9 * Math.max(1, Math.abs(z.re)) ? z.re : NaN);

// ------------------------------------------------------------- matrices

export const identity = (n: number): Matrix => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (__, j) => (i === j ? 1 : 0)));
export const transposed = (m: Matrix): Matrix => m[0]!.map((_, j) => m.map((row) => row[j]!));
export function matrixProduct(a: Matrix, b: Matrix): Matrix {
  if (a[0]!.length !== b.length) throw new MeaningProblem(`A ${size(a)} matrix can’t multiply a ${size(b)} one. The columns of the first must match the rows of the second.`);
  tick(a.length * b.length * b[0]!.length);
  return a.map((row) => b[0]!.map((_, j) => row.reduce((sum, v, k) => sum + v * b[k]![j]!, 0)));
}
export const size = (m: Matrix): string => `${m.length} × ${m[0]!.length}`;
const square = (m: Matrix, what: string): void => {
  if (m.length !== m[0]!.length) throw new MeaningProblem(`Only a square matrix has ${what}, and this one is ${size(m)}.`);
};

/** Row reduction with the largest pivot each time. Rows are scaled for judging what counts as zero. */
export function reduced(m: Matrix): { rows: number[][]; pivots: number[]; det: number } {
  const rows = m.map((row) => [...row]);
  const scale = Math.max(1e-300, ...rows.flat().map(Math.abs));
  const pivots: number[] = [];
  let det = 1;
  let r = 0;
  for (let c = 0; c < rows[0]!.length && r < rows.length; c += 1) {
    tick(rows.length * rows[0]!.length);
    let best = r;
    for (let i = r + 1; i < rows.length; i += 1) if (Math.abs(rows[i]![c]!) > Math.abs(rows[best]![c]!)) best = i;
    if (Math.abs(rows[best]![c]!) <= 1e-12 * scale) {
      for (let i = r; i < rows.length; i += 1) rows[i]![c] = 0;
      continue;
    }
    if (best !== r) {
      [rows[r], rows[best]] = [rows[best]!, rows[r]!];
      det = -det;
    }
    const pivot = rows[r]![c]!;
    det *= pivot;
    for (let j = c; j < rows[r]!.length; j += 1) rows[r]![j]! /= pivot;
    rows[r]![c] = 1;
    for (let i = 0; i < rows.length; i += 1) {
      const by = rows[i]![c]!;
      if (i === r || by === 0) continue;
      for (let j = c; j < rows[i]!.length; j += 1) rows[i]![j]! -= by * rows[r]![j]!;
      rows[i]![c] = 0;
    }
    pivots.push(c);
    r += 1;
  }
  for (const row of rows) for (let j = 0; j < row.length; j += 1) row[j] = tidyEntry(row[j]!);
  return { rows, pivots, det: pivots.length === m.length && m.length === m[0]!.length ? det : 0 };
}
/** 1.0000000000000002 is what is left of a 1. */
const tidyEntry = (v: number): number => {
  const round = Math.round(v * 1e6) / 1e6;
  return Math.abs(v - round) < 1e-13 ? round + 0 : v;
};
/** Small ones are multiplied out, which keeps whole numbers whole. */
export function determinant(m: Matrix): number {
  square(m, "a determinant");
  if (m.length > 4) return reduced(m).det;
  const expand = (rows: Matrix): number =>
    rows.length === 1 ? rows[0]![0]! : rows[0]!.reduce((sum, v, j) => (v === 0 ? sum : sum + (j % 2 ? -v : v) * expand(rows.slice(1).map((row) => row.filter((_, k) => k !== j)))), 0);
  return expand(m);
}
export function inverseOf(m: Matrix): Matrix {
  square(m, "an inverse");
  const n = m.length;
  const { rows, pivots } = reduced(m.map((row, i) => [...row, ...identity(n)[i]!]));
  if (pivots.length < n || pivots[n - 1]! >= n) throw new MeaningProblem("This matrix has no inverse, since its determinant is 0.");
  return rows.map((row) => row.slice(n));
}
export function matrixPower(m: Matrix, n: number): Matrix {
  square(m, "powers");
  if (!Number.isInteger(n) || Math.abs(n) > 1000) throw new MeaningProblem("A matrix can only be raised to a whole number.");
  let base = n < 0 ? inverseOf(m) : m;
  let result = identity(m.length);
  for (let k = Math.abs(n); k > 0; k = Math.floor(k / 2)) {
    if (k % 2 === 1) result = matrixProduct(result, base);
    base = matrixProduct(base, base);
  }
  return result;
}
/** Eigenvalues from the characteristic polynomial, whose roots are found all at once. */
export function eigenvalues(m: Matrix): Complex[] {
  square(m, "eigenvalues");
  const n = m.length;
  // Faddeev–LeVerrier gives the coefficients.
  const c = [1];
  let b = identity(n);
  for (let k = 1; k <= n; k += 1) {
    const product = matrixProduct(m, b);
    const next = -product.reduce((sum, row, i) => sum + row[i]!, 0) / k;
    c.push(next);
    b = product.map((row, i) => row.map((v, j) => (i === j ? v + next : v)));
  }
  return polynomialRoots(c).sort((p, q) => q.re - p.re || q.im - p.im);
}
/** All roots of a polynomial, highest power first, by the Durand–Kerner method. */
export function polynomialRoots(coefficients: number[]): Complex[] {
  const n = coefficients.length - 1;
  if (n < 1) return [];
  if (n === 2) {
    const [a, b, c] = coefficients as [number, number, number];
    const root = cSqrt(cx(b * b - 4 * a * c));
    return [cDiv(cx(-b + root.re, root.im), cx(2 * a)), cDiv(cx(-b - root.re, -root.im), cx(2 * a))];
  }
  const monic = coefficients.map((v) => v / coefficients[0]!);
  const reach = 1 + Math.max(...monic.slice(1).map(Math.abs));
  let roots = Array.from({ length: n }, (_, k) => cMul(cx(Math.min(reach, 2)), cExp(cx(0, (2 * Math.PI * k) / n + 0.4))));
  for (let step = 0; step < 500; step += 1) {
    tick(4 * n * n);
    let moved = 0;
    roots = roots.map((z, i) => {
      const value = monic.reduce((sum, v) => cAdd(cMul(sum, z), cx(v)), cx(0));
      const others = roots.reduce((product, w, j) => (i === j ? product : cMul(product, cSub(z, w))), one);
      const by = cDiv(value, others);
      moved = Math.max(moved, cAbs(by));
      return cSub(z, by);
    });
    if (moved < 1e-15 * reach) break;
  }
  return roots.map((z) => cx(tidyEntry(z.re), Math.abs(z.im) < 1e-7 * Math.max(1, Math.abs(z.re)) ? 0 : tidyEntry(z.im)));
}
