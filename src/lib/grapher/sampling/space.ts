import type { Statement } from "../engine/engine";
import { tick } from "../engine/guard";
import { branch, branches, measure, programsIn, type Plot, type Rule } from "../engine/plots";

export interface Box {
  x: readonly [number, number];
  y: readonly [number, number];
  z: readonly [number, number];
}
export interface Mesh {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
  /** Lines drawn over the surface to show its shape, as pairs of points. */
  wires: Float32Array;
  branch: number;
}
export interface DrawnInSpace {
  meshes: Mesh[];
  /** Curves as runs of x, y and z. */
  curves: Float32Array[];
}
type Field = (x: number, y: number, z: number) => number;
type P3 = readonly [number, number, number];

/** Draws a line in space, but for its points and shapes, which need no sampling. */
export function drawnInSpace(statement: Statement, box: Box, degrees: boolean): DrawnInSpace {
  const out: DrawnInSpace = { meshes: [], curves: [] };
  for (const plot of statement.plots) draw(plot, box, degrees, out);
  return out;
}

function draw(plot: Plot, box: Box, degrees: boolean, out: DrawnInSpace): void {
  const add = (sheet: Sheet, k: number) => {
    if (sheet.indices.length > 0) out.meshes.push(finished(sheet, k, box));
  };
  const angle = degrees ? Math.PI / 180 : 1;
  switch (plot.p) {
    case "surface": {
      const { where } = plot;
      const n = Math.min(12, branches([plot.f, ...(where ? programsIn(where) : [])], 1, 1));
      for (let k = 0; k < n; k += 1) {
        const sheet = explicitSheet(branch(plot.f, k), plot.axis, box);
        add(where ? clip(sheet, (x, y, z) => measure(where, k, x, y, z)) : sheet, k);
      }
      return;
    }
    case "surface-parametric": {
      const run = plot.f.run as unknown as (u: number, v: number) => P3 | readonly P3[];
      const [us, vs] = [plot.ranges[0](), plot.ranges[1]()];
      const n = Math.min(12, branches([plot.f], us[0], vs[0]));
      for (let k = 0; k < n; k += 1) {
        const at = plot.f.list ? (u: number, v: number) => (run(u, v) as readonly P3[])[k] ?? NOWHERE : (run as (u: number, v: number) => P3);
        add(boxed(sheetOf(at, us, vs, box, 72), box), k);
      }
      return;
    }
    case "implicit3": {
      const { where } = plot;
      const n = Math.min(12, branches([plot.f, ...(where ? programsIn(where) : [])], 1, 1, 1));
      for (let k = 0; k < n; k += 1) {
        const sheet = levelSheet(branch(plot.f, k), box);
        add(where ? clip(sheet, (x, y, z) => measure(where, k, x, y, z)) : sheet, k);
      }
      return;
    }
    case "solid": {
      const n = Math.min(12, branches(programsIn(plot.rule), 1, 1, 1));
      for (let k = 0; k < n; k += 1) for (const sheet of solidSheets(plot.rule, k, box)) add(sheet, k);
      return;
    }
    case "revolved": {
      const f = branch(plot.f, 0);
      const [range, turn] = [plot.range(), plot.turn()];
      const at = plot.about === "x" ? (t: number, a: number): P3 => { const r = f(t); return [t, r * Math.cos(a), r * Math.sin(a)]; } : (t: number, a: number): P3 => [t * Math.cos(a), f(t), t * Math.sin(a)];
      add(boxed(sheetOf(at, range, [0, turn], box, 72), box), 0);
      return;
    }
    case "parametric": {
      const run = plot.f.run as unknown as (t: number) => readonly number[] | readonly (readonly number[])[];
      const n = Math.min(60, branches([plot.f], 1));
      for (let k = 0; k < n; k += 1) {
        const at = (t: number): P3 => {
          const p = (plot.f.list ? (run(t) as readonly (readonly number[])[])[k] : run(t)) as readonly number[] | undefined;
          return p ? [p[0]!, p[1]!, p[2] ?? 0] : NOWHERE;
        };
        out.curves.push(...spaceCurve(at, plot.range(), box));
      }
      return;
    }
    case "explicit": {
      const f = branch(plot.f, 0);
      const across = plot.axis === "y" ? box.x : box.y;
      const [from, to] = plot.range?.() ?? across;
      out.curves.push(...spaceCurve(plot.axis === "y" ? (t) => [t, f(t), 0] : (t) => [f(t), t, 0], [Math.max(from, across[0]), Math.min(to, across[1])], box));
      return;
    }
    case "polar": {
      const f = branch(plot.f, 0);
      out.curves.push(...spaceCurve((t) => [f(t) * Math.cos(t * angle), f(t) * Math.sin(t * angle), 0], plot.range(), box));
      return;
    }
    case "meet": {
      const sheets: Sheet[] = [];
      for (const one of plot.of) {
        const held: DrawnInSpace = { meshes: [], curves: [] };
        draw(one, box, degrees, held);
        for (const mesh of held.meshes) sheets.push({ positions: [...mesh.positions], normals: [...mesh.normals], indices: [...mesh.indices], guides: null });
      }
      const g = branch(plot.f, 0);
      for (const sheet of sheets) out.curves.push(...meeting(sheet, g));
      return;
    }
    default: return;
  }
}
const NOWHERE: P3 = [NaN, NaN, NaN];

