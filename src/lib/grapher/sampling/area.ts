import { rootBetween } from "../engine/numerics";
import type { StripMethod } from "../engine/plots";
import { sampleExplicit, type Window } from "./curve";

/** An area to be filled. `sign` tells areas that count as positive from those that count as negative. */
export interface Fill {
  loops: Float64Array[];
  sign: 1 | -1;
}
type Fn = (x: number) => number;

const held = (v: number, window: Window): number => {
  const height = window.y[1] - window.y[0];
  return Math.max(window.y[0] - 3 * height, Math.min(window.y[1] + 3 * height, v));
};

/** What lies between two curves, split where they cross and where either of them breaks off. */
export function band(low: Fn, high: Fn, window: Window, range: readonly [number, number], isSigned: boolean): Fill[] {
  const [a, b] = [Math.max(Math.min(...range), window.x[0]), Math.min(Math.max(...range), window.x[1])];
  if (!(a < b)) return [];
  const [top, bottom] = [sampleExplicit(high, window, [a, b]), sampleExplicit(low, window, [a, b])];
  const stops = [...top.breaks, ...bottom.breaks].map((s) => s.at);
  const xs = [...new Set([a, b, ...[...top.pieces, ...bottom.pieces].flatMap((p) => [...p.at])])].filter((x) => x >= a && x <= b).sort((p, q) => p - q);
  // Going from right to left counts the other way round.
  const way = range[0] <= range[1] ? 1 : -1;
  const fills: Fill[] = [];
  let upper: number[] = [];
  let lower: number[] = [];
  let sign: 1 | -1 | 0 = 0;
  const end = () => {
    if (upper.length >= 4) {
      const loop = [...upper];
      for (let k = lower.length - 2; k >= 0; k -= 2) loop.push(lower[k]!, lower[k + 1]!);
      fills.push({ loops: [Float64Array.from(loop)], sign: isSigned && sign * way < 0 ? -1 : 1 });
    }
    [upper, lower, sign] = [[], [], 0];
  };
  let before: { x: number; gap: number } | null = null;
  let stop = 0;
  stops.sort((p, q) => p - q);
  for (const x of xs) {
    const [h, l] = [high(x), low(x)];
    if (!Number.isFinite(h) || !Number.isFinite(l)) {
      end();
      before = null;
      continue;
    }
    while (stop < stops.length && stops[stop]! < x) {
      if (before && stops[stop]! >= before.x) {
        end();
        before = null;
      }
      stop += 1;
    }
    const gap = h - l;
    if (before && gap * before.gap < 0) {
      const crossing = rootBetween((t) => high(t) - low(t), before.x, x);
      const v = held(low(crossing), window);
      upper.push(crossing, v);
      lower.push(crossing, v);
      end();
      upper.push(crossing, v);
      lower.push(crossing, v);
    }
    if (gap !== 0) sign = gap > 0 ? 1 : -1;
    upper.push(x, held(h, window));
    lower.push(x, held(l, window));
    if (gap === 0 && sign !== 0) {
      end();
      upper.push(x, held(h, window));
      lower.push(x, held(l, window));
    }
    before = { x, gap };
  }
  end();
  return fills;
}

/** The strips of a sum, each as a loop of its own. */
export function strips(f: Fn, range: readonly [number, number], count: number, method: StripMethod): Fill[] {
  const [a, b] = range;
  const h = (b - a) / count;
  return Array.from({ length: count }, (_, k): Fill | null => {
    const x = a + k * h;
    const [left, right] = method === "trapezium" ? [f(x), f(x + h)] : [method, method].map((m) => f(m === "left" ? x : m === "right" ? x + h : x + h / 2)) as [number, number];
    if (!Number.isFinite(left) || !Number.isFinite(right)) return null;
    // A trapezium with one end above the axis and one below is two triangles.
    return { loops: [Float64Array.of(x, 0, x, left, x + h, right, x + h, 0)], sign: (left + right) * h < 0 ? -1 : 1 };
  }).filter((fill) => fill !== null);
}
