import { argsOf, headOf, numberValue } from "./mathjson";
import type { MathJson } from "./types";

/** Exact fractions and polynomials over them. Nothing here is ever rounded. */
export interface Rational {
  top: bigint;
  /** Always positive, and in lowest terms with `top`. */
  bottom: bigint;
}

const magnitude = (n: bigint) => (n < 0n ? -n : n);
function gcd(a: bigint, b: bigint): bigint {
  let [x, y] = [magnitude(a), magnitude(b)];
  while (y !== 0n) [x, y] = [y, x % y];
  return x;
}

export function ratio(top: bigint, bottom = 1n): Rational {
  if (bottom === 0n) throw new RangeError("Division by zero");
  const divisor = gcd(top, bottom) * (bottom < 0n ? -1n : 1n) || 1n;
  return { top: top / divisor, bottom: bottom / divisor };
}
export const ZERO = ratio(0n);
export const ONE = ratio(1n);
export const whole = (n: number): Rational => ratio(BigInt(n));

export const plus = (a: Rational, b: Rational) => ratio(a.top * b.bottom + b.top * a.bottom, a.bottom * b.bottom);
export const minus = (a: Rational, b: Rational) => ratio(a.top * b.bottom - b.top * a.bottom, a.bottom * b.bottom);
export const times = (a: Rational, b: Rational) => ratio(a.top * b.top, a.bottom * b.bottom);
export const over = (a: Rational, b: Rational) => ratio(a.top * b.bottom, a.bottom * b.top);
export const negate = (a: Rational): Rational => ({ top: -a.top, bottom: a.bottom });
export const same = (a: Rational, b: Rational) => a.top === b.top && a.bottom === b.bottom;
export const isZero = (a: Rational) => a.top === 0n;
export const isWhole = (a: Rational) => a.bottom === 1n;
export const signOf = (a: Rational) => (a.top > 0n ? 1 : a.top < 0n ? -1 : 0);
export const size = (a: Rational): Rational => ({ top: magnitude(a.top), bottom: a.bottom });
export const compareSizes = (a: Rational, b: Rational): number => signOf(minus(size(a), size(b)));

/** Powers beyond this produce numbers nobody can read, and take long to make. */
const LARGEST_POWER = 5000;
export function raise(a: Rational, n: number): Rational | null {
  if (!Number.isInteger(n) || Math.abs(n) > LARGEST_POWER) return null;
  if (n >= 0) return { top: a.top ** BigInt(n), bottom: a.bottom ** BigInt(n) };
  return a.top === 0n ? null : ratio(a.bottom ** BigInt(-n), a.top ** BigInt(-n));
}

/** The nearest double, also for fractions whose parts are too large for one. */
export function toNumber({ top, bottom }: Rational): number {
  const [a, b] = [Number(top), Number(bottom)];
  if (Number.isFinite(a) && Number.isFinite(b)) return a / b;
  const shift = BigInt(Math.max(0, bottom.toString(2).length - top.toString(2).replace("-", "").length + 64));
  const scaled = (top << shift) / bottom;
  const excess = Math.max(0, scaled.toString(2).replace("-", "").length - 64);
  return Number(scaled >> BigInt(excess)) * 2 ** (excess - Number(shift));
}

/** A decimal such as 0.25 means exactly a quarter when a person types it. */
export function fromNumber(value: number): Rational | null {
  const match = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/.exec(String(value));
  if (!match) return null;
  const [, sign, integer = "0", fraction = "", exponent = "0"] = match;
  const power = Number(exponent) - fraction.length;
  if (Math.abs(power) > 400) return null;
  const digits = BigInt(`${sign}${integer}${fraction}`);
  return power >= 0 ? ratio(digits * 10n ** BigInt(power)) : ratio(digits, 10n ** BigInt(-power));
}

const grouped = (n: bigint) => {
  const digits = n.toString();
  return digits.length > 4 ? digits.replace(/\B(?=(\d{3})+$)/g, "\\,") : digits;
};
export function toLatex(a: Rational): string {
  const sign = a.top < 0n ? "-" : "";
  const top = grouped(magnitude(a.top));
  return a.bottom === 1n ? `${sign}${top}` : `${sign}\\frac{${top}}{${grouped(a.bottom)}}`;
}
/** Digits needed to write it, as a measure of whether anyone would want to read it. */
export const lengthOf = (a: Rational) => magnitude(a.top).toString().length + (a.bottom === 1n ? 0 : a.bottom.toString().length);

const LARGEST_FACTORIAL = 1000;
export function factorial(n: Rational): Rational | null {
  if (!isWhole(n) || n.top < 0n || n.top > LARGEST_FACTORIAL) return null;
  let product = 1n;
  for (let i = 2n; i <= n.top; i += 1n) product *= i;
  return ratio(product);
}