// --------------------------------------------------------------- sheets

/** A surface being put together. */
interface Sheet {
  positions: number[];
  normals: number[];
  indices: number[];
  /** Two coordinates on the surface itself, along which lines are drawn over it. Null where x, y and z serve. */
  guides: number[] | null;
}
const blank = (hasGuides: boolean): Sheet => ({ positions: [], normals: [], indices: [], guides: hasGuides ? [] : null });
const pointOf = (sheet: Sheet, i: number): P3 => [sheet.positions[3 * i]!, sheet.positions[3 * i + 1]!, sheet.positions[3 * i + 2]!];

/** How fine a grid can be so that working it out stays quick. `count` says how many places a grid of a size has. */
function fineness(once: () => void, count: (n: number) => number, least: number, most: number): number {
  const start = performance.now();
  let runs = 0;
  while (runs < 4000 && performance.now() - start < 4) for (let i = 0; i < 50; i += 1, runs += 1) once();
  const each = (performance.now() - start) / Math.max(1, runs);
  let n = most;
  while (n > least && count(n) * each > 320) n = Math.floor(n * 0.88);
  return Math.max(least, n);
}

function explicitSheet(f: (a: number, b: number) => number, axis: "x" | "y" | "z", box: Box): Sheet {
  // The other two axes in turn, so that a surface facing any way is worked out alike.
  const [us, vs, up] = axis === "z" ? [box.x, box.y, box.z] : axis === "y" ? [box.x, box.z, box.y] : [box.y, box.z, box.x];
  const at = (u: number, v: number): P3 => {
    const w = f(u, v);
    return axis === "z" ? [u, v, w] : axis === "y" ? [u, w, v] : [w, u, v];
  };
  const index = axis === "z" ? 2 : axis === "y" ? 1 : 0;
  const sheet = sheetOf(at, us, vs, box, 104);
  return clip(clip(sheet, (...p) => p[index]! - up[0]), (...p) => up[1] - p[index]!);
}

/**
 * A surface from two letters, on a grid. Where it stops being defined its edge is
 * found by halving, and where it jumps it is left open rather than joined up.
 */
