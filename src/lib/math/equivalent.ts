import { limited } from "./engine";
import { parseExpression } from "./evaluate";
import { argsOf, headOf } from "./mathjson";
import { compareAt, numeric, orderedNames, type RealFunction } from "./numeric";
import { boxRaw } from "./subject";

/**
 * Whether expressions say the same as another: equal formulas, or equations
 * whose sides differ by the same thing up to a constant factor, such as
 * x² + 5x + 6 = 0 and (x + 2)(x + 3) = 0. It is a test at sample points, for
 * choosing between readings, and never proof. False also means "can't tell".
 */
export function equivalentTo({ latex, candidates }: { latex: string; candidates: string[] }): boolean[] {
  return candidates.map((candidate) => {
    try {
      return limited(() => says(latex, candidate)) === true;
    } catch {
      return false;
    }
  });
}

function says(first: string, second: string): boolean {
  const [a, b] = [differenceOf(first), differenceOf(second)];
  if (!a || !b || a.isEquation !== b.isEquation) return false;
  const names = orderedNames([a.expr, b.expr]);
  const [f, g] = [numeric(a.expr, names), numeric(b.expr, names)];
  return compareAt(f, g, names.length) === "agree" || (a.isEquation && isMultiple(f, g, names.length));
}

function differenceOf(latex: string) {
  const parsed = parseExpression({ latex });
  if (parsed.status !== "parsed") return null;
  const isEquation = headOf(parsed.json) === "Equal";
  const [left, right] = argsOf(parsed.json);
  return { expr: boxRaw(isEquation ? ["Subtract", left!, right!] : parsed.json), isEquation };
}

function isMultiple(f: RealFunction, g: RealFunction, count: number): boolean {
  const ratios = [0.37, 1.61, -2.23, 3.79, -0.83, 5.17].flatMap((base) => {
    const at = Array.from({ length: count }, (_, i) => base * (1 + 0.31 * i) + 0.13 * i);
    const [a, b] = [f(...at), g(...at)];
    return Number.isFinite(a) && Number.isFinite(b) && Math.abs(b) > 1e-9 ? [a / b] : [];
  });
  const first = ratios[0] ?? 0;
  return ratios.length >= 3 && Math.abs(first) > 1e-9 && ratios.every((r) => Math.abs(r - first) < 1e-7 * Math.abs(first));
}
