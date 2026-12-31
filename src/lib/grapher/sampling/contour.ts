import { tick } from "../engine/guard";
import type { Piece, Window } from "./curve";

type Field = (x: number, y: number) => number;

/** Pixels between the points where a field is looked at first, and then along the curves found in it. */
const COARSE = 12;
const FINE = 3;
const MOST_CELLS = 260_000;

export interface ContourOptions {
  /** Close every line along the edge of the window, as an area to be filled needs. */
  isFilled?: boolean;
}

/**
 * The lines along which a field is zero. The window is searched on a coarse
 * grid, and each line found is then followed through a fine one. Where a line
 * crosses the grid is found by halving, so points lie on the curve itself.
 */
export function contour(field: Field, window: Window, { isFilled = false }: ContourOptions = {}): Piece[] {
  const [x0, x1] = window.x;
  const [y0, y1] = window.y;
  const ratio = Math.max(2, Math.round(COARSE / FINE));
  let nx = Math.max(ratio, Math.ceil(window.width / FINE / ratio) * ratio);
  let ny = Math.max(ratio, Math.ceil(window.height / FINE / ratio) * ratio);
  const crowd = Math.sqrt((nx * ny) / MOST_CELLS);
  if (crowd > 1) {
    nx = Math.ceil(nx / crowd / ratio) * ratio;
    ny = Math.ceil(ny / crowd / ratio) * ratio;
  }
  // Slightly off, so that lines such as x = 0 don't run exactly along the grid.
  const stepX = ((x1 - x0) / nx) * 1.0009;
  const stepY = ((y1 - y0) / ny) * 1.0011;
  const startX = x0 - stepX * 0.137;
  const startY = y0 - stepY * 0.241;
  const xAt = (i: number) => startX + i * stepX;
  const yAt = (j: number) => startY + j * stepY;
  const [perX, perY] = [window.width / (x1 - x0), window.height / (y1 - y0)];

  const wide = nx + 1;
  const values = new Float64Array(wide * (ny + 1));
  const known = new Uint8Array(wide * (ny + 1));
  const at = (i: number, j: number): number => {
    const k = j * wide + i;
    if (known[k]) return values[k]!;
    known[k] = 1;
    tick();
    let v = isFilled && (i === 0 || j === 0 || i === nx || j === ny) ? -1 : field(xAt(i), yAt(j));
    if (isFilled && Number.isNaN(v)) v = -Infinity;
    values[k] = v;
    return v;
  };
  const isUp = (v: number) => v >= 0;

  // ------------------------------------------------------------ seeds
  const queued = new Uint8Array(nx * ny);
  const queue: number[] = [];
  const enqueue = (i: number, j: number): void => {
    if (i < 0 || j < 0 || i >= nx || j >= ny) return;
    const k = j * nx + i;
    if (queued[k]) return;
    queued[k] = 1;
    queue.push(k);
  };
  const search = (i: number, j: number, size: number): void => {
    const corners = [at(i, j), at(i + size, j), at(i + size, j + size), at(i, j + size)];
    const ups = corners.filter(isUp).length;
    const gaps = corners.filter(Number.isNaN).length;
    if (size === 1) {
      if (ups > 0 && ups < 4 && gaps === 0) enqueue(i, j);
      return;
    }
    const isMixed = (ups > 0 && ups < 4) || (gaps > 0 && gaps < 4);
    if (!isMixed) {
      if (gaps === 4) return;
      // Nothing changes sign at the corners, but a small loop could still hide inside if the values come near to zero.
      const sizes = corners.map(Math.abs);
      const [least, most] = [Math.min(...sizes), Math.max(...sizes)];
      const centre = at(i + size / 2, j + size / 2);
      const bend = Math.abs(centre - (corners[0]! + corners[1]! + corners[2]! + corners[3]!) / 4);
      if (isUp(centre) === ups > 0 && least > 1.2 * (most - least) + 2 * bend) return;
    }
    const half = size / 2;
    search(i, j, half);
    search(i + half, j, half);
    search(i, j + half, half);
    search(i + half, j + half, half);
  };
  const block = 2 ** Math.floor(Math.log2(ratio));
  for (let j = 0; j < ny; j += block) for (let i = 0; i < nx; i += block) if (i + block <= nx && j + block <= ny) search(i, j, block);

  // -------------------------------------------------------- following
  /** Where each crossed edge of the grid is crossed. Edges are numbered: twice the point they start from, plus one if they go up. */
  const crossings = new Map<number, number>();
  const px: number[] = [];
  const py: number[] = [];
  const crossing = (i: number, j: number, isVertical: boolean): number => {
    const key = 2 * (j * wide + i) + (isVertical ? 1 : 0);
    const before = crossings.get(key);
    if (before !== undefined) return before;
    const [ax, ay] = [xAt(i), yAt(j)];
    const [bx, by] = isVertical ? [ax, yAt(j + 1)] : [xAt(i + 1), ay];
    const [va, vb] = [at(i, j), isVertical ? at(i, j + 1) : at(i + 1, j)];
    const isEdge = isFilled && (isVertical ? j === 0 || j === ny - 1 || i === 0 || i === nx : i === 0 || i === nx - 1 || j === 0 || j === ny);
    const share = isEdge ? 0.5 : root(field, ax, ay, bx, by, va, vb, isFilled);
    let index = -1;
    if (share !== null) {
      index = px.length;
      px.push(ax + (bx - ax) * share);
      py.push(ay + (by - ay) * share);
    }
    crossings.set(key, index);
    return index;
  };

  const links: [number, number][] = [];
  while (queue.length > 0) {
    const k = queue.pop()!;
    const i = k % nx;
    const j = (k - i) / nx;
    const v = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)] as [number, number, number, number];
    if (v.some(Number.isNaN)) continue;
    const u = v.map(isUp) as [boolean, boolean, boolean, boolean];
    const sides: number[] = [];
    const cross = (isCrossed: boolean, a: number, b: number, isVertical: boolean, di: number, dj: number) => {
      if (!isCrossed) return void sides.push(-2);
      sides.push(crossing(a, b, isVertical));
      enqueue(i + di, j + dj);
    };
    cross(u[0] !== u[1], i, j, false, 0, -1);
    cross(u[1] !== u[2], i + 1, j, true, 1, 0);
    cross(u[2] !== u[3], i, j + 1, false, 0, 1);
    cross(u[3] !== u[0], i, j, true, -1, 0);
    const found = sides.filter((s) => s >= 0);
    if (found.length === 2 && sides.filter((s) => s !== -2).length === 2) links.push([found[0]!, found[1]!]);
    else if (sides.every((s) => s >= 0)) {
      // Two lines pass through this cell. The value in the middle tells which corners belong together.
      const [s0, s1, s2, s3] = sides as [number, number, number, number];
      const middle = field(xAt(i + 0.5), yAt(j + 0.5));
      if (!isFilled && Math.abs(middle) < 0.02 * Math.max(...v.map(Math.abs))) links.push([s0, s2], [s1, s3]);
      else if (isUp(middle) === u[0]) links.push([s0, s1], [s2, s3]);
      else links.push([s3, s0], [s1, s2]);
    }
  }
  return chained(links, px, py).map((chain) => rounded(chain, field, px, py, perX, perY, isFilled));
}