function sheetOf(at: (u: number, v: number) => P3, us: readonly [number, number], vs: readonly [number, number], box: Box, most: number): Sheet {
  const sheet = blank(true);
  if (!(us[1] > us[0]) || !(vs[1] > vs[0]) || !Number.isFinite(us[1] - us[0]) || !Number.isFinite(vs[1] - vs[0])) return sheet;
  let probe = 0;
  const n = fineness(() => { probe = (probe + 0.618) % 1; at(us[0] + (us[1] - us[0]) * probe, vs[0] + (vs[1] - vs[0]) * ((probe * 7.3) % 1)); }, (k) => k * k * 8, 26, most);
  const [du, dv] = [(us[1] - us[0]) / n, (vs[1] - vs[0]) / n];
  const size = Math.max(box.x[1] - box.x[0], box.y[1] - box.y[0], box.z[1] - box.z[0]);
  const isPlace = (p: P3) => Number.isFinite(p[0] + p[1] + p[2]);

  const normalAt = (u: number, v: number): P3 => {
    const side = (step: number, isU: boolean): P3 | null => {
      const go = (s: number) => (isU ? at(u + s, v) : at(u, v + s));
      const [a, b] = [go(-step), go(step)];
      const [from, to, width] = isPlace(a) && isPlace(b) ? [a, b, 2 * step] : isPlace(b) ? [go(0), b, step] : isPlace(a) ? [a, go(0), step] : [NOWHERE, NOWHERE, 1];
      const way: P3 = [(to[0] - from[0]) / width, (to[1] - from[1]) / width, (to[2] - from[2]) / width];
      return isPlace(way) ? way : null;
    };
    const [a, b] = [side(du * 1e-3, true), side(dv * 1e-3, false)];
    return a && b ? unit(cross(a, b)) : [0, 0, 0];
  };
  interface Corner { u: number; v: number; p: P3; i: number }
  const corner = (u: number, v: number): Corner => {
    tick();
    return { u, v, p: at(u, v), i: -1 };
  };
  const put = (c: Corner): number => {
    if (c.i < 0) {
      c.i = sheet.positions.length / 3;
      sheet.positions.push(...c.p);
      sheet.normals.push(...normalAt(c.u, c.v));
      sheet.guides!.push(c.u, c.v);
    }
    return c.i;
  };
  const gap = (a: P3, b: P3) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
  /** Whether the surface leaps somewhere between two corners: however closely it is looked at, the step stays as big. */
  const leaps = (a: Corner, b: Corner): boolean => {
    let step = gap(a.p, b.p);
    if (step < size * 0.06) return false;
    let [p, q] = [a, b];
    const whole = step;
    for (let k = 0; k < 14; k += 1) {
      const m = corner((p.u + q.u) / 2, (p.v + q.v) / 2);
      if (!isPlace(m.p)) return true;
      const [left, right] = [gap(p.p, m.p), gap(m.p, q.p)];
      const larger = Math.max(left, right);
      if (larger < step * 0.8 && larger < whole) return false;
      if (left > right) q = m;
      else p = m;
      step = larger;
    }
    return step > whole * 0.4;
  };
  /** The last place on the way from a good corner to a bad one where there still is a surface. */
  const lastBefore = (good: Corner, bad: Corner): Corner => {
    let [a, b] = [good, bad];
    for (let k = 0; k < 24; k += 1) {
      const m = corner((a.u + b.u) / 2, (a.v + b.v) / 2);
      if (isPlace(m.p)) a = m;
      else b = m;
    }
    return a === good ? { ...a, i: good.i } : a;
  };
  const face = (a: Corner, b: Corner, c: Corner, depth: number): void => {
    const good = [a, b, c].map((k) => isPlace(k.p));
    const count = good.filter(Boolean).length;
    if (count === 0) return;
    const isWhole = count === 3;
    if (isWhole && !leaps(a, b) && !leaps(b, c) && !leaps(c, a)) {
      sheet.indices.push(put(a), put(b), put(c));
      return;
    }
    if (depth < 3) {
      const [ab, bc, ca] = [corner((a.u + b.u) / 2, (a.v + b.v) / 2), corner((b.u + c.u) / 2, (b.v + c.v) / 2), corner((c.u + a.u) / 2, (c.v + a.v) / 2)];
      face(a, ab, ca, depth + 1);
      face(ab, b, bc, depth + 1);
      face(ca, bc, c, depth + 1);
      face(ab, bc, ca, depth + 1);
      return;
    }
    if (isWhole) return;
    const ring: Corner[] = [];
    const corners = [a, b, c];
    corners.forEach((from, i) => {
      const j = (i + 1) % 3;
      if (good[i]) ring.push(from);
      if (good[i] !== good[j]) ring.push(good[i] ? lastBefore(from, corners[j]!) : lastBefore(corners[j]!, from));
    });
    for (let i = 2; i < ring.length; i += 1) if (gap(ring[0]!.p, ring[i]!.p) < size && gap(ring[i - 1]!.p, ring[i]!.p) < size) sheet.indices.push(put(ring[0]!), put(ring[i - 1]!), put(ring[i]!));
  };

  let row = Array.from({ length: n + 1 }, (_, i) => corner(us[0] + i * du, vs[0]));
  for (let j = 1; j <= n; j += 1) {
    const next = Array.from({ length: n + 1 }, (_, i) => corner(i === n ? us[1] : us[0] + i * du, j === n ? vs[1] : vs[0] + j * dv));
    for (let i = 0; i < n; i += 1) {
      face(row[i]!, row[i + 1]!, next[i + 1]!, 0);
      face(row[i]!, next[i + 1]!, next[i]!, 0);
    }
    row = next;
  }
  return sheet;
}

