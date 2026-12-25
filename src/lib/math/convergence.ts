import { compile } from "./compile";
import { argsOf, headOf } from "./mathjson";
import {
  ONE, ZERO, compareSizes, degree, exactValue, isWhole, isZero, leading, minus, multiplyPolynomials, negate, over, plus, raise, ratio, rationalFunction,
  same, samePolynomial, signOf, times, toLatex, toNumber, valueOf, whole, withoutRoot, type Polynomial, type Rational,
} from "./rational";
import type { MathJson } from "./types";

/**
 * Whether an infinite series converges, and to what, decided from the form of
 * its terms by standard tests. Partial sums are never used as evidence: a
 * series that looks settled after a million terms may still diverge.
 */
export interface Convergence {
  verdict: "converges" | "diverges" | "oscillates" | "unknown";
  /** The test that settles it, or null if none did. */
  test: string | null;
  /** One or two sentences with maths between $ signs. */
  reason: string;
  /** The sum, when it is known exactly. */
  limit: { latex: string; value: number } | null;
}

/**
 * A term of the form R(k) · rᵏ · Π(αk+β)!^±1, where R is a quotient of
 * polynomials, possibly under roots. Most series met in practice have it.
 */
interface Growth {
  /** Exact quotient of polynomials, or null when roots or constants like π are involved. */
  quotient: { top: Polynomial; bottom: Polynomial } | null;
  /** R(k) grows like k to this power. */
  order: number;
  base: { exact: Rational | null; value: number };
  /** Slope α and shift β of each factorial, with +1 above the line and −1 below. */
  factorials: { slope: number; shift: number; power: number }[];
}

const plain = (quotient: Growth["quotient"], order: number): Growth => ({ quotient, order, base: { exact: ONE, value: 1 }, factorials: [] });

function combine(a: Growth, b: Growth, sign: 1 | -1): Growth | null {
  if (sign === -1 && b.quotient && b.quotient.top.length === 0) return null;
  const quotient = a.quotient && b.quotient && {
    top: multiplyPolynomials(a.quotient.top, sign === 1 ? b.quotient.top : b.quotient.bottom),
    bottom: multiplyPolynomials(a.quotient.bottom, sign === 1 ? b.quotient.bottom : b.quotient.top),
  };
  const exact = a.base.exact && b.base.exact && (sign === 1 ? times(a.base.exact, b.base.exact) : over(a.base.exact, b.base.exact));
  return {
    quotient,
    order: a.order + sign * b.order,
    base: { exact, value: sign === 1 ? a.base.value * b.base.value : a.base.value / b.base.value },
    factorials: [...a.factorials, ...b.factorials.map((f) => ({ ...f, power: sign * f.power }))],
  };
}

/** Reads αk + β with whole numbers. */
function linear(json: MathJson, letter: string): { slope: number; shift: Rational } | null {
  const form = rationalFunction(json, letter);
  if (!form || !samePolynomial(form.bottom, [ONE]) || degree(form.top) > 1) return null;
  const slope = form.top[1] ?? ZERO;
  return isWhole(slope) ? { slope: Number(slope.top), shift: form.top[0] ?? ZERO } : null;
}

const uses = (json: MathJson, letter: string): boolean => json === letter || argsOf(json).some((arg) => uses(arg, letter));

