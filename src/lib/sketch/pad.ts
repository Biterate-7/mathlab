import { createStore, type StoreApi } from "zustand/vanilla";
import type { SketchPad } from "@/lib/hands/handles";
import type { Spot } from "@/lib/hands/types";
import type { DrawingResult } from "./propose";
import type { Candidate, Drawing, Manner } from "./reconstruct";
import type { Dot } from "./stroke";

/** Where a drawing is on screen, and what that is in the mathematics. */
export interface Paper {
  /** The place at a spot, or null if there is none there. `nearer` is how much nearer the hand has come since the line was begun, as the logarithm of how much larger it looks. For a mouse it is 0. */
  place(at: Spot, nearer: number): Dot | null;
  /** Graph units to a pixel along each axis. */
  unit(): number[];
}

export interface PadState {
  /** `kept` is what has been put on the graph already, and can still be read another way. */
  phase: "none" | "inked" | "working" | "waiting" | "kept";
  /** What each curve drawn might be, the best first. */
  curves: Candidate[][];
  /** Which of them is shown, for each curve. */
  chosen: number[];
  /** Whether a curve stops where the drawing did, for those that would go on. Null while nobody has said: then straight lines do, and other curves don’t. */
  isCut: boolean | null;
  problem: string | null;
  /** Something is being made of it. */
  isMaking: boolean;
  /** The person has asked for their own drawing back, so nothing more is made of it by itself. */
  isReverted: boolean;
}
const EMPTY: PadState = { phase: "none", curves: [], chosen: [], isCut: null, problem: null, isMaking: false, isReverted: false };

/** Puts curves on the graph as soon as they are drawn, without asking first. Everything it does can be undone. */
export interface QuickKeep {
  isOn(): boolean;
  /** `isAgain` if they take the place of what was put there last. */
  put(curves: Candidate[], isAgain: boolean): void;
  /** Takes away what was put there last. */
  takeBack(): void;
}

/** A hand held at one distance still seems to change its size by about this share. */
const STILL = 0.05;

interface Mark {
  dot: Dot;
  time: number;
  spot: Spot;
}
/** Pixels. Less than this isn’t a movement, and would only make a corner out of a tremble. */
const LEAST_STEP = 0.75;
/** A finger lost from sight for a moment and found again close by is still drawing the same line. */
const RESUMES = { ms: 400, pixels: 40 };
const between = (a: Spot, b: Spot) => Math.hypot(a.left - b.left, a.top - b.top);

/**
 * Paper to draw on. It gathers what a finger or a mouse draws, has it read, and
 * holds what it was read as until the person has decided. With a `QuickKeep`,
 * what is drawn goes on the graph as soon as the finger has been lifted for a
 * moment, and is decided on afterwards, if at all.
 */
export class Pad implements SketchPad {
  readonly store: StoreApi<PadState> = createStore(() => EMPTY);
  private paper: Paper | null = null;
  private marks: Mark[][] = [];
  /** What the curves shown were read from. */
  private source: Mark[][] = [];
  private isDown = false;
  private near = { first: 0, now: 0 };
  private asked = 0;
  private thrownAway = 0;
  private soon: ReturnType<typeof setTimeout> | undefined;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly read: (drawing: Drawing) => Promise<DrawingResult>,
    /** Takes in what was decided on. If it answers false nothing could be done with it, and it stays. */
    private readonly onKeep: (curves: Candidate[]) => boolean | void,
    private readonly options: { manner?(): Manner; quick?: QuickKeep } = {},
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

  /** Whether a drawing is read as soon as the finger has been lifted. */
  get isQuick(): boolean {
    return this.goesStraightOn && !this.store.getState().isReverted;
  }
  /** Whether what is read goes on the graph without asking. */
  private get goesStraightOn(): boolean {
    return this.options.quick?.isOn() ?? false;
  }
  get state(): "none" | "inked" | "waiting" {
    const { phase } = this.store.getState();
    if (phase === "kept") return "none";
    // While it is being read nothing more can be drawn, or asked for twice. Quick drawings don’t wait for one another.
    return phase === "working" ? (this.goesStraightOn ? "none" : "waiting") : phase;
  }
  /** Whether a line is being drawn at this moment. */
  get isDrawing(): boolean {
    return this.isDown;
  }
  get strokes(): Dot[][] {
    return dotsOf(this.store.getState().phase === "working" ? [...this.source, ...this.marks] : this.marks);
  }

  ink(at: Spot, time: number, reach = 0): void {
    if (this.state === "waiting") return;
    clearTimeout(this.soon);
    if (!this.isDown) this.near = { first: reach, now: 0 };
    const dot = this.paper?.place(at, this.nearer(reach));
    if (!dot || !dot.every(Number.isFinite)) return;
    if (!this.isDown) {
      const last = this.marks.at(-1)?.at(-1);
      if (!last || !(time - last.time < RESUMES.ms) || between(last.spot, at) > RESUMES.pixels) this.marks.push([]);
      this.isDown = true;
    }
    const line = this.marks.at(-1)!;
    const last = line.at(-1);
    if (last && between(last.spot, at) < LEAST_STEP) return;
    line.push({ dot, time, spot: at });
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
    else if (this.isQuick) this.soon = setTimeout(() => void this.readIt(), RESUMES.ms);
    this.say();
  }