const cross = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: P3): P3 => {
  const size = Math.hypot(...a);
  return size > 0 && Number.isFinite(size) ? [a[0] / size, a[1] / size, a[2] / size] : [0, 0, 0];
};

// ------------------------------------------------------------- clipping

/** Keeps the part of a surface where something is zero or more, cutting faces where it changes. */
function clip(sheet: Sheet, keep: Field): Sheet {
  const count = sheet.positions.length / 3;
  const how = new Float64Array(count);
  let isAll = true;
  for (let i = 0; i < count; i += 1) {
    const v = keep(sheet.positions[3 * i]!, sheet.positions[3 * i + 1]!, sheet.positions[3 * i + 2]!);
    how[i] = Number.isNaN(v) ? -Infinity : v;
    if (!(how[i]! >= 0)) isAll = false;
  }
  if (isAll) return sheet;
  const { positions, normals, guides } = sheet;
  const indices: number[] = [];
  const cuts = new Map<number, number>();
  const cut = (inside: number, outside: number): number => {
    const key = inside * count + outside;
    const before = cuts.get(key);
    if (before !== undefined) return before;
    const [a, b] = [pointOf(sheet, inside), pointOf(sheet, outside)];
    const between = (t: number): P3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    let [low, high] = [0, 1];
    let t = Number.isFinite(how[outside]!) ? how[inside]! / (how[inside]! - how[outside]!) : 0.5;
    for (let k = 0; k < 18; k += 1) {
      const v = keep(...between(t));
      if (Math.abs(v) < 1e-12) break;
      if (v >= 0) low = t;
      else high = t;
      t = (low + high) / 2;
    }
    const i = positions.length / 3;
    positions.push(...between(t));
    for (let d = 0; d < 3; d += 1) normals.push(normals[3 * inside + d]! * (1 - t) + normals[3 * outside + d]! * t);
    if (guides) for (let d = 0; d < 2; d += 1) guides.push(guides[2 * inside + d]! * (1 - t) + guides[2 * outside + d]! * t);
    cuts.set(key, i);
    return i;
  };
  for (let f = 0; f < sheet.indices.length; f += 3) {
    const corners = [sheet.indices[f]!, sheet.indices[f + 1]!, sheet.indices[f + 2]!];
    const kept = corners.filter((i) => how[i]! >= 0).length;
    if (kept === 0) continue;
    if (kept === 3) {
      indices.push(...corners);
      continue;
    }
    const ring: number[] = [];
    corners.forEach((from, i) => {
      const to = corners[(i + 1) % 3]!;
      if (how[from]! >= 0) ring.push(from);
      if (how[from]! >= 0 !== how[to]! >= 0) ring.push(how[from]! >= 0 ? cut(from, to) : cut(to, from));
    });
    for (let i = 2; i < ring.length; i += 1) indices.push(ring[0]!, ring[i - 1]!, ring[i]!);
  }
  return { positions, normals, indices, guides };
}
function boxed(sheet: Sheet, box: Box): Sheet {
  let out = sheet;
  for (const [index, [low, high]] of [box.x, box.y, box.z].entries()) {
    const slack = (high - low) * 1e-9;
    out = clip(clip(out, (...p) => p[index]! - low + slack), (...p) => high - p[index]! + slack);
  }
  return out;
}

// ------------------------------------------------------- level surfaces

/**
 * Where a function of x, y and z is zero. Each small cube the surface passes
 * through gets one corner, which is then moved onto the surface itself.
 */
