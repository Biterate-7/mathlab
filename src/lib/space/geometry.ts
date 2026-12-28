import type { Shape, Solid, Vector } from "@/lib/notebook/figures";
import { topOf } from "@/lib/math/solids";

/**
 * Shapes as triangles, with nothing about how they are drawn. The vertical is
 * z. Triangles run anticlockwise seen from outside, so volumes can be checked
 * from the shape itself.
 */
export interface Mesh {
  points: Vector[];
  triangles: [number, number, number][];
  /** Lines across the shape that show how it curves. */
  wires: Vector[][];
}

export const add = (a: Vector, b: Vector): Vector => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const subtract = (a: Vector, b: Vector): Vector => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scaled = (a: Vector, k: number): Vector => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: Vector, b: Vector): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vector, b: Vector): Vector => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const size = (a: Vector): number => Math.hypot(...a);
export const unit = (a: Vector): Vector => {
  const length = size(a);
  return length > 0 ? scaled(a, 1 / length) : [0, 0, 0];
};
const between = (a: Vector, b: Vector, t: number): Vector => add(a, scaled(subtract(b, a), t));

const ROUND = 72;

/** Turns a profile of [radius, height] pairs, from the bottom up, about the vertical. */
export function turned(profile: [number, number][], segments = ROUND): Mesh {
  const points: Vector[] = [];
  const triangles: Mesh["triangles"] = [];
  const rings = profile.map(([r, z]) => {
    if (r <= 1e-12) return Array<number>(segments).fill(points.push([0, 0, z]) - 1);
    return Array.from({ length: segments }, (_, i) => {
      const t = (2 * Math.PI * i) / segments;
      return points.push([r * Math.cos(t), r * Math.sin(t), z]) - 1;
    });
  });
  for (let j = 0; j + 1 < rings.length; j += 1) {
    for (let i = 0; i < segments; i += 1) {
      const next = (i + 1) % segments;
      const [a, b, c, d] = [rings[j]![i]!, rings[j]![next]!, rings[j + 1]![next]!, rings[j + 1]![i]!];
      if (a !== b) triangles.push([a, b, c]);
      if (c !== d) triangles.push([a, c, d]);
    }
  }
  const around = profile.flatMap(([r], j) => {
    const every = Math.max(1, Math.round((profile.length - 1) / 8));
    return r > 1e-12 && j % every === 0 ? [[...rings[j]!, rings[j]![0]!].map((p) => points[p]!)] : [];
  });
  const along = Array.from({ length: 12 }, (_, i) => rings.map((ring) => points[ring[Math.round((i * segments) / 12)]!]!));
  return { points, triangles, wires: [...around, ...along] };
}

function box(l: number, w: number, h: number): Mesh {
  const [x, y, z] = [l / 2, w / 2, h / 2];
  const points: Vector[] = [[-x, -y, -z], [x, -y, -z], [x, y, -z], [-x, y, -z], [-x, -y, z], [x, -y, z], [x, y, z], [-x, y, z]];
  const faces = [[3, 2, 1, 0], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]] as const;
  return { points, triangles: faces.flatMap(([a, b, c, d]): Mesh["triangles"] => [[a, b, c], [a, c, d]]), wires: [] };
}

type Sizes = Pick<Solid, "shape" | "radius" | "height" | "width" | "length">;

/** A solid centred on the origin, with its base downwards. */
export function solidMesh(s: Sizes): Mesh {
  const h = s.height / 2;
  switch (s.shape) {
    case "cube": return box(s.width, s.width, s.width);
    case "cuboid": return box(s.length, s.width, s.height);
    case "sphere": {
      const rows = 36;
      return turned(Array.from({ length: rows + 1 }, (_, i): [number, number] => {
        const t = (Math.PI * i) / rows;
        return [i === 0 || i === rows ? 0 : s.radius * Math.sin(t), -s.radius * Math.cos(t)];
      }));
    }
    case "cylinder": return turned([[0, -h], [s.radius, -h], [s.radius, h], [0, h]]);
    case "cone": return turned([[0, -h], [s.radius, -h], [0, h]]);
    case "plane": {
      const [x, y] = [s.length / 2, s.width / 2];
      return { points: [[-x, -y, 0], [x, -y, 0], [x, y, 0], [-x, y, 0]], triangles: [[0, 1, 2], [0, 2, 3]], wires: [] };
    }
  }
}
/** How far the base of a solid is below its centre. */
export const baseBelow = (s: Omit<Sizes, "shape"> & { shape: Shape }): number => topOf(s) / 2;

