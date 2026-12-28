import type { Features } from "./features";

/** Shapes a hand can make that mean something. `none` is every other shape, and never does anything. */
export type Pose = "none" | "point" | "two" | "pinch" | "rotate" | "palm" | "fist";

export interface PoseLimits {
  /** Fingertips closer than this, in palm lengths, are pinching. */
  pinch: number;
  /** Fingertips further apart than this have let go. */
  release?: number;
}

/** However loosely someone pinches, it ends by the time the tips are this many times further apart than where one can begin. */
export const PINCH_RELEASE = 1.28;
/**
 * In palm lengths. The model puts touching tips up to 0.17 further apart from one
 * moment to the next while a hand starts to move, and that isn't letting go.
 */
const OPENED_BY = 0.18;
/**
 * Where a pinch ends, given how tight it has been. Someone who held on tightly
 * has let go when the tips are apart at all, even if the hand then goes limp
 * with finger and thumb still near each other.
 */
export const releaseOf = (pinch: number, tightest: number): number => Math.min(pinch * PINCH_RELEASE, Math.max(pinch, tightest + OPENED_BY));

/**
 * Names a hand's shape. A shape already held is given more room than a new one,
 * so that a hand on the border doesn't flicker between two. The numbers come
 * from what the model reports for posed hands: see `tests/hands/recorded.json`.
 */
export function classifyPose(f: Features, held: Pose, limits: PoseLimits): Pose {
  const { index, middle, ring, little, thumb } = f.extension;
  const was = (...poses: Pose[]) => poses.includes(held);
  const out = (extension: number, already: boolean) => extension > (already ? 0.42 : 0.6);
  const folded = (extension: number, already: boolean) => extension < (already ? 0.52 : 0.35);

  // In a fist the thumb rests on the folded fingers, which brings the same tips together as a pinch does.
  const pinching = was("pinch");
  if (f.pinch < (pinching ? (limits.release ?? limits.pinch * PINCH_RELEASE) : limits.pinch) && f.pinchDepth < (pinching ? 1 : 0.75) && index > (pinching ? 0.08 : 0.2)) return "pinch";

  const fist = was("fist");
  if (index < (fist ? 0.3 : 0.15) && [middle, ring, little].every((e) => folded(e, fist)) && f.openness < (fist ? 0.35 : 0.22)) return "fist";

  const curled = (already: boolean) => folded(ring, already) && folded(little, already);
  if (out(index, was("point", "rotate")) && folded(middle, was("point", "rotate")) && curled(was("point", "rotate"))) {
    return thumb > (was("rotate") ? 0.4 : 0.5) ? "rotate" : "point";
  }
  if (out(index, was("two")) && out(middle, was("two")) && curled(was("two"))) return "two";

  const palm = was("palm");
  if (Math.min(index, middle, ring, little) > (palm ? 0.65 : 0.8) && thumb > (palm ? 0.25 : 0.4) && f.facing > (palm ? 0.35 : 0.5) && f.pinch > 0.7) return "palm";
  return "none";
}