function levelSheet(f: Field, box: Box): Sheet {
  const sheet = blank(false);
  let probe = 0;
  const spans = [box.x, box.y, box.z] as const;
  const n = fineness(() => { probe = (probe + 0.618) % 1; f(box.x[0] + probe, box.y[0] + probe * 2, box.z[0] + probe * 3); }, (k) => (k + 3) ** 3, 24, 60);
  // One cube more on every side, so that the box cuts the surface cleanly.
  const m = n + 3;
  const step = spans.map(([a, b]) => (b - a) / n) as [number, number, number];
  // Off the round numbers, where surfaces so often pass exactly through the corners.
  const place = (axis: 0 | 1 | 2, i: number) => spans[axis][0] + (i - 1 + 0.0137) * step[axis];
  const values = new Float64Array(m ** 3);
  for (let k = 0; k < m; k += 1) for (let j = 0; j < m; j += 1) {
    tick(m);
    for (let i = 0; i < m; i += 1) values[(k * m + j) * m + i] = f(place(0, i), place(1, j), place(2, k));
  }
  const grad = (x: number, y: number, z: number): P3 => {
    const [a, b, c] = [step[0] * 1e-3, step[1] * 1e-3, step[2] * 1e-3];
    return [(f(x + a, y, z) - f(x - a, y, z)) / (2 * a), (f(x, y + b, z) - f(x, y - b, z)) / (2 * b), (f(x, y, z + c) - f(x, y, z - c)) / (2 * c)];
  };
  const own = new Int32Array(m ** 3).fill(-1);
  const corner = new Float64Array(8);
  for (let k = 0; k < m - 1; k += 1) for (let j = 0; j < m - 1; j += 1) {
    tick(m);
    for (let i = 0; i < m - 1; i += 1) {
      let [above, below, least, isGood] = [0, 0, Infinity, true];
      for (let c = 0; c < 8; c += 1) {
        const v = values[((k + (c >> 2)) * m + j + ((c >> 1) & 1)) * m + i + (c & 1)]!;
        corner[c] = v;
        if (!Number.isFinite(v)) isGood = false;
        else if (v >= 0) above += 1;
        else below += 1;
        least = Math.min(least, Math.abs(v));
      }
      if (!isGood || above === 0 || below === 0) continue;
      let [sx, sy, sz, count] = [0, 0, 0, 0];
      for (let c = 0; c < 8; c += 1) for (const bit of [1, 2, 4]) {
        const d = c | bit;
        if (d === c || corner[c]! >= 0 === corner[d]! >= 0) continue;
        const t = corner[c]! / (corner[c]! - corner[d]!);
        sx += (c & 1) + (bit === 1 ? t : 0);
        sy += ((c >> 1) & 1) + (bit === 2 ? t : 0);
        sz += (c >> 2) + (bit === 4 ? t : 0);
        count += 1;
      }
      const start: P3 = [place(0, i + sx / count), place(1, j + sy / count), place(2, k + sz / count)];
      let p = start;
      let g: P3 = [0, 0, 0];
      for (let round = 0; round < 4; round += 1) {
        const v = f(...p);
        g = grad(...p);
        const size = g[0] ** 2 + g[1] ** 2 + g[2] ** 2;
        if (!(size > 0) || !Number.isFinite(size)) break;
        const next: P3 = [p[0] - (v * g[0]) / size, p[1] - (v * g[1]) / size, p[2] - (v * g[2]) / size];
        // Never far from its own cube, or neighbours would no longer join up.
        if (Math.abs(next[0] - start[0]) > step[0] || Math.abs(next[1] - start[1]) > step[1] || Math.abs(next[2] - start[2]) > step[2]) break;
        p = next;
      }
      // A change of sign where the values grow without end is a pole, not a surface.
      if (!(Math.abs(f(...p)) <= least + 1e-9)) continue;
      own[(k * m + j) * m + i] = sheet.positions.length / 3;
      sheet.positions.push(...p);
      sheet.normals.push(...unit(g));
    }
  }
  // Each edge that crosses the surface has four cubes around it, which make a face.
  const strides = [1, m, m * m] as const;
  for (let k = 1; k < m - 1; k += 1) for (let j = 1; j < m - 1; j += 1) for (let i = 1; i < m - 1; i += 1) {
    const at = (k * m + j) * m + i;
    const here = values[at]!;
    for (let axis = 0; axis < 3; axis += 1) {
      const there = values[at + strides[axis]!]!;
      if (here >= 0 === there >= 0) continue;
      const [b, c] = [strides[(axis + 1) % 3]!, strides[(axis + 2) % 3]!];
      const four = [own[at - b - c]!, own[at - c]!, own[at]!, own[at - b]!];
      if (four.some((v) => v < 0)) continue;
      const [p, q, r, s] = (here >= 0 ? four : four.reverse()) as [number, number, number, number];
      sheet.indices.push(p, q, r, p, r, s);
    }
  }
  return boxed(sheet, box);
}

