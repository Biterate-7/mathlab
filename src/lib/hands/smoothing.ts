import type { Point } from "./types";

/**
 * The One Euro filter (Casiez, Roussel and Vogel, 2012) on a point: heavy
 * smoothing while it is nearly still, hardly any while it moves quickly. That
 * removes tremor without adding lag to deliberate movement. The README says
 * what it was measured against.
 */
export interface Smoothing {
  /** Hertz. The lower, the steadier a still hand. */
  minCutoff: number;
  /** How much of the smoothing goes with each unit of speed. */
  beta: number;
}
const SPEED_CUTOFF = 1.5;
/** After a longer gap than this the old position says nothing about the new one. */
const LONGEST_GAP_MS = 400;
/**
 * How far, in palm lengths, a point can be from where it was heading and still
 * be believed at once: a fixed part and one for each second. No hand speeds up
 * faster than this, but a finger taken for its neighbour does.
 */
const LEAP = { at: 0.45, perSecond: 7 };

const weight = (cutoff: number, seconds: number) => {
  const reach = 2 * Math.PI * cutoff * seconds;
  return reach / (reach + 1);
};
const towards = (from: Point, to: Point, by: number): Point => ({ x: from.x + (to.x - from.x) * by, y: from.y + (to.y - from.y) * by, z: from.z + (to.z - from.z) * by });
const ahead = (from: Point, speed: Point, by: number): Point => ({ x: from.x + speed.x * by, y: from.y + speed.y * by, z: from.z + speed.z * by });

export class PointFilter {
  private value: Point | null = null;
  /** As reported last, and how fast that was moving: over the last step, and evened out. */
  private raw: Point = { x: 0, y: 0, z: 0 };
  private pace: Point = { x: 0, y: 0, z: 0 };
  private speed: Point = { x: 0, y: 0, z: 0 };
  private time = 0;
  /** A leap that isn't believed yet. */
  private doubted: Point | null = null;

  /** `unit` is the size of the hand, so that a distant hand is smoothed as a near one is. */
  next(raw: Point, time: number, unit: number, { minCutoff, beta }: Smoothing): Point {
    const seconds = (time - this.time) / 1000;
    if (!this.value || seconds <= 0 || time - this.time > LONGEST_GAP_MS) {
      // A repeated time carries no new information.
      if (this.value && seconds === 0) return this.value;
      this.start(raw, time);
      return this.value!;
    }
    const most = (LEAP.at + LEAP.perSecond * seconds) * unit;
    const isNear = (place: Point) => Math.hypot(raw.x - place.x, raw.y - place.y) <= most;
    if (!isNear(ahead(this.raw, this.pace, seconds))) {
      // One picture alone isn't believed. A second that agrees with it is: then the hand really is there.
      if (!this.doubted || !isNear(this.doubted)) {
        this.doubted = raw;
        return this.value;
      }
      this.start(raw, time);
      return this.value;
    }
    this.doubted = null;
    this.time = time;
    this.pace = ahead({ x: 0, y: 0, z: 0 }, { x: raw.x - this.raw.x, y: raw.y - this.raw.y, z: raw.z - this.raw.z }, 1 / seconds);
    this.raw = raw;
    this.speed = towards(this.speed, this.pace, weight(SPEED_CUTOFF, seconds));
    // Depth is the least certain number and never moves a graph, so it doesn't count towards the speed.
    const speed = Math.hypot(this.speed.x, this.speed.y) / unit;
    this.value = towards(this.value, raw, weight(minCutoff + beta * speed, seconds));
    return this.value;
  }

  private start(raw: Point, time: number): void {
    this.value = { ...raw };
    this.raw = raw;
    this.time = time;
    this.pace = this.speed = { x: 0, y: 0, z: 0 };
    this.doubted = null;
  }
}

/** What the hand is doing, for as much as it matters to how steady it has to be. */
export type Need = "fine" | "usual" | "broad";
/** Tremor shows in a drawn line and hardly at all in a graph that is being swung round, where any lag does. */
const NEEDS: Record<Need, number> = { fine: 0.75, usual: 1, broad: 1.5 };

/**
 * From the setting, 0 for none to 1 for the most, to the filter's own numbers.
 * A hand that is seen poorly shakes more, so it is steadied more: `trust` goes
 * from 0 to 1.
 */
export const smoothingFor = (amount: number, need: Need = "usual", trust = 1): Smoothing => ({
  minCutoff: 1.1 * 0.13 ** amount * (0.5 + 0.5 * trust),
  beta: 20 * 0.16 ** amount * NEEDS[need] * (0.4 + 0.6 * trust),
});
/** From how sure the tracker is of a hand to how far its place can be trusted. */
export const trustIn = (confidence: number): number => Math.min(1, Math.max(0, (confidence - 0.5) / 0.35));