/** How far along an edge a field changes sign, or null if it leaps over zero as 1/x does. */
function root(field: Field, ax: number, ay: number, bx: number, by: number, va: number, vb: number, isFilled: boolean): number | null {
  let [low, high] = [0, 1];
  let [fl, fh] = [va, vb];
  const isLowUp = va >= 0;
  for (let k = 0; k < 44; k += 1) {
    const spread = high - low;
    // Straight-line guesses, with halving in between so that it can't stall.
    let m = (low + high) / 2;
    if (k % 3 !== 2 && Number.isFinite(fl) && Number.isFinite(fh) && fl !== fh) {
      const guess = low + (spread * fl) / (fl - fh);
      if (guess > low + spread * 1e-4 && guess < high - spread * 1e-4) m = guess;
    }
    const v = field(ax + (bx - ax) * m, ay + (by - ay) * m);
    if (v === 0) return m;
    if (Number.isNaN(v)) {
      if (!isFilled) return null;
      if (isLowUp) [high, fh] = [m, -Infinity];
      else [low, fl] = [m, -Infinity];
      continue;
    }
    if (v >= 0 === isLowUp) [low, fl] = [m, v];
    else [high, fh] = [m, v];
    if (high - low < 1e-10 || (Math.abs(v) < 1e-13 * Math.max(Math.abs(va), Math.abs(vb)) && !isFilled)) break;
  }
  if (!isFilled) {
    const [size, near] = [Math.max(Math.abs(va), Math.abs(vb)), Math.min(Math.abs(fl), Math.abs(fh))];
    // Values shrink towards a real crossing. At a jump or a pole they stay as they were, or grow.
    if (!(near < size * 1e-3) && !(near < 1e-9)) return null;
  }
  return Math.abs(fl) < Math.abs(fh) ? low : high;
}

