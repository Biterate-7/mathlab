import type { AreaMethod } from "@/lib/notebook/figures";

/** Sums of strips under a curve. Plain arithmetic, fast enough to redo on every frame. */
export interface Strip {
  left: number;
  right: number;
  /** Heights at the two ends: equal for a rectangle, different for a trapezium. */
  start: number;
  end: number;
  /** Where the curve was read, for rectangles. */
  sample: number | null;
}

export interface Approximation {
  strips: Strip[];
  sum: number;
  /** A point where the function has no value, which leaves the sum undefined. */
  gap: number | null;
}

export type SumMethod = Exclude<AreaMethod, "none">;
export const SUM_METHODS: SumMethod[] = ["left", "right", "midpoint", "trapezium"];

/** Works from `a` to `b` in equal steps. When b < a the widths, and so the sum, change sign as an integral does. */
export function approximate(f: (x: number) => number, a: number, b: number, count: number, method: SumMethod): Approximation {
  const width = (b - a) / count;
  const strips: Strip[] = [];
  let sum = 0;
  let gap: number | null = null;
  const at = (x: number) => {
    const y = f(x);
    if (!Number.isFinite(y)) gap ??= x;
    return y;
  };
  for (let i = 0; i < count; i += 1) {
    const left = a + i * width;
    // The last strip ends exactly at b, not a rounding error away.
    const right = i === count - 1 ? b : a + (i + 1) * width;
    if (method === "trapezium") {
      const [start, end] = [at(left), at(right)];
      strips.push({ left, right, start, end, sample: null });
      sum += (start + end) / 2;
    } else {
      const sample = method === "left" ? left : method === "right" ? right : (left + right) / 2;
      const y = at(sample);
      strips.push({ left, right, start: y, end: y, sample });
      sum += y;
    }
  }
  return { strips, sum: sum * width, gap };
}
