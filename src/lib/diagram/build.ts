import { centroid, distance, middle, plus, polar, radians, rotated, times, type Box, type Pt } from "./geometry";
import type { ShapeName } from "./model";

/** Works out where the corners of a shape go from what was said about its sides and angles. */

export interface Built {
  points: Pt[];
  /** The kind of shape it stays, however it is pulled about. */
  shape?: ShapeName;
  /** An angle that stays as it is, by its corner. */
  angle?: { n: number; value: number };
  /** Two sides that stay equal, or two pairs. */
  equal?: [number, number][];
  parallel?: [number, number];
  /** The sides and angles whose sizes were given, and so are worth writing down. */
  sides: number[];
  angles: number[];
  note?: string;
}
type Result = Built | { problem: string };

/** Side n runs from corner n to the next, and angle n is at corner n, in degrees. */
interface KnownTriangle {
  sides: (number | null)[];
  angles: (number | null)[];
}
const cosine = (a: number, b: number, degrees: number) => Math.sqrt(a * a + b * b - 2 * a * b * Math.cos(radians(degrees)));
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));
const indexes = (list: readonly unknown[]) => list.flatMap((value, i) => (value === null ? [] : [i]));

/** Finds the triangle that some sides and angles make. What isn't known is given a size that looks ordinary. */
export function triangleWith({ sides: known, angles }: KnownTriangle, usual: number): Result {
  const s = [...known];
  const a = [...angles];
  const told = { sides: indexes(known), angles: indexes(angles) };
  const total = a.reduce<number>((sum, one) => sum + (one ?? 0), 0);
  if (a.some((one) => one !== null && (one <= 0 || one >= 180)) || total > 180 + 1e-6 || (told.angles.length === 3 && !near(total, 180))) return { problem: "The angles of a triangle add up to 180°, and those don’t." };
  if (told.angles.length === 2) {
    if (total > 180 - 1e-6) return { problem: "Those two angles leave nothing for the third. The angles of a triangle add up to 180°." };
    a[a.indexOf(null)] = 180 - total;
  }
  let note: string | undefined;
  const count = told.sides.length;
  if (count === 2) {
    const third = s.indexOf(null);
    // The sides that are known meet at the corner opposite the one that isn't.
    const corner = (third + 2) % 3;
    const [p, q] = [s[(third + 1) % 3]!, s[(third + 2) % 3]!];
    const other = a.findIndex((one, i) => one !== null && i !== corner);
    if (a[corner] !== null || other < 0) s[third] = cosine(p, q, a[corner] ?? 60);
    else {
      const opposite = s[(other + 1) % 3]!;
      const beside = opposite === p && (other + 1) % 3 === (third + 1) % 3 ? q : p;
      const across = beside * Math.cos(radians(a[other]!));
      const inside = opposite ** 2 - (beside * Math.sin(radians(a[other]!))) ** 2;
      const root = Math.sqrt(Math.max(0, inside));
      if (inside < -1e-9 || across + root <= 1e-9) return { problem: "No triangle has those sides and that angle." };
      s[third] = across + root;
      if (across - root > 1e-9 && root > 1e-9) note = "Two triangles have those sizes. This is the larger one.";
    }
  } else if (count < 2) {
    if (told.angles.length < 2) {
      const [free] = told.angles;
      if (free === undefined) [a[0], a[1], a[2]] = [62, 48, 70];
      else [a[(free + 1) % 3], a[(free + 2) % 3]] = [(180 - a[free]!) * 0.56, (180 - a[free]!) * 0.44];
    }
    const from = told.sides[0] ?? 0;
    const by = (s[from] ?? usual) / Math.sin(radians(a[(from + 2) % 3]!));
    [0, 1, 2].forEach((n) => { s[n] ??= by * Math.sin(radians(a[(n + 2) % 3]!)); });
  }
  const [c, d, b] = s as [number, number, number];
  if (Math.max(c, d, b) >= (c + d + b) / 2 - 1e-9 * (c + d + b)) return { problem: `Sides of ${[c, d].map(short).join(", ")} and ${short(b)} don’t meet to make a triangle. The two shorter ones have to be longer together than the third.` };
  const x = (c * c + b * b - d * d) / (2 * c);
  const points: Pt[] = [[0, 0], [c, 0], [x, Math.sqrt(Math.max(0, b * b - x * x))]];
  if (count === 3) {
    const real = [0, 1, 2].map((n) => angleAt(points, n));
    if (a.some((one, i) => one !== null && Math.abs(one - real[i]!) > 1e-3)) return { problem: "Those sides and angles don’t go together. Three sides settle the angles by themselves." };
  }
  return { points, ...told, ...(note ? { note } : {}) };
}
const short = (value: number) => String(Number(value.toFixed(3)));
function angleAt(points: readonly Pt[], n: number): number {
  const [p, v, q] = [points[(n + points.length - 1) % points.length]!, points[n]!, points[(n + 1) % points.length]!];
  const [a, b] = [distance(v, p), distance(v, q)];
  return (Math.acos(Math.min(1, Math.max(-1, (a * a + b * b - distance(p, q) ** 2) / (2 * a * b)))) * 180) / Math.PI;
}