/** The skin of a solid: each surface that bounds it, where it does, and flat faces where the box cuts it off. */
function solidSheets(rule: Rule, k: number, box: Box): Sheet[] {
  const leaves: Extract<Rule, { f: unknown }>[] = [];
  const collect = (part: Rule): void => {
    if ("f" in part) leaves.push(part);
    else if ("not" in part) collect(part.not);
    else ("all" in part ? part.all : part.any).forEach(collect);
  };
  collect(rule);
  const sheets = leaves.map((leaf) => {
    const f = branch(leaf.f, leaf.f.list ? k : 0);
    // With this one condition met or not met: the surface bounds the solid only where that decides it.
    const ends = (x: number, y: number, z: number) => Math.min(assume(rule, leaf, Infinity, k, x, y, z), -assume(rule, leaf, -Infinity, k, x, y, z));
    const sheet = levelSheet(f, box);
    return leaves.length === 1 ? sheet : clip(sheet, ends);
  });
  const spans = [box.x, box.y, box.z];
  for (let axis = 0; axis < 3; axis += 1) for (const side of [0, 1] as const) {
    const [us, vs] = [spans[(axis + 1) % 3]!, spans[(axis + 2) % 3]!];
    const at = (u: number, v: number): P3 => {
      const p = [0, 0, 0];
      [p[axis], p[(axis + 1) % 3], p[(axis + 2) % 3]] = [spans[axis]![side], u, v];
      return p as unknown as P3;
    };
    const cap = clip(sheetOf(at, us, vs, box, 40), (x, y, z) => measure(rule, k, x, y, z));
    if (cap.indices.length > 0) sheets.push(cap);
  }
  return sheets;
}
function assume(rule: Rule, leaf: Rule, value: number, k: number, x: number, y: number, z: number): number {
  if (rule === leaf) return value;
  if ("f" in rule) return measure(rule, k, x, y, z);
  if ("not" in rule) return -assume(rule.not, leaf, value, k, x, y, z);
  if ("all" in rule) return Math.min(...rule.all.map((part) => assume(part, leaf, value, k, x, y, z)));
  return Math.max(...rule.any.map((part) => assume(part, leaf, value, k, x, y, z)));
}

// --------------------------------------------------------------- curves

