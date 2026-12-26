import type { Point } from "./types";

/**
 * The One Euro filter (Casiez, Roussel and Vogel, 2012) on a point: heavy
 * smoothing while it is nearly still, hardly any while it moves quickly. That
 * removes tremor without adding lag to deliberate movement.
 */
export interface Smoothing {
  /** Hertz. The lower, the steadier a still hand. */
  minCutoff: number;
  /** How much of the smoothing goes with each unit of speed. */
  beta: number;
}
const SPEED_CUTOFF = 1;
/** After a longer gap than this the old position says nothing about the new one. */
const LONGEST_GAP_MS = 400;

const weight = (cutoff: number, seconds: number) => {
  const reach = 2 * Math.PI * cutoff * seconds;
  return reach / (reach + 1);
};

export class PointFilter {
  private value: Point | null = null;
  private speed: Point = { x: 0, y: 0, z: 0 };
  private time = 0;

  /** `unit` is the size of the hand, so that a distant hand is smoothed as a near one is. */
  next(raw: Point, time: number, unit: number, { minCutoff, beta }: Smoothing): Point {
    const seconds = (time - this.time) / 1000;
    if (!this.value || seconds <= 0 || time - this.time > LONGEST_GAP_MS) {
      // A repeated time carries no new information.
      if (this.value && seconds === 0) return this.value;
      this.value = { ...raw };
      this.speed = { x: 0, y: 0, z: 0 };
      this.time = time;
      return this.value;
    }
    const { value, speed } = this;
    const s = weight(SPEED_CUTOFF, seconds);
    const towards = (from: number, to: number, by: number) => from + (to - from) * by;
    this.speed = {
      x: towards(speed.x, (raw.x - value.x) / seconds / unit, s),
      y: towards(speed.y, (raw.y - value.y) / seconds / unit, s),
      z: towards(speed.z, (raw.z - value.z) / seconds / unit, s),
    };
    // Depth is the least certain number and never moves a graph, so it doesn't count towards the speed.
    const by = weight(minCutoff + beta * Math.hypot(this.speed.x, this.speed.y), seconds);
    this.value = { x: towards(value.x, raw.x, by), y: towards(value.y, raw.y, by), z: towards(value.z, raw.z, by) };
    this.time = time;
    return this.value;
  }
}

/** From the setting, 0 for none to 1 for the most, to the filter's own numbers. */
export const smoothingFor = (amount: number): Smoothing => ({ minCutoff: 3.4 * 0.11 ** amount, beta: 2.4 - 1.5 * amount });
