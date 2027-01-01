import { tick } from "../engine/guard";

/** The part of the plane being drawn, and how many pixels it is drawn on. */
export interface Window {
  x: readonly [number, number];
  y: readonly [number, number];
  width: number;
  height: number;
}
/** A line without a gap: x, y, x, y, … and, for each point, the value of the letter it came from. */
export interface Piece {
  points: Float64Array;
  at: Float64Array;
}
/** A place where a curve breaks off: its value just before and just after. */
export interface Break {
  at: number;
  before: number;
  after: number;
}
export interface Sampled {
  pieces: Piece[];
  breaks: Break[];
}

/** How far, in pixels, a drawn line may be from the curve. */
const CLOSE = 0.12;
const DEEPEST = 9;
/** Work allowed for one curve, for those that swing faster than any screen can show. */
const MOST_CALLS = 90_000;

class Collector {
  readonly pieces: Piece[] = [];
  private points: number[] = [];
  private ats: number[] = [];
  add(t: number, x: number, y: number): void {
    this.points.push(x, y);
    this.ats.push(t);
  }
  cut(): void {
    if (this.ats.length > 0) this.pieces.push({ points: Float64Array.from(this.points), at: Float64Array.from(this.ats) });
    this.points = [];
    this.ats = [];
  }
}

/**
 * y = f(x) as lines that stay within a fraction of a pixel of the curve. It is
 * looked at more closely wherever it bends, and never joined across a jump or a
 * pole. With `isAcross` it is x = f(y) instead.
 */
