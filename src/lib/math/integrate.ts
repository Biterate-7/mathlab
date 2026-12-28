/**
 * Integrates by Simpson’s rule, quickly enough to do while something is being
 * moved. The steps are crowded towards both ends, where a function such as √x
 * is steepest. For answers to keep, the engine works them out exactly instead.
 */
export function integrate(f: (x: number) => number, a: number, b: number, steps = 200): number {
  const n = 2 * Math.ceil(steps / 2);
  let sum = 0;
  for (let i = 0; i <= n; i += 1) {
    const u = i / n;
    const slope = 6 * u * (1 - u);
    // The ends count for nothing, so the function needn’t have a value there.
    if (slope === 0) continue;
    sum += (i % 2 === 1 ? 4 : 2) * f(a + (b - a) * u * u * (3 - 2 * u)) * slope;
  }
  return (sum * (b - a)) / (3 * n);
}

/**
 * Whether a function has a value everywhere from one place to another, and none
 * as great as `most`. A pole hardly ever falls on a place that is tried, so
 * wherever the function changes sign or peaks, the gap is searched for one.
 */
export function isBounded(f: (x: number) => number, a: number, b: number, most: number, steps = 96): boolean {
  const xs = Array.from({ length: steps + 1 }, (_, i) => a + ((b - a) * i) / steps);
  const ys = xs.map((x) => Math.abs(f(x)));
  if (!ys.every((y) => y < most)) return false;
  for (let i = 0; i < steps; i += 1) {
    let [left, right] = [xs[i]!, xs[i + 1]!];
    if (f(left) * f(right) < 0) {
      for (let n = 0; n < 50; n += 1) {
        const middle = (left + right) / 2;
        if (f(left) * f(middle) <= 0) right = middle;
        else left = middle;
      }
      if (!(Math.abs(f(left)) < most && Math.abs(f(right)) < most)) return false;
    }
    if (i === 0 || ys[i]! < ys[i - 1]! || ys[i]! < ys[i + 1]!) continue;
    [left, right] = [xs[i - 1]!, xs[i + 1]!];
    for (let n = 0; n < 80; n += 1) {
      const [first, second] = [left + (right - left) / 3, right - (right - left) / 3];
      const [low, high] = [Math.abs(f(first)), Math.abs(f(second))];
      if (!(low < most && high < most)) return false;
      if (low < high) left = first;
      else right = second;
    }
  }
  return true;
}
