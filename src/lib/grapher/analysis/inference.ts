import { chiAbove, chiInverse, chiPdf, normalBelow, normalInverse, normalPdf, tBelow, tInverse, tPdf } from "./distributions";
import * as S from "./summary";

/** Tests of significance, each from the few numbers it needs. */
export type Tail = "two" | "less" | "greater";
export interface Sample {
  n: number;
  mean: number;
  sd: number;
}
export interface Interval {
  level: number;
  low: number;
  high: number;
}
export interface Distribution {
  type: "z" | "t" | "chi";
  df: number;
}
export interface Outcome {
  statistic: number;
  distribution: Distribution;
  p: number;
  /** Past which the result is significant. Two of them for a two-tailed test. */
  critical: number[];
  /** What is estimated, such as the difference of two means, with how far out it may be. */
  estimate: { label: string; value: number; error: number } | null;
  interval: Interval | null;
  /** Counts expected if nothing were going on, for tests of counts. */
  expected: number[][] | null;
  warnings: string[];
}
export class CannotTest extends Error {}

const check = (isFine: boolean, message: string): void => {
  if (!isFine) throw new CannotTest(message);
};
const isCount = (v: number) => Number.isInteger(v) && v >= 0;
const checkLevel = (alpha: number) => check(alpha > 0 && alpha < 1, "The significance level has to be between 0 and 1.");

export const pdfOf = ({ type, df }: Distribution, x: number): number => (type === "z" ? normalPdf(x) : type === "t" ? tPdf(x, df) : chiPdf(x, df));
const below = ({ type, df }: Distribution, x: number): number => (type === "z" ? normalBelow(x) : tBelow(x, df));
const inverse = ({ type, df }: Distribution, p: number): number => (type === "z" ? normalInverse(p) : tInverse(p, df));

/** For the statistics whose distribution is even about zero. */
function even(statistic: number, distribution: Distribution, tail: Tail, alpha: number): Pick<Outcome, "statistic" | "distribution" | "p" | "critical"> {
  const lower = below(distribution, statistic);
  // Taken from the nearer end, so that very small chances keep their figures.
  const upper = below(distribution, -statistic);
  const p = tail === "less" ? lower : tail === "greater" ? upper : Math.min(1, 2 * Math.min(lower, upper));
  const critical = tail === "two" ? [inverse(distribution, alpha / 2), -inverse(distribution, alpha / 2)] : tail === "less" ? [inverse(distribution, alpha)] : [-inverse(distribution, alpha)];
  return { statistic, distribution, p, critical };
}
const intervalOf = (value: number, error: number, distribution: Distribution, alpha: number): Interval => {
  const reach = -inverse(distribution, alpha / 2) * error;
  return { level: 1 - alpha, low: value - reach, high: value + reach };
};
const checkSample = ({ n, mean, sd }: Sample, least: number, name = "The sample") => {
  check(isCount(n) && n >= least, `${name} needs at least ${least} value${least === 1 ? "" : "s"}.`);
  check(Number.isFinite(mean), `${name} needs a mean.`);
  check(sd >= 0 && Number.isFinite(sd), `${name} needs a standard deviation of zero or more.`);
};

