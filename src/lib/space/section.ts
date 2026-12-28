import type { Vector } from "@/lib/notebook/figures";
import type { Mesh } from "./geometry";

/** Where a surface meets a flat plane across one of the axes, as lines. */
export function crossSection(mesh: Mesh, axis: 0 | 1 | 2, at: number): Vector[][] {
  const pieces: [Vector, Vector][] = [];
  for (const triangle of mesh.triangles) {
    const corners = triangle.map((i) => mesh.points[i]!);
    const ends: Vector[] = [];
    corners.forEach((a, i) => {
      const b = corners[(i + 1) % 3]!;
      // A corner right on the plane counts as just above it, so that no line is found twice or missed.
      if (a[axis] >= at === b[axis] >= at) return;
      const t = (at - a[axis]) / (b[axis] - a[axis]);
      ends.push(a.map((v, k) => (k === axis ? at : v + (b[k]! - v) * t)) as Vector);
    });
    if (ends.length === 2) pieces.push(ends as [Vector, Vector]);
  }
  return joined(pieces);
}

/** Joins pieces that share an end into as few lines as possible. */
function joined(pieces: [Vector, Vector][]): Vector[][] {
  const name = (p: Vector) => p.map((v) => v.toFixed(7)).join();
  const ends = new Map<string, number[]>();
  pieces.forEach((piece, i) => piece.forEach((p) => ends.set(name(p), [...(ends.get(name(p)) ?? []), i])));
  const used = new Set<number>();
  /** Goes on from the end of a line for as long as there is something to go on to. */
  const follow = (line: Vector[]) => {
    for (;;) {
      const here = name(line.at(-1)!);
      const next = ends.get(here)!.find((i) => !used.has(i));
      if (next === undefined) return line;
      used.add(next);
      const [a, b] = pieces[next]!;
      line.push(name(a) === here ? b : a);
    }
  };
  return pieces.flatMap((piece, i) => {
    if (used.has(i)) return [];
    used.add(i);
    return [follow(follow([...piece]).reverse())];
  });
}
