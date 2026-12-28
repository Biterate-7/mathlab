import { fourierJson, toStep, type Path } from "./paths";
import { leastSquares } from "./solve";
import { apart, sizeOf, type Dot, type Stroke } from "./stroke";

/**
 * Closed outlines people have a name for, however unevenly they are drawn:
 * triangles, squares, rectangles and ellipses that needn’t stand upright.
 */

// ------------------------------------------------------------- straight sides

/** Sums along a ring of dots, so that the best line through any run of them takes no walk along it. */
class Ring {
  readonly count: number;
  private readonly sums: Float64Array[];

  constructor(dots: Stroke) {
    this.count = dots.length;
    const terms = [(x: number) => x, (_: number, y: number) => y, (x: number) => x * x, (x: number, y: number) => x * y, (_: number, y: number) => y * y];
    this.sums = terms.map((term) => {
      const running = new Float64Array(2 * dots.length + 1);
      for (let i = 0; i < 2 * dots.length; i += 1) {
        const [x, y] = dots[i % dots.length]! as [number, number];
        running[i + 1] = running[i]! + term(x, y);
      }
      return running;
    });
  }

  /** The straight line nearest to the dots from `i` to `j`, measured square to itself, and how far off they are in all. */
  through(i: number, j: number): { at: [number, number]; way: [number, number]; off: number } {
    const n = j - i + 1;
    const [x, y, xx, xy, yy] = this.sums.map((s) => s[j + 1]! - s[i]!) as [number, number, number, number, number];
    const [mx, my] = [x / n, y / n];
    const [a, b, c] = [xx - n * mx * mx, xy - n * mx * my, yy - n * my * my];
    const spread = Math.hypot((a - c) / 2, b);
    const angle = Math.atan2(2 * b, a - c) / 2;
    return { at: [mx, my], way: [Math.cos(angle), Math.sin(angle)], off: Math.max(0, (a + c) / 2 - spread) };
  }
}

export interface Sides {
  corners: [number, number][];
  /** Typical distance of the drawing from the sides, and the greatest, in the units of the dots. */
  typical: number;
  worst: number;
}
/**
 * How far the drawing stays from the corners, on average and beside its size. In
 * drawings of triangles and boxes it is under 0.02, and in ovals and blobs over 0.06.
 */
const CORNERS_WITHIN = 0.042;

/** The closest outline with so many straight sides. Every place for a corner is tried, so that none has to be seen first. */
export function straightSides(ring: Stroke, sides: 3 | 4): Sides | null {
  // Every other dot is enough to find the corners.
  const coarse = new Ring(ring.filter((_, i) => i % 2 === 0));
  const n = coarse.count;
  const least = Math.max(3, Math.round(n * 0.07));
  const off = Array.from({ length: n }, (_, i) => Float64Array.from({ length: n + 1 }, (__, long) => (long >= least ? coarse.through(i, i + long).off : Infinity)));
  let best: { cost: number; places: number[] } | null = null;
  // One of the corners lies in the first run that is as long as a side on average.
  for (let first = 0; first <= Math.ceil(n / 2); first += 1) {
    let reached = Array.from({ length: n + 1 }, (_, to) => ({ cost: off[first]![to]!, places: [first] }));
    for (let side = 2; side <= sides; side += 1) {
      reached = reached.map((_, to) => {
        let found = { cost: Infinity, from: -1 };
        for (let from = least * (side - 1); from <= to - least; from += 1) {
          const cost = reached[from]!.cost + off[(first + from) % n]![to - from]!;
          if (cost < found.cost) found = { cost, from };
        }
        return found.from < 0 ? { cost: Infinity, places: [] } : { cost: found.cost, places: [...reached[found.from]!.places, first + found.from] };
      });
    }
    const whole = reached[n]!;
    if (whole.cost < (best?.cost ?? Infinity)) best = whole;
  }
  if (!best || !Number.isFinite(best.cost)) return null;

  const fine = new Ring(ring);
  const places = best.places.map((p) => p * 2);
  const lines = places.map((from, i) => {
    const to = i + 1 < places.length ? places[i + 1]! : places[0]! + ring.length;
    // Hands round corners off, so a side is judged by its middle.
    const spare = Math.max(1, Math.round((to - from) * 0.14));
    return fine.through(from + spare, Math.max(from + spare + 1, to - spare));
  });
  const size = sizeOf(ring);
  const corners: [number, number][] = [];
  for (let i = 0; i < sides; i += 1) {
    const [a, b] = [lines[(i + sides - 1) % sides]!, lines[i]!];
    const turn = a.way[0] * b.way[1] - a.way[1] * b.way[0];
    if (Math.abs(turn) < 0.25) return null;
    const along = ((b.at[0] - a.at[0]) * b.way[1] - (b.at[1] - a.at[1]) * b.way[0]) / turn;
    const corner: [number, number] = [a.at[0] + a.way[0] * along, a.at[1] + a.way[1] * along];
    if (apart(corner, ring[places[i]! % ring.length]!) > size * 0.22) return null;
    corners.push(corner);
  }
  const short = corners.reduce((sum, corner) => sum + Math.min(...ring.map((dot) => apart(dot, corner))), 0) / sides;
  return short > size * CORNERS_WITHIN ? null : { corners, ...offSides(ring, corners) };
}

