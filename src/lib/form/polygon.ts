/** Flat outlines as lists of corners, without the first one again at the end. */
export type Corner = readonly [number, number];

/** The area inside, above zero if the corners run anticlockwise. */
export const signedArea = (outline: readonly Corner[]): number =>
  outline.reduce((sum, [x, y], i) => { const [u, v] = outline[(i + 1) % outline.length]!; return sum + (x * v - u * y) / 2; }, 0);

const side = (a: Corner, b: Corner, c: Corner) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

/** Whether an outline crosses itself, in which case it has no one inside. */
export function crossesItself(outline: readonly Corner[]): boolean {
  const n = outline.length;
  const span = Math.sqrt(Math.abs(signedArea(outline))) || 1;
  const least = span * span * 1e-9;
  for (let i = 0; i < n; i += 1) {
    const [a, b] = [outline[i]!, outline[(i + 1) % n]!];
    for (let j = i + 2; j < n; j += 1) {
      if (i === 0 && j === n - 1) continue;
      const [c, d] = [outline[j]!, outline[(j + 1) % n]!];
      const [p, q, r, s] = [side(a, b, c), side(a, b, d), side(c, d, a), side(c, d, b)];
      if (((p > least && q < -least) || (p < -least && q > least)) && ((r > least && s < -least) || (r < -least && s > least))) return true;
    }
  }
  return false;
}

/**
 * Fills an outline with triangles by cutting off one ear after another. It need
 * not be convex. Null if it can't be filled, as when it crosses itself.
 */
export function triangulated(outline: readonly Corner[]): [number, number, number][] | null {
  const turn = signedArea(outline) >= 0 ? 1 : -1;
  const least = Math.abs(signedArea(outline)) * 1e-12;
  const left = outline.map((_, i) => i);
  const triangles: [number, number, number][] = [];
  while (left.length > 3) {
    const ear = left.findIndex((at, i) => {
      const [before, after] = [left.at(i - 1)!, left[(i + 1) % left.length]!];
      const [a, b, c] = [outline[before]!, outline[at]!, outline[after]!];
      const bend = side(a, b, c) * turn;
      // A corner on a straight side goes without leaving anything uncovered.
      if (Math.abs(bend) <= least) return true;
      if (bend < 0) return false;
      return left.every((other) => {
        const p = outline[other]!;
        if (other === before || other === at || other === after) return true;
        const same = [a, b, c].some((q) => q[0] === p[0] && q[1] === p[1]);
        return same || !(side(a, b, p) * turn >= 0 && side(b, c, p) * turn >= 0 && side(c, a, p) * turn >= 0);
      });
    });
    if (ear < 0) return null;
    triangles.push([left.at(ear - 1)!, left[ear]!, left[(ear + 1) % left.length]!]);
    left.splice(ear, 1);
  }
  triangles.push([left[0]!, left[1]!, left[2]!]);
  return triangles;
}
