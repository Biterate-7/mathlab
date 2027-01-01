import { correlation, mean, sum } from "./summary";

/** The values found for a model's letters, and how well they do. */
export interface Fit {
  values: number[];
  residuals: number[];
  r2: number;
  r: number | null;
  rmse: number;
  isExact: boolean;
}
/** What the model says each row should be, for given values of its letters. */
type Model = (values: readonly number[]) => readonly number[];

/**
 * Finds the values that bring a model closest to the data, in the sense of
 * least squares. A model whose letters only multiply and add is solved outright.
 * Any other is improved step by step (Levenberg and Marquardt's method) from
 * many starting points, and the best result is kept.
 */
export function fit(model: Model, data: readonly number[], count: number): Fit | null {
  // Rows with a gap in them say nothing about the model.
  const zero = model(new Array<number>(count).fill(0));
  const one = model(new Array<number>(count).fill(1));
  const rows = data.map((_, i) => i).filter((i) => Number.isFinite(data[i]!) && i < one.length);
  const isGap = (i: number) => !Number.isFinite(one[i]!) && !Number.isFinite(zero[i]!);
  const used = rows.filter((i) => !isGap(i));
  const y = used.map((i) => data[i]!);
  if (y.length < count || y.length === 0) return null;
  const at = (values: readonly number[]): number[] => {
    const all = model(values);
    return used.map((i) => all[i]!);
  };

  const values = linear(at, y, count) ?? stepwise(at, y, count);
  if (!values) return null;
  const tidied = values.map((v) => settle(v, values));
  const better = squares(residuals(at(tidied), y)) <= squares(residuals(at(values), y)) * (1 + 1e-9) + 1e-24 ? tidied : values;
  const predicted = at(better);
  const left = residuals(predicted, y);
  const sse = squares(left);
  const middle = mean(y);
  const total = squares(y.map((v) => v - middle));
  const scale = Math.max(...y.map(Math.abs), 1e-300);
  const isExact = Math.sqrt(sse / y.length) <= 1e-9 * scale;
  const all = data.map(() => NaN);
  used.forEach((i, k) => (all[i] = left[k]!));
  return {
    values: better, residuals: all, rmse: Math.sqrt(sse / y.length), isExact,
    r2: total === 0 ? (isExact ? 1 : 0) : 1 - (isExact ? 0 : sse / total),
    r: count === 2 ? correlation(predicted, y) : null,
  };
}

const residuals = (predicted: readonly number[], y: readonly number[]): number[] => y.map((v, i) => v - predicted[i]!);
const squares = (v: readonly number[]): number => sum(v.map((x) => x * x));
/** 2.0000000000000004 found by least squares is 2. */
const settle = (v: number, all: readonly number[]): number => {
  const scale = Math.max(...all.map(Math.abs));
  if (Math.abs(v) < scale * 1e-14) return 0;
  return Number(v.toPrecision(13));
};

/** Solves the model outright, if its letters only ever multiply and add. */
function linear(at: (values: readonly number[]) => number[], y: readonly number[], count: number): number[] | null {
  const unit = (k: number) => Array.from({ length: count }, (_, i) => (i === k ? 1 : 0));
  const base = at(new Array<number>(count).fill(0));
  if (base.some((v) => !Number.isFinite(v))) return null;
  const columns = Array.from({ length: count }, (_, k) => at(unit(k)).map((v, i) => v - base[i]!));
  if (columns.flat().some((v) => !Number.isFinite(v))) return null;
  for (const probe of [Array.from({ length: count }, (_, k) => 1.7 - 0.9 * k), Array.from({ length: count }, (_, k) => (k % 2 ? -2.3 : 3.1) + 0.37 * k)]) {
    const told = at(probe);
    const isStraight = told.every((v, i) => {
      const terms = columns.map((c, k) => c[i]! * probe[k]!);
      const expected = base[i]! + terms.reduce((a, b) => a + b, 0);
      return Math.abs(v - expected) <= 1e-9 * Math.max(1e-300, Math.abs(base[i]!), ...terms.map(Math.abs));
    });
    if (!isStraight) return null;
  }
  return leastSquares(columns, y.map((v, i) => v - base[i]!));
}