/** One mean against a value, where the spread of the whole population is known. */
export function meanZ({ n, mean }: Pick<Sample, "n" | "mean">, sigma: number, against: number, tail: Tail, alpha: number): Outcome {
  checkSample({ n, mean, sd: 0 }, 1);
  check(sigma > 0, "The population standard deviation has to be more than zero.");
  check(Number.isFinite(against), "Say which mean to test against.");
  checkLevel(alpha);
  const error = sigma / Math.sqrt(n);
  const z: Distribution = { type: "z", df: Infinity };
  return { ...even((mean - against) / error, z, tail, alpha), estimate: { label: "Mean", value: mean, error }, interval: intervalOf(mean, error, z, alpha), expected: null, warnings: n < 30 ? ["With fewer than 30 values, this relies on the data being normal."] : [] };
}
/** One mean against a value, with the spread estimated from the sample. */
export function meanT(sample: Sample, against: number, tail: Tail, alpha: number): Outcome {
  checkSample(sample, 2);
  check(sample.sd > 0, "Every value is the same, so there is no spread to compare with.");
  check(Number.isFinite(against), "Say which mean to test against.");
  checkLevel(alpha);
  const error = sample.sd / Math.sqrt(sample.n);
  const t: Distribution = { type: "t", df: sample.n - 1 };
  return { ...even((sample.mean - against) / error, t, tail, alpha), estimate: { label: "Mean", value: sample.mean, error }, interval: intervalOf(sample.mean, error, t, alpha), expected: null, warnings: sample.n < 30 ? ["With fewer than 30 values, this relies on the data being roughly normal."] : [] };
}
export function meansZ(a: Pick<Sample, "n" | "mean">, b: Pick<Sample, "n" | "mean">, sigmaA: number, sigmaB: number, gap: number, tail: Tail, alpha: number): Outcome {
  checkSample({ ...a, sd: 0 }, 1, "The first sample");
  checkSample({ ...b, sd: 0 }, 1, "The second sample");
  check(sigmaA > 0 && sigmaB > 0, "Both population standard deviations have to be more than zero.");
  checkLevel(alpha);
  const [difference, error] = [a.mean - b.mean, Math.hypot(sigmaA / Math.sqrt(a.n), sigmaB / Math.sqrt(b.n))];
  const z: Distribution = { type: "z", df: Infinity };
  return { ...even((difference - gap) / error, z, tail, alpha), estimate: { label: "Difference of means", value: difference, error }, interval: intervalOf(difference, error, z, alpha), expected: null, warnings: [] };
}
/** Two means, each with its own spread, or with one spread shared between them. */
export function meansT(a: Sample, b: Sample, isPooled: boolean, gap: number, tail: Tail, alpha: number): Outcome {
  checkSample(a, 2, "The first sample");
  checkSample(b, 2, "The second sample");
  check(a.sd > 0 || b.sd > 0, "Neither sample has any spread to compare with.");
  checkLevel(alpha);
  const [va, vb] = [a.sd ** 2 / a.n, b.sd ** 2 / b.n];
  const shared = ((a.n - 1) * a.sd ** 2 + (b.n - 1) * b.sd ** 2) / (a.n + b.n - 2);
  const error = Math.sqrt(isPooled ? shared * (1 / a.n + 1 / b.n) : va + vb);
  // Welch’s estimate, which is seldom a whole number.
  const df = isPooled ? a.n + b.n - 2 : (va + vb) ** 2 / (va ** 2 / (a.n - 1) + vb ** 2 / (b.n - 1));
  const difference = a.mean - b.mean;
  const t: Distribution = { type: "t", df };
  return { ...even((difference - gap) / error, t, tail, alpha), estimate: { label: "Difference of means", value: difference, error }, interval: intervalOf(difference, error, t, alpha), expected: null, warnings: Math.min(a.n, b.n) < 30 ? ["With fewer than 30 values in a sample, this relies on the data being roughly normal."] : [] };
}
export function proportion(successes: number, n: number, against: number, tail: Tail, alpha: number): Outcome {
  check(isCount(n) && n > 0, "The number of trials has to be a whole number above zero.");
  check(isCount(successes) && successes <= n, "The number of successes has to be a whole number from 0 up to the number of trials.");
  check(against > 0 && against < 1, "The proportion to test against has to be between 0 and 1.");
  checkLevel(alpha);
  const share = successes / n;
  const z: Distribution = { type: "z", df: Infinity };
  const own = Math.sqrt((share * (1 - share)) / n);
  return {
    ...even((share - against) / Math.sqrt((against * (1 - against)) / n), z, tail, alpha),
    estimate: { label: "Proportion", value: share, error: own }, interval: intervalOf(share, own, z, alpha), expected: null,
    warnings: n * against < 10 || n * (1 - against) < 10 ? ["Fewer than 10 successes or failures are expected, so the normal curve is only a rough guide."] : [],
  };
}
export function proportions(x1: number, n1: number, x2: number, n2: number, tail: Tail, alpha: number): Outcome {
  for (const [x, n] of [[x1, n1], [x2, n2]] as const) {
    check(isCount(n) && n > 0, "Each number of trials has to be a whole number above zero.");
    check(isCount(x) && x <= n, "Each number of successes has to be a whole number from 0 up to its number of trials.");
  }
  checkLevel(alpha);
  const [p1, p2, shared] = [x1 / n1, x2 / n2, (x1 + x2) / (n1 + n2)];
  check(shared > 0 && shared < 1, "Every trial came out the same way, so there is nothing to compare.");
  const z: Distribution = { type: "z", df: Infinity };
  const own = Math.sqrt((p1 * (1 - p1)) / n1 + (p2 * (1 - p2)) / n2);
  const isSmall = Math.min(n1, n2) * Math.min(shared, 1 - shared) < 5;
  return {
    ...even((p1 - p2) / Math.sqrt(shared * (1 - shared) * (1 / n1 + 1 / n2)), z, tail, alpha),
    estimate: { label: "Difference of proportions", value: p1 - p2, error: own }, interval: intervalOf(p1 - p2, own, z, alpha), expected: null,
    warnings: isSmall ? ["Fewer than 5 successes or failures are expected in a group, so the normal curve is only a rough guide."] : [],
  };
}

