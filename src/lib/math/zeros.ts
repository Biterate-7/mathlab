import { box, ce, isClosedForm, isInexact, toLatex, type Expr } from "./engine";
import { formatDecimal } from "./evaluate";
import { argsOf, headOf, someNode } from "./mathjson";
import { compareAt, numeric, type RealFunction } from "./numeric";
import { jsonOf } from "./subject";
import type { MathJson } from "./types";

export interface Point {
  value: number;
  latex: string;
  exact: boolean;
  expr: Expr;
}

export interface Period {
  value: number;
  expr: Expr;
}

export interface Zeros {
  points: Point[];
  /** Solutions off the real line, when the engine found them. */
  complex: Expr[];
  /** Set when the pattern of zeros repeats. `points` then covers one period from 0. */
  period: Period | null;
  /** "all" when no others can exist; "searched" when none turned up between ±1000. */
  coverage: "all" | "searched";
  /** True of something that is zero for every value. */
  everywhere: boolean;
}

/** Digits shown for rounded values. */
const DIGITS = 7;
export const roundedLatex = (value: number): string => formatDecimal(String(value), DIGITS)?.latex ?? String(value);

export function pointAt(expr: Expr): Point {
  const value = expr.N().re;
  const json = jsonOf(expr);
  const exact = isClosedForm(json) && !isInexact(json);
  const latex = exact ? toLatex(expr) : "";
  // A tangle of roots is less use than a number.
  if (exact && latex.length <= 60) return { value, latex, exact, expr };
  return { value, latex: roundedLatex(value), exact: false, expr };
}

const TRIG: ReadonlySet<string> = new Set(["Sin", "Cos", "Tan", "Sec", "Csc", "Cot"]);

/** The period of an expression built from sines and the like, confirmed at sample points. */
export function periodOf(expr: Expr, variable: string): Period | null {
  const rates: Expr[] = [];
  let usable = true;
  someNode(jsonOf(expr), (node) => {
    if (TRIG.has(headOf(node) ?? "") && someNode(node, (n) => n === variable)) {
      const rate = box(["D", argsOf(node)[0]!, variable]).evaluate();
      if (rate.unknowns.length > 0 || !(Math.abs(rate.N().re) > 1e-9)) usable = false;
      else rates.push(rate);
    }
    return false;
  });
  const [rate] = rates;
  if (!usable || !rate || expr.unknowns.length !== 1) return null;
  const f = numeric(expr, [variable]);
  const base = Math.abs(rate.N().re);
  for (let halves = 1; halves <= 24; halves += 1) {
    const value = (halves * Math.PI) / base;
    if (compareAt(f, (x) => f(x! + value), 1, 1e-8) !== "agree") continue;
    return { value, expr: ce.function("Divide", [ce.function("Multiply", [ce.number(halves), ce.symbol("Pi")]), ce.function("Abs", [rate])]).simplify() };
  }
  return null;
}

function isRoot(f: RealFunction, x: number): boolean {
  const h = 0.01 * (1 + Math.abs(x));
  const scale = [f(x - h), f(x + h)].reduce((sum, v) => sum + (Number.isFinite(v) ? Math.abs(v) : 0), 0);
  // An end of the domain, such as x = 0 for √x, may only be reached from one side.
  return Math.abs(f(x)) <= 1e-7 * (scale + 1e-3);
}

/** Looks for sign changes and touching points on a grid, then closes in on them. */
export function searchZeros(f: RealFunction, from: number, to: number, step: number): number[] {
  const found: number[] = [];
  const add = (x: number) => {
    if (isRoot(f, x) && !found.some((other) => Math.abs(other - x) < 1e-6 * (1 + Math.abs(x)))) found.push(x);
  };
  const count = Math.round((to - from) / step);
  const at = (i: number) => from + i * step + step * 0.0137;
  let [y0, y1] = [f(at(0)), f(at(1))];
  for (let i = 2; i <= count; i += 1) {
    const y2 = f(at(i));
    if (y1 * y2 < 0) add(bisect(f, at(i - 1), at(i)));
    else if (i === 2 && y0 * y1 < 0) add(bisect(f, at(0), at(1)));
    else if (Math.abs(y1) < Math.abs(y0) && Math.abs(y1) < Math.abs(y2) && y0 * y2 > 0 && Math.abs(y0) > 1e-14) {
      add(lowest(f, at(i - 2), at(i)));
    }
    [y0, y1] = [y1, y2];
  }
  return found;
}

function bisect(f: RealFunction, low: number, high: number): number {
  let [a, b] = [low, high];
  const sign = Math.sign(f(a));
  for (let i = 0; i < 80; i += 1) {
    const middle = (a + b) / 2;
    if (Math.sign(f(middle)) === sign) a = middle;
    else b = middle;
  }
  return (a + b) / 2;
}

function lowest(f: RealFunction, low: number, high: number): number {
  let [a, b] = [low, high];
  for (let i = 0; i < 100; i += 1) {
    const [p, q] = [a + (b - a) * 0.382, a + (b - a) * 0.618];
    if (Math.abs(f(p)) < Math.abs(f(q))) b = q;
    else a = p;
  }
  return (a + b) / 2;
}

/** Something like 3/4 that the search came upon, when it can be shown to be exactly that. */
function asFractionZero(expr: Expr, variable: string, value: number): Expr | null {
  for (let q = 1; q <= 24; q += 1) {
    const p = value * q;
    if (Math.abs(p) > 1e6 || Math.abs(p - Math.round(p)) > 1e-7) continue;
    const exact = ce.number([Math.round(p) + 0, q]);
    return isZero(expr.subs({ [variable]: exact })) ? exact : null;
  }
  return null;
}

