import type { Motion } from "../project/model";

/** A slider on the move. */
export interface Runner {
  value: number;
  min: number;
  max: number;
  /** The distance between values, or 0 for a smooth run. */
  step: number;
  motion: Motion;
}
/** Ten seconds from one end to the other at normal speed. */
const SECONDS = 10;

/** Moves a slider on by some time. `way` is which way it is going, and `isOver` when it has run its course. */
export function advance(runner: Runner, way: 1 | -1, seconds: number): { value: number; way: 1 | -1; isOver: boolean } {
  const { value, min, max, motion } = runner;
  const width = max - min;
  if (!(width > 0) || !Number.isFinite(width)) return { value, way, isOver: true };
  const next = value + way * motion.speed * (width / SECONDS) * seconds;
  if (motion.mode === "forever") return { value: next, way, isOver: false };
  if (next >= min && next <= max) return { value: next, way, isOver: false };
  switch (motion.mode) {
    case "once": return { value: next > max ? max : min, way, isOver: true };
    case "loop": return { value: min + (((next - min) % width) + width) % width, way, isOver: false };
    case "bounce": {
      // Folded back at each end, however long the step was.
      const turned = (((next - min) % (2 * width)) + 2 * width) % (2 * width);
      const isBack = turned > width;
      return { value: min + (isBack ? 2 * width - turned : turned), way: (isBack ? -way : way) as 1 | -1, isOver: false };
    }
  }
}

/** The nearest value a slider with steps can stand on, without the crumbs that adding steps leaves. */
export function stepped(value: number, min: number, step: number): number {
  if (!(step > 0)) return Number(value.toPrecision(12));
  const start = Number.isFinite(min) ? min : 0;
  const places = Math.min(12, Math.max(decimals(step), decimals(start)));
  return Number((start + Math.round((value - start) / step) * step).toFixed(places));
}
const decimals = (v: number): number => {
  const text = v.toPrecision(12).replace(/0+$/, "");
  const [, tail = ""] = text.split(".");
  return /e/.test(text) ? 12 : tail.length;
};
/** Steps small enough to look smooth over a range: a two-hundredth of it, or finer, on round numbers. */
export function smoothStep(min: number, max: number): number {
  const raw = (max - min) / 1000;
  if (!(raw > 0) || !Number.isFinite(raw)) return 0.01;
  const power = 10 ** Math.floor(Math.log10(raw));
  const lead = raw / power;
  return Number(((lead < 1.5 ? 1 : lead < 3.5 ? 2 : lead < 7.5 ? 5 : 10) * power).toPrecision(3));
}

/** Runs any number of sliders from one timer, which exists only while something moves. */
export class Clock {
  private readonly running = new Map<string, { value: number; way: 1 | -1 }>();
  private frame = 0;
  private last = 0;
  private readonly listeners = new Set<() => void>();
  private version = 0;

  constructor(
    private readonly read: (id: string) => Runner | null,
    private readonly write: (values: ReadonlyMap<string, number>) => void,
    private readonly settle: (ids: string[]) => void,
    private readonly schedule: (run: (now: number) => void) => number = (run) => requestAnimationFrame(run),
    private readonly cancel: (frame: number) => void = (frame) => cancelAnimationFrame(frame),
  ) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  /** Goes up whenever something starts or stops. */
  getVersion = (): number => this.version;
  isRunning(id: string): boolean {
    return this.running.has(id);
  }
  get isAnyRunning(): boolean {
    return this.running.size > 0;
  }

  play(id: string): void {
    const runner = this.read(id);
    if (!runner || this.running.has(id)) return;
    const { min, max, motion } = runner;
    const way = motion.isReversed ? -1 : 1;
    // Something that has already run to its end starts over.
    const isAtEnd = motion.mode === "once" && (way > 0 ? runner.value >= max : runner.value <= min);
    this.running.set(id, { value: isAtEnd ? (way > 0 ? min : max) : runner.value, way });
    this.notify();
    if (this.running.size === 1) {
      this.last = 0;
      this.frame = this.schedule(this.tick);
    }
  }
  stop(ids: readonly string[] = [...this.running.keys()]): void {
    const stopped = ids.filter((id) => this.running.delete(id));
    if (stopped.length === 0) return;
    if (this.running.size === 0) this.cancel(this.frame);
    this.settle(stopped);
    this.notify();
  }
  /** Moved by hand while running: it goes on from where it was put. */
  nudge(id: string, value: number): void {
    const state = this.running.get(id);
    if (state) state.value = value;
  }

  private readonly tick = (now: number): void => {
    // After a pause, such as while the tab was hidden, it goes on from where it was instead of leaping ahead.
    const seconds = this.last === 0 ? 0 : Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const values = new Map<string, number>();
    const over: string[] = [];
    for (const [id, state] of this.running) {
      const runner = this.read(id);
      if (!runner) {
        over.push(id);
        continue;
      }
      const next = advance({ ...runner, value: state.value }, state.way, seconds);
      [state.value, state.way] = [next.value, next.way];
      const shown = stepped(next.value, runner.min, runner.step);
      if (shown !== runner.value) values.set(id, shown);
      if (next.isOver) over.push(id);
    }
    if (values.size > 0) this.write(values);
    if (over.length > 0) this.stop(over);
    if (this.running.size > 0) this.frame = this.schedule(this.tick);
  };
  private notify(): void {
    this.version += 1;
    for (const listener of this.listeners) listener();
  }
}