export function sampleExplicit(f: (x: number) => number, window: Window, range: readonly [number, number] | null = null, isAcross = false): Sampled {
  const [along, across] = isAcross ? [window.y, window.x] : [window.x, window.y];
  const [lengthAlong, lengthAcross] = isAcross ? [window.height, window.width] : [window.width, window.height];
  const low = Math.max(along[0], range?.[0] ?? -Infinity);
  const high = Math.min(along[1], range?.[1] ?? Infinity);
  const out = new Collector();
  const breaks: Break[] = [];
  if (!(low < high)) {
    const v = low === high ? f(low) : NaN;
    if (Number.isFinite(v)) out.add(low, ...((isAcross ? [v, low] : [low, v]) as [number, number]));
    out.cut();
    return { pieces: out.pieces, breaks };
  }
  const perX = lengthAlong / (along[1] - along[0]);
  const perY = lengthAcross / (across[1] - across[0]);
  const height = across[1] - across[0];
  const [floor, ceiling] = [across[0] - height, across[1] + height];
  /** Values too large to draw are kept, but only just out of sight, so that nothing overflows. */
  const [least, most] = [across[0] - 1e4 * height, across[1] + 1e4 * height];
  let calls = 0;
  const at = (x: number): number => {
    calls += 1;
    tick();
    return f(x);
  };
  const add = (x: number, v: number): void => {
    const shown = v < least ? least : v > most ? most : v;
    if (isAcross) out.add(x, shown, x);
    else out.add(x, x, shown);
  };

  /** Adds everything after a, up to and including b. */
  const between = (a: number, fa: number, b: number, fb: number, depth: number): void => {
    // A little off the middle, so that a wave isn't met at the same point of every swing.
    const m = a + (b - a) * (depth % 2 === 0 ? 0.47 : 0.54);
    const isDone = depth >= DEEPEST || calls > MOST_CALLS || m <= a || m >= b;
    const [isA, isB] = [Number.isFinite(fa), Number.isFinite(fb)];
    if (isDone) {
      if (isA !== isB) return edge(a, fa, b, fb);
      if (!isA) return;
      if (Math.abs(fb - fa) * perY > 1 && calls <= MOST_CALLS * 1.5) return jump(a, fa, b, fb);
      return add(b, fb);
    }
    const fm = at(m);
    const isM = Number.isFinite(fm);
    if (!isA && !isB && !isM) {
      if (depth >= 2) return;
    } else if (isA && isB && isM) {
      const isOut = (fa > ceiling && fb > ceiling && fm > ceiling) || (fa < floor && fb < floor && fm < floor);
      const chord = fa + ((fb - fa) * (m - a)) / (b - a);
      const steepness = ((fb - fa) * perY) / ((b - a) * perX);
      const off = (Math.abs(fm - chord) * perY) / Math.hypot(1, steepness);
      const isSteep = Math.abs(fb - fa) * perY > 40 && depth < 6;
      if ((isOut && depth >= 1) || (off < CLOSE && !isSteep && depth >= 1) || (off === 0 && !isSteep)) {
        if (isOut) {
          add(m, fm);
          return add(b, fb);
        }
        link(a, fa, m, fm);
        return link(m, fm, b, fb);
      }
    }
    between(a, fa, m, fm, depth + 1);
    between(m, fm, b, fb, depth + 1);
  };
  /** Something nearly upright may be a jump that only looks like part of the curve. */
  const link = (a: number, fa: number, b: number, fb: number): void => {
    const rise = Math.abs(fb - fa) * perY;
    if (rise > 1 && rise > 15 * (b - a) * perX) jump(a, fa, b, fb);
    else add(b, fb);
  };

  /** Two values far apart: is the curve just steep there, or is it broken? */
  const jump = (a: number, fa: number, b: number, fb: number): void => {
    const wide = Math.abs(fb - fa);
    let [l, fl, r, fr] = [a, fa, b, fb];
    const lefts: [number, number][] = [];
    const rights: [number, number][] = [];
    let isBroken = false;
    for (let k = 0; k < 60; k += 1) {
      const m = (l + r) / 2;
      if (m <= l || m >= r) break;
      const fm = at(m);
      if (!Number.isFinite(fm)) {
        isBroken = true;
        break;
      }
      if (Math.abs(fm - fl) >= Math.abs(fr - fm)) {
        rights.push([m, fm]);
        [r, fr] = [m, fm];
      } else {
        lefts.push([m, fm]);
        [l, fl] = [m, fm];
      }
      if (Math.abs(fr - fl) < wide * 0.05 && Math.abs(fr - fl) * perY < 0.5) break;
    }
    for (const [x, v] of lefts) add(x, v);
    // A continuous curve closes the gap as its ends come together. A jump keeps it, and a pole widens it.
    if (isBroken || (Math.abs(fr - fl) > wide * 0.3 && Math.abs(fr - fl) * perY > 0.5)) {
      out.cut();
      breaks.push({ at: (l + r) / 2, before: fl, after: fr });
    }
    for (const [x, v] of rights.reverse()) add(x, v);
    add(b, fb);
  };

  /** The curve starts or stops existing between a and b. */
  const edge = (a: number, fa: number, b: number, fb: number): void => {
    let [l, r] = [a, b];
    const isStart = !Number.isFinite(fa);
    let last = isStart ? fb : fa;
    const found: [number, number][] = [];
    for (let k = 0; k < 60; k += 1) {
      const m = (l + r) / 2;
      if (m <= l || m >= r) break;
      const fm = at(m);
      if (Number.isFinite(fm) === isStart) r = m;
      else l = m;
      if (Number.isFinite(fm)) {
        found.push([m, fm]);
        last = fm;
      }
      if ((r - l) * perX < 1e-7 && k > 30) break;
    }
    // Past the largest number there is, and not past the end of the curve.
    const where = isStart ? r : l;
    if (isStart) {
      out.cut();
      breaks.push({ at: where, before: NaN, after: last });
      for (const [x, v] of found.reverse()) add(x, v);
      add(b, fb);
    } else {
      for (const [x, v] of found) add(x, v);
      out.cut();
      breaks.push({ at: where, before: last, after: NaN });
    }
  };

  const count = Math.max(8, Math.ceil(((high - low) * perX) / 2.5));
  let a = low;
  let fa = at(a);
  if (Number.isFinite(fa)) add(a, fa);
  for (let k = 1; k <= count; k += 1) {
    const b = k === count ? high : low + ((high - low) * (k + (k % 3 === 0 ? 0.13 : k % 3 === 1 ? -0.09 : 0))) / count;
    const fb = at(b);
    const [isA, isB] = [Number.isFinite(fa), Number.isFinite(fb)];
    // One missing value between two close ones is a hole, which is too small to see.
    if (isA || isB || k % 4 === 0) between(a, fa, b, fb, 0);
    if (!isB) out.cut();
    [a, fa] = [b, fb];
  }
  out.cut();
  const holes = breaks.filter((b) => isHole(b, breaks));
  return { pieces: joined(out.pieces, holes), breaks: breaks.filter((b) => !holes.includes(b)) };
}

/** A curve that stops and starts again at the same place has one point missing, which leaves no gap to be seen. */
const isHole = (one: Break, all: readonly Break[]): boolean =>
  all.some((other) => {
    if (other === one || Number.isNaN(one.after) === Number.isNaN(other.after) || Number.isNaN(one.after) === Number.isNaN(one.before)) return false;
    const [v, w] = [one, other].map((b) => (Number.isNaN(b.after) ? b.before : b.after)) as [number, number];
    return Math.abs(other.at - one.at) <= 1e-7 * Math.max(1e-3, Math.abs(one.at)) && Math.abs(v - w) <= 1e-5 * Math.max(1, Math.abs(v));
  });