/** Turns about x, then y, then z, in degrees, and then moves. */
export function placed(position: Vector, rotation: Vector): (p: Vector) => Vector {
  const [a, b, c] = rotation.map((d) => (d * Math.PI) / 180) as Vector;
  const [ca, sa, cb, sb, cc, sc] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b), Math.cos(c), Math.sin(c)];
  return ([x, y, z]) => {
    const [y1, z1] = [y * ca - z * sa, y * sa + z * ca];
    const [x2, z2] = [x * cb + z1 * sb, -x * sb + z1 * cb];
    return add([x2 * cc - y1 * sc, x2 * sc + y1 * cc, z2], position);
  };
}
export const mapped = (mesh: Mesh, move: (p: Vector) => Vector): Mesh => ({
  points: mesh.points.map(move), triangles: mesh.triangles, wires: mesh.wires.map((line) => line.map(move)),
});

export interface Cut {
  below: Mesh;
  above: Mesh;
  /** The outline of the cut, in order around it. */
  outline: Vector[];
  /** The cut face. */
  face: Mesh;
}

/** Cuts a closed convex shape across at a height, by intersecting its own triangles with the plane. */
export function cutAcross(whole: Mesh, height: number): Cut {
  // A corner a rounding error away from the cut is on it. Otherwise it leaves slivers.
  const near = 1e-9 * (1 + Math.max(...whole.points.map((p) => Math.abs(p[2]))));
  const mesh: Mesh = { ...whole, points: whole.points.map((p): Vector => (Math.abs(p[2] - height) < near ? [p[0], p[1], height] : p)) };
  const halves = [{ keep: (z: number) => z <= height }, { keep: (z: number) => z >= height }].map(({ keep }) => {
    const points: Vector[] = [];
    const triangles: Mesh["triangles"] = [];
    const seen = new Map<number | string, number>();
    const kept = (i: number) => {
      const known = seen.get(i);
      if (known !== undefined) return known;
      const at = points.push(mesh.points[i]!) - 1;
      seen.set(i, at);
      return at;
    };
    // Triangles on either side of an edge share the point where it is cut.
    const crossed = (i: number, j: number) => {
      const key = i < j ? `${i},${j}` : `${j},${i}`;
      const known = seen.get(key);
      if (known !== undefined) return known;
      const [p, q] = [mesh.points[i]!, mesh.points[j]!];
      const at = points.push(between(p, q, (height - p[2]) / (q[2] - p[2]))) - 1;
      seen.set(key, at);
      return at;
    };
    for (const triangle of mesh.triangles) {
      if (triangle.every((i) => mesh.points[i]![2] === height)) continue;
      const polygon: number[] = [];
      for (let e = 0; e < 3; e += 1) {
        const [i, j] = [triangle[e]!, triangle[(e + 1) % 3]!];
        const [p, q] = [mesh.points[i]!, mesh.points[j]!];
        if (keep(p[2])) polygon.push(kept(i));
        if ((p[2] < height && q[2] > height) || (p[2] > height && q[2] < height)) polygon.push(crossed(i, j));
      }
      for (let k = 1; k + 1 < polygon.length; k += 1) triangles.push([polygon[0]!, polygon[k]!, polygon[k + 1]!]);
    }
    return { points, triangles, wires: mesh.wires.flatMap((line) => clipLine(line, height, keep)) };
  });
  const crossings: Vector[] = [];
  for (const triangle of mesh.triangles) {
    for (let e = 0; e < 3; e += 1) {
      const [p, q] = [mesh.points[triangle[e]!]!, mesh.points[triangle[(e + 1) % 3]!]!];
      if (p[2] === height) crossings.push(p);
      else if (p[2] < height && q[2] > height) crossings.push(between(p, q, (height - p[2]) / (q[2] - p[2])));
    }
  }
  const outline = around(crossings);
  return { below: halves[0]!, above: halves[1]!, outline, face: filled(outline) };
}

