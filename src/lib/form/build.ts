import { add, cross, dot, enclosed, scaled, size, subtract, unit, upright, type Mesh } from "@/lib/space/geometry";
import type { Form, Vector } from "@/lib/notebook/figures";
import { crossesItself, signedArea, triangulated, type Corner } from "./polygon";
import { breaksOf, isLoop, placesAlong, pointsOf, type FormPath } from "./read";

/**
 * Makes a drawn shape from its paths. The paths and a few sizes are all there is
 * to it: the solid, its measurements and its equation are worked out from them
 * each time, so none of them can disagree with another.
 */
export interface Built {
  /** Null for a curve by itself. */
  mesh: Mesh | null;
  /** The paths, where they lie in the picture. */
  lines: Vector[][];
  measures: Measure[];
  /** What isn’t as it might be expected to be. */
  note: string | null;
}
export interface Measure {
  name: "Length" | "Area" | "Surface area" | "Volume";
  symbol: string;
  value: number;
}
export type FormSizes = Pick<Form, "made" | "height" | "radius" | "axis" | "angle">;

const ALONG = 96;
const TURNS = 72;
const ROUND = 18;

/** Where a place on one of the paths is in the picture. A profile to be turned stands up, with y upwards. */
export function placeIn({ made, height }: Pick<Form, "made" | "height">, index: number, count: number): (dot: number[]) => Vector {
  if (made === "revolve") return ([x, y]) => upright([x!, y!, 0]);
  if (made === "blend") return ([x, y]) => [x!, y!, count > 1 ? (height * index) / (count - 1) : 0];
  return ([x, y, z]) => [x!, y!, z ?? 0];
}

export const wants3d = (made: Form["made"]) => made === "curve" || made === "tube";

export function build(sizes: FormSizes, paths: FormPath[]): Built {
  const lines = paths.map((path, i) => {
    const [at, place] = [pointsOf(path), placeIn(sizes, i, paths.length)];
    return placesAlong(path, 160).map((t) => place(at(t)));
  });
  const made = { curve: curved, tube: tubed, extrude: extruded, revolve: turnedAbout, blend: blended }[sizes.made](sizes, paths);
  return { lines, ...made };
}
type Made = Omit<Built, "lines">;

// ------------------------------------------------------------ measurements

/** A value found with straight pieces, twice as many of them, and what the two say about where it is heading. */
const refined = (rough: (count: number) => number, count = 240): number => (4 * rough(count * 2) - rough(count)) / 3;
const dotsOf = (path: FormPath, count: number) => { const at = pointsOf(path); return placesAlong(path, count).map(at); };

export const lengthOf = (path: FormPath): number =>
  refined((count) => dotsOf(path, count).reduce((sum, p, i, all) => (i === 0 ? 0 : sum + Math.hypot(...p.map((v, axis) => v - all[i - 1]![axis]!))), 0));
export const areaWithin = (path: FormPath): number => Math.abs(refined((count) => signedArea(dotsOf(path, count) as unknown as Corner[])));

/** Which side of the axis a profile is on: 1, −1, or 0 if it goes across. */
export function sideOf(path: FormPath, axis: "x" | "y"): number {
  const away = dotsOf(path, 200).map((p) => p[axis === "y" ? 0 : 1]!);
  const [low, high] = [Math.min(...away), Math.max(...away)];
  const slack = (high - low) * 1e-6;
  return low >= -slack ? 1 : high <= slack ? -1 : 0;
}

// ------------------------------------------------------------------ meshes