/** Householder reflections, which keep far more digits than the normal equations would. Columns that add nothing get 0. */
export function leastSquares(columns: readonly (readonly number[])[], target: readonly number[]): number[] {
  const m = target.length;
  const n = columns.length;
  const size = columns.map((c) => Math.sqrt(squares(c)) || 1);
  const a = columns.map((c, k) => c.map((v) => v / size[k]!));
  const b = [...target];
  const diagonal: number[] = [];
  for (let k = 0; k < n; k += 1) {
    const col = a[k]!;
    const norm = Math.sqrt(squares(col.slice(k)));
    if (norm < 1e-12) {
      diagonal.push(0);
      continue;
    }
    const alpha = col[k]! > 0 ? -norm : norm;
    const v = col.map((x, i) => (i < k ? 0 : i === k ? x - alpha : x));
    const length = squares(v);
    const reflect = (w: number[]) => {
      let dot = 0;
      for (let i = k; i < m; i += 1) dot += v[i]! * w[i]!;
      for (let i = k; i < m; i += 1) w[i] = w[i]! - (2 * dot * v[i]!) / length;
    };
    for (let j = k + 1; j < n; j += 1) reflect(a[j]!);
    reflect(b);
    col[k] = alpha;
    diagonal.push(alpha);
  }
  const x = new Array<number>(n).fill(0);
  for (let k = n - 1; k >= 0; k -= 1) {
    if (diagonal[k] === 0) continue;
    let v = b[k]!;
    for (let j = k + 1; j < n; j += 1) v -= a[j]![k]! * x[j]!;
    x[k] = v / diagonal[k]!;
  }
  return x.map((v, k) => v / size[k]!);
}

const STARTS = [1, -1, 0.1, -0.1, 10, 0.5, 2, -10, 0.01, 100, 5, 0, -2, 1000];

function stepwise(at: (values: readonly number[]) => number[], y: readonly number[], count: number): number[] | null {
  const spread = Math.max(...y) - Math.min(...y) || 1;
  const middle = mean(y);
  const starts: number[][] = STARTS.map((v) => new Array<number>(count).fill(v));
  // Then mixtures of sizes, always the same ones so that the same data always gives the same answer.
  let state = 7;
  const next = () => (state = (state * 16807) % 2147483647) / 2147483647;
  const likely = [spread / 2, middle, spread, 1, -1, 0.1, -0.1, 0.5, 2, 3, Math.PI, 0.01, -0.01, 10, 0, 6, 0.3, -3, 20, y[0]!];
  for (let k = 0; k < 160; k += 1) starts.push(Array.from({ length: count }, () => likely[Math.floor(next() * likely.length)]! * (0.6 + 0.8 * next())));

  const promising = starts
    .map((values) => ({ values, error: squares(residuals(at(values), y)) }))
    .filter(({ error }) => Number.isFinite(error))
    .sort((p, q) => p.error - q.error);
  const chosen = [...promising.slice(0, 24), ...promising.slice(24).filter((_, i) => i % 5 === 0)];
  let best: { values: number[]; error: number } | null = null;
  const goal = squares(y) * 1e-26;
  for (const { values } of chosen) {
    const found = improve(at, y, values);
    if (found && (!best || found.error < best.error * (1 - 1e-9))) best = found;
    if (best && best.error <= goal) break;
  }
  return best?.values ?? null;
}

function improve(at: (values: readonly number[]) => number[], y: readonly number[], start: readonly number[]): { values: number[]; error: number } | null {
  let values = [...start];
  let left = residuals(at(values), y);
  let error = squares(left);
  if (!Number.isFinite(error)) return null;
  let damping = 1e-3;
  for (let round = 0; round < 120; round += 1) {
    const columns = values.map((v, k) => {
      const h = Math.max(1e-7, Math.abs(v) * 1e-6);
      const [up, down] = [at(values.with(k, v + h)), at(values.with(k, v - h))];
      return up.map((u, i) => (u - down[i]!) / (2 * h));
    });
    if (columns.flat().some((v) => !Number.isFinite(v))) return { values, error };
    let isBetter = false;
    for (let attempt = 0; attempt < 12; attempt += 1) {
      // The damping goes in as extra rows, so that the same careful solver can be used.
      const weight = columns.map((c) => Math.sqrt(damping * Math.max(squares(c), 1e-12)));
      const step = leastSquares(columns.map((c, k) => [...c, ...weight.map((w, j) => (j === k ? w : 0))]), [...left, ...weight.map(() => 0)]);
      const next = values.map((v, k) => v + step[k]!);
      const nextLeft = residuals(at(next), y);
      const nextError = squares(nextLeft);
      if (nextError < error) {
        const gain = (error - nextError) / error;
        [values, left, error] = [next, nextLeft, nextError];
        damping = Math.max(damping / 8, 1e-14);
        isBetter = gain > 1e-14;
        break;
      }
      damping *= 6;
    }
    if (!isBetter) break;
  }
  return { values, error };
}
