/** Probability distributions, to about 14 figures, from the incomplete gamma and beta functions. */

import { tick } from "../engine/guard";

const LANCZOS = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];

export function logGamma(x: number): number {
  if (x < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - logGamma(1 - x);
  const z = x - 1;
  let sum = LANCZOS[0]!;
  for (let i = 1; i < 9; i += 1) sum += LANCZOS[i]! / (z + i);
  const t = z + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(sum);
}

/** How far a series may still be moving at its last term. One that needs more terms than it gets has no answer. */
const SETTLED = 1e-12;
/** Beyond this, such as for more trials than ten million, rounding leaves too few figures to give an answer. */
const LARGEST = 1e7;

/** The lower incomplete gamma function as a share of the whole: P(a, x). Its complement keeps its figures when small. */
export function gammaShare(a: number, x: number): { below: number; above: number } {
  if (!(a > 0 && a <= LARGEST) || Number.isNaN(x)) return { below: NaN, above: NaN };
  if (x <= 0) return { below: 0, above: 1 };
  if (!Number.isFinite(x)) return { below: 1, above: 0 };
  const front = Math.exp(a * Math.log(x) - x - logGamma(a));
  if (x < a + 1) {
    let term = 1 / a;
    let sum = term;
    for (let n = 1; n < 10_000; n += 1) {
      tick();
      term *= x / (a + n);
      sum += term;
      if (term < sum * 1e-17) break;
    }
    const below = term < sum * SETTLED ? Math.min(1, sum * front) : NaN;
    return { below, above: 1 - below };
  }
  // Lentz's method for the continued fraction.
  let b = x + 1 - a;
  let c = 1e300;
  let d = 1 / b;
  let h = d;
  let by = 0;
  for (let i = 1; i < 10_000; i += 1) {
    tick();
    const an = -i * (i - a);
    b += 2;
    d = an * d + b;
    if (Math.abs(d) < 1e-300) d = 1e-300;
    c = b + an / c;
    if (Math.abs(c) < 1e-300) c = 1e-300;
    d = 1 / d;
    by = d * c;
    h *= by;
    if (Math.abs(by - 1) < 1e-16) break;
  }
  const above = Math.abs(by - 1) < SETTLED ? Math.min(1, front * h) : NaN;
  return { below: 1 - above, above };
}

/** The incomplete beta function as a share of the whole: I(x; a, b). */
export function betaShare(x: number, a: number, b: number): number {
  if (Number.isNaN(x) || !(a > 0) || !(b > 0) || a + b > LARGEST) return NaN;
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const front = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log1p(-x));
  if (x > (a + 1) / (a + b + 2)) return 1 - (front * betaFraction(1 - x, b, a)) / b;
  return (front * betaFraction(x, a, b)) / a;
}
function betaFraction(x: number, a: number, b: number): number {
  const small = 1e-300;
  let c = 1;
  let d = 1 - ((a + b) * x) / (a + 1);
  if (Math.abs(d) < small) d = small;
  d = 1 / d;
  let h = d;
  for (let m = 1; m < 10_000; m += 1) {
    tick(2);
    for (const an of [(m * (b - m) * x) / ((a + 2 * m - 1) * (a + 2 * m)), (-(a + m) * (a + b + m) * x) / ((a + 2 * m) * (a + 2 * m + 1))]) {
      d = 1 + an * d;
      if (Math.abs(d) < small) d = small;
      c = 1 + an / c;
      if (Math.abs(c) < small) c = small;
      d = 1 / d;
      h *= d * c;
    }
    if (Math.abs(d * c - 1) < 1e-16) break;
  }
  return Math.abs(d * c - 1) < SETTLED ? h : NaN;
}

// --------------------------------------------------------------- normal

export const normalPdf = (x: number, mean = 0, sd = 1): number => (sd > 0 ? Math.exp(-0.5 * ((x - mean) / sd) ** 2) / (sd * Math.sqrt(2 * Math.PI)) : NaN);
export function normalBelow(x: number, mean = 0, sd = 1): number {
  if (!(sd > 0)) return NaN;
  const z = (x - mean) / sd;
  const { below, above } = gammaShare(0.5, (z * z) / 2);
  return z < 0 ? above / 2 : 0.5 + below / 2;
}

// --------------------------------------------------- Student's t, chi-square