function clipLine(line: Vector[], height: number, keep: (z: number) => boolean): Vector[][] {
  const parts: Vector[][] = [];
  let part: Vector[] = [];
  line.forEach((p, i) => {
    const before = line[i - 1];
    if (before && keep(before[2]) !== keep(p[2])) {
      const at = between(before, p, (height - before[2]) / (p[2] - before[2]));
      if (keep(p[2])) part = [at];
      else {
        parts.push([...part, at]);
        part = [];
      }
    }
    if (keep(p[2])) part.push(p);
  });
  if (part.length > 1) parts.push(part);
  return parts;
}

/** Puts the corners of a convex outline in order, without repeats or points along a straight side. */
function around(points: Vector[]): Vector[] {
  if (points.length < 3) return [];
  const middle = scaled(points.reduce(add, [0, 0, 0]), 1 / points.length);
  const reach = Math.max(...points.map((p) => size(subtract(p, middle))));
  if (reach < 1e-9) return [];
  const angle = (p: Vector) => Math.atan2(p[1] - middle[1], p[0] - middle[0]);
  const ordered = points
    .toSorted((p, q) => angle(p) - angle(q))
    .filter((p, i, all) => i === 0 || size(subtract(p, all[i - 1]!)) > reach * 1e-7);
  if (ordered.length > 1 && size(subtract(ordered[0]!, ordered.at(-1)!)) <= reach * 1e-7) ordered.pop();
  return ordered.filter((p, i) => {
    const [before, after] = [ordered.at(i - 1)!, ordered[(i + 1) % ordered.length]!];
    return size(cross(subtract(p, before), subtract(after, p))) > reach * reach * 1e-9;
  });
}
/** A flat convex face over an outline. */
export const filled = (outline: Vector[]): Mesh => ({
  points: outline,
  triangles: Array.from({ length: Math.max(0, outline.length - 2) }, (_, i) => [0, i + 1, i + 2]),
  wires: [],
});

/** Edges where a shape turns sharply. A smooth shape has none. */
export function creases(mesh: Mesh, angle = 32): Vector[][] {
  const normals = mesh.triangles.map(([a, b, c]) => unit(cross(subtract(mesh.points[b]!, mesh.points[a]!), subtract(mesh.points[c]!, mesh.points[a]!))));
  // Two numbers as one, since this runs with every step of a drag and text would be slow.
  const many = mesh.points.length;
  const sides = new Map<number, number>();
  const found: Vector[][] = [];
  const limit = Math.cos((angle * Math.PI) / 180);
  mesh.triangles.forEach((triangle, t) => {
    for (let e = 0; e < 3; e += 1) {
      const [i, j] = [triangle[e]!, triangle[(e + 1) % 3]!];
      const other = sides.get(j * many + i);
      if (other === undefined) sides.set(i * many + j, t);
      else {
        sides.delete(j * many + i);
        if (dot(normals[t]!, normals[other]!) < limit) found.push([mesh.points[i]!, mesh.points[j]!]);
      }
    }
  });
  // A side with nothing on its other side is a rim.
  for (const key of sides.keys()) {
    const [i, j] = [Math.floor(key / many), key % many];
    found.push([mesh.points[i]!, mesh.points[j]!]);
  }
  return found;
}

/** The volume a closed shape encloses, by the divergence theorem. */
export const enclosed = (mesh: Mesh): number =>
  mesh.triangles.reduce((sum, [a, b, c]) => sum + dot(mesh.points[a]!, cross(mesh.points[b]!, mesh.points[c]!)) / 6, 0);
export const areaOf = (mesh: Mesh): number =>
  mesh.triangles.reduce((sum, [a, b, c]) => sum + size(cross(subtract(mesh.points[b]!, mesh.points[a]!), subtract(mesh.points[c]!, mesh.points[a]!))) / 2, 0);

