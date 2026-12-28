import type { Stroke } from "@/lib/sketch/stroke";

/** Numbers that look random and are the same every time. */
export function randomness(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Hand {
  seed?: number;
  /** Pixels a finger wavers by, quickly and slowly. */
  tremble?: number;
  drift?: number;
  pictures?: number;
}
/** How a graph 800 by 600 pixels shows −10 to 10 across: units to a pixel. */
export const UNIT = [0.025, 0.025];

/**
 * A curve as a finger would draw it in front of a camera: about thirty places a
 * second, slower at the ends, trembling, and wandering a little off the line.
 */
export function drawn(at: (t: number) => number[], from: number, to: number, { seed = 1, tremble = 1.2, drift = 2.5, pictures = 90 }: Hand = {}, unit = UNIT): Stroke {
  const random = randomness(seed);
  const normal = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
  const wander = unit.map(() => ({ phase: random() * 6.28, speed: 1 + random() * 1.5 }));
  return Array.from({ length: pictures }, (_, i) => {
    const share = i / (pictures - 1);
    const eased = share + (Math.sin(2 * Math.PI * share) * -0.6) / (2 * Math.PI);
    return at(from + (to - from) * eased).map((v, axis) => v + unit[axis]! * (normal() * tremble + Math.sin(wander[axis]!.phase + wander[axis]!.speed * share * 6.28) * drift));
  });
}
export const graphOf = (f: (x: number) => number) => (x: number) => [x, f(x)];
