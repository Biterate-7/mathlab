/** Descriptive statistics on plain numbers. */
export type Numbers = readonly number[];

export const sum = (v: Numbers): number => {
  // Kahan's method keeps the error from growing with the length.
  let total = 0;
  let lost = 0;
  for (const x of v) {
    const y = x - lost;
    const t = total + y;
    lost = t - total - y;
    total = t;
  }
  return total;
};
export const mean = (v: Numbers): number => (v.length === 0 ? NaN : sum(v) / v.length);
export const sorted = (v: Numbers): number[] => [...v].sort((a, b) => a - b);
const middle = (s: Numbers): number => (s.length === 0 ? NaN : s.length % 2 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2);
export const median = (v: Numbers): number => middle(sorted(v));
export function spread(v: Numbers, w: Numbers = v): number {
  const [a, b] = [mean(v), mean(w)];
  return sum(v.map((x, i) => (x - a) * (w[i]! - b)));
}
export const variance = (v: Numbers): number => (v.length < 2 ? NaN : spread(v) / (v.length - 1));
export const variancePopulation = (v: Numbers): number => (v.length < 1 ? NaN : spread(v) / v.length);
export const range = (v: Numbers): number => (v.length === 0 ? NaN : largest(v) - smallest(v));
export const smallest = (v: Numbers): number => v.reduce((m, x) => (x < m || Number.isNaN(x) ? x : m), v.length ? Infinity : NaN);
export const largest = (v: Numbers): number => v.reduce((m, x) => (x > m || Number.isNaN(x) ? x : m), v.length ? -Infinity : NaN);
/** The most common values, or none if every value is as common as the rest. */
export function modes(v: Numbers): number[] {
  const counts = new Map<number, number>();
  for (const x of v) counts.set(x, (counts.get(x) ?? 0) + 1);
  let most = 0;
  for (const n of counts.values()) most = Math.max(most, n);
  const found = [...counts].filter(([, n]) => n === most).map(([x]) => x);
  return most <= 1 || (found.length === counts.size && found.length > 1) ? [] : found.sort((a, b) => a - b);
}
/** The medians of the lower and upper halves, leaving out the middle value: the same rule as in the rest of MathLab. */
export function quartile(v: Numbers, n: number): number {
  const s = sorted(v);
  const half = Math.floor(s.length / 2);
  if (n === 0) return s[0] ?? NaN;
  if (n === 1) return s.length < 2 ? NaN : middle(s.slice(0, half));
  if (n === 2) return middle(s);
  if (n === 3) return s.length < 2 ? NaN : middle(s.slice(s.length - half));
  return n === 4 ? (s.at(-1) ?? NaN) : NaN;
}
/** Between the two nearest values, in proportion. */
export function quantile(v: Numbers, p: number): number {
  if (!(p >= 0 && p <= 1) || v.length === 0) return NaN;
  const s = sorted(v);
  const at = p * (s.length - 1);
  const low = Math.floor(at);
  return s[low]! + (at - low) * ((s[low + 1] ?? s[low]!) - s[low]!);
}
export const covariance = (v: Numbers, w: Numbers): number => (v.length !== w.length || v.length < 2 ? NaN : spread(v, w) / (v.length - 1));
export function correlation(v: Numbers, w: Numbers): number {
  if (v.length !== w.length || v.length < 2) return NaN;
  const both = spread(v, w) / Math.sqrt(spread(v) * spread(w));
  return Number.isFinite(both) ? Math.max(-1, Math.min(1, both)) : NaN;
}
/** Each value's place in order, with ties sharing the average of theirs. */
export function ranks(v: Numbers): number[] {
  const order = v.map((x, i) => ({ x, i })).sort((a, b) => a.x - b.x);
  const out = new Array<number>(v.length);
  for (let i = 0; i < order.length; ) {
    let j = i;
    while (j < order.length && order[j]!.x === order[i]!.x) j += 1;
    for (let k = i; k < j; k += 1) out[order[k]!.i] = (i + j + 1) / 2;
    i = j;
  }
  return out;
}
export const spearman = (v: Numbers, w: Numbers): number => correlation(ranks(v), ranks(w));