// -------------------------------------------------------------- revolution

/** Shows a mathematical point (x, y, z) with y upwards, as in a flat graph. */
export const upright = ([x, y, z]: Vector): Vector => [x, -z, y];
/** And back: what a place in the scene is called on axes with y upwards. */
export const asDrawn = ([x, y, z]: Vector): Vector => [x, z === 0 ? 0 : z, y === 0 ? 0 : -y];

/**
 * The region between y = f(x) and the x-axis, turned about an axis through an
 * angle in degrees. A part turn is closed by the region itself at both ends.
 */
export function revolved(f: (x: number) => number, low: number, high: number, axis: "x" | "y", angle: number): Mesh {
  const steps = 72;
  const full = angle >= 360;
  const segments = Math.max(2, Math.ceil((ROUND * Math.min(angle, 360)) / 360));
  const xs = Array.from({ length: steps + 1 }, (_, i) => low + ((high - low) * i) / steps);
  const heights = xs.map((x) => (Number.isFinite(f(x)) ? f(x) : 0));
  // Up one side of the region and back along the axis, as a closed loop.
  const loop: [number, number][] = [...xs.map((x, i): [number, number] => [x, heights[i]!]), ...xs.toReversed().map((x): [number, number] => [x, 0])];
  const points: Vector[] = [];
  const triangles: Mesh["triangles"] = [];
  const turn = ([x, y]: [number, number], t: number): Vector =>
    axis === "x" ? [x, y * Math.cos(t), y * Math.sin(t)] : [x * Math.cos(t), y, -x * Math.sin(t)];
  const count = full ? segments : segments + 1;
  for (let j = 0; j < count; j += 1) {
    const t = ((Math.min(angle, 360) / segments) * j * Math.PI) / 180;
    for (const p of loop) points.push(turn(p, t));
  }
  const n = loop.length;
  // Turning leaves a point on the axis where it is, so every step shares it.
  const still = loop.map(([x, y]) => Math.abs(axis === "x" ? y : x) < 1e-12);
  const at = (j: number, i: number) => (still[i % n] ? 0 : (j % count) * n) + (i % n);
  for (let j = 0; j < segments; j += 1) {
    for (let i = 0; i < n; i += 1) {
      const quad = [at(j, i), at(j, i + 1), at(j + 1, i + 1), at(j + 1, i)] as const;
      for (const triangle of [[quad[0], quad[1], quad[2]], [quad[0], quad[2], quad[3]]] as Mesh["triangles"]) {
        const [a, b, c] = triangle.map((p) => points[p]!) as [Vector, Vector, Vector];
        // Points on the axis don't move, which leaves triangles with no area.
        if (size(cross(subtract(b, a), subtract(c, a))) > 1e-14) triangles.push(triangle);
      }
    }
  }
  if (!full) {
    for (const [j, flip] of [[0, true], [segments, false]] as const) {
      for (let i = 0; i < steps; i += 1) {
        const [a, b, c, d] = [at(j, i), at(j, i + 1), at(j, n - 2 - i), at(j, n - 1 - i)];
        triangles.push(...((flip ? [[a, c, b], [a, d, c]] : [[a, b, c], [a, c, d]]) as Mesh["triangles"]));
      }
    }
  }
  const turns = Array.from({ length: 13 }, (_, k) => ((Math.min(angle, 360) * k) / 12) * (Math.PI / 180));
  const wires = [
    ...turns.slice(0, full ? 12 : 13).map((t) => xs.map((x, i) => turn([x, heights[i]!], t))),
    ...[0, 1, 2, 3, 4, 5, 6].map((k) => Math.round((k * steps) / 6)).map((i) => Array.from({ length: 49 }, (_, k) => turn([xs[i]!, heights[i]!], ((Math.min(angle, 360) * k) / 48) * (Math.PI / 180)))),
  ];
  // A positive turn carries the region towards the viewer about x, but away about y.
  const outward = axis === "y" ? triangles : triangles.map(([a, b, c]): [number, number, number] => [a, c, b]);
  return { points: points.map(upright), triangles: outward, wires: wires.map((line) => line.map(upright)) };
}

