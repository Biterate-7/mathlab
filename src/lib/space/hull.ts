import type { Spot } from "@/lib/editing/handles";

/** Pixels to something the pointer is right on. Never quite nothing, so that whatever lies on it can still be meant instead. */
export const INSIDE = 5;

/** The outline of a solid without hollows, as it is seen: the smallest shape without dents round all of its corners. */
export function hull(spots: Spot[]): { outline: Spot[]; /** Pixels to it, or a few inside it. */ distance(at: Spot): number } {
  const sorted = [...spots].sort((a, b) => a.left - b.left || a.top - b.top);
  const turn = (a: Spot, b: Spot, c: Spot) => (b.left - a.left) * (c.top - a.top) - (b.top - a.top) * (c.left - a.left);
  const half = (points: Spot[]) => {
    const kept: Spot[] = [];
    for (const p of points) {
      while (kept.length > 1 && turn(kept.at(-2)!, kept.at(-1)!, p) <= 0) kept.pop();
      kept.push(p);
    }
    return kept.slice(0, -1);
  };
  const outline = [...half(sorted), ...half(sorted.toReversed())];
  return {
    outline,
    distance(at) {
      let [outside, least] = [outline.length < 3, Infinity];
      outline.forEach((a, i) => {
        const b = outline[(i + 1) % outline.length]!;
        if (turn(a, b, at) < 0) outside = true;
        const [dx, dy] = [b.left - a.left, b.top - a.top];
        const t = Math.min(1, Math.max(0, ((at.left - a.left) * dx + (at.top - a.top) * dy) / (dx * dx + dy * dy || 1)));
        least = Math.min(least, Math.hypot(at.left - a.left - dx * t, at.top - a.top - dy * t));
      });
      return outside ? least + INSIDE : INSIDE;
    },
  };
}