/** Joins places that are in fact the same, and leaves out triangles with nothing in them. It is turned to face outwards if it is closed. */
function welded(points: Vector[], triangles: Mesh["triangles"], wires: Vector[][], isClosed: boolean): Mesh {
  const reach = Math.max(...points.map((p) => Math.max(...p.map(Math.abs))), 1e-9);
  const grain = reach * 1e-8;
  const known = new Map<string, number>();
  const kept: Vector[] = [];
  const index = points.map((p) => {
    const key = p.map((v) => Math.round(v / grain)).join();
    const at = known.get(key);
    if (at !== undefined) return at;
    known.set(key, kept.length);
    return kept.push(p) - 1;
  });
  const mesh: Mesh = { points: kept, wires, triangles: triangles.map((t) => t.map((i) => index[i]!) as [number, number, number]).filter(([a, b, c]) => a !== b && b !== c && a !== c) };
  return isClosed && enclosed(mesh) < 0 ? { ...mesh, triangles: mesh.triangles.map(([a, b, c]) => [a, c, b]) } : mesh;
}

/** Joins each line of places to the next. All have the same number of them. */
function between(rings: Vector[][], isRound: boolean): { points: Vector[]; triangles: Mesh["triangles"] } {
  const n = rings[0]!.length;
  const triangles: Mesh["triangles"] = [];
  for (let j = 0; j + 1 < rings.length; j += 1) {
    for (let i = 0; i < (isRound ? n : n - 1); i += 1) {
      const [a, b, c, d] = [j * n + i, j * n + ((i + 1) % n), (j + 1) * n + ((i + 1) % n), (j + 1) * n + i];
      triangles.push([a, b, c], [a, c, d]);
    }
  }
  return { points: rings.flat(), triangles };
}
/** Closes the first and last of the lines with a flat face each. False if their outline can't be filled. */
function capped(rings: Vector[][], outlines: readonly (readonly Corner[])[], into: Mesh["triangles"]): boolean {
  const n = rings[0]!.length;
  const faces = outlines.map((outline) => triangulated(outline));
  if (faces.some((f) => f === null)) return false;
  const last = (rings.length - 1) * n;
  into.push(...faces[0]!.map(([a, b, c]): [number, number, number] => (signedArea(outlines[0]!) >= 0 ? [a, c, b] : [a, b, c])));
  into.push(...faces[1]!.map(([a, b, c]): [number, number, number] => (signedArea(outlines[1]!) >= 0 ? [last + a, last + b, last + c] : [last + a, last + c, last + b])));
  return true;
}
const some = <T,>(all: readonly T[], count: number): T[] => all.filter((_, i) => i % Math.max(1, Math.round(all.length / count)) === 0);

const curved = (_: FormSizes, [path]: FormPath[]): Made => ({ mesh: null, measures: [{ name: "Length", symbol: "L", value: lengthOf(path!) }], note: null });

function extruded({ height }: FormSizes, [path]: FormPath[]): Made {
  const dots = dotsOf(path!, ALONG);
  const isRound = isLoop(dots);
  const outline = (isRound ? dots.slice(0, -1) : dots) as unknown as Corner[];
  const rings = [0, height].map((z) => outline.map(([x, y]): Vector => [x, y, z]));
  const { points, triangles } = between(rings, isRound);
  const isSolid = isRound && !crossesItself(outline) && capped(rings, [outline, outline], triangles);
  const area = isSolid ? areaWithin(path!) : 0;
  const long = lengthOf(path!);
  return {
    mesh: welded(points, triangles, some(outline, 16).map(([x, y]) => [[x, y, 0], [x, y, height]]), isSolid),
    measures: isSolid ? [{ name: "Volume", symbol: "V", value: area * height }, { name: "Surface area", symbol: "S", value: long * height + 2 * area }] : [{ name: "Area", symbol: "S", value: long * height }],
    note: isSolid ? null : isRound ? "Its outline crosses itself, so it is a surface with no volume of its own." : "Its outline is open, so it is a surface and not a solid.",
  };
}

