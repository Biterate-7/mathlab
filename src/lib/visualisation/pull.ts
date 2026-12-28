import type { Spot } from "@/lib/hands/types";
import type { Vector } from "@/lib/notebook/figures";
import { add, dot, scaled, unit } from "@/lib/space/geometry";
import type { Sight } from "@/lib/space/sight";

/** A hand is rarely quite on what it takes hold of. The two keep their distance, so that nothing jumps when it is taken. */
export const pulledFrom = (place: Spot, from: Spot) => (to: Spot): Spot => ({ left: place.left + to.left - from.left, top: place.top + to.top - from.top });

/** Two hands count as pulling along a line if they lie within about 37° of it. */
const ALIGNED = 0.8;
/** A direction seen shorter than this, beside its real length, points too nearly at the viewer to be pulled along. */
const SHORTEST = 0.3;

/** How well the line from one hand to the other lies along a direction in space, as it is seen. */
function alignment(sight: Sight, [a, b]: Hands, through: Vector, way: Vector): number {
  const apart = Math.hypot(b.left - a.left, b.top - a.top);
  const [p, q] = [sight.spot(through), sight.spot(add(through, scaled(way, sight.unitAt(through) * 60)))];
  const long = Math.hypot(q.left - p.left, q.top - p.top);
  return apart < 1 || long < 60 * SHORTEST ? 0 : Math.abs((q.left - p.left) * (b.left - a.left) + (q.top - p.top) * (b.top - a.top)) / (long * apart);
}

/** Which of several directions two hands pull along. Null if they lie between two of them, which means every way at once. */
export function pulledAlong<T>(sight: Sight, hands: Hands, through: Vector, ways: { what: T; way: Vector }[]): T | null {
  const [first, second] = ways.map(({ what, way }) => ({ what, along: alignment(sight, hands, through, way) })).sort((a, b) => b.along - a.along);
  return first && first.along > ALIGNED && !(second && first.along - second.along < 0.2) ? first.what : null;
}

/** The same for something round: along its axis, out from it, or null for both. */
export function pulledRound(sight: Sight, hands: Hands, through: Vector, axis: Vector): "along" | "out" | null {
  // Looking down the axis, every way across the picture is outwards.
  if (Math.abs(dot(unit(axis), sight.back)) > Math.sqrt(1 - SHORTEST ** 2)) return "out";
  const along = alignment(sight, hands, through, axis);
  return along > ALIGNED ? "along" : along < Math.sqrt(1 - ALIGNED ** 2) ? "out" : null;
}
export type Hands = readonly [Spot, Spot];