export const tPdf = (x: number, df: number): number =>
  df > LARGEST ? normalPdf(x) : df > 0 ? Math.exp(logGamma((df + 1) / 2) - logGamma(df / 2) - 0.5 * Math.log(df * Math.PI) - ((df + 1) / 2) * Math.log1p((x * x) / df)) : NaN;
export function tBelow(x: number, df: number): number {
  if (!(df > 0) || Number.isNaN(x)) return NaN;
  if (!Number.isFinite(x)) return x > 0 ? 1 : 0;
  // By now it is the normal distribution to eight figures.
  if (df > LARGEST) return normalBelow(x);
  const tail = betaShare(df / (df + x * x), df / 2, 0.5) / 2;
  return x > 0 ? 1 - tail : tail;
}
export function chiPdf(x: number, df: number): number {
  if (!(df > 0 && df / 2 <= LARGEST)) return NaN;
  if (x < 0) return 0;
  if (x === 0) return df < 2 ? Infinity : df === 2 ? 0.5 : 0;
  return Math.exp((df / 2 - 1) * Math.log(x) - x / 2 - (df / 2) * Math.LN2 - logGamma(df / 2));
}
export const chiBelow = (x: number, df: number): number => gammaShare(df / 2, x / 2).below;
export const chiAbove = (x: number, df: number): number => gammaShare(df / 2, x / 2).above;

// ------------------------------------------------------------- discrete

const isCount = (n: number) => Number.isInteger(n) && n >= 0;
export function binomialAt(n: number, p: number, k: number): number {
  if (!isCount(n) || !(p >= 0 && p <= 1)) return NaN;
  if (!isCount(k) || k > n) return 0;
  if (p === 0) return k === 0 ? 1 : 0;
  if (p === 1) return k === n ? 1 : 0;
  if (n > LARGEST) return NaN;
  return Math.exp(logGamma(n + 1) - logGamma(k + 1) - logGamma(n - k + 1) + k * Math.log(p) + (n - k) * Math.log1p(-p));
}
export function binomialBetween(n: number, p: number, a: number, b: number): number {
  if (!isCount(n) || !(p >= 0 && p <= 1)) return NaN;
  const upTo = (k: number) => (k < 0 ? 0 : k >= n ? 1 : 1 - betaShare(p, k + 1, n - k));
  return Math.max(0, upTo(Math.floor(b)) - upTo(Math.ceil(a) - 1));
}
export const poissonAt = (rate: number, k: number): number => (!(rate >= 0 && rate <= LARGEST) ? NaN : !isCount(k) ? 0 : rate === 0 ? (k === 0 ? 1 : 0) : Math.exp(k * Math.log(rate) - rate - logGamma(k + 1)));
export function poissonBetween(rate: number, a: number, b: number): number {
  if (!(rate > 0)) return NaN;
  const upTo = (k: number) => (k < 0 ? 0 : gammaShare(k + 1, rate).above);
  return Math.max(0, upTo(Math.floor(b)) - upTo(Math.ceil(a) - 1));
}

// ------------------------------------------------------------- inverses

/** The value a variable is below with chance p, by halving the interval it must be in. */
function inverse(p: number, below: (x: number) => number, low: number, high: number): number {
  if (!(p >= 0 && p <= 1)) return NaN;
  if (p === 0) return low;
  if (p === 1) return high;
  let isLost = false;
  const share = (x: number): number => {
    tick();
    const v = below(x);
    isLost ||= Number.isNaN(v);
    return v;
  };
  let [a, b] = [Number.isFinite(low) ? low : -1, 1];
  while (share(b) < p && b < 1e300) b *= 2;
  if (!Number.isFinite(low)) while (share(a) > p && a > -1e300) a *= 2;
  for (let i = 0; i < 200; i += 1) {
    const middle = (a + b) / 2;
    if (middle === a || middle === b) break;
    if (share(middle) < p) a = middle;
    else b = middle;
  }
  return isLost ? NaN : (a + b) / 2;
}
export const normalInverse = (p: number, mean = 0, sd = 1): number => (p === 0.5 ? mean : mean + sd * inverse(p, normalBelow, -Infinity, Infinity));
export const tInverse = (p: number, df: number): number => (p === 0.5 ? 0 : p < 0.5 ? -tInverse(1 - p, df) : inverse(p, (x) => tBelow(x, df), -Infinity, Infinity));
export const chiInverse = (p: number, df: number): number => inverse(p, (x) => chiBelow(x, df), 0, Infinity);