/** The profile is joined to the axis at both ends unless it is closed already, so that what is made is a solid. */
function turnedAbout({ axis, angle }: FormSizes, [path]: FormPath[]): Made {
  const dots = dotsOf(path!, ALONG);
  const isRound = isLoop(dots);
  const foot = ([x, y]: number[]) => (axis === "y" ? [0, y!] : [x!, 0]);
  const loop = (isRound ? dots.slice(0, -1) : [...dots, foot(dots.at(-1)!), foot(dots[0]!)]) as unknown as Corner[];
  const isFull = angle >= 360;
  const steps = Math.max(2, Math.ceil((TURNS * Math.min(360, angle)) / 360));
  const turn = ([x, y]: Corner, s: number): Vector => upright(axis === "x" ? [x, y * Math.cos(s), y * Math.sin(s)] : [x * Math.cos(s), y, -x * Math.sin(s)]);
  const at = (j: number) => (isFull && j === steps ? 0 : (Math.min(360, angle) * j * Math.PI) / 180 / steps);
  const rings = Array.from({ length: steps + 1 }, (_, j) => loop.map((p) => turn(p, at(j))));
  const { points, triangles } = between(rings, true);
  const isAside = sideOf(path!, axis) !== 0;
  const isFilled = isFull || capped(rings, [loop, loop], triangles);
  const isSolid = isAside && isFilled && !crossesItself(loop);
  const wires = [...some(rings, 12).map((ring) => ring.slice(0, dots.length)), ...some(loop.slice(0, dots.length), 6).map((p) => Array.from({ length: 49 }, (_, k) => turn(p, (Math.min(360, angle) * k * Math.PI) / 180 / 48)))];
  return {
    mesh: welded(points, triangles, wires, isSolid),
    measures: isSolid ? [{ name: "Volume", symbol: "V", value: turnedVolume(path!, axis) * (Math.min(360, angle) / 360) }] : [],
    note: isSolid ? null : isAside ? "Its profile crosses itself, so no volume is given." : `Its profile goes across the ${axis}-axis, so the solid overlaps itself and no volume is given.`,
  };
}
/** π∫x² dy along the profile. Where it runs straight to the axis there is nothing to add, and a closed profile takes away its own hole. */
export const turnedVolume = (path: FormPath, axis: "x" | "y"): number =>
  Math.abs(refined((count) => dotsOf(path, count).reduce((sum, p, i, all) => {
    if (i === 0) return 0;
    const q = all[i - 1]!;
    const [r, s, along] = axis === "y" ? [q[0]!, p[0]!, p[1]! - q[1]!] : [q[1]!, p[1]!, p[0]! - q[0]!];
    return sum + (Math.PI / 3) * (r * r + r * s + s * s) * along;
  }, 0)));

// ------------------------------------------------------------------- blend

/**
 * How an outline is gone round when it is joined to another: from its right-hand
 * side and anticlockwise, so that the two don’t twist about each other. An open
 * line begins at whichever end is nearer to where the one before it begins.
 */
export function rounds(paths: FormPath[]): { at: (u: number) => number[]; breaks: number[] }[] | null {
  const samples = paths.map((path) => dotsOf(path, 200));
  const areRound = samples.map(isLoop);
  if (areRound.some((r) => r !== areRound[0])) return null;
  let before: number[] | null = null;
  return paths.map((path, k) => {
    const [place, dots] = [pointsOf(path), samples[k]!];
    const span = path.to - path.from;
    const shares = breaksOf(path).map((t) => (t - path.from) / span);
    if (!areRound[k]) {
      const far = (p: number[]) => (before ? Math.hypot(p[0]! - before[0]!, p[1]! - before[1]!) : 0);
      const isBack: boolean = before !== null && far(dots.at(-1)!) < far(dots[0]!);
      before = isBack ? dots.at(-1)! : dots[0]!;
      return { at: (u) => place(path.from + span * (isBack ? 1 - u : u)), breaks: shares.map((b) => (isBack ? 1 - b : b)) };
    }
    const outline = dots.slice(0, -1) as unknown as Corner[];
    const way = signedArea(outline) >= 0 ? 1 : -1;
    const [cx, cy] = [0, 1].map((axis) => (Math.max(...outline.map((p) => p[axis]!)) + Math.min(...outline.map((p) => p[axis]!))) / 2) as [number, number];
    const start = startOf((u) => { const [x, y] = place(path.from + span * u); return Math.atan2(y! - cy, x! - cx); }, way);
    const wrapped = (u: number) => { const w = u - Math.floor(u); return w; };
    return { at: (u) => place(path.from + span * wrapped(start + way * u)), breaks: shares.map((b) => wrapped((b - start) * way)) };
  });
}
/** Where a closed line passes straight to the right of its middle. */
function startOf(angle: (u: number) => number, way: number): number {
  const count = 400;
  for (let i = 0; i < count; i += 1) {
    let [low, high] = [i / count, (i + 1) / count];
    const crosses = (a: number, b: number) => (way > 0 ? a < 0 && b >= 0 : a > 0 && b <= 0) && Math.abs(a - b) < Math.PI;
    if (Math.abs(angle(low)) < 1e-12) return low;
    if (!crosses(angle(low), angle(high))) continue;
    for (let n = 0; n < 40; n += 1) {
      const middle = (low + high) / 2;
      if (crosses(angle(low), angle(middle))) high = middle;
      else low = middle;
    }
    return high;
  }
  return 0;
}