function spaceCurve(at: (t: number) => P3, [from, to]: readonly [number, number], box: Box): Float32Array[] {
  if (!(to > from) || !Number.isFinite(to - from)) return [];
  const spans = [box.x, box.y, box.z];
  const size = Math.max(...spans.map(([a, b]) => b - a));
  const inside = (p: P3) => p.every((v, i) => v >= spans[i]![0] - 1e-9 * size && v <= spans[i]![1] + 1e-9 * size);
  const isPlace = (p: P3) => Number.isFinite(p[0] + p[1] + p[2]);
  const curves: number[][] = [];
  let run: number[] | null = null;
  const put = (p: P3) => {
    if (!run) curves.push((run = []));
    run.push(...p);
  };
  /** Where the curve leaves the box, or stops, between a good place and a bad one. */
  const edge = (good: number, bad: number): P3 => {
    let [a, b] = [good, bad];
    for (let k = 0; k < 30; k += 1) {
      const m = (a + b) / 2;
      const p = at(m);
      if (isPlace(p) && inside(p)) a = m;
      else b = m;
    }
    return at(a);
  };
  const walk = (a: number, p: P3, b: number, q: P3, depth: number): void => {
    tick();
    const m = (a + b) / 2;
    const middle = at(m);
    const [isIn, isOut] = [isPlace(p) && inside(p), isPlace(q) && inside(q)];
    const bend = isPlace(middle) && isIn && isOut ? Math.hypot(middle[0] - (p[0] + q[0]) / 2, middle[1] - (p[1] + q[1]) / 2, middle[2] - (p[2] + q[2]) / 2) : Infinity;
    if (!isIn && !isOut && !(isPlace(middle) && inside(middle)) && depth > 1) {
      run = null;
      return;
    }
    if (bend > size * 4e-4 && depth < (isIn && isOut ? 9 : 5)) {
      walk(a, p, m, middle, depth + 1);
      walk(m, middle, b, q, depth + 1);
      return;
    }
    if (isIn && isOut) {
      // A leap stays as long however short the interval, and isn't part of the curve.
      if (Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) > size * 0.1 && depth >= 9) run = null;
      put(q);
    } else if (isIn) {
      put(edge(a, b));
      run = null;
    } else if (isOut) {
      run = null;
      put(edge(b, a));
      put(q);
    } else run = null;
  };
  const count = Math.min(2000, Math.max(200, Math.ceil((to - from) * 6)));
  let [t, p] = [from, at(from)];
  if (isPlace(p) && inside(p)) put(p);
  for (let i = 1; i <= count; i += 1) {
    const next = i === count ? to : from + ((to - from) * i) / count;
    const q = at(next);
    walk(t, p, next, q, 0);
    [t, p] = [next, q];
  }
  return curves.filter((c) => c.length >= 6).map((c) => Float32Array.from(c));
}

/** The curve along which a surface meets where something else is zero, as joined-up runs of points. */
function meeting(sheet: Sheet, g: Field): Float32Array[] {
  const count = sheet.positions.length / 3;
  const how = new Float64Array(count);
  for (let i = 0; i < count; i += 1) how[i] = g(...pointOf(sheet, i));
  const points: P3[] = [];
  const cuts = new Map<number, number>();
  const cut = (a: number, b: number): number => {
    const key = Math.min(a, b) * count + Math.max(a, b);
    const before = cuts.get(key);
    if (before !== undefined) return before;
    const [p, q] = [pointOf(sheet, a), pointOf(sheet, b)];
    const t = how[a]! / (how[a]! - how[b]!);
    cuts.set(key, points.length);
    points.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t]);
    return points.length - 1;
  };
  const beside = new Map<number, number[]>();
  const join = (a: number, b: number) => {
    for (const [from, to] of [[a, b], [b, a]] as const) {
      const list = beside.get(from);
      if (list) list.push(to);
      else beside.set(from, [to]);
    }
  };
  for (let f = 0; f < sheet.indices.length; f += 3) {
    const three = [sheet.indices[f]!, sheet.indices[f + 1]!, sheet.indices[f + 2]!];
    if (three.some((i) => !Number.isFinite(how[i]!))) continue;
    const ends = three.flatMap((a, i) => {
      const b = three[(i + 1) % 3]!;
      return how[a]! >= 0 !== how[b]! >= 0 ? [cut(a, b)] : [];
    });
    if (ends.length === 2 && ends[0] !== ends[1]) join(ends[0]!, ends[1]!);
  }
  const runs: Float32Array[] = [];
  const used = new Set<string>();
  const name = (a: number, b: number) => (a < b ? `${a}/${b}` : `${b}/${a}`);
  const follow = (start: number): void => {
    const run = [...points[start]!];
    let at = start;
    for (;;) {
      const next = beside.get(at)?.find((to) => !used.has(name(at, to)));
      if (next === undefined) break;
      used.add(name(at, next));
      run.push(...points[next]!);
      at = next;
    }
    if (run.length >= 6) runs.push(Float32Array.from(run));
  };
  // Open curves from their ends first, and then the closed ones.
  for (const [at, next] of beside) if (next.length === 1) follow(at);
  for (const at of beside.keys()) while (beside.get(at)!.some((to) => !used.has(name(at, to)))) follow(at);
  return runs;
}

// ------------------------------------------------------------ finishing