/** The sizes that were given, by the names people use for them. */
export interface Given {
  sides?: readonly number[];
  angles?: readonly number[];
  width?: number;
  height?: number;
  hypotenuse?: number;
  radius?: number;
}

const over = (base: number, height: number, at: number): Pt[] => [[0, 0], [base, 0], [base * at, height]];
const nothing = { sides: [], angles: [] };
const TOO_MANY = "That is more than a shape like this needs. Give its base and height, or its sides.";

export function rightTriangle({ sides = [], angles = [], width, height, hypotenuse }: Given, usual: number): Result {
  const kept = { angle: { n: 1, value: 90 } };
  // The right angle is one of the angles there already.
  const others = angles.filter((one) => one !== 90);
  const legs = [...sides];
  let long = hypotenuse ?? null;
  if (legs.length === 3) {
    legs.sort((a, b) => a - b);
    long = legs.pop()!;
    if (!near(legs[0]! ** 2 + legs[1]! ** 2, long ** 2)) return { problem: `Sides of ${legs[0]}, ${legs[1]} and ${long} don’t make a right angle, because ${legs[0]}² + ${legs[1]}² isn’t ${long}².` };
  }
  if (legs.length > 3 || others.length > 2) return { problem: TOO_MANY };
  let [w, h] = [width ?? legs[0] ?? null, height ?? (width === undefined ? legs[1] : legs[0]) ?? null];
  if (w === null && h !== null && legs[0] !== undefined) w = legs[0];
  const told = [...(w === null ? [] : [0]), ...(h === null ? [] : [1]), ...(long === null ? [] : [2])];
  if (long !== null && (w ?? h) !== null && Math.max(w ?? 0, h ?? 0) >= long) return { problem: "The hypotenuse is the longest side, so it has to be longer than the others." };
  const [angle] = others;
  if (angle !== undefined && angle >= 90) return { problem: "The other two angles of a right-angled triangle are smaller than 90°." };
  if (angle !== undefined) {
    const slope = Math.tan(radians(angle));
    if (long !== null) w ??= long * Math.cos(radians(angle));
    if (w === null) w = h === null ? usual : h / slope;
    if (h !== null && !near(h, w * slope)) return { problem: "Those sides and that angle don’t go together." };
    h = w * slope;
  } else if (long !== null) {
    if (w === null) w = h === null ? long * 0.8 : Math.sqrt(long ** 2 - h ** 2);
    if (h !== null && !near(w ** 2 + h ** 2, long ** 2)) return { problem: `Sides of ${w}, ${h} and ${long} don’t make a right angle.` };
    h ??= Math.sqrt(long ** 2 - w ** 2);
  }
  w ??= h === null ? usual : h / 0.75;
  h ??= w * 0.75;
  return { points: [[0, 0], [w, 0], [w, h]], ...kept, sides: told, angles: angle === undefined ? [] : [0] };
}

export function isosceles({ sides = [], angles = [], width, height }: Given, usual: number): Result {
  const equal: [number, number][] = [[1, 2]];
  if (sides.length > 3 || angles.length > 1) return { problem: TOO_MANY };
  const pair = sides.length === 3 ? sides.find((s, i) => sides.some((t, j) => i !== j && near(s, t))) : sides[0];
  if (sides.length === 3 && pair === undefined) return { problem: "An isosceles triangle has two equal sides, and those are all different." };
  const base = width ?? (sides.length === 3 ? (sides.find((s) => !near(s, pair!)) ?? pair) : sides[1]);
  const [apex] = angles;
  if (pair !== undefined) {
    const long = base ?? (apex === undefined ? pair * 0.8 : cosine(pair, pair, apex));
    const made = triangleWith({ sides: [long, pair, pair], angles: [null, null, null] }, usual);
    return "problem" in made ? made : { ...made, equal, sides: base === undefined ? [1, 2] : [0, 1, 2], angles: apex === undefined ? [] : [2] };
  }
  const across = base ?? usual * 0.8;
  if (apex !== undefined && height !== undefined && base !== undefined) return { problem: TOO_MANY };
  if (apex !== undefined) return { points: over(across, across / 2 / Math.tan(radians(apex / 2)), 0.5), equal, sides: base === undefined ? [] : [0], angles: [2], note: "That is the angle between the equal sides." };
  return { points: over(across, height ?? across * 1.2, 0.5), equal, sides: base === undefined ? [] : [0], angles: [] };
}

