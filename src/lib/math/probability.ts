import { answer, describe } from "./answer";
import { box, ce, stop, type Expr } from "./engine";
import { formatDecimal } from "./evaluate";
import { computed, quadrature, verified } from "./numeric";
import type { Distribution, OperationValue, ProbabilityRange } from "./operation-types";
import { readValue } from "./subject";

/** Chances from the binomial and normal distributions. */

const RELATION = { "=": "=", "<": "<", "<=": "\\le ", ">": ">", ">=": "\\ge " } as const;
const MOST_TRIALS = 1000;

const valueOf = (latex: string, what: string): { expr: Expr; value: number } => {
  const expr = readValue(latex);
  const value = expr.unknowns.length > 0 ? NaN : expr.N().re;
  return Number.isFinite(value) ? { expr, value } : stop("undefined-symbol", `${what} has to be a number.`);
};
const eventLatex = (range: ProbabilityRange): string =>
  "between" in range ? `P(${range.between[0]}\\le X\\le ${range.between[1]})` : `P(X${RELATION[range.relation]}${range.value})`;

export function probability(distribution: Distribution, range: ProbabilityRange): OperationValue {
  return distribution.kind === "binomial" ? binomial(distribution.trials, distribution.chance, range) : normal(distribution.mean, distribution.deviation, range);
}

function binomial(trials: string, chance: string, range: ProbabilityRange): OperationValue {
  const [{ value: n }, { expr: p, value }] = [valueOf(trials, "The number of trials"), valueOf(chance, "The chance of success")];
  if (!Number.isInteger(n) || n < 1 || n > MOST_TRIALS) stop("unsupported", `The number of trials has to be a whole number from 1 to ${MOST_TRIALS}.`);
  if (value < 0 || value > 1) stop("undefined-value", "The chance of success has to be from 0 to 1.");
  const ends = "between" in range ? range.between.map((end) => valueOf(end, "Each end").value) : [valueOf(range.value, "The number of successes").value];
  if (!ends.every(Number.isInteger)) stop("undefined-value", "The number of successes has to be a whole number.");
  const [k, last] = ends as [number, number?];
  const [from, to] = "between" in range ? [k, last!] : { "=": [k, k], "<": [0, k - 1], "<=": [0, k], ">": [k + 1, n], ">=": [k, n] }[range.relation] as [number, number];
  const [low, high] = [Math.max(0, from), Math.min(n, to)];

  // Worked out from one term to the next, for comparison.
  let term = value === 1 ? 0 : (1 - value) ** n;
  let measured = 0;
  for (let i = 0; i <= n; i += 1) {
    if (value === 1) term = i === n ? 1 : 0;
    if (i >= low && i <= high) measured += term;
    if (value < 1) term *= ((n - i) / (i + 1)) * (value / (1 - value));
  }
  const notes = [`$X\\sim B(${n},\\ ${describe(p).latex})$.`];
  // The exact fraction is only worth showing while it can be read.
  const isShort = n <= 12;
  const terms = Array.from({ length: Math.max(0, high - low + 1) }, (_, i) => ["Multiply", ["Binomial", n, low + i], ["Power", p.json, low + i], ["Power", ["Subtract", 1, p.json], n - low - i]]);
  const exact = terms.length === 0 ? ce.number(0) : isShort ? box(["Add", ...terms, 0] as never).evaluate() : null;
  if (exact) {
    if (Math.abs(exact.N().re - measured) > 1e-9) stop("unsupported", "MathLab worked out an answer, but it failed a numerical check, so it isn’t shown.");
    const d = describe(exact);
    const rounded = formatDecimal(String(exact.N().re), 5)!;
    const isTidy = d.exact && d.latex.length <= 24;
    const text = isTidy && d.latex !== rounded.latex ? `=${d.latex}${rounded.relation === "≈" ? "\\approx " : "="}${rounded.latex}` : `${rounded.relation === "≈" ? "\\approx " : "="}${rounded.latex}`;
    return answer(`${eventLatex(range)}${text}`, verified("Working up from one term to the next gives the same value."), { operand: d.latex, exact: isTidy || rounded.relation === "=", decimal: d.decimal, notes });
  }
  const rounded = formatDecimal(String(measured), 5)!.latex;
  return answer(`${eventLatex(range)}\\approx ${rounded}`, computed("Added up numerically, term by term."), { operand: formatDecimal(String(measured), 10)!.latex, exact: false, notes });
}

function normal(mean: string, deviation: string, range: ProbabilityRange): OperationValue {
  const [{ value: mu }, { value: sigma }] = [valueOf(mean, "The mean"), valueOf(deviation, "The standard deviation")];
  if (sigma <= 0) stop("undefined-value", "The standard deviation has to be more than 0.");
  const notes = [`$X\\sim N(${describe(readValue(mean)).latex},\\ ${describe(readValue(deviation)).latex}^2)$, with standard deviation $${describe(readValue(deviation)).latex}$.`];
  if (!("between" in range) && range.relation === "=") {
    return answer(`${eventLatex(range)}=0`, verified("A single value of a continuous distribution has no chance of its own."), { operand: "0", notes: [...notes, "Ask for a range of values instead, such as “less than 1.5”."] });
  }
  const ends = "between" in range ? range.between.map((end) => valueOf(end, "Each end").value) : [valueOf(range.value, "The value").value];
  const [low, high] = "between" in range ? ends as [number, number] : range.relation.startsWith("<") ? [-Infinity, ends[0]!] : [ends[0]!, Infinity];
  if (low > high) stop("syntax", "The first value has to be the smaller one.");
  const below = (x: number): number => (x === Infinity ? 1 : x === -Infinity ? 0 : box(["CDF", ["NormalDistribution", 0, 1], (x - mu) / sigma]).N().re);
  const value = below(high) - below(low);
  const density = (z: number) => Math.exp((-z * z) / 2) / Math.sqrt(2 * Math.PI);
  // Far out there is nothing left to add up.
  const reach = (x: number) => Math.max(-12, Math.min(12, (x - mu) / sigma));
  const measured = reach(low) === reach(high) ? 0 : quadrature(density, reach(low), reach(high));
  if (!Number.isFinite(value) || measured === null || Math.abs(measured - value) > 1e-7) stop("unsupported", "MathLab worked out an answer, but it failed a numerical check, so it isn’t shown.");
  const { latex, relation } = formatDecimal(String(value), 5)!;
  return answer(`${eventLatex(range)}${relation === "≈" ? "\\approx " : "="}${latex}`, verified("Adding up the area under the bell curve numerically gives the same value."), {
    operand: formatDecimal(String(value), 10)!.latex, exact: false, notes,
  });
}
