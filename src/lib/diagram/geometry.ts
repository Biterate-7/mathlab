/** Plane geometry on plain coordinates. Nothing here knows what a diagram is. */
export type Pt = readonly [x: number, y: number];

/** Closer than this, two places are the same one. */
export const TINY = 1e-9;

export const plus = (a: Pt, b: Pt): Pt => [a[0] + b[0], a[1] + b[1]];
export const minus = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
export const times = (a: Pt, k: number): Pt => [a[0] * k, a[1] * k];
export const dot = (a: Pt, b: Pt): number => a[0] * b[0] + a[1] * b[1];
export const cross = (a: Pt, b: Pt): number => a[0] * b[1] - a[1] * b[0];
export const size = (a: Pt): number => Math.hypot(a[0], a[1]);
export const distance = (a: Pt, b: Pt): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const middle = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
export const along = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
/** A quarter turn anticlockwise. */
export const quarter = (a: Pt): Pt => [-a[1], a[0]];
export const unit = (a: Pt): Pt => {
  const long = size(a);
  return long < TINY ? [1, 0] : [a[0] / long, a[1] / long];
};
export const polar = (c: Pt, r: number, angle: number): Pt => [c[0] + r * Math.cos(angle), c[1] + r * Math.sin(angle)];
export const heading = (from: Pt, to: Pt): number => Math.atan2(to[1] - from[1], to[0] - from[0]);
export const degrees = (radians: number): number => (radians * 180) / Math.PI;
export const radians = (angle: number): number => (angle * Math.PI) / 180;
export const TURN = 2 * Math.PI;
/** From 0 up to a whole turn. */
export const positive = (angle: number): number => ((angle % TURN) + TURN) % TURN;

export function rotated(p: Pt, about: Pt, angle: number): Pt {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const [x, y] = minus(p, about);
  return [about[0] + x * c - y * s, about[1] + x * s + y * c];
}
export const enlarged = (p: Pt, about: Pt, factor: number): Pt => plus(about, times(minus(p, about), factor));
/** How far along the line through a and b the place nearest to p is: 0 at a and 1 at b. */
export function share(p: Pt, a: Pt, b: Pt): number {
  const way = minus(b, a);
  const long = dot(way, way);
  return long < TINY * TINY ? 0 : dot(minus(p, a), way) / long;
}
export const foot = (p: Pt, a: Pt, b: Pt): Pt => along(a, b, share(p, a, b));
export const reflected = (p: Pt, a: Pt, b: Pt): Pt => minus(times(foot(p, a, b), 2), p);
export const awayFromSegment = (p: Pt, a: Pt, b: Pt): number => distance(p, along(a, b, Math.min(1, Math.max(0, share(p, a, b)))));

/** Where the line through a and b meets the one through c and d, as shares of each. Null if they are parallel. */
export function crossing(a: Pt, b: Pt, c: Pt, d: Pt): { t: number; u: number } | null {
  const [r, s] = [minus(b, a), minus(d, c)];
  const turn = cross(r, s);
  if (Math.abs(turn) <= 1e-10 * size(r) * size(s)) return null;
  return { t: cross(minus(c, a), s) / turn, u: cross(minus(c, a), r) / turn };
}

/** Shares along the line through a and b where it meets a circle, in order. Touching it counts once. */
export function lineMeetsCircle(a: Pt, b: Pt, c: Pt, r: number): number[] {
  const nearest = share(c, a, b);
  const away = distance(c, along(a, b, nearest));
  const slack = r * 1e-7;
  if (away > r + slack) return [];
  const half = away >= r - slack * 1e-3 ? 0 : Math.sqrt(r * r - away * away) / distance(a, b);
  return half === 0 ? [nearest] : [nearest - half, nearest + half];
}