function chi(observed: readonly (readonly number[])[], expected: number[][], df: number, alpha: number): Outcome {
  checkLevel(alpha);
  const statistic = S.sum(observed.flatMap((row, i) => row.map((o, j) => (o - expected[i]![j]!) ** 2 / expected[i]![j]!)));
  const few = expected.flat().filter((e) => e < 5).length;
  return {
    statistic, distribution: { type: "chi", df }, p: chiAbove(statistic, df), critical: [chiInverse(1 - alpha, df)], estimate: null, interval: null, expected,
    warnings: few > 0 ? [`${few === 1 ? "One expected count is" : `${few} expected counts are`} below 5, so this is only a rough guide. Joining small groups together helps.`] : [],
  };
}
/** Whether counts fit what was expected of them. `fitted` is how many things were estimated from the data itself. */
export function goodnessOfFit(observed: readonly number[], expected: readonly number[] | null, fitted: number, alpha: number): Outcome {
  check(observed.length >= 2, "There have to be at least two groups.");
  check(observed.every((v) => Number.isFinite(v) && v >= 0), "Every observed count has to be zero or more.");
  const total = S.sum(observed);
  check(total > 0, "There is nothing counted yet.");
  const wanted = expected ?? observed.map(() => 1);
  check(wanted.length === observed.length, "There has to be an expected count for every observed one.");
  check(wanted.every((v) => v > 0), "Every expected count has to be above zero.");
  const df = observed.length - 1 - fitted;
  check(isCount(fitted) && df >= 1, "There are too few groups for that many estimates.");
  // Expected counts may be given as shares or ratios.
  const scale = total / S.sum(wanted);
  return chi([observed], [wanted.map((v) => v * scale)], df, alpha);
}
/** Whether rows and columns of counts have anything to do with each other. */
export function independence(table: readonly (readonly number[])[], alpha: number): Outcome {
  check(table.length >= 2 && table[0]!.length >= 2, "The table needs at least two rows and two columns.");
  check(table.every((row) => row.length === table[0]!.length && row.every((v) => Number.isFinite(v) && v >= 0)), "Every count has to be zero or more.");
  const rows = table.map((row) => S.sum(row));
  const columns = table[0]!.map((_, j) => S.sum(table.map((row) => row[j]!)));
  const total = S.sum(rows);
  check(rows.every((v) => v > 0) && columns.every((v) => v > 0), "Every row and every column has to have something counted in it.");
  return chi(table, rows.map((r) => columns.map((c) => (r * c) / total)), (rows.length - 1) * (columns.length - 1), alpha);
}
export const sampleOf = (values: readonly number[]): Sample => ({ n: values.length, mean: S.mean(values), sd: values.length < 2 ? 0 : Math.sqrt(S.variance(values)) });
