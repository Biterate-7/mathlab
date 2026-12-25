import { CompileError, compile } from "./compile";
import { judge, type Convergence } from "./convergence";
import { OperationError, ce, limited, read, stop } from "./engine";
import { formatDecimal } from "./evaluate";
import { argsOf, headOf, someNode } from "./mathjson";
import { limitAt } from "./functions";
import {
  ONE, ZERO, compareSizes, exactValue, interpolate, isWhole, isZero, lengthOf, minus, negate, over, plus, polynomialLatex, raise, rationalFunction, same,
  samePolynomial, times, toLatex, toNumber, valueOf, whole, type Rational,
} from "./rational";
import { boxRaw, jsonOf } from "./subject";
import type { MathIssue, MathJson } from "./types";

/** A sum worked out term by term, with whatever can be proved about it. */
export interface SeriesInput {
  term: string;
  index: string;
  from: number;
  to: number;
  infinite: boolean;
}

export interface Amount {
  latex: string;
  value: number;
  /** False when `latex` has been rounded. */
  exact: boolean;
}

/** An arrangement of shapes whose sizes are the terms, where the sum can be seen. */
export type Arrangement = "triangle" | "gnomon" | "squares" | "halves";

export interface SeriesValue {
  terms: (Amount & { k: number })[];
  /** `partial[i]` is the sum of the first i + 1 terms. */
  partial: Amount[];
  total: Amount & { decimal: string | null };
  /** The sum up to n as a formula in n, proved for every n. */
  closedForm: { letter: string; latex: string } | null;
  /** Only for an infinite series. */
  convergence: Convergence | null;
  arrangement: Arrangement | null;
}
export type SeriesResult = { status: "done"; value: SeriesValue } | { status: "issue"; issue: MathIssue };

/** Fractions longer than this are shown as decimals. */
const READABLE = 14;
const READABLE_TOTAL = 40;

const amount = (exact: Rational | null, value: number, limit = READABLE): Amount => {
  if (exact && lengthOf(exact) <= limit) return { latex: toLatex(exact), value, exact: true };
  const rounded = formatDecimal(String(value), 10);
  return { latex: rounded?.latex ?? String(value), value, exact: false };
};

/** The term as an expression in the letter k, whatever the index is called. */
function readTerm(latex: string, index: string): { raw: MathJson; json: MathJson } {
  const parsed = read(latex);
  if (parsed.status === "empty") return stop("incomplete", "Write the term to add up.");
  if (parsed.status === "issue") throw new OperationError(parsed.issue);
  if (headOf(parsed.json) === "Equal") stop("syntax", "Write only the term, without an equals sign.");
  if (headOf(parsed.json) === "Sum") stop("syntax", "Write only the term. The sum sign and its limits are already there.");
  if (index !== "k" && someNode(parsed.json, (node) => node === "k")) stop("undefined-symbol", `k has no value here. The index is ${index}.`);
  const rename = (node: MathJson): MathJson => (node === index ? "k" : Array.isArray(node) ? node.map(rename) : node);
  const raw = rename(parsed.json);
  const boxed = boxRaw(raw);
  const stray = boxed.unknowns.find((name) => name !== "k");
  if (stray) stop("undefined-symbol", `${stray} has no value here. A term can only use ${index}.`);
  if (!boxed.isValid) stop("unsupported", "This term can’t be read as a number.");
  return { raw, json: jsonOf(boxed) };
}

export function exploreSeries(input: SeriesInput): SeriesResult {
  ce.angularUnit = "rad";
  try {
    const outcome = limited(() => explore(input));
    return "status" in outcome ? outcome : { status: "done", value: outcome };
  } catch (error) {
    if (error instanceof OperationError) return { status: "issue", issue: error.issue };
    if (error instanceof CompileError) return { status: "issue", issue: { ...error.issue, message: error.issue.message.replace("be graphed", "be added up") } };
    throw error;
  }
}