  /** Takes back the last line drawn. */
  back(): void {
    if (this.store.getState().phase !== "inked") return;
    clearTimeout(this.soon);
    this.isDown = false;
    this.marks.pop();
    if (this.marks.length === 0) this.store.setState(EMPTY);
    this.say();
  }

  /** Has the drawing read, or keeps what it was read as. `manner` is for this drawing alone. */
  finish(manner?: Manner): void {
    const { phase } = this.store.getState();
    if (phase === "waiting") this.keep();
    else if (phase === "inked") void this.readIt(manner);
  }

  private async readIt(manner?: Manner): Promise<void> {
    this.lift();
    clearTimeout(this.soon);
    if (!this.paper || this.marks.length === 0) return;
    this.source = this.marks;
    this.marks = [];
    await this.readSource(false, manner);
  }

  /** Reads the same drawing once more, as after the person has asked for another manner. */
  readAgain(): void {
    const { phase, isMaking } = this.store.getState();
    if ((phase === "waiting" || phase === "kept") && !isMaking) void this.readSource(phase === "kept");
  }

  private async readSource(isAgain: boolean, manner = this.options.manner?.() ?? "smart"): Promise<void> {
    const [asked, thrownAway] = [(this.asked += 1), this.thrownAway];
    const { source, goesStraightOn } = this;
    this.store.setState({ ...EMPTY, phase: "working" });
    const result = await this.read({ strokes: dotsOf(source), unit: this.paper!.unit(), manner });
    if (thrownAway !== this.thrownAway) return;
    // Another line may have been begun meanwhile. What was drawn before it is still wanted, but no longer talked about.
    const isPast = asked !== this.asked || this.store.getState().phase !== "working";
    const read = { ...EMPTY, ...(result.status === "issue" ? { problem: result.issue.message } : { curves: result.curves, chosen: result.curves.map(() => 0) }) };
    if (goesStraightOn && !read.problem) this.options.quick!.put(shownIn({ ...read, phase: "kept" }), isAgain);
    if (isPast) return;
    // What couldn’t be read stays, to be added to or cleared. If nobody asked for it to be read it was a slip of the finger.
    const isSlip = read.problem !== null && goesStraightOn && !isLong(source);
    // The line that was drawn stays in sight until it has been decided on.
    this.marks = isSlip || (goesStraightOn && !read.problem) ? [] : source;
    this.store.setState(isSlip ? EMPTY : { ...read, phase: read.problem ? "inked" : goesStraightOn ? "kept" : "waiting", isReverted: read.problem !== null });
    this.say();
  }

  /** The drawing as it was, before anything was made of it. */
  revert(): void {
    const { phase, isMaking } = this.store.getState();
    if ((phase !== "kept" && phase !== "waiting") || isMaking) return;
    if (phase === "kept") this.options.quick?.takeBack();
    this.marks = this.source;
    this.store.setState({ ...EMPTY, phase: "inked", isReverted: true });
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
    if ((phase !== "waiting" && phase !== "kept") || count === 0) return;
    this.store.setState({ chosen: chosen.with(curve, ((candidate % count) + count) % count) });
    this.putAgain();
  }
  cut(isCut: boolean): void {
    this.store.setState({ isCut });
    this.putAgain();
  }
  private putAgain(): void {
    if (this.store.getState().phase === "kept") this.options.quick?.put(this.shown, true);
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
    this.thrownAway += 1;
    clearTimeout(this.soon);
    this.marks = [];
    this.source = [];
    this.isDown = false;
    this.store.setState(EMPTY);
    this.say();
  }
}

/** Longer than anyone draws by mistake, in pixels. */
const isLong = (marks: Mark[][]) => marks.some((line) => line.reduce((sum, mark, i) => sum + (i === 0 ? 0 : between(line[i - 1]!.spot, mark.spot)), 0) > 60);

const dotsOf = (marks: Mark[][]): Dot[][] => marks.map((stroke) => stroke.map((mark) => mark.dot));

/** Whether a curve is shown only as far as it was drawn. A straight line someone draws has two ends. */
export const isCutShort = (found: Candidate, isCut: PadState["isCut"]): boolean => found.drawn !== null && (isCut ?? (found.id === "line" || found.id === "constant"));

/** The chosen candidates, cut to where they were drawn if that is wanted. */
export const shownIn = ({ curves, chosen, isCut }: PadState): Candidate[] =>
  curves.flatMap((candidates, i) => {
    const found = candidates[chosen[i] ?? 0];
    return found ? [found.drawn && isCutShort(found, isCut) ? { ...found, ...found.drawn, drawn: null } : found] : [];
  });
