import type { Delegate } from "./recognizer";

/** Decides how often to look for hands, so that a slow computer keeps drawing graphs smoothly. */
const WINDOW = 24;
/** Very slow pictures give themselves away sooner than that, but not in the first moments, when any computer is busy starting up. */
const FEWEST = 10;
const LONG_ENOUGH_MS = 5000;
const FASTEST_MS = 1000 / 31;
/** Slower than this for each picture is worth trying the other way of working. */
const SLUGGISH_MS = 60;
/** Fewer pictures than these a second feel late, and then can't be steered with at all. */
const LATE_FPS = 13;
const FEWEST_FPS = 5;

export type Verdict = "good" | "late" | "hopeless";

export class Pace {
  private times: number[] = [];
  private readonly medians = new Map<Delegate, number>();

  /** Notes how long a picture took. Returns the way of working to change to, if it is worth it. */
  record(took: number, delegate: Delegate): Delegate | null {
    if (!Number.isFinite(took) || took <= 0) return null;
    this.times.push(took);
    if (this.times.length > WINDOW) this.times.shift();
    if (!this.knows) return null;
    const median = this.typical;
    const other: Delegate = delegate === "GPU" ? "CPU" : "GPU";
    const known = this.medians.get(other);
    this.medians.set(delegate, median);
    // The graphics card is always tried first, so a slow processor has nothing left to change to but back.
    if (median < SLUGGISH_MS || (delegate === "CPU" && known === undefined)) return null;
    if (known !== undefined && known >= median * 0.8) return null;
    this.times = [];
    return other;
  }

  /** The least time to leave between pictures. Some of each interval is kept free for the rest of the computer. */
  get interval(): number {
    return this.times.length < 4 ? FASTEST_MS : Math.max(FASTEST_MS, this.typical * 1.15);
  }

  get verdict(): Verdict {
    if (!this.knows) return "good";
    const fps = 1000 / this.interval;
    return fps < FEWEST_FPS ? "hopeless" : fps < LATE_FPS ? "late" : "good";
  }

  private get knows(): boolean {
    return this.times.length >= WINDOW || (this.times.length >= FEWEST && this.times.reduce((sum, t) => sum + t, 0) >= LONG_ENOUGH_MS);
  }

  private get typical(): number {
    const sorted = [...this.times].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)] ?? 0;
  }
}