function explore({ term, index, from, to, infinite }: SeriesInput): SeriesValue {
  const { raw, json } = readTerm(term, index);
  const f = compile(raw, ["k"]);
  const terms: SeriesValue["terms"] = [];
  const partial: Amount[] = [];
  let exactSum: Rational | null = ZERO;
  let sum = 0;
  let lost = 0;
  for (let k = from; k <= to; k += 1) {
    const exact = exactValue(json, { k: whole(k) });
    const value = exact ? toNumber(exact) : f(k);
    if (!Number.isFinite(value)) stop("undefined-value", `The term has no value when ${index} is ${k}.`);
    terms.push({ k, ...amount(exact, value) });
    exactSum = exactSum && exact && plus(exactSum, exact);
    // Neumaier's method keeps the digits that plain addition would drop.
    const next = sum + value;
    lost += Math.abs(sum) >= Math.abs(value) ? sum - next + value : value - next + sum;
    sum = next;
    partial.push(amount(exactSum, exactSum ? toNumber(exactSum) : sum + lost));
  }
  const last = partial.at(-1)!;
  const total = amount(exactSum, last.value, READABLE_TOTAL);
  const decimal = total.exact && exactSum && !isWhole(exactSum) ? (formatDecimal(String(last.value), 10)?.latex ?? null) : null;
  const closed = closedForm(json, from, index);
  const holds = closed && exactSum && [from, Math.floor((from + to) / 2), to].every((n) => same(closed.at(n), exactTotal(json, from, n)));
  return {
    terms, partial,
    total: { ...total, decimal },
    closedForm: holds ? { letter: closed.letter, latex: closed.latex } : null,
    convergence: infinite ? convergence(json, f, from, index) : null,
    arrangement: arrangementOf(json, from),
  };
}

const exactTotal = (json: MathJson, from: number, to: number): Rational => {
  let sum = ZERO;
  for (let k = from; k <= to; k += 1) sum = plus(sum, exactValue(json, { k: whole(k) })!);
  return sum;
};

/**
 * A formula for the sum up to n. For a polynomial term of degree d the sum is
 * itself a polynomial of degree d + 1, so d + 2 of its values fix it completely.
 */
function closedForm(json: MathJson, from: number, index: string): { letter: string; latex: string; at(n: number): Rational } | null {
  const letter = index === "n" ? "N" : "n";
  const form = rationalFunction(json, "k");
  if (form && form.bottom.length === 1 && form.top.length <= 9 && Math.abs(from) <= 50) {
    // S(n) − S(n−1) is the term, so S is taken from its values either side of 0, with S(from − 1) = 0.
    const difference = (k: number) => over(valueOf(form.top, whole(k)), form.bottom[0]!);
    let sum = ZERO;
    for (let k = from; k <= 0; k += 1) sum = plus(sum, difference(k));
    for (let k = 1; k < from; k += 1) sum = minus(sum, difference(k));
    const values = [sum];
    for (let n = 1; n <= form.top.length + 1; n += 1) values.push(plus(values.at(-1)!, difference(n)));
    const polynomial = interpolate(values);
    return { letter, latex: polynomialLatex(polynomial, letter), at: (n) => valueOf(polynomial, whole(n)) };
  }
  const base = geometric(json);
  if (!base || same(base.ratio, ONE)) return null;
  const { first, ratio: r } = base;
  // Σ c·rᵏ from a to n is (c·rᵃ − c·rⁿ⁺¹)/(1 − r).
  const start = raise(r, from);
  if (!start) return null;
  const constant = over(times(first, start), minus(ONE, r));
  const factor = over(times(first, r), minus(ONE, r));
  const powered = r.bottom !== 1n && r.top === 1n ? { base: toLatex({ top: r.bottom, bottom: 1n }), below: true } : { base: isWhole(r) && r.top > 0n ? toLatex(r) : `\\left(${toLatex(r)}\\right)`, below: false };
  const size = negateIfNegative(factor);
  const power = `${powered.base}^{${letter}}`;
  const piece = powered.below
    ? `\\frac{${toLatex({ top: size.top, bottom: 1n })}}{${size.bottom === 1n ? "" : `${toLatex({ top: size.bottom, bottom: 1n })}\\cdot `}${power}}`
    : `${same(size, ONE) ? "" : `${toLatex(size)}\\cdot `}${power}`;
  const rising = factor.top < 0n;
  const offset = isZero(constant) ? "" : toLatex(constant);
  const latex = rising
    ? constant.top < 0n ? `${piece}${offset}` : `${offset}${offset ? "+" : ""}${piece}`
    : `${offset}-${piece}`;
  return { letter, latex, at: (n) => minus(constant, times(factor, raise(r, n)!)) };
}
const negateIfNegative = (a: Rational) => (a.top < 0n ? negate(a) : a);