function blended({ height }: FormSizes, paths: FormPath[]): Made {
  const lines = rounds(paths);
  if (!lines || paths.length < 2) return { mesh: null, measures: [], note: paths.length < 2 ? "It takes two outlines or more to go from one to the other." : "Closed outlines can only be joined to closed ones." };
  const isRound = isLoop(dotsOf(paths[0]!, 200));
  const us = [...lines.flatMap((l) => l.breaks), ...Array.from({ length: ALONG + 1 }, (_, i) => i / ALONG)].sort((a, b) => a - b).filter((u, i, all) => i === 0 || u - all[i - 1]! > 1e-7);
  const outlines = lines.map(({ at }) => (isRound ? us.slice(0, -1) : us).map(at) as unknown as Corner[]);
  const [parts, gap] = [6, height / (paths.length - 1)];
  const rings: Vector[][] = [];
  outlines.slice(1).forEach((next, k) => {
    for (let j = k === 0 ? 0 : 1; j <= parts; j += 1) {
      const s = j / parts;
      rings.push(next.map(([x, y], i): Vector => { const [u, v] = outlines[k]![i]!; return [u + (x - u) * s, v + (y - v) * s, gap * (k + s)]; }));
    }
  });
  const { points, triangles } = between(rings, isRound);
  const isSolid = isRound && !outlines.some(crossesItself) && capped(rings, [outlines[0]!, outlines.at(-1)!], triangles);
  const wires = [...outlines.map((o, k) => [...o, ...(isRound ? [o[0]!] : [])].map(([x, y]): Vector => [x, y, gap * k])), ...some(outlines[0]!.map((_, i) => i), 12).map((i) => outlines.map((o, k): Vector => [o[i]![0], o[i]![1], gap * k]))];
  return {
    mesh: welded(points, triangles, wires, isSolid),
    measures: isSolid ? [{ name: "Volume", symbol: "V", value: refined((count) => blendVolume(lines, count, gap)) }] : [],
    note: isSolid ? null : isRound ? "One of its outlines crosses itself, so no volume is given." : null,
  };
}
/** A cut between two outlines has an area that is quadratic in its height, for which Simpson’s rule is exact. */
function blendVolume(lines: { at: (u: number) => number[]; breaks: number[] }[], count: number, gap: number): number {
  const us = [...new Set([...lines.flatMap((l) => l.breaks), ...Array.from({ length: count }, (_, i) => i / count)])].sort((a, b) => a - b);
  const outlines = lines.map(({ at }) => us.map(at) as unknown as Corner[]);
  return outlines.slice(1).reduce((sum, next, k) => {
    const last = outlines[k]!;
    const middle = next.map(([x, y], i): Corner => [(x + last[i]![0]) / 2, (y + last[i]![1]) / 2]);
    return sum + (gap / 6) * (signedArea(last) + 4 * signedArea(middle) + signedArea(next));
  }, 0);
}

// -------------------------------------------------------------------- tube

