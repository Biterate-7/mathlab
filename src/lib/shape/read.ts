import { add, less, times } from "@/lib/math/formula";
import { argsOf, headOf, numberValue, someNode } from "@/lib/math/mathjson";
import { compile } from "@/lib/math/compile";
import type { MathJson } from "@/lib/math/types";

/** Reading what kind of formula something is, from its structure alone. */

/** Brackets only group, so they are looked through. */
export function opened(json: MathJson): MathJson {
  let node = json;
  while (headOf(node) === "Delimiter" && argsOf(node).length >= 1 && headOf(argsOf(node)[0]!) !== "Sequence") node = argsOf(node)[0]!;
  return node;
}

export const depends = (json: MathJson, variable: string): boolean => someNode(json, (node) => node === variable);

/** The value of something with no variable in it, or null. */
export function constantOf(json: MathJson, variable = "x"): number | null {
  if (depends(json, variable)) return null;
  try {
    const value = compile(json, [])();
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

const plus = (a: number[], b: number[]) => Array.from({ length: Math.max(a.length, b.length) }, (_, i) => (a[i] ?? 0) + (b[i] ?? 0));
const product = (a: number[], b: number[]) => {
  const result = new Array<number>(a.length + b.length - 1).fill(0);
  a.forEach((p, i) => b.forEach((q, j) => (result[i + j]! += p * q)));
  return result;
};
const scaled = (a: number[], by: number) => a.map((c) => c * by);
const HIGHEST = 6;

/** Coefficients, constant first, if this is a polynomial however it was written. */
export function polynomialOf(json: MathJson, variable: string): number[] | null {
  const node = opened(json);
  if (node === variable) return [0, 1];
  const constant = constantOf(node, variable);
  if (constant !== null) return [constant];
  const args = argsOf(node);
  const parts = () => args.map((arg) => polynomialOf(arg, variable));
  const all = (found: (number[] | null)[], join: (a: number[], b: number[]) => number[]) => {
    if (found.length === 0 || found.some((p) => p === null)) return null;
    const result = (found as number[][]).reduce(join);
    return trim(result).length > HIGHEST + 1 ? null : trim(result);
  };
  switch (headOf(node)) {
    case "Add": return all(parts(), plus);
    case "Subtract": return all(parts().map((p, i) => (i > 0 && p ? scaled(p, -1) : p)), plus);
    case "Negate": return all(parts().map((p) => p && scaled(p, -1)), plus);
    case "Multiply": case "InvisibleOperator": return all(parts(), product);
    case "Divide": {
      const by = constantOf(args[1]!, variable);
      const top = polynomialOf(args[0]!, variable);
      return top && by ? scaled(top, 1 / by) : null;
    }
    case "Square": return all([...parts(), ...parts()], product);
    case "Power": {
      const n = numberValue(opened(args[1]!));
      const base = polynomialOf(args[0]!, variable);
      return base && n !== null && Number.isInteger(n) && n > 0 && n <= HIGHEST ? all(new Array<number[]>(n).fill(base), product) : null;
    }
    default: return null;
  }
}
const trim = (coefficients: number[]) => {
  const largest = Math.max(...coefficients.map(Math.abs));
  let end = coefficients.length;
  while (end > 1 && Math.abs(coefficients[end - 1]!) <= largest * 1e-12) end -= 1;
  return coefficients.slice(0, end);
};

/** Takes the plain scaling and adding off the outside: a·core + k. */
export function outside(json: MathJson, variable: string): { a: number; core: MathJson; k: number } {
  const node = opened(json);
  const args = argsOf(node);
  const varying = args.filter((arg) => depends(arg, variable));
  const same = { a: 1, core: node, k: 0 };
  if (varying.length !== 1) return same;
  const inner = outside(varying[0]!, variable);
  const others = args.filter((arg) => arg !== varying[0]).map((arg) => constantOf(arg, variable));
  if (others.some((v) => v === null)) return same;
  const values = others as number[];
  switch (headOf(node)) {
    case "Add": return { ...inner, k: inner.k + values.reduce((a, b) => a + b, 0) };
    case "Subtract": return args[0] === varying[0] ? { ...inner, k: inner.k - values.reduce((a, b) => a + b, 0) } : args.length === 2 ? { a: -inner.a, core: inner.core, k: values[0]! - inner.k } : same;
    case "Negate": return { a: -inner.a, core: inner.core, k: -inner.k };
    case "Multiply": case "InvisibleOperator": {
      const by = values.reduce((a, b) => a * b, 1);
      return by === 0 ? same : { a: inner.a * by, core: inner.core, k: inner.k * by };
    }
    case "Divide": return args[0] === varying[0] && values[0] !== 0 ? { a: inner.a / values[0]!, core: inner.core, k: inner.k / values[0]! } : same;
    default: return same;
  }
}

/** b·x + c, or null. */
export function linearOf(json: MathJson, variable: string): { b: number; c: number } | null {
  const found = polynomialOf(json, variable);
  return found && found.length === 2 ? { b: found[1]!, c: found[0]! } : null;
}

/** The same formula with something else in place of the variable. */
export function substituted(json: MathJson, variable: string, by: MathJson): MathJson {
  if (json === variable) return by;
  // The head of a node is a name, never a variable.
  return Array.isArray(json) ? [json[0]!, ...argsOf(json).map((arg) => substituted(arg, variable, by))] : json;
}

/**
 * What has already been taken from x wherever it appears, as in sin(x − 2) + (x − 2)²,
 * so that moving a curve again changes that number and doesn’t add another.
 */
export function shiftOf(json: MathJson, variable: string): { base: MathJson; by: number } {
  let by: number | null = null;
  let isShared = true;
  const visit = (node: MathJson): MathJson => {
    const inner = opened(node);
    const args = argsOf(inner);
    const head = headOf(inner);
    if (inner === variable) {
      isShared = false;
      return node;
    }
    if ((head === "Subtract" || head === "Add") && args.length === 2 && args[0] === variable) {
      const value = numberValue(args[1]!);
      const taken = value === null ? null : head === "Subtract" ? value : -value;
      if (taken !== null && (by === null || by === taken)) {
        by = taken;
        return variable;
      }
      isShared = false;
      return node;
    }
    return Array.isArray(inner) ? [inner[0]!, ...args.map(visit)] : node;
  };
  const base = visit(json);
  return isShared && by !== null ? { base, by } : { base: json, by: 0 };
}

/** a·core + k, as short as it can be written. */
export const restored = (a: number, core: MathJson, k: number): MathJson => add(times(a, core), k);
export const moved = (json: MathJson, variable: string, by: number): MathJson => (by === 0 ? json : substituted(json, variable, less(variable, by)));