/** Reads c·rᵏ from two values, then checks the form rather than trusting them. */
function geometric(json: MathJson): { first: Rational; ratio: Rational } | null {
  const powers = (node: MathJson): boolean => {
    const args = argsOf(node);
    if (node === "k") return false;
    if (args.length === 0) return true;
    if (headOf(node) === "Power" && exactValue(args[0]!)) {
      const exponent = rationalFunction(args[1]!, "k");
      return !!exponent && exponent.bottom.length === 1 && exponent.top.length <= 2;
    }
    return ["Multiply", "InvisibleOperator", "Divide", "Negate", "Delimiter", "Rational"].includes(headOf(node) ?? "") && args.every(powers);
  };
  if (!powers(json)) return null;
  const [zero, one] = [0, 1].map((k) => exactValue(json, { k: whole(k) }));
  return zero && one && !isZero(zero) && !isZero(one) ? { first: zero, ratio: over(one, zero) } : null;
}

// ------------------------------------------------------------- the infinite

const FAR = 4000;

function convergence(json: MathJson, f: (k: number) => number, from: number, index: string): Convergence {
  const form = rationalFunction(json, "k");
  for (let k = from; form && form.bottom.length > 1 && k < from + FAR; k += 1) {
    if (isZero(valueOf(form.bottom, whole(k)))) stop("undefined-value", `The term has no value when ${index} is ${k}, so the series isn’t defined.`);
  }
  const verdict = judge(json, "k", from);
  if (verdict.verdict === "unknown") return termTest(json) ?? verdict;
  const { limit } = verdict;
  if (!limit) return verdict;
  // A sum given exactly has to agree with adding up a long stretch of the series.
  let sum = 0;
  for (let k = from; k < from + FAR; k += 1) {
    const value = f(k);
    // 2ᵏ/k! overflows on both sides of the line long after its terms stop mattering.
    if (!Number.isFinite(value)) break;
    sum += value;
  }
  const last = Math.abs(f(from + FAR - 1));
  const left = Number.isFinite(last) ? 4 * FAR * last : 0;
  return Math.abs(sum - limit.value) <= 1e-8 * (1 + Math.abs(limit.value)) + left ? verdict : { ...verdict, limit: null };
}

/** For terms of no recognised form: if they tend to something other than 0, the series diverges. */
function termTest(json: MathJson): Convergence | null {
  try {
    const limit = limitAt(boxRaw(json), "k", boxRaw("PositiveInfinity"), "left");
    if (!limit) return null;
    const value = limit.N();
    if (Number.isNaN(value.re) || Math.abs(value.im || 0) > 1e-12 || Math.abs(value.re) < 1e-6) return null;
    return {
      verdict: "diverges", test: "Terms don’t tend to 0", limit: null,
      reason: "The terms don’t tend to $0$, so the partial sums can’t settle.",
    };
  } catch (error) {
    if (error instanceof OperationError) return null;
    throw error;
  }
}

/** Recognises the few sums that have a well-known picture, by their exact form. */
function arrangementOf(json: MathJson, from: number): Arrangement | null {
  const form = rationalFunction(json, "k");
  const matches = (...p: number[]) => !!form && samePolynomial(form.bottom, [ONE]) && samePolynomial(form.top, p.map(whole));
  if (from === 1 && matches(0, 1)) return "triangle";
  if ((from === 1 && matches(-1, 2)) || (from === 0 && matches(1, 2))) return "gnomon";
  if (from === 1 && matches(0, 0, 1)) return "squares";
  const base = geometric(json);
  const half = over(ONE, whole(2));
  if (base && compareSizes(base.ratio, half) === 0 && base.ratio.top > 0n && same(times(base.first, raise(base.ratio, from)!), half)) return "halves";
  return null;
}