/** Where two circles meet, the one to the left of the way from the first centre to the second coming first. */
export function circlesMeet(c: Pt, r: number, d: Pt, s: number): Pt[] {
  const apart = distance(c, d);
  const slack = Math.max(r, s) * 1e-7;
  if (apart < TINY || apart > r + s + slack || apart < Math.abs(r - s) - slack) return [];
  const reach = (apart * apart + r * r - s * s) / (2 * apart);
  const way = unit(minus(d, c));
  const base = plus(c, times(way, reach));
  const high = Math.sqrt(Math.max(0, r * r - reach * reach));
  return high < slack ? [base] : [plus(base, times(quarter(way), high)), minus(base, times(quarter(way), high))];
}

// --------------------------------------------------------------- polygons

/** Positive when its corners go anticlockwise. */
export function signedArea(points: readonly Pt[]): number {
  let total = 0;
  // Measured from one of its corners, so that a small shape far from the origin loses no digits.
  const from = points[0] ?? [0, 0];
  for (let i = 1; i + 1 < points.length; i += 1) total += cross(minus(points[i]!, from), minus(points[i + 1]!, from));
  return total / 2;
}
export const areaOf = (points: readonly Pt[]): number => Math.abs(signedArea(points));
export const around = (points: readonly Pt[]): number => points.reduce((sum, p, i) => sum + distance(p, points[(i + 1) % points.length]!), 0);

export function centroid(points: readonly Pt[]): Pt {
  const whole = signedArea(points);
  const from = points[0]!;
  const reach = Math.max(...points.map((p) => distance(p, from)));
  if (Math.abs(whole) < reach * reach * 1e-9) return times(points.reduce(plus, [0, 0]), 1 / points.length);
  let sum: Pt = [0, 0];
  for (let i = 1; i + 1 < points.length; i += 1) {
    const [a, b] = [minus(points[i]!, from), minus(points[i + 1]!, from)];
    sum = plus(sum, times(plus(a, b), cross(a, b)));
  }
  return plus(from, times(sum, 1 / (6 * whole)));
}

export function isInside(p: Pt, points: readonly Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const [a, b] = [points[i]!, points[j]!];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/** The angle inside a polygon at each corner, in radians. Past a straight one where it goes inwards. */
export function insideAngles(points: readonly Pt[]): number[] {
  const isLeft = signedArea(points) >= 0;
  return points.map((p, i) => {
    const [before, after] = [points[(i + points.length - 1) % points.length]!, points[(i + 1) % points.length]!];
    const turn = positive(heading(p, before) - heading(p, after));
    return isLeft ? turn : TURN - turn;
  });
}

/** Whether no two sides that aren't neighbours cross. */
export function isSimple(points: readonly Pt[]): boolean {
  const n = points.length;
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 2; j < n; j += 1) {
      if (i === 0 && j === n - 1) continue;
      const at = crossing(points[i]!, points[(i + 1) % n]!, points[j]!, points[(j + 1) % n]!);
      if (at && at.t > TINY && at.t < 1 - TINY && at.u > TINY && at.u < 1 - TINY) return false;
    }
  }
  return true;
}

export interface Box {
  left: number;
  right: number;
  bottom: number;
  top: number;
}
export function boxAround(points: readonly Pt[]): Box | null {
  if (points.length === 0) return null;
  let [left, right, bottom, top] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [x, y] of points) {
    left = Math.min(left, x);
    right = Math.max(right, x);
    bottom = Math.min(bottom, y);
    top = Math.max(top, y);
  }
  return { left, right, bottom, top };
}
export const boxCentre = (b: Box): Pt => [(b.left + b.right) / 2, (b.bottom + b.top) / 2];
export const boxes = (all: readonly (Box | null)[]): Box | null =>
  boxAround(all.flatMap((b): Pt[] => (b ? [[b.left, b.bottom], [b.right, b.top]] : [])));

// ------------------------------------------------------------ rounded ones

