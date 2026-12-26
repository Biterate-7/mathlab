import { SECOND_HAND, type Command, type EngineState } from "./engine";
import { RANGES, type HandSettings } from "./settings";

/** The short first-time introduction. Each gesture is tried on the real graph, and measured to suit the person. */
export type IntroStep = "welcome" | "place" | "point" | "pinch" | "zoom" | "rotate" | "adjust" | "done";
export type Placement = "none" | "far" | "near" | "unclear" | "good";

export interface IntroState {
  step: IntroStep;
  steps: IntroStep[];
  /** Of the step being tried, from 0 to 1. */
  progress: number;
  placement: Placement;
}

const HOLD_PLACE_MS = 1200;
const HOLD_POINT_MS = 1300;
const PAN_PIXELS = 90;
const ZOOM_LOG = 0.35;
const TURN_PIXELS = 130;
/** Palm height as a share of the picture. */
const NEAR = 0.52;
const FAR = 0.085;
/** Someone who has tried for this long without the pinch being noticed may simply not close it as far. */
const PINCH_TRYING_MS = 3500;
const PINCH_WINDOW_MS = 500;
/** Fingertips this far apart, in palm lengths, are those of a hand at rest. */
const AT_REST = 0.47;

const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));

export class Introduction {
  private done = 0;
  private last: number | null = null;
  private entered: number | null = null;
  private readonly palms: number[] = [];
  private gaps: { time: number; gap: number }[] = [];
  private pinches: number[] = [];
  state: IntroState;

  constructor(private readonly canTurn: boolean) {
    this.state = this.at("welcome");
  }

  private at(step: IntroStep): IntroState {
    const steps: IntroStep[] = ["welcome", "place", "point", "pinch", "zoom", ...(this.canTurn ? (["rotate"] as const) : []), "adjust", "done"];
    return { step, steps, progress: 0, placement: "none" };
  }

  /** On to the next step, tried or not. */
  next(): void {
    const { step, steps } = this.state;
    this.state = this.at(steps[Math.min(steps.length - 1, steps.indexOf(step) + 1)]!);
    [this.done, this.last, this.entered] = [0, null, null];
    this.gaps = [];
  }

  /** Takes in one picture's worth of gestures. Returns settings that turned out to suit the person better. */
  observe(engine: EngineState, commands: Command[], time: number, settings: HandSettings): Partial<HandSettings> | null {
    const passed = this.last === null ? 0 : clamp(time - this.last, 0, 100);
    this.last = time;
    this.entered ??= time;
    const [hand] = [...engine.hands].sort((a, b) => b.confidence - a.confidence);
    const advance = (amount: number, wanted: number): boolean => {
      this.done += amount;
      this.state = { ...this.state, progress: Math.min(1, this.done / wanted) };
      return this.done >= wanted;
    };

    switch (this.state.step) {
      case "place": {
        const placement: Placement = !hand ? "none" : hand.features.palm > NEAR ? "near" : hand.features.palm < FAR ? "far" : hand.confidence < 0.55 ? "unclear" : "good";
        if (placement !== this.state.placement) this.state = { ...this.state, placement };
        if (placement !== "good") {
          this.done = 0;
          this.palms.length = 0;
          if (this.state.progress !== 0) this.state = { ...this.state, progress: 0 };
          return null;
        }
        this.palms.push(hand!.features.palm);
        if (!advance(passed, HOLD_PLACE_MS)) return null;
        const palm = middle(this.palms);
        this.next();
        // Someone further away covers less of the picture with the same movement, so less of it should stand for the graph.
        return { area: Math.round(clamp(palm * 2.6, 0.45, 0.8) / RANGES.area.step) * RANGES.area.step };
      }
      case "point":
        if (engine.mode === "point" && !engine.held && advance(passed, HOLD_POINT_MS)) this.next();
        return null;
      case "pinch": {
        if (hand && engine.mode === "pan" && !engine.held) this.pinches.push(hand.features.pinch);
        const moved = commands.reduce((sum, c) => sum + (c.do === "pan" ? Math.hypot(c.dx, c.dy) : 0), 0);
        if (advance(moved, PAN_PIXELS)) {
          const usual = middle(this.pinches);
          this.next();
          // The other hand may read a good deal wider, so this never becomes much stricter than usual.
          return usual > 0 ? { pinch: clamp(usual * 1.4, 0.31, 0.45) } : null;
        }
        return hand && engine.mode === "idle" ? this.easierPinch(hand.features.pinch, time, settings) : null;
      }
      case "zoom": {
        if (advance(commands.reduce((sum, c) => sum + (c.do === "zoom" ? Math.abs(Math.log(c.factor)) : 0), 0), ZOOM_LOG)) {
          this.next();
          return null;
        }
        // One hand pinches and the other very nearly does.
        const other = engine.hands.length === 2 && engine.hands.some((h) => h.pose === "pinch") ? engine.hands.find((h) => h.pose === "none") : undefined;
        return other && other.features.pinch < AT_REST ? this.easierPinch(other.features.pinch / SECOND_HAND, time, settings) : null;
      }
      case "rotate":
        if (advance(commands.reduce((sum, c) => sum + (c.do === "rotate" ? Math.hypot(c.dx, c.dy) : 0), 0), TURN_PIXELS)) this.next();
        return null;
      default:
        return null;
    }
  }

  /** Fingertips held steadily close, but not quite close enough, are taken to be this person's pinch. */
  private easierPinch(gap: number, time: number, settings: HandSettings): Partial<HandSettings> | null {
    this.gaps = [...this.gaps.filter((g) => time - g.time <= PINCH_WINDOW_MS), { time, gap }];
    const values = this.gaps.map((g) => g.gap);
    const isSteady = this.gaps.length >= 6 && time - this.gaps[0]!.time > PINCH_WINDOW_MS * 0.7 && Math.max(...values) - Math.min(...values) < 0.07;
    const usual = middle(values);
    // Wider than this and it is a hand at rest.
    if (!isSteady || time - (this.entered ?? time) < PINCH_TRYING_MS || usual > 0.44 || usual * 1.15 <= settings.pinch) return null;
    this.gaps = [];
    return { pinch: Math.min(0.47, usual * 1.15) };
  }
}

const middle = (values: number[]): number => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
