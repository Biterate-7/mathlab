import { isClosedForm, isInexact, read, stop, toLatex, type Expr } from "./engine";
import { formatNumber } from "./evaluate";
import { sameEverywhere } from "./numeric";
import type { Check, OperationValue } from "./operation-types";
import { jsonOf, readValue } from "./subject";

/** How answers are written down. */
export const answer = (latex: string, check: Check, more: Partial<OperationValue> = {}): OperationValue => ({
  latex, operand: null, parts: [], exact: true, decimal: null, check, notes: [], table: null, steps: null, ...more,
});

/** LaTeX that is known to read back as the same thing. */
export function show(expr: Expr): string {
  for (const latex of [toLatex(expr), expr.latex]) {
    const parsed = read(latex);
    if (parsed.status !== "parsed") continue;
    if (!Array.isArray(jsonOf(expr)) || expr.unknowns.length === 0) return latex;
    if (sameEverywhere(readValue(latex), expr) !== "differ") return latex;
  }
  return stop("unsupported", "MathLab found an answer it can’t write out reliably.");
}

export interface Described {
  latex: string;
  exact: boolean;
  decimal: string | null;
}

/** A single value, in closed form if there is one. */
export function describe(expr: Expr): Described {
  const value = expr.simplify().evaluate();
  const json = jsonOf(value);
  if (json === "PositiveInfinity") return { latex: "\\infty", exact: true, decimal: null };
  if (json === "NegativeInfinity") return { latex: "-\\infty", exact: true, decimal: null };
  const decimal = formatNumber(value.N());
  if (!decimal || Number.isNaN(value.N().re)) return stop("undefined-value", "This has no defined value.");
  if (!isClosedForm(json) || isInexact(json)) return { latex: decimal.latex, exact: decimal.relation === "=", decimal: null };
  const latex = toLatex(value);
  return { latex, exact: true, decimal: latex === decimal.latex ? null : decimal.latex };
}

export const pointLatex = (x: string, y: string) => `\\left(${x},${y}\\right)`;