/** A round tube about a curve. Its rings are carried along without turning about the curve, so that it doesn’t twist. */
function tubed({ radius }: FormSizes, [path]: FormPath[]): Made {
  const ts = placesAlong(path!, 160);
  const at = pointsOf(path!);
  const all = ts.map((t): Vector => { const [x, y, z] = at(t); return [x!, y!, z ?? 0]; });
  const isRound = isLoop(all);
  const middle = all.filter((p, i) => i === 0 || size(subtract(p, all[i - 1]!)) > 1e-12);
  if (isRound) middle.splice(-1, 1, middle[0]!);
  const n = middle.length;
  const ways = middle.map((_, i) => {
    const [before, after] = isRound ? [middle.at(i === 0 ? -2 : i - 1)!, middle[i === n - 1 ? 1 : i + 1]!] : [middle[Math.max(0, i - 1)]!, middle[Math.min(n - 1, i + 1)]!];
    return unit(subtract(after, before));
  });
  const least = [0, 1, 2].reduce((a, b) => (Math.abs(ways[0]![b]!) < Math.abs(ways[0]![a]!) ? b : a), 0);
  let across = unit(cross(ways[0]!, [0, 1, 2].map((i) => (i === least ? 1 : 0)) as Vector));
  const frames = ways.map((way) => {
    across = unit(subtract(across, scaled(way, dot(across, way))));
    return across;
  });
  // A closed curve comes back turned a little. That is spread out along it, so that the ends meet.
  const off = isRound ? Math.atan2(dot(cross(frames.at(-1)!, frames[0]!), ways[0]!), dot(frames.at(-1)!, frames[0]!)) : 0;
  const rings = middle.map((p, i) => {
    const [u, v] = [frames[i]!, cross(ways[i]!, frames[i]!)];
    return Array.from({ length: ROUND }, (_, k): Vector => {
      const s = (2 * Math.PI * k) / ROUND + (off * i) / (n - 1);
      return add(p, add(scaled(u, radius * Math.cos(s)), scaled(v, radius * Math.sin(s))));
    });
  });
  const { points, triangles } = between(rings, true);
  if (!isRound) {
    const disc = Array.from({ length: ROUND }, (_, k): Corner => [Math.cos((2 * Math.PI * k) / ROUND), Math.sin((2 * Math.PI * k) / ROUND)]);
    capped(rings, [disc, disc], triangles);
  }
  const long = lengthOf(path!);
  // Tighter than its own radius, the inside of a bend folds over.
  const isTight = sharpest(path!) * radius > 1;
  return {
    mesh: welded(points, triangles, some(rings, 24).map((ring) => [...ring, ring[0]!]), true),
    measures: isTight ? [] : [{ name: "Volume", symbol: "V", value: Math.PI * radius * radius * long }, { name: "Surface area", symbol: "S", value: 2 * Math.PI * radius * (long + (isRound ? 0 : radius)) }],
    note: isTight ? "It bends more tightly than its own radius somewhere, so it folds over itself and no volume is given." : null,
  };
}
/**
 * The greatest curvature, judged by the circle through three places a two
 * hundredth of the way apart. Nearer together, the rounding of the numbers in a
 * spline would pass for bends. At a corner it is as great as that lets it be.
 */
export function sharpest(path: FormPath): number {
  const at = pointsOf(path);
  const full = (t: number): Vector => { const [x, y, z] = at(t); return [x!, y!, z ?? 0]; };
  const h = (path.to - path.from) / 200;
  const bend = (a: Vector, b: Vector, c: Vector) => {
    const [u, v] = [subtract(b, a), subtract(c, b)];
    const area = size(cross(u, v));
    const sides = size(u) * size(v) * size(subtract(c, a));
    return sides > 0 ? (2 * area) / sides : 0;
  };
  let most = 0;
  for (const t of placesAlong(path, 300)) if (t - h >= path.from && t + h <= path.to) most = Math.max(most, bend(full(t - h), full(t), full(t + h)));
  return most;
}
