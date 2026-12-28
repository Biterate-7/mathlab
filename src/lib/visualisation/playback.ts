import { create } from "zustand";
import { topOf } from "@/lib/math/solids";
import type { Figure } from "@/lib/notebook/figures";

/**
 * Playing a figure through time. What plays is one number, and `atMoment` says
 * what the figure looks like at that number, so an animation only ever passes
 * through states a person could set by hand.
 */
export interface Track {
  from: number;
  to: number;
  /** Units a second. */
  rate: number;
}

export function trackOf(figure: Figure): Track | null {
  switch (figure.kind) {
    case "summation": {
      const count = figure.to - figure.from + 1;
      const at = figure.shown ?? count;
      return { from: at >= count ? 0 : at, to: count, rate: figure.speed };
    }
    case "area":
      // Doubling the strips each second shows the sum closing in.
      return figure.method === "none" || figure.strips < 2 ? null : { from: 0, to: Math.log2(figure.strips), rate: 1 };
    case "solid": {
      const top = topOf(figure);
      return figure.section === null || top <= 0 ? null : { from: 0, to: top, rate: top / 5 };
    }
    case "revolution":
      return { from: 0, to: 360, rate: 72 };
    case "form":
      return figure.made === "revolve" ? { from: 0, to: 360, rate: 72 } : null;
    case "surface":
      return null;
  }
}

/** The figure at one moment of its track. */
export function atMoment(figure: Figure, value: number): Figure {
  switch (figure.kind) {
    case "summation": return { ...figure, shown: value };
    case "area": return { ...figure, strips: Math.max(1, Math.round(2 ** value)) };
    case "solid": return { ...figure, section: value };
    case "revolution": return { ...figure, angle: value };
    case "form": return { ...figure, angle: value };
    case "surface": return figure;
  }
}

/** What to keep when playing stops partway. A half-added term is left out again. */
export function settle(figure: Figure, value: number): Figure {
  const at = atMoment(figure, value);
  if (at.kind === "summation") {
    const done = Math.floor((at.shown ?? 0) + 1e-9);
    return { ...at, shown: done >= at.to - at.from + 1 ? null : done };
  }
  if (at.kind === "solid") return { ...at, section: Number(value.toPrecision(3)) };
  if (at.kind === "revolution" || at.kind === "form") return { ...at, angle: Math.round(value) };
  return at;
}

// ------------------------------------------------------------------ clock

export interface Clock {
  request(callback: (time: number) => void): number;
  cancel(handle: number): void;
}
const browserClock: Clock = { request: (callback) => requestAnimationFrame(callback), cancel: (handle) => cancelAnimationFrame(handle) };

interface Run extends Track {
  value: number;
  /** For people who ask for less motion, the picture changes in steps. */
  calm: boolean;
  since: number;
  onEnd(): void;
}

export const usePlayback = create<Record<string, number>>(() => ({}));

/** One clock for every figure on the page. It stops when nothing is playing. */
export class Player {
  private readonly runs = new Map<string, Run>();
  private handle: number | null = null;
  private last: number | null = null;

  constructor(private readonly clock: Clock = browserClock) {}

  play(id: string, track: Track, options: { calm?: boolean; onEnd?(): void } = {}): void {
    this.runs.set(id, { ...track, value: track.from, calm: options.calm ?? false, since: 0, onEnd: options.onEnd ?? (() => {}) });
    usePlayback.setState({ [id]: track.from });
    this.handle ??= this.clock.request(this.tick);
  }
  isPlaying(id: string): boolean {
    return this.runs.has(id);
  }
  get active(): number {
    return this.runs.size;
  }

  /** Stops, and returns the number it had reached. */
  stop(id: string): number | null {
    const run = this.runs.get(id);
    if (!run) return null;
    this.runs.delete(id);
    usePlayback.setState((all) => {
      const { [id]: _, ...rest } = all;
      return rest;
    }, true);
    if (this.runs.size === 0 && this.handle !== null) {
      this.clock.cancel(this.handle);
      this.handle = null;
      this.last = null;
    }
    return run.value;
  }

  private readonly tick = (time: number): void => {
    // A tab that was in the background doesn't leap ahead when it returns.
    const elapsed = this.last === null ? 0 : Math.min(0.1, (time - this.last) / 1000);
    this.last = time;
    const ended: Run[] = [];
    const next: Record<string, number> = {};
    for (const [id, run] of this.runs) {
      run.value = Math.min(run.to, run.value + run.rate * elapsed);
      run.since += elapsed;
      if (run.value >= run.to) {
        this.stop(id);
        ended.push(run);
      } else if (!run.calm || run.since >= 0.5) {
        run.since = 0;
        next[id] = run.value;
      }
    }
    if (Object.keys(next).length > 0) usePlayback.setState(next);
    this.handle = this.runs.size > 0 ? this.clock.request(this.tick) : null;
    if (this.handle === null) this.last = null;
    for (const run of ended) run.onEnd();
  };
}
export const player = new Player();