/** An ellipse's corners, as a polygon that follows it closely. */
export function ring(c: Pt, rx: number, ry: number, tilt: number, count: number): Pt[] {
  const [cos, sin] = [Math.cos(tilt), Math.sin(tilt)];
  return Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * TURN;
    const [x, y] = [rx * Math.cos(angle), ry * Math.sin(angle)];
    return [c[0] + x * cos - y * sin, c[1] + x * sin + y * cos];
  });
}
export function sweep(c: Pt, r: number, from: number, by: number, count: number): Pt[] {
  return Array.from({ length: count + 1 }, (_, i) => polar(c, r, from + (by * i) / count));
}
/** The distance round an ellipse, by the arithmetic–geometric mean. It is exact but for rounding. */
export function roundEllipse(rx: number, ry: number): number {
  let [a, b, sum, power] = [Math.max(rx, ry), Math.min(rx, ry), 0, 0.5];
  const first = a;
  let c = Math.sqrt(Math.max(0, a * a - b * b));
  for (let i = 0; i < 40 && Math.abs(c) > 1e-16 * first; i += 1) {
    sum += power * c * c;
    power *= 2;
    [a, b, c] = [(a + b) / 2, Math.sqrt(a * b), (a - b) / 2];
  }
  return (TURN * (first * first - sum)) / a;
}

/** The nearest place on an ellipse to p, as an angle along it. */
export function onEllipse(p: Pt, c: Pt, rx: number, ry: number, tilt: number): number {
  const [x, y] = rotated(p, c, -tilt).map((v, i) => v - c[i]!) as [number, number];
  // From inside there can be more than one place that is nearer than those beside it, so it starts by the best of a few.
  let t = 0;
  let least = Infinity;
  for (let i = 0; i < 24; i += 1) {
    const at = (i * TURN) / 24;
    const away = Math.hypot(rx * Math.cos(at) - x, ry * Math.sin(at) - y);
    if (away < least) [t, least] = [at, away];
  }
  for (let i = 0; i < 12; i += 1) {
    const [cos, sin] = [Math.cos(t), Math.sin(t)];
    const slope = (rx * rx - ry * ry) * sin * cos - x * rx * sin + y * ry * cos;
    const bend = (rx * rx - ry * ry) * (cos * cos - sin * sin) - x * rx * cos - y * ry * sin;
    // Only ever towards a nearest place, never a furthest one.
    const step = bend < 0 ? slope / bend : Math.sign(-slope) * 0.05;
    t -= Math.max(-0.4, Math.min(0.4, step));
    if (Math.abs(step) < 1e-12) break;
  }
  return t;
}
export const ellipseAt = (t: number, c: Pt, rx: number, ry: number, tilt: number): Pt => rotated([c[0] + rx * Math.cos(t), c[1] + ry * Math.sin(t)], c, tilt);

// ------------------------------------------------------ pieces and regions

/** A region as convex polygons that don't overlap. */
export type Pieces = readonly (readonly Pt[])[];

/** The part of a convex polygon to the left of the line from a to b. */
function leftOf(points: readonly Pt[], a: Pt, b: Pt): Pt[] {
  const way = minus(b, a);
  const slack = size(way) * 1e-12;
  const kept: Pt[] = [];
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length]!;
    const [now, next] = [cross(way, minus(p, a)), cross(way, minus(q, a))];
    if (now >= -slack) kept.push(p);
    if ((now > slack && next < -slack) || (now < -slack && next > slack)) kept.push(along(p, q, now / (now - next)));
  });
  return kept;
}
const isWorthKeeping = (points: readonly Pt[], than: number): boolean => points.length >= 3 && areaOf(points) > than * 1e-10;
const anticlockwise = (points: readonly Pt[]): readonly Pt[] => (signedArea(points) < 0 ? points.toReversed() : points);

export const halfOf = (pieces: Pieces, a: Pt, b: Pt): Pieces => pieces.map((piece) => leftOf(piece, a, b)).filter((piece, i) => isWorthKeeping(piece, areaOf(pieces[i]!)));

export function intersect(some: Pieces, others: Pieces): Pieces {
  const found: (readonly Pt[])[] = [];
  for (const one of some) {
    const near = boxAround(one)!;
    for (const other of others) {
      const box = boxAround(other)!;
      if (box.left > near.right || box.right < near.left || box.bottom > near.top || box.top < near.bottom) continue;
      let left: readonly Pt[] = one;
      for (let i = 0; i < other.length && left.length >= 3; i += 1) left = leftOf(left, other[i]!, other[(i + 1) % other.length]!);
      if (isWorthKeeping(left, areaOf(one))) found.push(left);
    }
  }
  return found;
}

