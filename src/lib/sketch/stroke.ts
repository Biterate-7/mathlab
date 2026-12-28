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

/** Degrees that a path turns in all, one way and the other, looked at in steps too long for a tremble to show. */
function turning(even: Stroke): number {
  const marks = resampled(even, 22);
  let total = 0;
  for (let i = 1; i + 1 < marks.length; i += 1) total += angleBetween(marks[i - 1]!, marks[i]!, marks[i + 1]!);
  return (total * 180) / Math.PI;
}

/** A gap this wide, beside the length of the line, still closes. A wider one does too if the line has come most of the way round, unless it is long only from winding. */
const CLOSES = { always: 0.09, round: 0.16, across: 0.34 };
/** A triangle begun at one of its corners turns 240 degrees before it is back there, and a deep, narrow bend no more than 180. */
const TURNS = { always: 205, round: 255 };

/**
 * The line without what lies past where it closed, or null if it didn’t. A hand
 * seldom stops just where it began: it runs on over the start, or stops short.
 */
function closing(even: Stroke, size: number): Stroke | null {
  const [n, long] = [even.length, lengthOf(even)];
  if (long <= size * 1.8) return null;
  const spare = Math.round(n * 0.16);
  let [best, least, first, last] = [Infinity, 0, 0, n - 1];
  for (let i = 0; i <= spare; i += 1) {
    for (let j = n - 1; j >= n - 1 - (spare - i); j -= 1) {
      const gap = apart(even[i]!, even[j]!);
      // Leaving out a piece has to bring the ends together by more than its own length is worth.
      const cost = gap + ((i + n - 1 - j) / n) * long * 0.3;
      if (cost < best) [best, least, first, last] = [cost, gap, i, j];
    }
  }
  // What runs on over the start lies beside it. Anything else belongs to the drawing.
  const runsOn = [...even.slice(0, first), ...even.slice(last + 1)].every((dot) => even.slice(first, last + 1).some((other) => apart(dot, other) < size * 0.06));
  if (!runsOn) [least, first, last] = [apart(even[0]!, even[n - 1]!), 0, n - 1];
  const kept = even.slice(first, last + 1);
  const [share, turned] = [least / lengthOf(kept), turning(kept)];
  return (share < CLOSES.always && turned > TURNS.always) || (share < CLOSES.round && least < size * CLOSES.across && turned > TURNS.round) ? kept : null;
}

/** Without the small hooks a finger makes as it lands and lifts. */
function withoutHooks(even: Stroke): Stroke {
  const n = even.length;
  const most = Math.round(n * 0.07);
  const reach = 4;
  const lightly = smoothed(even, 2);
  const turns = lightly.map((dot, i) => (i < 2 || i > n - 3 ? 0 : angleBetween(lightly[Math.max(0, i - reach)]!, dot, lightly[Math.min(n - 1, i + reach)]!)));
  // In a drawing that turns as sharply elsewhere, a turn near its end was meant as well.
  const elsewhere = Math.max(...turns.slice(most + reach, n - most - reach));
  const sharpest = Math.max((50 * Math.PI) / 180, elsewhere * 1.8);
  /** How many dots from an end belong to a hook. The whole of it has to point another way than the line, or it is only a tremble. */
  const hook = (dots: Stroke, near: number[]): number => {
    const turn = Math.max(...near);
    const at = near.indexOf(turn);
    return turn > sharpest && angleBetween(dots[0]!, dots[at]!, dots[at + most]!) > sharpest ? at : 0;
  };
  const [start, end] = [hook(lightly, turns.slice(0, most + 1)), hook(lightly.toReversed(), turns.slice(n - most - 1).toReversed())];
  return even.slice(start, n - end);
}

/** Everything done to a stroke before it is measured. `null` if it is too small to mean anything. */
export function prepare(raw: Stroke, least: number): Prepared | null {
  const clean = cleaned(raw);
  const size = sizeOf(clean);
  if (clean.length < 4 || size < least) return null;
  const marked = resampled(clean, DOTS);
  const closed = marked[0]!.length === 2 ? closing(marked, size) : null;
  const isClosed = closed !== null || (marked[0]!.length > 2 && apart(marked[0]!, marked.at(-1)!) < lengthOf(marked) * CLOSES.always && lengthOf(marked) > size * 1.8);
  const even = resampled(closed ?? (isClosed ? marked : withoutHooks(marked)), DOTS);
  const lightly = smoothed(even, 3);
  const corners = cornersOf(isClosed ? [...lightly.slice(0, -1), lightly[0]!] : lightly, isClosed);
  const dots = smoothed(even, 6, corners.filter((c) => c > 0 && c < DOTS - 1));
  const tremble = Math.sqrt(even.reduce((sum, dot, i) => sum + apart(dot, dots[i]!) ** 2, 0) / even.length) / size;
  return { dots, corners, isClosed, tremble };
}