/** The same points over a shorter period, when they are evenly spread: 0 and π over 2π are 0 over π. */
export function condensed(points: Point[], period: Period): { points: Point[]; period: Period } {
  for (const parts of [6, 4, 3, 2]) {
    if (points.length % parts !== 0) continue;
    const step = period.value / parts;
    const first = points.slice(0, points.length / parts);
    if (points.every((p, i) => Math.abs(p.value - (first[i % first.length]!.value + step * Math.floor(i / first.length))) < 1e-7)) {
      return { points: first, period: { value: step, expr: ce.function("Divide", [period.expr, ce.number(parts)]).simplify() } };
    }
  }
  return { points, period };
}

/** "+2nπ", for any whole number n. */
export const turns = (period: Period): string => {
  const latex = toLatex(period.expr);
  return /\\pi/.test(latex) ? latex.replace(/\\pi/, "n\\pi") : `${latex}n`;
};

/** Writes a number as a simple multiple of π when it is one. */
function asMultipleOfPi(value: number): Expr | null {
  for (let q = 1; q <= 24; q += 1) {
    const p = (value / Math.PI) * q;
    if (Math.abs(p - Math.round(p)) < 1e-8) {
      return ce.function("Multiply", [ce.number([Math.round(p), q]), ce.symbol("Pi")]).simplify();
    }
  }
  return null;
}

const isZero = (expr: Expr): boolean => {
  const value = expr.simplify().evaluate();
  return jsonOf(value) === 0 || value.isSame(0);
};

/**
 * Real values where an expression in one letter is zero. The engine's own
 * solutions are put back into the expression, and a numerical search looks for
 * any it missed, so a partial answer is never passed off as a whole one.
 */
export function realZeros(expr: Expr, variable: string): Zeros {
  const result: Zeros = { points: [], complex: [], period: null, coverage: "searched", everywhere: false };
  const f = numeric(expr, [variable]);
  if (compareAt(f, () => 0) === "agree" && isZero(expr)) return { ...result, coverage: "all", everywhere: true };
  if (!expr.has(variable)) return { ...result, coverage: "all" };

  const period = periodOf(expr, variable);
  const points: Point[] = [];
  const add = (point: Point) => {
    if (!points.some((other) => Math.abs(other.value - point.value) < 1e-6 * (1 + Math.abs(point.value)))) points.push(point);
  };

  for (const solution of symbolicSolutions(expr, variable)) {
    const value = solution.N();
    if (!Number.isFinite(value.re)) continue;
    if (Math.abs(value.im) > 1e-9) {
      result.complex.push(solution);
      continue;
    }
    const placed = period ? intoPeriod(solution, period) : solution;
    const point = pointAt(placed);
    if (isRoot(f, point.value)) add(point);
  }

  // A fraction is zero only where its numerator is.
  const json = jsonOf(expr);
  const numerator = headOf(json) === "Divide" ? box(argsOf(json)[0]!) : expr;
  const coefficients = numerator.polynomialCoefficients(variable)?.map((c) => c.N().re).filter(Number.isFinite) ?? [];
  while (coefficients.length > 1 && coefficients[0] === 0) coefficients.shift();
  const leading = Math.abs(coefficients[0] ?? 0);
  // No root of a polynomial lies beyond this.
  const farthest = leading > 0 ? 1 + Math.max(...coefficients.map(Math.abs)) / leading : Infinity;
  const allSeen = farthest <= 1000 || (coefficients.length > 1 && points.length + result.complex.length === coefficients.length - 1);
  if (period) {
    // Started below 0, so that a zero at 0 itself lies inside the search.
    for (const x of searchZeros(f, -period.value / 40, period.value * 0.99, period.value / 800)) {
      const wrapped = x < -1e-9 ? x + period.value : x;
      const exact = asMultipleOfPi(wrapped);
      add(exact && isZero(expr.subs({ [variable]: exact })) ? pointAt(exact) : approximate(wrapped));
    }
  } else {
    const started = performance.now();
    for (let i = 0; i < 20; i += 1) f(i / 7);
    const slow = performance.now() - started > 2;
    const [near, far] = slow ? [0.25, 25] : [0.02, 0.9];
    for (const x of [...searchZeros(f, -30, 30, near), ...searchZeros(f, -1000, 1000, far)]) {
      const exact = asFractionZero(expr, variable, x);
      add(exact ? pointAt(exact) : approximate(x));
    }
  }

  points.sort((a, b) => a.value - b.value);
  return { ...result, points, period, coverage: allSeen || period ? "all" : "searched" };
}

const approximate = (value: number): Point => ({ value, latex: roundedLatex(value), exact: false, expr: ce.number(value) });

function intoPeriod(solution: Expr, period: Period): Expr {
  const turns = Math.floor(solution.N().re / period.value + 1e-9);
  if (turns === 0) return solution;
  return ce.function("Add", [solution, ce.function("Multiply", [ce.number(-turns), period.expr])]).simplify();
}

/** The engine's solutions in one letter, without any that hold an arbitrary constant. */
export function symbolicSolutions(expr: Expr, variable: string): Expr[] {
  const solved: unknown = expr.solve(variable);
  if (!Array.isArray(solved)) return [];
  return (solved as Expr[]).filter(
    (s) => typeof s?.N === "function" && !someNode(jsonOf(s) as MathJson, (n) => headOf(n) === "ArbitraryConstant" || n === variable),
  );
}