/** A triangle about which nothing was said by the names of its corners. */
export function anyTriangle({ sides = [], angles = [], width, height }: Given, usual: number): Result {
  if (sides.length > 3 || angles.length > 3) return { problem: "A triangle has three sides and three angles." };
  if (height !== undefined) {
    if (angles.length > 0 || sides.length > 1) return { problem: TOO_MANY };
    return { points: over(width ?? sides[0] ?? usual, height, 0.35), sides: width === undefined && sides.length === 0 ? [] : [0], angles: [] };
  }
  const all = width === undefined ? sides : [width, ...sides];
  if (all.length === 2 && angles.length === 1) {
    const made = triangleWith({ sides: [all[0]!, all[1]!, null], angles: [null, angles[0]!, null] }, usual);
    return made;
  }
  return triangleWith({ sides: [0, 1, 2].map((i) => all[i] ?? null), angles: [0, 1, 2].map((i) => angles[i] ?? null) }, usual);
}

const slanted = (a: number, b: number, angle: number): Pt[] => {
  const up = polar([0, 0], b, radians(angle));
  return [[0, 0], [a, 0], plus([a, 0], up), up];
};
export type Quadrilateral = "square" | "rectangle" | "rhombus" | "parallelogram" | "trapezium" | "kite" | "quadrilateral";
export function quadrilateral(kind: Quadrilateral, { sides = [], angles = [], width, height }: Given, usual: number): Result {
  const [first, second] = [width ?? sides[0], height ?? (width === undefined ? sides[1] : sides[0])];
  const angle = angles[0] ?? 65;
  if (angles.some((one) => one >= 180)) return { problem: "An angle of a shape like this is smaller than 180°." };
  switch (kind) {
    case "square": {
      const long = first ?? height ?? usual * 0.7;
      if (second !== undefined && !near(second, long)) return { problem: "The sides of a square are all the same. Ask for a rectangle instead." };
      return { points: slanted(long, long, 90), shape: "square", sides: first === undefined && height === undefined ? [] : [0], angles: [] };
    }
    case "rectangle": {
      if (angles.some((one) => one !== 90)) return { problem: "All the angles of a rectangle are 90°. Ask for a parallelogram instead." };
      const [w, h] = [first ?? (second === undefined ? usual : second * 1.6), second ?? (first === undefined ? usual * 0.6 : first * 0.6)];
      return { points: slanted(w, h, 90), shape: "rectangle", sides: [...(first === undefined ? [] : [0]), ...(second === undefined ? [] : [1])], angles: [] };
    }
    case "rhombus": {
      const long = first ?? usual * 0.7;
      return { points: slanted(long, long, angle), shape: "rhombus", sides: first === undefined ? [] : [0], angles: angles.length > 0 ? [0] : [] };
    }
    case "parallelogram": {
      const base = first ?? usual;
      // A height is measured straight up, where a second side runs along the slope.
      const side = height === undefined ? (sides[1] ?? base * 0.6) : height / Math.sin(radians(angle));
      return { points: slanted(base, side, angle), shape: "parallelogram", sides: [...(first === undefined ? [] : [0]), ...(height === undefined && sides[1] !== undefined ? [1] : [])], angles: angles.length > 0 ? [0] : [] };
    }
    case "trapezium": {
      if (angles.length > 0 || sides.length > 2) return { problem: "Give the two parallel sides of a trapezium and its height, and then pull its corners to where you want them." };
      const [long, top] = [Math.max(sides[0] ?? width ?? usual, sides[1] ?? 0), Math.min(sides[0] ?? Infinity, sides[1] ?? (sides[0] ?? width ?? usual) * 0.6)];
      const up = height ?? long * 0.5;
      const from = (long - top) * 0.4;
      return { points: [[0, 0], [long, 0], [from + top, up], [from, up]], parallel: [0, 2], sides: [...(sides.length > 0 || width !== undefined ? [0] : []), ...(sides.length > 1 ? [2] : [])], angles: [] };
    }
    case "kite": {
      if (angles.length > 0 || width !== undefined || height !== undefined || sides.length > 2) return { problem: "Give the two different sides of a kite, and then pull its corners to where you want them." };
      const [a, b] = [Math.min(sides[0] ?? usual * 0.5, sides[1] ?? Infinity), Math.max(sides[1] ?? (sides[0] ?? usual * 0.5) * 1.6, sides[0] ?? 0)];
      const half = a * 0.8;
      return { points: [[0, 0], [half, -Math.sqrt(b * b - half * half)], [half * 2, 0], [half, Math.sqrt(a * a - half * half)]].map(([x, y]) => [x!, y!] as const), equal: [[0, 1], [2, 3]], sides: sides.length > 0 ? [0, 2] : [], angles: [] };
    }
    case "quadrilateral":
      if (angles.length + sides.length > 0 || width !== undefined || height !== undefined) return { problem: "Four sides can meet in many ways. Give the corners as coordinates, or draw it and then set its sides." };
      return { points: ([[0, 0], [1, 0.1], [0.85, 0.7], [0.15, 0.55]] as const).map((p) => times(p, usual)), ...nothing };
  }
}

