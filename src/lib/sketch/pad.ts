import { createStore, type StoreApi } from "zustand/vanilla";
import type { SketchPad } from "@/lib/hands/handles";
import type { Spot } from "@/lib/hands/types";
import type { DrawingResult } from "./propose";
import type { Candidate, Drawing } from "./reconstruct";
import type { Dot } from "./stroke";

/** Where a drawing is on screen, and what that is in the mathematics. */
export interface Paper {
  /** The place at a spot, or null if there is none there. `nearer` is how much nearer the hand has come since the line was begun, as the logarithm of how much larger it looks. For a mouse it is 0. */
  place(at: Spot, nearer: number): Dot | null;
  /** Graph units to a pixel along each axis. */
  unit(): number[];
}

export interface PadState {
  phase: "none" | "inked" | "working" | "waiting";
  /** What each curve drawn might be, the best first. */
  curves: Candidate[][];
  /** Which of them is shown, for each curve. */
  chosen: number[];
  /** Whether a curve stops where the drawing did, for those that would go on. */
  isCut: boolean;
  problem: string | null;
  /** Something is being made of it. */
  isMaking: boolean;
}
const EMPTY: PadState = { phase: "none", curves: [], chosen: [], isCut: false, problem: null, isMaking: false };

/** A hand held at one distance still seems to change its size by about this share. */
const STILL = 0.05;

interface Mark {
  dot: Dot;
  time: number;
}

/**
 * Paper to draw on. It gathers what a finger or a mouse draws, has it read, and
 * holds what it was read as until the person has decided. Nothing reaches the
 * graph before that.
 */
export class Pad implements SketchPad {
  readonly store: StoreApi<PadState> = createStore(() => EMPTY);
  private paper: Paper | null = null;
  private marks: Mark[][] = [];
  private isDown = false;
  private near = { first: 0, now: 0 };
  private asked = 0;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly read: (drawing: Drawing) => Promise<DrawingResult>,
    /** Takes in what was decided on. If it answers false nothing could be done with it, and it stays. */
    private readonly onKeep: (curves: Candidate[]) => boolean | void,
  ) {}

  /** The graph it lies on. Returns how to take it off. */
  attach(paper: Paper): () => void {
    this.paper = paper;
    return () => {
      if (this.paper === paper) this.paper = null;
    };
  }

  /** Called whenever the line changes, which is too often for React. */
  onInk(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  private say = () => this.listeners.forEach((listener) => listener());

  get state(): "none" | "inked" | "waiting" {
    const { phase } = this.store.getState();
    // While it is being read nothing more can be drawn, or asked for twice.
    return phase === "working" ? "waiting" : phase;
  }
  get strokes(): Dot[][] {
    return this.marks.map((stroke) => stroke.map((mark) => mark.dot));
  }

  ink(at: Spot, time: number, reach = 0): void {
    if (this.state === "waiting") return;
    if (!this.isDown) this.near = { first: reach, now: 0 };
    const dot = this.paper?.place(at, this.nearer(reach));
    if (!dot || !dot.every(Number.isFinite)) return;
    if (!this.isDown) {
      this.marks.push([]);
      this.isDown = true;
    }
    this.marks.at(-1)!.push({ dot, time });
    if (this.store.getState().phase !== "inked") this.store.setState({ ...EMPTY, phase: "inked" });
    this.say();
  }

  /** How large a hand looks trembles far more than where it is, so it is smoothed heavily and small changes count for nothing. */
  private nearer(reach: number): number {
    if (!(reach > 0) || !(this.near.first > 0)) return 0;
    this.near.now += (Math.log(reach / this.near.first) - this.near.now) * 0.12;
    return Math.sign(this.near.now) * Math.max(0, Math.abs(this.near.now) - STILL);
  }

  lift(from = Infinity): void {
    if (!this.isDown) return;
    this.isDown = false;
    const kept = this.marks.at(-1)!.filter((mark) => mark.time <= from);
    this.marks.splice(-1, 1, ...(kept.length > 1 ? [kept] : []));
    if (this.marks.length === 0) this.store.setState(EMPTY);
    this.say();
  }

  /** Takes back the last line drawn. */
  back(): void {
    if (this.store.getState().phase !== "inked") return;
    this.isDown = false;
    this.marks.pop();
    if (this.marks.length === 0) this.store.setState(EMPTY);
    this.say();
  }

  finish(): void {
    const { phase } = this.store.getState();
    if (phase === "waiting") this.keep();
    else if (phase === "inked") void this.readIt();
  }

  private async readIt(): Promise<void> {
    this.lift();
    if (!this.paper || this.marks.length === 0) return;
    const asked = (this.asked += 1);
    const drawing = { strokes: this.strokes, unit: this.paper.unit() };
    this.store.setState({ ...EMPTY, phase: "working" });
    const result = await this.read(drawing);
    // Thrown away, or drawn anew, while it was being read.
    if (asked !== this.asked) return;
    // What couldn’t be read stays on the graph, to be added to or cleared.
    if (result.status === "issue") this.store.setState({ ...EMPTY, phase: "inked", problem: result.issue.message });
    else this.store.setState({ phase: "waiting", curves: result.curves, chosen: result.curves.map(() => 0), isCut: false, problem: null, isMaking: false });
    this.say();
  }

  /** What is shown now for each curve. */
  get shown(): Candidate[] {
    return shownIn(this.store.getState());
  }
  /** Shows another of the things a curve might be. */
  choose(curve: number, candidate: number): void {
    const { phase, curves, chosen } = this.store.getState();
    const count = curves[curve]?.length ?? 0;
    if (phase === "waiting" && count > 0) this.store.setState({ chosen: chosen.with(curve, ((candidate % count) + count) % count) });
  }
  cut(isCut: boolean): void {
    this.store.setState({ isCut });
  }

  keep(): void {
    const { phase, isMaking } = this.store.getState();
    if (phase !== "waiting" || isMaking) return;
    if (this.onKeep(this.shown) !== false) this.clear();
  }

  /** Shows that something is being made of the drawing until it is there. */
  async while(work: Promise<void>): Promise<void> {
    this.store.setState({ isMaking: true });
    try {
      await work;
    } finally {
      this.store.setState({ isMaking: false });
    }
  }

  clear(): void {
    this.asked += 1;
    this.marks = [];
    this.isDown = false;
    this.store.setState(EMPTY);
    this.say();
  }
}

/** The chosen candidates, cut to where they were drawn if that is wanted. */
export const shownIn = ({ curves, chosen, isCut }: PadState): Candidate[] =>
  curves.flatMap((candidates, i) => {
    const found = candidates[chosen[i] ?? 0];
    return found ? [isCut && found.drawn ? { ...found, ...found.drawn, drawn: null } : found] : [];
  });