/** A round step that goes about eight times into a length. */
export function roundStep(length: number, count = 8): number {
  const raw = length / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const lead = raw / power;
  return (lead < 1.5 ? 1 : lead < 3.5 ? 2 : lead < 7.5 ? 5 : 10) * power;
}

function finished(sheet: Sheet, k: number, box: Box): Mesh {
  faceNormals(sheet);
  const { positions, normals, guides, indices } = sheet;
  const wires: number[] = [];
  const along = (value: (i: number) => number, step: number): void => {
    if (!(step > 0) || !Number.isFinite(step)) return;
    for (let f = 0; f < indices.length; f += 3) {
      const three = [indices[f]!, indices[f + 1]!, indices[f + 2]!] as const;
      const [a, b, c] = [value(three[0]) / step, value(three[1]) / step, value(three[2]) / step];
      const [low, high] = [Math.min(a, b, c), Math.max(a, b, c)];
      for (let line = Math.ceil(low); line <= high && line < low + 40; line += 1) {
        const v = [a - line, b - line, c - line];
        const ends: number[] = [];
        for (let i = 0; i < 3; i += 1) {
          const j = (i + 1) % 3;
          if (v[i]! >= 0 === v[j]! >= 0) continue;
          const t = v[i]! / (v[i]! - v[j]!);
          for (let d = 0; d < 3; d += 1) ends.push(positions[3 * three[i]! + d]! * (1 - t) + positions[3 * three[j]! + d]! * t);
        }
        if (ends.length === 6) wires.push(...ends);
      }
    }
  };
  if (guides) {
    const spans = [0, 1].map((d) => {
      let [low, high] = [Infinity, -Infinity];
      for (let i = d; i < guides.length; i += 2) [low, high] = [Math.min(low, guides[i]!), Math.max(high, guides[i]!)];
      return high - low;
    });
    for (const d of [0, 1]) along((i) => guides[2 * i + d]!, roundStep(spans[d]!, 10));
  } else {
    for (const [d, [low, high]] of [box.x, box.y, box.z].entries()) along((i) => positions[3 * i + d]!, roundStep(high - low, 10));
  }
  return { positions: Float32Array.from(positions), normals: Float32Array.from(normals), indices: Uint32Array.from(indices), wires: Float32Array.from(wires), branch: k };
}

/** Where a surface has no direction worked out, as at the tip of a cone, it takes that of the faces around it. */
function faceNormals(sheet: Sheet): void {
  const { normals, indices } = sheet;
  const isMissing = (i: number) => normals[3 * i] === 0 && normals[3 * i + 1] === 0 && normals[3 * i + 2] === 0;
  const found = new Map<number, [number, number, number]>();
  for (let f = 0; f < indices.length; f += 3) {
    const three = [indices[f]!, indices[f + 1]!, indices[f + 2]!];
    if (!three.some(isMissing)) continue;
    const [a, b, c] = three.map((i) => pointOf(sheet, i)) as [P3, P3, P3];
    const n = cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]);
    for (const i of three) if (isMissing(i)) {
      const held = found.get(i) ?? [0, 0, 0];
      found.set(i, [held[0] + n[0], held[1] + n[1], held[2] + n[2]]);
    }
  }
  for (const [i, n] of found) [normals[3 * i], normals[3 * i + 1], normals[3 * i + 2]] = unit(n);
}

// ---------------------------------------------------------- straight on

/** The part of a straight line inside the box, from `a` in the direction of `b`. */
export function throughBox(a: P3, b: P3, box: Box, from: number, to: number): [P3, P3] | null {
  let [low, high] = [from, to];
  const spans = [box.x, box.y, box.z];
  for (let i = 0; i < 3; i += 1) {
    const way = b[i]! - a[i]!;
    const [near, far] = spans[i]!;
    if (Math.abs(way) < 1e-14) {
      if (a[i]! < near || a[i]! > far) return null;
      continue;
    }
    const [s, t] = [(near - a[i]!) / way, (far - a[i]!) / way];
    low = Math.max(low, Math.min(s, t));
    high = Math.min(high, Math.max(s, t));
  }
  if (!(low < high)) return null;
  const place = (t: number): P3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  return [place(low), place(high)];
}