function joined(pieces: readonly Piece[], holes: readonly Break[]): Piece[] {
  const out: Piece[] = [];
  for (const piece of pieces) {
    const before = out.at(-1);
    if (before && holes.some((h) => h.at >= before.at.at(-1)! && h.at <= piece.at[0]!)) out[out.length - 1] = { points: concat(before.points, piece.points), at: concat(before.at, piece.at) };
    else out.push(piece);
  }
  return out;
}
const concat = (a: Float64Array, b: Float64Array): Float64Array => {
  const out = new Float64Array(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return out;
};

/** A curve traced by a moving point, looked at more closely wherever it turns or hurries. */
export function sampleMoving(f: (t: number) => readonly number[], window: Window, range: readonly [number, number], turn = 2 * Math.PI): Sampled {
  const out = new Collector();
  const breaks: Break[] = [];
  const [from, to] = [Math.max(range[0], -1e5), Math.min(range[1], 1e5)];
  const start = f(from);
  if (!(from < to)) {
    if (from === to && start.every(Number.isFinite)) out.add(from, start[0]!, start[1]!);
    out.cut();
    return { pieces: out.pieces, breaks };
  }
  const [perX, perY] = [window.width / (window.x[1] - window.x[0]), window.height / (window.y[1] - window.y[0])];
  const [left, right, bottom, top] = [window.x[0], window.x[1], window.y[0], window.y[1]];
  let calls = 0;
  const at = (t: number): readonly number[] => {
    calls += 1;
    tick();
    return f(t);
  };
  const isPoint = (p: readonly number[]) => Number.isFinite(p[0]) && Number.isFinite(p[1]);
  const gap = (p: readonly number[], q: readonly number[]) => Math.hypot((p[0]! - q[0]!) * perX, (p[1]! - q[1]!) * perY);
  const isOut = (p: readonly number[], q: readonly number[], r: readonly number[]) =>
    Math.max(p[0]!, q[0]!, r[0]!) < left || Math.min(p[0]!, q[0]!, r[0]!) > right || Math.max(p[1]!, q[1]!, r[1]!) < bottom || Math.min(p[1]!, q[1]!, r[1]!) > top;
  const add = (t: number, p: readonly number[]) => out.add(t, p[0]!, p[1]!);

  const between = (a: number, p: readonly number[], b: number, q: readonly number[], depth: number): void => {
    const m = a + (b - a) * (depth % 2 === 0 ? 0.48 : 0.53);
    const [isP, isQ] = [isPoint(p), isPoint(q)];
    if (depth >= 12 || calls > MOST_CALLS || m <= a || m >= b) {
      if (isP && isQ) {
        if (gap(p, q) > 2 && isBroken(a, p, b, q)) {
          out.cut();
          breaks.push({ at: m, before: a, after: b });
        }
        add(b, q);
      } else if (isP) out.cut();
      else if (isQ) add(b, q);
      return;
    }
    const middle = at(m);
    const isM = isPoint(middle);
    if (!isP && !isQ && !isM) {
      if (depth >= 2) return;
    } else if (isP && isQ && isM && depth >= 1) {
      if (isOut(p, q, middle) && depth >= 3) {
        add(m, middle);
        return add(b, q);
      }
      const [dx, dy] = [(q[0]! - p[0]!) * perX, (q[1]! - p[1]!) * perY];
      const [ex, ey] = [(middle[0]! - p[0]!) * perX, (middle[1]! - p[1]!) * perY];
      const long = Math.hypot(dx, dy);
      const off = long < 1e-9 ? Math.hypot(ex, ey) : Math.abs(dx * ey - dy * ex) / long;
      const share = long < 1e-9 ? 0.5 : (dx * ex + dy * ey) / (long * long);
      if (off < CLOSE && share > -0.02 && share < 1.02 && long < 60) {
        add(m, middle);
        return add(b, q);
      }
    }
    between(a, p, m, middle, depth + 1);
    between(m, middle, b, q, depth + 1);
  };
  const isBroken = (a: number, p: readonly number[], b: number, q: readonly number[]): boolean => {
    const wide = gap(p, q);
    let [l, pl, r, pr] = [a, p, b, q];
    for (let k = 0; k < 50; k += 1) {
      const m = (l + r) / 2;
      if (m <= l || m >= r) break;
      const pm = at(m);
      if (!isPoint(pm)) return true;
      if (gap(pl, pm) >= gap(pm, pr)) [r, pr] = [m, pm];
      else [l, pl] = [m, pm];
      if (gap(pl, pr) < wide * 0.05) return false;
    }
    return gap(pl, pr) > wide * 0.3;
  };

  const count = Math.ceil(Math.min(6000, Math.max(180, ((to - from) / turn) * 180)));
  let [a, p] = [from, start];
  if (isPoint(p)) add(a, p);
  for (let k = 1; k <= count; k += 1) {
    const b = k === count ? to : from + ((to - from) * k) / count;
    const q = at(b);
    between(a, p, b, q, 0);
    if (!isPoint(q)) out.cut();
    [a, p] = [b, q];
  }
  out.cut();
  return { pieces: out.pieces, breaks };
}