/** How far dots are from the outline through some corners. */
export function offSides(ring: Stroke, corners: readonly Dot[]): { typical: number; worst: number } {
  let [total, worst] = [0, 0];
  for (const dot of ring) {
    const away = apart(dot, onSides(dot, corners));
    total += away * away;
    worst = Math.max(worst, away);
  }
  return { typical: Math.sqrt(total / ring.length), worst };
}
/** The place on an outline nearest to a dot. */
export function onSides(dot: Dot, corners: readonly Dot[]): Dot {
  let [best, least]: [Dot, number] = [corners[0]!, Infinity];
  corners.forEach((a, i) => {
    const b = corners[(i + 1) % corners.length]!;
    const way = b.map((v, axis) => v - a[axis]!);
    const long = way.reduce((sum, v) => sum + v * v, 0) || 1;
    const share = Math.min(1, Math.max(0, way.reduce((sum, v, axis) => sum + v * (dot[axis]! - a[axis]!), 0) / long));
    const place = a.map((v, axis) => v + way[axis]! * share);
    const away = apart(dot, place);
    if (away < least) [best, least] = [place, away];
  });
  return best;
}

const degreesOf = (x: number, y: number) => (Math.atan2(y, x) * 180) / Math.PI;
/** To the nearest quarter turn, from −45 to 45. */
const fromLevel = (degrees: number) => degrees - Math.round(degrees / 90) * 90;

export interface Box {
  center: [number, number];
  /** Along the side that leans least from level, and square to it. */
  width: number;
  height: number;
  /** Degrees that it leans, anticlockwise, from −45 to 45. */
  tilt: number;
}
/** Corners further from square than this were meant to be. */
const SQUARE_WITHIN = 16;
/** A box that leans less than this was meant to stand level, and one that is longer by less than this share to be a square. */
export const LEVEL_WITHIN = 8;
export const EVEN_WITHIN = 0.13;

/** The rectangle that four corners were meant as, or null if they are too far from square. */
export function boxFrom(corners: readonly Dot[]): Box | null {
  const [p, q, r, s] = corners as [Dot, Dot, Dot, Dot];
  const side = (a: Dot, b: Dot) => [b[0]! - a[0]!, b[1]! - a[1]!] as const;
  const mean = (a: readonly [number, number], b: readonly [number, number]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as const;
  const [first, second] = [mean(side(p, q), side(s, r)), mean(side(q, r), side(p, s))];
  for (const [a, b] of [[side(p, q), side(q, r)], [side(q, r), side(r, s)], [side(r, s), side(s, p)], [side(s, p), side(p, q)]] as const) {
    const cosine = (a[0] * b[0] + a[1] * b[1]) / (Math.hypot(...a) * Math.hypot(...b) || 1);
    if (Math.abs(cosine) > Math.sin((SQUARE_WITHIN * Math.PI) / 180)) return null;
  }
  const [one, other] = [degreesOf(...first), degreesOf(...second)];
  const [long, wide] = [Math.hypot(...first), Math.hypot(...second)];
  // Both pairs of sides say how it leans, the longer one more surely.
  const tilt = fromLevel(one) + (fromLevel(fromLevel(other) - fromLevel(one)) * wide) / (long + wide);
  const isAcross = Math.abs(Math.cos(((one - tilt) * Math.PI) / 180)) > 0.7;
  const center = [0, 1].map((axis) => (p[axis]! + q[axis]! + r[axis]! + s[axis]!) / 4) as [number, number];
  return { center, width: isAcross ? long : wide, height: isAcross ? wide : long, tilt: fromLevel(tilt) };
}
export function cornersOfBox({ center: [x, y], width, height, tilt }: Box): [number, number][] {
  const [c, s] = tilt === 0 ? [1, 0] : [Math.cos((tilt * Math.PI) / 180), Math.sin((tilt * Math.PI) / 180)];
  return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([i, j]) => {
    const [u, v] = [(i * width) / 2, (j * height) / 2];
    return [x + u * c - v * s, y + u * s + v * c];
  });
}