/** A shape with sides of different lengths, for one that isn't regular. */
export function irregular(count: number, usual: number): Built {
  const waver = [1, 0.82, 1.08, 0.9, 1.05, 0.78];
  return { points: Array.from({ length: count }, (_, i) => polar([0, 0], usual * 0.5 * waver[i % waver.length]!, -Math.PI / 2 - Math.PI / count + ((i + 0.12 * Math.sin(i * 2)) * 2 * Math.PI) / count)), ...nothing };
}
export function regular(count: number, { sides = [], width, radius }: Given, usual: number): Result {
  const side = sides[0] ?? width;
  if (sides.length > 1) return { problem: "All the sides of a regular shape are the same, so give just one length." };
  const r = radius ?? (side === undefined ? usual * 0.5 : side / (2 * Math.sin(Math.PI / count)));
  const first: Pt = polar([0, 0], r, -Math.PI / 2 - Math.PI / count);
  return { points: Array.from({ length: count }, (_, i) => rotated(first, [0, 0], (i * 2 * Math.PI) / count)), shape: "regular", sides: side === undefined ? [] : [0], angles: [] };
}

// ------------------------------------------------------------- where it goes

const overlaps = (a: Box, b: Box, gap: number) => a.left < b.right + gap && b.left < a.right + gap && a.bottom < b.top + gap && b.bottom < a.top + gap;

/**
 * How far to move something new so that it lies over nothing that is there. It
 * goes as near the middle of what is in view as it can, and beside everything
 * when there is no room left.
 */
export function freePlace(box: Box, taken: readonly Box[], view: Box, step: number, gap: number): Pt {
  const [w, h] = [box.right - box.left, box.top - box.bottom];
  const [x, y] = [(view.left + view.right) / 2, (view.bottom + view.top) / 2];
  const snap = (v: number) => Math.round(v / step) * step;
  const shift = ([cx, cy]: Pt): Pt => [snap(cx - w / 2 - box.left), snap(cy - h / 2 - box.bottom)];
  const at = ([dx, dy]: Pt): Box => ({ left: box.left + dx, right: box.right + dx, bottom: box.bottom + dy, top: box.top + dy });
  const isFree = (by: Pt) => taken.every((other) => !overlaps(at(by), other, gap));
  const across = Math.max(0, (view.right - view.left - w) / 2 - gap);
  const up = Math.max(0, (view.top - view.bottom - h) / 2 - gap);
  const ways: Pt[] = [];
  for (let i = -6; i <= 6; i += 1) for (let j = -4; j <= 4; j += 1) ways.push([(across * i) / 6, (up * j) / 4]);
  ways.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
  const found = ways.map((way) => shift([x + way[0], y + way[1]])).find(isFree);
  if (found) return found;
  const right = Math.max(...taken.map((other) => other.right));
  return [snap(right + gap * 1.5 - box.left) + step, snap(y - h / 2 - box.bottom)];
}

/** The middle of a shape, for something that turns or grows about itself. */
export const middleOf = (points: readonly Pt[]): Pt => (points.length > 2 ? centroid(points) : points.length === 2 ? middle(points[0]!, points[1]!) : points[0]!);