/** The exact value of an expression at given letters. Null if it isn't a fraction, or is undefined. */
export function exactValue(json: MathJson, letters: Record<string, Rational> = {}): Rational | null {
  const literal = numberValue(json);
  if (literal !== null) {
    if (typeof json === "object" && !Array.isArray(json) && typeof json.num === "string" && /^-?\d+$/.test(json.num)) return ratio(BigInt(json.num));
    return fromNumber(literal);
  }
  if (typeof json === "string") return letters[json] ?? null;
  const args = argsOf(json).map((arg) => exactValue(arg, letters));
  if (args.length === 0 || args.some((a) => a === null)) return null;
  const [a, b] = args as [Rational, Rational];
  const all = args as Rational[];
  switch (headOf(json)) {
    case "Delimiter": return a;
    case "Add": return all.reduce(plus);
    case "Subtract": return all.reduce(minus);
    case "Negate": return negate(a);
    case "Multiply":
    case "InvisibleOperator": return all.reduce(times);
    case "Divide":
    case "Rational": return isZero(b) ? null : over(a, b);
    case "Square": return times(a, a);
    case "Power": return isWhole(b) && !(isZero(a) && b.top <= 0n) ? raise(a, Number(b.top)) : null;
    case "Factorial": return factorial(a);
    case "Abs": return size(a);
    case "Binomial":
    case "Choose": {
      if (!isWhole(a) || !isWhole(b) || a.top < 0n || a.top > 1000n) return null;
      if (b.top < 0n || b.top > a.top) return ZERO;
      let value = 1n;
      for (let i = 1n; i <= b.top; i += 1n) value = (value * (a.top - b.top + i)) / i;
      return ratio(value);
    }
    default: return null;
  }
}

// ------------------------------------------------------------ polynomials

/** Coefficients from the constant term up. The last is never zero, and zero itself is []. */
export type Polynomial = Rational[];

const trimmed = (p: Rational[]): Polynomial => {
  let end = p.length;
  while (end > 0 && isZero(p[end - 1]!)) end -= 1;
  return p.slice(0, end);
};
export const constant = (a: Rational): Polynomial => trimmed([a]);
export const degree = (p: Polynomial) => p.length - 1;
export const leading = (p: Polynomial): Rational => p.at(-1) ?? ZERO;
export const addPolynomials = (p: Polynomial, q: Polynomial): Polynomial =>
  trimmed(Array.from({ length: Math.max(p.length, q.length) }, (_, i) => plus(p[i] ?? ZERO, q[i] ?? ZERO)));
export function multiplyPolynomials(p: Polynomial, q: Polynomial): Polynomial {
  const out: Rational[] = Array.from({ length: Math.max(0, p.length + q.length - 1) }, () => ZERO);
  p.forEach((a, i) => q.forEach((b, j) => (out[i + j] = plus(out[i + j]!, times(a, b)))));
  return trimmed(out);
}
export const scale = (p: Polynomial, by: Rational): Polynomial => trimmed(p.map((a) => times(a, by)));
export const valueOf = (p: Polynomial, x: Rational): Rational => p.reduceRight((sum, a) => plus(times(sum, x), a), ZERO);
export const samePolynomial = (p: Polynomial, q: Polynomial) => p.length === q.length && p.every((a, i) => same(a, q[i]!));

/** Divides by (x − root), which must be a root. */
export function withoutRoot(p: Polynomial, root: Rational): Polynomial {
  const out: Rational[] = [];
  let carry = ZERO;
  for (let i = p.length - 1; i > 0; i -= 1) {
    carry = plus(p[i]!, times(carry, root));
    out.unshift(carry);
  }
  return trimmed(out);
}

/** The polynomial of least degree taking these values at 0, 1, 2, … */
export function interpolate(values: Rational[]): Polynomial {
  // Newton's forward differences: Σ Δʲ · x(x−1)…(x−j+1)/j!
  let differences = values;
  let basis: Polynomial = [ONE];
  let result: Polynomial = [];
  for (let j = 0; j < values.length; j += 1) {
    result = addPolynomials(result, scale(basis, differences[0]!));
    differences = differences.slice(1).map((d, i) => minus(d, differences[i]!));
    basis = scale(multiplyPolynomials(basis, [whole(-j), ONE]), ratio(1n, BigInt(j + 1)));
  }
  return result;
}

