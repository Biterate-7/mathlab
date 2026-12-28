/** The small amount of linear algebra that fitting needs. */

/** Solves a square system by elimination with pivoting. Null if it has no single answer. */
export function solve(matrix: number[][], right: number[]): number[] | null {
  const n = right.length;
  const rows = matrix.map((row, i) => [...row, right[i]!]);
  const largest = Math.max(...rows.flat().map(Math.abs));
  for (let c = 0; c < n; c += 1) {
    let pivot = c;
    for (let r = c + 1; r < n; r += 1) if (Math.abs(rows[r]![c]!) > Math.abs(rows[pivot]![c]!)) pivot = r;
    if (!(Math.abs(rows[pivot]![c]!) > largest * 1e-13)) return null;
    [rows[c], rows[pivot]] = [rows[pivot]!, rows[c]!];
    for (let r = c + 1; r < n; r += 1) {
      const by = rows[r]![c]! / rows[c]![c]!;
      if (by === 0) continue;
      for (let k = c; k <= n; k += 1) rows[r]![k]! -= by * rows[c]![k]!;
    }
  }
  const answer = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r -= 1) {
    let left = rows[r]![n]!;
    for (let k = r + 1; k < n; k += 1) left -= rows[r]![k]! * answer[k]!;
    answer[r] = left / rows[r]![r]!;
  }
  return answer.every(Number.isFinite) ? answer : null;
}

/** The mixture of `basis` nearest to `values`, by weighted least squares. */
export function leastSquares(basis: ArrayLike<number>[], values: ArrayLike<number>, weights: ArrayLike<number>): number[] | null {
  const m = basis.length;
  const n = values.length;
  const normal = Array.from({ length: m }, () => new Array<number>(m).fill(0));
  const right = new Array<number>(m).fill(0);
  for (let a = 0; a < m; a += 1) {
    for (let i = 0; i < n; i += 1) right[a]! += basis[a]![i]! * values[i]! * weights[i]!;
    for (let b = a; b < m; b += 1) {
      let total = 0;
      for (let i = 0; i < n; i += 1) total += basis[a]![i]! * basis[b]![i]! * weights[i]!;
      normal[a]![b] = total;
      normal[b]![a] = total;
    }
  }
  return solve(normal, right);
}

/** The place where a cost is least: a look along the whole range, then a closer one around the best of it. */
export function minimise(cost: (at: number) => number, places: number[]): { at: number; cost: number } {
  const costs = places.map(cost);
  let best = 0;
  costs.forEach((c, i) => {
    if (c < costs[best]!) best = i;
  });
  const ratio = (Math.sqrt(5) - 1) / 2;
  let [low, high] = [places[Math.max(0, best - 1)]!, places[Math.min(places.length - 1, best + 1)]!];
  let [a, b] = [high - ratio * (high - low), low + ratio * (high - low)];
  let [costA, costB] = [cost(a), cost(b)];
  for (let i = 0; i < 40; i += 1) {
    if (costA < costB) {
      [high, b, costB] = [b, a, costA];
      a = high - ratio * (high - low);
      costA = cost(a);
    } else {
      [low, a, costA] = [a, b, costB];
      b = low + ratio * (high - low);
      costB = cost(b);
    }
  }
  const at = costA < costB ? a : b;
  const least = Math.min(costA, costB);
  return least <= costs[best]! ? { at, cost: least } : { at: places[best]!, cost: costs[best]! };
}