function growthOf(json: MathJson, letter: string): Growth | null {
  const form = rationalFunction(json, letter);
  if (form) return plain(form, form.top.length === 0 ? -Infinity : degree(form.top) - degree(form.bottom));
  if (!uses(json, letter)) {
    // A constant such as π: it can't change whether the series converges unless it is zero.
    try {
      const value = compile(json, [])();
      return Number.isFinite(value) && Math.abs(value) > 1e-12 ? plain(null, 0) : null;
    } catch {
      return null;
    }
  }
  const args = argsOf(json);
  const [first, second] = args as [MathJson, MathJson];
  switch (headOf(json)) {
    case "Delimiter":
      return growthOf(first, letter);
    case "Negate": {
      const inner = growthOf(first, letter);
      return inner && combine(inner, plain({ top: [whole(-1)], bottom: [ONE] }, 0), 1);
    }
    case "Multiply":
    case "InvisibleOperator":
      return args.reduce<Growth | null>((all, arg) => {
        const next = all && growthOf(arg, letter);
        return all && next && combine(all, next, 1);
      }, plain({ top: [ONE], bottom: [ONE] }, 0));
    case "Divide": {
      const [a, b] = [growthOf(first, letter), growthOf(second, letter)];
      return a && b && combine(a, b, -1);
    }
    case "Factorial": {
      const inside = linear(first, letter);
      if (!inside || inside.slope <= 0 || !isWhole(inside.shift)) return null;
      return { ...plain({ top: [ONE], bottom: [ONE] }, 0), factorials: [{ slope: inside.slope, shift: Number(inside.shift.top), power: 1 }] };
    }
    case "Sqrt":
      return root(first, 0.5, letter);
    case "Root": {
      const n = second === undefined ? ratio(2n) : exactValue(second);
      return n && !isZero(n) ? root(first, 1 / toNumber(n), letter) : null;
    }
    case "Exp":
      return growthOf(["Power", "ExponentialE", first], letter);
    case "Power": {
      if (!uses(first, letter)) {
        const exponent = linear(second, letter);
        if (!exponent) return null;
        const exact = exactValue(first);
        let value: number;
        try {
          value = compile(first, [])();
        } catch {
          return null;
        }
        if (!Number.isFinite(value) || value === 0) return null;
        const base = { exact: exact && raise(exact, exponent.slope), value: value ** exponent.slope };
        const offset = exact && isWhole(exponent.shift) ? raise(exact, Number(exponent.shift.top)) : null;
        // A negative number to a fractional power isn't real.
        if (!offset && value < 0) return null;
        return { quotient: offset && { top: [offset], bottom: [ONE] }, order: 0, base, factorials: [] };
      }
      const exponent = exactValue(second);
      if (!exponent) return null;
      if (isWhole(exponent) && exponent.top >= -6n && exponent.top <= 6n) {
        const inner = growthOf(first, letter);
        let all: Growth | null = plain({ top: [ONE], bottom: [ONE] }, 0);
        const count = Math.abs(Number(exponent.top));
        for (let i = 0; i < count; i += 1) all = all && inner && combine(all, inner, exponent.top < 0n ? -1 : 1);
        return all;
      }
      return root(first, toNumber(exponent), letter);
    }
    default:
      return null;
  }
}

/** A power of a polynomial quotient that is positive from some point on. */
function root(json: MathJson, power: number, letter: string): Growth | null {
  const inner = growthOf(json, letter);
  if (!inner?.quotient || inner.factorials.length > 0 || !inner.base.exact || !same(inner.base.exact, ONE)) return null;
  const { top, bottom } = inner.quotient;
  if (signOf(leading(top)) * signOf(leading(bottom)) <= 0) return null;
  return plain(null, inner.order * power);
}

const settled = (verdict: Convergence["verdict"], test: string, reason: string, limit: Convergence["limit"] = null): Convergence => ({ verdict, test, reason, limit });
const unknown = (reason: string): Convergence => ({ verdict: "unknown", test: null, reason, limit: null });
export const UNSETTLED = "None of the tests MathLab knows settles this series. The partial sums show what happens so far. They don’t prove what happens in the end.";

const show = (order: number) => {
  const fraction = [1, 2, 3, 4, 6].find((d) => Math.abs(order * d - Math.round(order * d)) < 1e-9);
  return fraction && fraction > 1 ? toLatex(ratio(BigInt(Math.round(order * fraction)), BigInt(fraction))) : String(Number(order.toPrecision(6)));
};

/** Judges Σ term from `from` to infinity. `json` is in canonical form, and `letter` is its index. */
export function judge(json: MathJson, letter: string, from: number): Convergence {
  const head = headOf(json);
  const growth = growthOf(json, letter);
  if (growth) return judgeGrowth(growth, letter, from);
  if (head === "Add" || head === "Subtract") {
    const parts = argsOf(json).map((part) => judge(part, letter, from));
    if (parts.some((p) => p.verdict === "unknown")) return unknown(UNSETTLED);
    const failing = parts.filter((p) => p.verdict !== "converges");
    if (failing.length === 0) return settled("converges", "Sum of convergent series", `Each part of the term gives a convergent series, so their sum converges too. ${parts[0]!.reason}`);
    if (failing.length === 1) return settled("diverges", failing[0]!.test!, `One part of the term gives a series that doesn’t converge while the rest do, so the whole diverges. ${failing[0]!.reason}`);
  }
  return unknown(UNSETTLED);
}