/** A quotient of polynomials in one letter, or null if the expression isn't one. */
export function rationalFunction(json: MathJson, letter: string): { top: Polynomial; bottom: Polynomial } | null {
  if (json === letter) return { top: [ZERO, ONE], bottom: [ONE] };
  const fixed = exactValue(json);
  if (fixed) return { top: constant(fixed), bottom: [ONE] };
  const args = argsOf(json).map((arg) => rationalFunction(arg, letter));
  if (args.length === 0) return null;
  const [a, b] = args;
  const multiply = (p: NonNullable<typeof a>, q: NonNullable<typeof a>) => ({ top: multiplyPolynomials(p.top, q.top), bottom: multiplyPolynomials(p.bottom, q.bottom) });
  switch (headOf(json)) {
    case "Delimiter": return a ?? null;
    case "Negate": return a ? { top: scale(a.top, whole(-1)), bottom: a.bottom } : null;
    case "Add":
    case "Subtract": {
      if (args.some((arg) => !arg)) return null;
      const sign = headOf(json) === "Add" ? ONE : whole(-1);
      return (args as NonNullable<typeof a>[]).reduce((p, q) => ({
        top: addPolynomials(multiplyPolynomials(p.top, q.bottom), scale(multiplyPolynomials(q.top, p.bottom), sign)),
        bottom: multiplyPolynomials(p.bottom, q.bottom),
      }));
    }
    case "Multiply":
    case "InvisibleOperator": return args.some((arg) => !arg) ? null : (args as NonNullable<typeof a>[]).reduce(multiply);
    case "Divide": return a && b && b.top.length > 0 ? multiply(a, { top: b.bottom, bottom: b.top }) : null;
    case "Square": return a ? multiply(a, a) : null;
    case "Power": {
      const n = exactValue(argsOf(json)[1]!);
      if (!a || !n || !isWhole(n) || magnitude(n.top) > 12n) return null;
      const base = n.top < 0n ? { top: a.bottom, bottom: a.top } : a;
      if (base.bottom.length === 0) return null;
      let result: NonNullable<typeof a> = { top: [ONE], bottom: [ONE] };
      for (let i = 0n; i < magnitude(n.top); i += 1n) result = multiply(result, base);
      return result;
    }
    default: return null;
  }
}

/** A polynomial written out in factors where it has simple roots: n(n+1)(2n+1)/6. */
export function polynomialLatex(p: Polynomial, letter: string): string {
  if (p.length === 0) return "0";
  const factors = new Map<string, number>();
  let rest = p;
  let top = 1n;
  const candidates = [0, -1, 1, -2, 2, -3, 3].map(whole).concat([-1, 1, -3, 3].map((n) => ratio(BigInt(n), 2n)));
  for (const root of candidates) {
    while (degree(rest) > 0 && isZero(valueOf(rest, root))) {
      rest = withoutRoot(rest, root);
      // (x − 1/2) is written (2x − 1), and the 2 is taken out of the coefficient.
      rest = scale(rest, ratio(1n, root.bottom));
      const linear = isZero(root) ? letter : expanded([negate(ratio(root.top)), ratio(root.bottom)], letter);
      factors.set(linear, (factors.get(linear) ?? 0) + 1);
    }
  }
  let bottom = rest.reduce((all, a) => (all * a.bottom) / gcd(all, a.bottom), 1n);
  let core = scale(rest, ratio(bottom));
  const common = core.reduce((all, a) => gcd(all, a.top), 0n) * (leading(core).top < 0n ? -1n : 1n);
  core = scale(core, ratio(1n, common));
  const reduced = ratio(common, bottom);
  [top, bottom] = [reduced.top, reduced.bottom];
  const parts = [...factors].map(([f, n]) => `${f === letter ? f : `(${f})`}${n > 1 ? `^{${n}}` : ""}`);
  if (degree(core) > 0) parts.push(parts.length > 0 || top !== 1n || bottom !== 1n ? `(${expanded(core, letter)})` : expanded(core, letter));
  const sign = top < 0n ? "-" : "";
  const number = magnitude(top);
  const numerator = `${number === 1n && parts.length > 0 ? "" : grouped(number)}${parts.join("")}`;
  // A lone bracket over a line needs no brackets.
  const bare = bottom !== 1n && parts.length === 1 && number === 1n ? numerator.replace(/^\((.*)\)$/, "$1") : numerator;
  return bottom === 1n ? `${sign}${bare}` : `${sign}\\frac{${bare}}{${grouped(bottom)}}`;
}

export function expanded(p: Polynomial, letter: string): string {
  let out = "";
  for (let i = p.length - 1; i >= 0; i -= 1) {
    const a = p[i]!;
    if (isZero(a)) continue;
    const letterPart = i === 0 ? "" : i === 1 ? letter : `${letter}^{${i}}`;
    const amount = size(a);
    const number = letterPart && same(amount, ONE) ? "" : toLatex(amount);
    out += `${a.top < 0n ? "-" : out ? "+" : ""}${number}${letterPart}`;
  }
  return out || "0";
}