export function without(some: Pieces, others: Pieces): Pieces {
  let left: Pieces = some;
  for (const other of others) {
    left = left.flatMap((piece) => {
      if (intersect([piece], [other]).length === 0) return [piece];
      const kept: (readonly Pt[])[] = [];
      let rest: readonly Pt[] = piece;
      for (let i = 0; i < other.length && rest.length >= 3; i += 1) {
        const [a, b] = [other[i]!, other[(i + 1) % other.length]!];
        const beyond = leftOf(rest, b, a);
        if (isWorthKeeping(beyond, areaOf(piece))) kept.push(beyond);
        rest = leftOf(rest, a, b);
      }
      return kept;
    });
  }
  return left;
}
export const areaOfPieces = (pieces: Pieces): number => pieces.reduce((sum, piece) => sum + areaOf(piece), 0);

const isConvex = (points: readonly Pt[]): boolean =>
  points.every((p, i) => cross(minus(points[(i + 1) % points.length]!, p), minus(points[(i + 2) % points.length]!, points[(i + 1) % points.length]!)) >= -1e-12 * areaOf(points));

/** Cuts any outline that doesn't cross itself into convex pieces. */
export function convexPieces(outline: readonly Pt[]): Pieces {
  const points = anticlockwise(outline);
  if (points.length < 3 || areaOf(points) === 0) return [];
  if (isConvex(points)) return [points];
  return triangulated(points).map((three) => three.map((i) => points[i]!));
}

/** Ears cut off one at a time, as places in a list of corners that goes anticlockwise. */
export function triangulated(points: readonly Pt[]): [number, number, number][] {
  const left = points.map((_, i) => i);
  const found: [number, number, number][] = [];
  const slack = areaOf(points) * 1e-12;
  while (left.length > 3) {
    const at = left.findIndex((_, i) => {
      const [a, b, c] = [left[(i + left.length - 1) % left.length]!, left[i]!, left[(i + 1) % left.length]!];
      const three = [points[a]!, points[b]!, points[c]!];
      if (signedArea(three) <= slack) return false;
      return left.every((k) => k === a || k === b || k === c || !three.every((p, e) => cross(minus(three[(e + 1) % 3]!, p), minus(points[k]!, p)) >= -slack));
    });
    // An outline that crosses itself has no ears left at some point. What there is is kept.
    const i = at < 0 ? 0 : at;
    const three: [number, number, number] = [left[(i + left.length - 1) % left.length]!, left[i]!, left[(i + 1) % left.length]!];
    if (at >= 0) found.push(three);
    left.splice(i, 1);
  }
  if (left.length === 3) found.push([left[0]!, left[1]!, left[2]!]);
  return found;
}

/** The parts of a line, given by two places on it, that lie inside some pieces: shares in order. */
export function chordsIn(pieces: Pieces, a: Pt, b: Pt): [number, number][] {
  const runs: [number, number][] = [];
  for (const piece of pieces) {
    let [low, high] = [-Infinity, Infinity];
    const way = minus(b, a);
    piece.forEach((p, i) => {
      const side = minus(piece[(i + 1) % piece.length]!, p);
      const [now, by] = [cross(side, minus(a, p)), cross(side, way)];
      if (Math.abs(by) < 1e-14) {
        if (now < 0) low = Infinity;
      } else if (by > 0) low = Math.max(low, -now / by);
      else high = Math.min(high, -now / by);
    });
    if (high - low > 1e-9) runs.push([low, high]);
  }
  runs.sort((p, q) => p[0] - q[0]);
  const joined: [number, number][] = [];
  for (const run of runs) {
    const last = joined.at(-1);
    if (last && run[0] <= last[1] + 1e-7) last[1] = Math.max(last[1], run[1]);
    else joined.push([...run]);
  }
  return joined;
}