function judgeGrowth({ quotient, order, base, factorials }: Growth, k: string, from: number): Convergence {
  if (quotient && quotient.top.length === 0) return settled("converges", "Zero terms", "Every term is 0.", { latex: "0", value: 0 });
  const growth = factorials.reduce((sum, f) => sum + f.slope * f.power, 0);
  if (factorials.length > 0 && growth === 0) return unknown(UNSETTLED);
  if (growth < 0) {
    return settled("converges", "Ratio test", "The factorial in the denominator outgrows everything else, so the ratio of each term to the one before tends to $0$, which is less than $1$.", exponentialSum(quotient, base.exact, factorials, from));
  }
  if (growth > 0) return settled("diverges", "Ratio test", "The factorial grows faster than anything it is divided by, so the terms get larger without limit instead of tending to $0$.");

  const against = base.exact ? compareSizes(base.exact, ONE) : Math.abs(Math.abs(base.value) - 1) < 1e-9 ? null : Math.sign(Math.abs(base.value) - 1);
  if (against === null) return unknown(UNSETTLED);
  const r = base.exact ? toLatex(base.exact) : `${Number(base.value.toPrecision(5))}`;
  if (against < 0) {
    const constantTerm = quotient && degree(quotient.top) <= 0 && degree(quotient.bottom) === 0;
    const limit = quotient && base.exact ? geometricSum(quotient, base.exact, from) : null;
    return constantTerm
      ? settled("converges", "Geometric series", `Each term is $${r}$ times the one before. A geometric series converges when that ratio lies strictly between $-1$ and $1$.`, limit)
      : settled("converges", "Ratio test", `The ratio of each term to the one before tends to $${r}$, whose size is less than $1$.`, limit);
  }
  if (against > 0) return settled("diverges", "Terms don’t tend to 0", `The ratio of each term to the one before tends to $${r}$, whose size is more than $1$, so the terms grow. A series can only converge if its terms tend to $0$.`);

  const alternates = base.value < 0;
  if (alternates) {
    if (order > 0) return settled("diverges", "Terms don’t tend to 0", "The terms change sign each time and grow in size, so the partial sums swing ever more widely.");
    if (order === 0) {
      const constantTerm = quotient && degree(quotient.top) === 0 && degree(quotient.bottom) === 0;
      if (constantTerm) {
        const c = over(quotient.top[0]!, quotient.bottom[0]!);
        const first = from % 2 === 0 ? c : negate(c);
        return settled("oscillates", "Terms don’t tend to 0", `The partial sums jump between $${toLatex(first)}$ and $0$ for ever. They never settle, so the series has no sum.`);
      }
      return settled("diverges", "Terms don’t tend to 0", "The terms change sign each time without shrinking to $0$, so the partial sums keep jumping and never settle.");
    }
    const absolute = order < -1;
    return settled("converges", "Alternating series test", `The terms change sign each time, and from some point on their size falls steadily to $0$. ${absolute ? "It would converge even without the changing signs." : "Without the changing signs it would diverge, so it converges only conditionally."}`, alternatingSum(quotient, from));
  }
  if (order >= 0) return settled("diverges", "Terms don’t tend to 0", "The terms don’t tend to $0$, so the partial sums can’t settle.");
  if (order < -1) {
    return settled("converges", "Comparison with a p-series", `For large $${k}$ the terms behave like $\\frac{1}{${k}^{${show(-order)}}}$ times a constant. $\\sum\\frac{1}{${k}^p}$ converges when $p>1$.`, quotient ? (zetaSum(quotient, from) ?? telescopingSum(quotient, from)) : null);
  }
  return settled("diverges", "Comparison with a p-series", `For large $${k}$ the terms behave like $\\frac{1}{${order === -1 ? k : `${k}^{${show(-order)}}`}}$ times a constant. $\\sum\\frac{1}{${k}^p}$ diverges when $p\\le 1$. The partial sums grow without limit, though very slowly, even as the terms tend to $0$.`);
}

// ------------------------------------------------------------- exact sums

type Quotient = NonNullable<Growth["quotient"]>;
const exactly = (value: Rational) => ({ latex: toLatex(value), value: toNumber(value) });
/** The coefficient c when a quotient is c·kᵃ/kᵇ, with n = a − b. */
function monomial({ top, bottom }: Quotient): { c: Rational; n: number } | null {
  const only = (p: Polynomial) => p.slice(0, -1).every(isZero);
  return only(top) && only(bottom) ? { c: over(leading(top), leading(bottom)), n: degree(top) - degree(bottom) } : null;
}