/** Sides that are nearly level or upright are made so. */
export function levelled(corners: readonly Dot[]): [number, number][] {
  const result = corners.map(([x, y]) => [x!, y!] as [number, number]);
  corners.forEach((_, i) => {
    const [a, b] = [result[i]!, result[(i + 1) % result.length]!];
    const away = degreesOf(b[0] - a[0], b[1] - a[1]);
    if (Math.abs(fromLevel(away)) > LEVEL_WITHIN * 0.75) return;
    const axis = Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1]) ? 1 : 0;
    a[axis] = b[axis] = (a[axis] + b[axis]) / 2;
  });
  return result;
}

// ------------------------------------------------------------------- ellipses

export interface Leaning {
  center: [number, number];
  /** Half of its length and half of its width. */
  radii: [number, number];
  /** Degrees that its length leans, anticlockwise, from −90 to 90. */
  tilt: number;
}

/** The ellipse nearest to a closed drawing, whichever way it leans. */
export function leaningThrough(dots: Stroke): Leaning | null {
  const [mx, my] = [0, 1].map((axis) => dots.reduce((sum, dot) => sum + dot[axis]!, 0) / dots.length) as [number, number];
  const scale = sizeOf(dots) / 2;
  const [xs, ys] = [dots.map((d) => (d[0]! - mx) / scale), dots.map((d) => (d[1]! - my) / scale)];
  const ones = dots.map(() => 1);
  // (½ + p) x² + q x y + (½ − p) y² + d x + e y + f = 0, which holds every ellipse and no degenerate one.
  const found = leastSquares([xs.map((x, i) => x * x - ys[i]! ** 2), xs.map((x, i) => x * ys[i]!), xs, ys, ones], xs.map((x, i) => -(x * x + ys[i]! ** 2) / 2), ones);
  if (!found) return null;
  const [p, q, d, e, f] = found as [number, number, number, number, number];
  const [a, c] = [0.5 + p, 0.5 - p];
  const shape = 4 * a * c - q * q;
  if (!(shape > 1e-6)) return null;
  const [h, k] = [(q * e - 2 * c * d) / shape, (q * d - 2 * a * e) / shape];
  const level = -(f + (d * h + e * k) / 2);
  const spread = Math.hypot(p, q / 2);
  if (!(level > 0) || !(0.5 - spread > 0)) return null;
  // Across its width the form grows fastest.
  const steep = degreesOf(2 * p, q) / 2;
  const tilt = steep > 0 ? steep - 90 : steep + 90;
  return { center: [mx + h * scale, my + k * scale], radii: [Math.sqrt(level / (0.5 - spread)) * scale, Math.sqrt(level / (0.5 + spread)) * scale], tilt };
}

/** The place on an ellipse straight out from its middle. */
export function onLeaning([x, y]: Dot, { center: [h, k], radii: [a, b], tilt }: Leaning): [number, number] {
  const [c, s] = [Math.cos((tilt * Math.PI) / 180), Math.sin((tilt * Math.PI) / 180)];
  const [u, v] = [(x! - h) * c + (y! - k) * s, (y! - k) * c - (x! - h) * s];
  const out = Math.hypot(u / a, v / b) || 1;
  return [h + (u * c - v * s) / out, k + (u * s + v * c) / out];
}

/** Written as a path in t, since no equation in x and y would show its two radii and how it leans. */
export function leaningPath({ center: [h, k], radii: [a, b], tilt }: Leaning, unit: Dot): Pick<Path, "parts" | "from" | "to"> {
  const [c, s] = [Math.cos((tilt * Math.PI) / 180), Math.sin((tilt * Math.PI) / 180)];
  const round = (v: number, axis: number) => toStep(v, unit[axis]! * 0.05);
  return { parts: [fourierJson(h, [[round(a * c, 0), round(-b * s, 0)]]), fourierJson(k, [[round(a * s, 1), round(b * c, 1)]])], from: 0, to: ["Multiply", 2, "Pi"] };
}