/** Puts single steps together into whole lines. */
function chained(links: readonly [number, number][], px: readonly number[], py: readonly number[]): number[][] {
  const touching: number[][] = px.map(() => []);
  links.forEach(([a, b], k) => {
    if (a === b) return;
    touching[a]!.push(k);
    touching[b]!.push(k);
  });
  const used = new Uint8Array(links.length);
  const chains: number[][] = [];
  const follow = (start: number, first: number): number[] => {
    const chain = [start];
    let [here, link] = [start, first];
    while (true) {
      used[link] = 1;
      const [a, b] = links[link]!;
      const next = a === here ? b : a;
      chain.push(next);
      const on = touching[next]!.filter((k) => !used[k]);
      if (on.length === 0) return chain;
      // Where lines cross, going straight on is right.
      if (on.length > 1) {
        const [dx, dy] = [px[next]! - px[here]!, py[next]! - py[here]!];
        const turn = (k: number) => {
          const [c, d] = links[k]!;
          const far = c === next ? d : c;
          const [ex, ey] = [px[far]! - px[next]!, py[far]! - py[next]!];
          return -(dx * ex + dy * ey) / (Math.hypot(ex, ey) || 1);
        };
        on.sort((p, q) => turn(p) - turn(q));
      }
      here = next;
      link = on[0]!;
    }
  };
  // Lines with ends first, and then what is left are loops.
  touching.forEach((of, point) => {
    if (of.length === 1 && !used[of[0]!]) chains.push(follow(point, of[0]!));
  });
  links.forEach(([a, b], k) => {
    if (!used[k] && a !== b) chains.push(follow(a, k));
  });
  return chains;
}

/** Adds points where a line should bend between the ones it has, so that corners stay sharp. */
function rounded(chain: readonly number[], field: Field, px: readonly number[], py: readonly number[], perX: number, perY: number, isFilled: boolean): Piece {
  const out: number[] = [px[chain[0]!]!, py[chain[0]!]!];
  const add = (ax: number, ay: number, bx: number, by: number, depth: number): void => {
    const [dx, dy] = [(bx - ax) * perX, (by - ay) * perY];
    const long = Math.hypot(dx, dy);
    if (depth > 0 && long > 0.6) {
      const [mx, my] = [(ax + bx) / 2, (ay + by) / 2];
      const reach = long * 0.6;
      const [nx, ny] = [((-dy / long) * reach) / perX, ((dx / long) * reach) / perY];
      const [v, w] = [field(mx + nx, my + ny), field(mx - nx, my - ny)];
      if (!Number.isNaN(v) && !Number.isNaN(w) && v >= 0 !== w >= 0) {
        const share = root(field, mx + nx, my + ny, mx - nx, my - ny, v, w, isFilled);
        if (share !== null && Math.abs(share - 0.5) * 2 * reach > 0.12) {
          const [x, y] = [mx + nx * (1 - 2 * share), my + ny * (1 - 2 * share)];
          add(ax, ay, x, y, depth - 1);
          return add(x, y, bx, by, depth - 1);
        }
      }
    }
    out.push(bx, by);
  };
  for (let k = 1; k < chain.length; k += 1) {
    const [a, b] = [chain[k - 1]!, chain[k]!];
    add(px[a]!, py[a]!, px[b]!, py[b]!, 5);
  }
  return { points: Float64Array.from(out), at: new Float64Array(0) };
}

/** The parts of lines that lie where something else holds as well, cut exactly where it stops holding. */
export function clipped(pieces: readonly Piece[], holds: (x: number, y: number) => boolean): Piece[] {
  const out: Piece[] = [];
  for (const { points: given } of pieces) {
    const points = opened(given, holds);
    let run: number[] = [];
    const end = () => {
      if (run.length > 2) out.push({ points: Float64Array.from(run), at: new Float64Array(0) });
      run = [];
    };
    let was = false;
    for (let k = 0; k < points.length; k += 2) {
      const [x, y] = [points[k]!, points[k + 1]!];
      const is = holds(x, y);
      if (k > 0 && is !== was) {
        let [ax, ay, bx, by] = [points[k - 2]!, points[k - 1]!, x, y];
        for (let n = 0; n < 30; n += 1) {
          const [mx, my] = [(ax + bx) / 2, (ay + by) / 2];
          if (holds(mx, my) === was) [ax, ay] = [mx, my];
          else [bx, by] = [mx, my];
        }
        run.push(...(is ? [bx, by] : [ax, ay]));
        if (!is) end();
      }
      if (is) run.push(x, y);
      was = is;
    }
    end();
  }
  return out;
}

/** A loop that is partly cut away starts again where it is cut, so that what is left is one line. */
function opened(points: Float64Array, holds: (x: number, y: number) => boolean): Float64Array {
  const n = points.length;
  if (n < 6 || points[0] !== points[n - 2] || points[1] !== points[n - 1] || !holds(points[0]!, points[1]!)) return points;
  for (let k = 0; k < n; k += 2) {
    if (holds(points[k]!, points[k + 1]!)) continue;
    const out = new Float64Array(n);
    out.set(points.subarray(k));
    out.set(points.subarray(2, k + 2), n - k);
    return out;
  }
  return points;
}
