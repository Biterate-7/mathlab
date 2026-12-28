import { add, between, less, power, times, trimmed } from "@/lib/math/formula";
import type { MathJson } from "@/lib/math/types";
import { leastSquares, solve } from "./solve";

/**
 * Natural cubic splines: the smoothest curve through a few points, made of
 * cubics that meet with the same slope and bend. It is what a drawing becomes
 * when no simple formula describes it, and it is written out piece by piece, so
 * even then the equation is exactly the curve.
 */
export interface Knots {
  xs: number[];
  ys: number[];
}

/** Second derivatives at the knots. They are zero at both ends, which is what makes a spline natural. */
function bends({ xs, ys }: Knots): number[] {
  const n = xs.length;
  if (n < 3) return new Array<number>(n).fill(0);
  const matrix = Array.from({ length: n - 2 }, () => new Array<number>(n - 2).fill(0));
  const right = new Array<number>(n - 2).fill(0);
  for (let i = 1; i < n - 1; i += 1) {
    const [before, after] = [xs[i]! - xs[i - 1]!, xs[i + 1]! - xs[i]!];
    const row = matrix[i - 1]!;
    if (i > 1) row[i - 2] = before / 6;
    row[i - 1] = (before + after) / 3;
    if (i < n - 2) row[i] = after / 6;
    right[i - 1] = (ys[i + 1]! - ys[i]!) / after - (ys[i]! - ys[i - 1]!) / before;
  }
  return [0, ...(solve(matrix, right) ?? right.map(() => 0)), 0];
}

/** Coefficients of each piece in powers of the distance from where it starts: [constant, slope, square, cube]. */
export function pieces(knots: Knots): [number, number, number, number][] {
  const { xs, ys } = knots;
  const m = bends(knots);
  return xs.slice(0, -1).map((x, i) => {
    const h = xs[i + 1]! - x;
    return [ys[i]!, (ys[i + 1]! - ys[i]!) / h - (h * (2 * m[i]! + m[i + 1]!)) / 6, m[i]! / 2, (m[i + 1]! - m[i]!) / (6 * h)];
  });
}

export function splineThrough(knots: Knots): (x: number) => number {
  const { xs } = knots;
  const parts = pieces(knots);
  return (x) => {
    let i = 0;
    while (i < parts.length - 1 && x >= xs[i + 1]!) i += 1;
    const [a, b, c, d] = parts[i]!;
    const u = x - xs[i]!;
    return a + u * (b + u * (c + u * d));
  };
}

/** Heights at the given places that bring a spline nearest to the data. */
export function heightsFor(places: number[], xs: ArrayLike<number>, ys: ArrayLike<number>, weights: ArrayLike<number>): number[] | null {
  const basis = places.map((_, k) => {
    const f = splineThrough({ xs: places, ys: places.map((__, j) => (j === k ? 1 : 0)) });
    return Float64Array.from(xs, f);
  });
  return leastSquares(basis, ys, weights);
}

/** Writes a piece with as many digits as make a difference: an error of `slack` in height can’t be seen. */
export function pieceJson(coefficients: readonly number[], variable: string, from: number, length: number, slack: number): MathJson {
  const along = less(variable, from);
  return add(...trimmed(coefficients, length, slack).map((c, n) => (n === 0 ? c : times(c, power(along, n)))).reverse());
}

/** The whole spline as one function defined in pieces, with nothing beyond its ends. */
export function splineJson(knots: Knots, variable = "x", slack = heightOf(knots) * 2e-5): MathJson {
  const { xs } = knots;
  return ["Which", ...pieces(knots).flatMap((piece, i): MathJson[] => [between(xs[i]!, variable, xs[i + 1]!, i === xs.length - 2), pieceJson(piece, variable, xs[i]!, xs[i + 1]! - xs[i]!, slack)])];
}

export const heightOf = ({ ys }: Knots): number => Math.max(Math.max(...ys) - Math.min(...ys), Math.max(...ys.map(Math.abs)) * 0.01, 1e-9);