/** What one slice of the region sweeps out: a disc across the x-axis, or a shell round the y-axis. */
export function sweptSlice(height: number, x: number, axis: "x" | "y", angle: number): Mesh {
  const segments = Math.max(2, Math.ceil((ROUND * angle) / 360));
  const turns = Array.from({ length: segments + 1 }, (_, i) => (((angle / segments) * i) * Math.PI) / 180);
  if (axis === "x") {
    const rim = turns.map((t): Vector => upright([x, height * Math.cos(t), height * Math.sin(t)]));
    return { points: [upright([x, 0, 0]), ...rim], triangles: rim.slice(1).map((_, i) => [0, i + 1, i + 2]), wires: [rim] };
  }
  const [bottom, top] = [0, height].map((y) => turns.map((t): Vector => upright([x * Math.cos(t), y, -x * Math.sin(t)]))) as [Vector[], Vector[]];
  const n = turns.length;
  return {
    points: [...bottom, ...top],
    triangles: turns.slice(1).flatMap((_, i): Mesh["triangles"] => [[i, i + 1, n + i + 1], [i, n + i + 1, n + i]]),
    wires: [bottom, top],
  };
}

// ----------------------------------------------------------------- surface

export interface SurfaceMesh extends Mesh {
  /** Heights shown, after leaving out runaway values near a pole. */
  low: number;
  high: number;
  /** True when some heights were left out. */
  cropped: boolean;
}

/** z = f(x, y) over a rectangle. Squares where f has no value are left open. */
export function surfaceMesh(f: (x: number, y: number) => number, [x0, x1]: [number, number], [y0, y1]: [number, number], cells = 56): SurfaceMesh | null {
  const grid = Array.from({ length: cells + 1 }, (_, j) => Array.from({ length: cells + 1 }, (_, i) => f(x0 + ((x1 - x0) * i) / cells, y0 + ((y1 - y0) * j) / cells)));
  const values = grid.flat().filter(Number.isFinite).sort((a, b) => a - b);
  if (values.length < 3) return null;
  const at = (q: number) => values[Math.round((values.length - 1) * q)]!;
  let [low, high] = [values[0]!, values.at(-1)!];
  const [inner, outer] = [at(0.05), at(0.95)];
  // Only a real spike is cropped: more than ten times beyond where nearly all values lie.
  const spread = outer - inner;
  const cropped = spread > 0 && (high - outer > spread * 10 || inner - low > spread * 10);
  if (cropped) [low, high] = [Math.max(low, inner - spread), Math.min(high, outer + spread)];
  const points: Vector[] = [];
  const index = grid.map((row, j) => row.map((z, i) => (Number.isFinite(z) && z >= low && z <= high ? points.push([x0 + ((x1 - x0) * i) / cells, y0 + ((y1 - y0) * j) / cells, z]) - 1 : -1)));
  const triangles: Mesh["triangles"] = [];
  for (let j = 0; j < cells; j += 1) {
    for (let i = 0; i < cells; i += 1) {
      const [a, b, c, d] = [index[j]![i]!, index[j]![i + 1]!, index[j + 1]![i + 1]!, index[j + 1]![i]!];
      if (a >= 0 && b >= 0 && c >= 0) triangles.push([a, b, c]);
      if (a >= 0 && c >= 0 && d >= 0) triangles.push([a, c, d]);
    }
  }
  const every = Math.max(1, Math.round(cells / 14));
  const wires: Vector[][] = [];
  const trail = (cellsOf: number[]) => {
    let line: Vector[] = [];
    for (const p of [...cellsOf, -1]) {
      if (p >= 0) line.push(points[p]!);
      else {
        if (line.length > 1) wires.push(line);
        line = [];
      }
    }
  };
  for (let k = 0; k <= cells; k += every) {
    trail(index[k]!);
    trail(index.map((row) => row[k]!));
  }
  return { points, triangles, wires, low, high, cropped };
}
