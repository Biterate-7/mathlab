/** From the wavering path a finger leaves to an even, clean one that can be measured. */

/** Two coordinates on a flat graph, three in space. */
export type Dot = readonly number[];
export type Stroke = Dot[];

export const apart = (a: Dot, b: Dot): number => Math.hypot(...a.map((v, i) => v - b[i]!));

export function lengthOf(stroke: Stroke): number {
  let total = 0;
  for (let i = 1; i < stroke.length; i += 1) total += apart(stroke[i - 1]!, stroke[i]!);
  return total;
}

/** The diagonal of the box that holds it. */
export function sizeOf(dots: Dot[]): number {
  if (dots.length === 0) return 0;
  return Math.hypot(...dots[0]!.map((_, axis) => { const [low, high] = extent(dots, axis); return high - low; }));
}
export function extent(dots: Dot[], axis: number): [number, number] {
  let [low, high] = [Infinity, -Infinity];
  for (const dot of dots) {
    low = Math.min(low, dot[axis]!);
    high = Math.max(high, dot[axis]!);
  }
  return [low, high];
}

/** Leaves out what can’t be part of the drawing: repeated places, and single points flung far from both neighbours by a misread picture. */
export function cleaned(stroke: Stroke): Stroke {
  const finite = stroke.filter((dot) => dot.every(Number.isFinite));
  const steps = finite.slice(1).map((dot, i) => apart(finite[i]!, dot)).filter((d) => d > 0).sort((a, b) => a - b);
  const usual = steps[Math.floor(steps.length / 2)] ?? 0;
  const kept: Stroke = [];
  finite.forEach((dot, i) => {
    const [before, after] = [kept.at(-1), finite[i + 1]];
    if (before && apart(before, dot) < usual * 0.02) return;
    if (before && after && apart(before, dot) > usual * 6 && apart(dot, after) > usual * 6 && apart(before, after) < usual * 6) return;
    kept.push(dot);
  });
  return kept;
}

/** The same path marked out in even steps, so that places where the hand was slow count no more than others. */
export function resampled(stroke: Stroke, count: number): Stroke {
  const length = lengthOf(stroke);
  if (stroke.length < 2 || length === 0) return stroke.slice(0, 1);
  const step = length / (count - 1);
  const even: Stroke = [stroke[0]!];
  let walked = 0;
  for (let i = 1; i < stroke.length; i += 1) {
    const [a, b] = [stroke[i - 1]!, stroke[i]!];
    const piece = apart(a, b);
    while (even.length < count - 1 && walked + piece >= even.length * step) {
      const share = (even.length * step - walked) / piece;
      even.push(a.map((v, axis) => v + (b[axis]! - v) * share));
    }
    walked += piece;
  }
  even.push(stroke.at(-1)!);
  return even;
}

/**
 * Takes the tremble out by fitting a small parabola around each point, which
 * leaves peaks their height, unlike averaging. It never looks across a corner.
 */
export function smoothed(stroke: Stroke, reach: number, corners: number[] = []): Stroke {
  const edges = [0, ...corners, stroke.length - 1];
  const result = [...stroke];
  for (let e = 0; e + 1 < edges.length; e += 1) {
    const [from, to] = [edges[e]!, edges[e + 1]!];
    for (let i = from + 1; i < to; i += 1) {
      const r = Math.min(reach, i - from, to - i);
      if (r < 1) continue;
      // Weights of a quadratic fitted to 2r + 1 even points, read at the middle.
      const scale = ((2 * r + 1) * (2 * r - 1) * (2 * r + 3)) / 3;
      result[i] = stroke[i]!.map((_, axis) => {
        if (r === 1) return (stroke[i - 1]![axis]! + 2 * stroke[i]![axis]! + stroke[i + 1]![axis]!) / 4;
        let total = 0;
        for (let k = -r; k <= r; k += 1) total += (3 * r * r + 3 * r - 1 - 5 * k * k) * stroke[i + k]![axis]!;
        return total / scale;
      });
    }
  }
  return result;
}

const angleBetween = (a: Dot, b: Dot, c: Dot): number => {
  const [p, q] = [b.map((v, i) => v - a[i]!), c.map((v, i) => v - b[i]!)];
  const dot = p.reduce((sum, v, i) => sum + v * q[i]!, 0);
  const lengths = Math.hypot(...p) * Math.hypot(...q);
  return lengths === 0 ? 0 : Math.acos(Math.min(1, Math.max(-1, dot / lengths)));
};

const SHARPEST_BEND = (42 * Math.PI) / 180;

/**
 * Where the path turns on the spot. On a smooth bend, looking twice as far to
 * either side shows about twice the turn. At a corner it shows the same turn.
 */
export function cornersOf(stroke: Stroke, isClosed = false): number[] {
  const n = stroke.length;
  const reach = Math.max(3, Math.round(n * 0.045));
  const at = (i: number) => stroke[isClosed ? ((i % (n - 1)) + (n - 1)) % (n - 1) : Math.min(n - 1, Math.max(0, i))]!;
  const [first, last] = isClosed ? [0, n - 2] : [reach, n - 1 - reach];
  const turns: { at: number; near: number }[] = [];
  for (let i = first; i <= last; i += 1) {
    const near = angleBetween(at(i - reach), at(i), at(i + reach));
    const far = angleBetween(at(i - 2 * reach), at(i), at(i + 2 * reach));
    if (near > SHARPEST_BEND && near > far * 0.74) turns.push({ at: i, near });
  }
  const corners: number[] = [];
  for (const turn of turns.sort((a, b) => b.near - a.near)) {
    const away = (c: number) => (isClosed ? Math.min(Math.abs(c - turn.at), n - 1 - Math.abs(c - turn.at)) : Math.abs(c - turn.at));
    if (corners.every((c) => away(c) > reach * 1.6)) corners.push(turn.at);
  }
  return corners.sort((a, b) => a - b);
}

export interface Prepared {
  dots: Stroke;
  /** Places in `dots`. */
  corners: number[];
  isClosed: boolean;
  /** How much the hand trembled, beside the size of the drawing. */
  tremble: number;
}

const DOTS = 140;

/** Everything done to a stroke before it is measured. `null` if it is too small to mean anything. */
export function prepare(raw: Stroke, least: number): Prepared | null {
  const clean = cleaned(raw);
  const size = sizeOf(clean);
  if (clean.length < 4 || size < least) return null;
  const even = resampled(clean, DOTS);
  const gap = apart(even[0]!, even.at(-1)!);
  const isClosed = gap < lengthOf(even) * 0.09 && lengthOf(even) > size * 1.8;
  const lightly = smoothed(even, 3);
  const corners = cornersOf(isClosed ? [...lightly.slice(0, -1), lightly[0]!] : lightly, isClosed);
  const dots = smoothed(even, 6, corners.filter((c) => c > 0 && c < DOTS - 1));
  const tremble = Math.sqrt(even.reduce((sum, dot, i) => sum + apart(dot, dots[i]!) ** 2, 0) / even.length) / size;
  return { dots, corners, isClosed, tremble };
}
