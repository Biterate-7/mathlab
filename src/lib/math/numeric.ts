import { CompileError, compile } from "./compile";
import { asJson, box, type Expr } from "./engine";
import type { Check } from "./operation-types";
import type { MathJson } from "./types";

/** Numerical second opinions on symbolic answers. */
export type RealFunction = (...values: number[]) => number;

/** A plain numeric function. Falls back on the engine for functions the graph compiler lacks. */
export function numeric(expr: Expr | MathJson, variables: string[]): RealFunction {
  const json = isExpr(expr) ? asJson(expr.json) : expr;
  try {
    return compile(json, variables);
  } catch (error) {
    if (!(error instanceof CompileError)) throw error;
    const boxed = isExpr(expr) ? expr : box(expr);
    return (...values) => {
      const at = Object.fromEntries(variables.map((name, i) => [name, values[i] ?? NaN]));
      const value = boxed.subs(at).N();
      return Math.abs(value.im) < 1e-12 ? value.re : NaN;
    };
  }
}
const isExpr = (value: Expr | MathJson): value is Expr => typeof (value as Expr).N === "function";

const SAMPLES = [0.37, 1.23, 2.71, -0.58, -1.94, 3.6, 0.05, 5.3, -4.4, 12.1, 0.81, -7.7];
/** Stand-ins for letters that are not the variable. Positive, so roots and logarithms of them exist. */
const PARAMETERS = [1.3, 0.7, 2.1, 1.9, 0.4, 3.3];

export type Agreement = "agree" | "differ" | "unknown";

const near = (a: number, b: number, tolerance: number) => Math.abs(a - b) <= tolerance * (1 + Math.abs(a) + Math.abs(b));

/** Compares two functions of `variables[0]` at scattered points, with the other letters held fixed. */
export function compareAt(f: RealFunction, g: RealFunction, variableCount = 1, tolerance = 1e-9): Agreement {
  let compared = 0;
  for (const x of SAMPLES) {
    const values = [x, ...PARAMETERS.slice(0, Math.max(0, variableCount - 1))];
    const [a, b] = [f(...values), g(...values)];
    if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
    if (!near(a, b, tolerance)) return "differ";
    compared += 1;
  }
  return compared >= 3 ? "agree" : "unknown";
}

export function sameEverywhere(a: Expr, b: Expr, variable?: string): Agreement {
  const names = orderedNames([a, b], variable);
  return compareAt(numeric(a, names), numeric(b, names), names.length);
}

export function orderedNames(exprs: Expr[], first?: string): string[] {
  const rest = [...new Set(exprs.flatMap((e) => [...e.unknowns]))].filter((name) => name !== first);
  return first ? [first, ...rest] : rest.length > 0 ? rest : ["x"];
}

/** A five-point estimate of the derivative in the first variable. */
export const slopeOf = (f: RealFunction): RealFunction => (x, ...rest) => {
  const h = 1e-3 * Math.max(1, Math.abs(x) / 10);
  const at = (d: number) => f(x! + d * h, ...rest);
  return (at(-2) - 8 * at(-1) + 8 * at(1) - at(2)) / (12 * h);
};

/** Whether a function that exists at x lacks a single finite slope there. The ends of its domain don't count. */
export function hasCorner(f: RealFunction, x: number): boolean {
  const y = f(x);
  const h = 1e-6 * (1 + Math.abs(x));
  const slope = (d: number) => (f(x + d) - y) / d;
  const [left, right] = [slope(-h), slope(h)];
  if (![y, left, right].every(Number.isFinite)) return false;
  return Math.abs(left - right) > 1e-2 * (1 + Math.abs(left)) || Math.abs(slope(h / 100)) > 3 * (1 + Math.abs(right));
}

/** Tanh-sinh quadrature, which copes with infinite ranges and singular ends. Null if it doesn't settle. */
export function quadrature(f: RealFunction, a: number, b: number): number | null {
  if (a === b) return 0;
  if (a > b) {
    const reversed = quadrature(f, b, a);
    return reversed === null ? null : -reversed;
  }
  const finite = Number.isFinite(a) && Number.isFinite(b);
  // Distances from the ends are kept apart from x itself, to stay accurate near a singular end.
  const term = (t: number): number => {
    const s = (Math.PI / 2) * Math.sinh(t);
    if (finite) {
      const half = (b - a) / 2;
      const distance = (2 * half) / (1 + Math.exp(2 * Math.abs(s)));
      const x = s < 0 ? a + distance : b - distance;
      if (x <= a || x >= b) return 0;
      return (f(x) * half * (Math.PI / 2) * Math.cosh(t)) / Math.cosh(s) ** 2;
    }
    if (Number.isFinite(a) || Number.isFinite(b)) {
      const reach = Math.exp(s);
      const x = Number.isFinite(a) ? a + reach : b - reach;
      return f(x) * reach * (Math.PI / 2) * Math.cosh(t);
    }
    return f(Math.sinh(s)) * Math.cosh(s) * (Math.PI / 2) * Math.cosh(t);
  };
  const LIMIT = finite ? 4 : 4.5;
  let previous = NaN;
  for (let h = 0.25; h >= 1 / 128; h /= 2) {
    let sum = 0;
    for (let k = -Math.round(LIMIT / h); k <= LIMIT / h; k += 1) {
      const value = term(k * h);
      if (Number.isFinite(value)) sum += value;
    }
    const estimate = sum * h;
    if (near(estimate, previous, 1e-9)) return estimate;
    previous = estimate;
  }
  return null;
}

export const verified = (how: string): Check => ({ status: "verified", how });
export const computed = (how: string): Check => ({ status: "computed", how });