/** Σ P(k)·rᵏ for a polynomial P, from its differences: r^a Σⱼ ΔʲP(a)·rʲ/(1−r)ʲ⁺¹. */
function geometricSum({ top, bottom }: Quotient, r: Rational, from: number): Convergence["limit"] {
  if (degree(bottom) !== 0) return null;
  let values = Array.from({ length: top.length }, (_, j) => over(valueOf(top, whole(from + j)), bottom[0]!));
  const start = raise(r, from);
  if (!start) return null;
  const rest = minus(ONE, r);
  let factor = over(start, rest);
  let sum = ZERO;
  while (values.length > 0) {
    sum = plus(sum, times(values[0]!, factor));
    values = values.slice(1).map((v, i) => minus(v, values[i]!));
    factor = times(factor, over(r, rest));
  }
  return exactly(sum);
}

/** Σ c·rᵏ/k! = c·eʳ, less any terms before the first. */
function exponentialSum(quotient: Growth["quotient"], r: Rational | null, factorials: Growth["factorials"], from: number): Convergence["limit"] {
  const [only] = factorials;
  if (!quotient || !r || factorials.length !== 1 || only!.slope !== 1 || only!.shift !== 0 || only!.power !== -1 || from < 0 || from > 20) return null;
  const m = monomial(quotient);
  if (!m || m.n !== 0) return null;
  let missing = ZERO;
  let term = ONE;
  for (let k = 0; k < from; k += 1) {
    missing = plus(missing, term);
    term = over(times(term, r), whole(k + 1));
  }
  const missed = times(m.c, missing);
  const power = same(r, ONE) ? "e" : `e^{${toLatex(r)}}`;
  const c = same(m.c, ONE) ? "" : same(m.c, whole(-1)) ? "-" : toLatex(m.c);
  const offset = isZero(missed) ? "" : signOf(missed) > 0 ? `-${toLatex(missed)}` : `+${toLatex(negate(missed))}`;
  return { latex: `${c}${power}${offset}`, value: toNumber(m.c) * Math.exp(toNumber(r)) - toNumber(missed) };
}

const ZETA: Record<number, bigint> = { 2: 6n, 4: 90n, 6: 945n, 8: 9450n };
/** Euler's Σ 1/k² = π²/6, and the next few even powers. */
function zetaSum(quotient: Quotient, from: number): Convergence["limit"] {
  const m = monomial(quotient);
  const bottom = m && ZETA[-m.n];
  if (!m || !bottom || from !== 1) return null;
  const c = over(m.c, ratio(bottom));
  const top = c.top === 1n ? "" : c.top === -1n ? "-" : c.top.toString();
  const power = `${top}\\pi^{${-m.n}}`;
  return { latex: c.bottom === 1n ? power : `\\frac{${power}}{${c.bottom}}`, value: toNumber(c) * Math.PI ** -m.n };
}

/** Σ (−1)ᵏ·c/k = −c·ln 2. */
function alternatingSum(quotient: Growth["quotient"], from: number): Convergence["limit"] {
  const m = quotient && monomial(quotient);
  if (!m || m.n !== -1 || from !== 1) return null;
  const c = negate(m.c);
  const front = same(c, ONE) ? "" : same(c, whole(-1)) ? "-" : toLatex(c);
  return { latex: `${front}\\ln 2`, value: toNumber(c) * Math.LN2 };
}

/** Splits 1/(k(k+1)) into 1/k − 1/(k+1), whose terms cancel in pairs. */
function telescopingSum({ top, bottom }: Quotient, from: number): Convergence["limit"] {
  const roots: Rational[] = [];
  let rest = bottom;
  for (let n = -60; n <= 60 && degree(rest) > 0; n += 1) {
    const root = whole(n);
    if (!isZero(valueOf(rest, root))) continue;
    rest = withoutRoot(rest, root);
    if (isZero(valueOf(rest, root)) || n >= from) return null;
    roots.push(root);
  }
  if (degree(rest) !== 0 || roots.length < 2) return null;
  let sum = ZERO;
  for (const root of roots) {
    const others = roots.reduce((product, other) => (other === root ? product : times(product, minus(root, other))), leading(rest));
    const share = over(valueOf(top, root), others);
    // The parts cancel down to these harmonic numbers because the shares add up to 0.
    let harmonic = ZERO;
    for (let j = 1; j < from - Number(root.top); j += 1) harmonic = plus(harmonic, ratio(1n, BigInt(j)));
    sum = minus(sum, times(share, harmonic));
  }
  return exactly(sum);
}

