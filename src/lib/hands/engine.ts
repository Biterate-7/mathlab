import { readFeatures, type Features } from "./features";
import { flatDistance } from "./landmarks";
import { displacement, gain, handsApart, spotAt, trackingArea, zoomAsked, zoomStep, type Size } from "./mapping";
import { classifyPose, releaseOf, type Pose } from "./poses";
import { caution, type HandSettings } from "./settings";
import type { TrackedHand } from "./tracker";
import type { Point, Side, Spot } from "./types";

/**
 * Decides what hands are asking for. It is a state machine with one mode at a
 * time, so two gestures can never act together:
 *
 *   idle → (a shape held for long enough) → point, select, pan, rotate, zoom, reset or paused → idle
 *
 * Every mode ends when its shape does, or when the hand is lost. `paused` is
 * left only by opening the hand. Nothing here knows about cameras or graphs.
 */
export type Mode = "idle" | "point" | "select" | "pan" | "rotate" | "zoom" | "reset" | "paused";

/** The graph being controlled. */
export interface Stage extends Size {
  kind: "plane" | "space";
  /** Whether it has anything to select. */
  selects: boolean;
  /** What to zoom about. The middle, if null. */
  focus: Spot | null;
}

export type Command =
  | { do: "point"; at: Spot }
  | { do: "select"; at: Spot }
  | { do: "pan"; dx: number; dy: number }
  | { do: "rotate"; dx: number; dy: number }
  /** Above 1 brings the graph closer. */
  | { do: "zoom"; factor: number; at: Spot | null }
  | { do: "reset" }
  /** The cursor has gone. */
  | { do: "leave" };

export interface HandReading {
  id: number;
  side: Side;
  pose: Pose;
  /** The tips are close enough to take hold. Keeping hold needs less. */
  isClosed: boolean;
  confidence: number;
  features: Features;
}

export interface EngineState {
  mode: Mode;
  /** The mode a held shape is about to start. */
  coming: Mode | null;
  /** How far a hold has got, from 0 to 1: resetting, selecting, or opening the hand to go on. */
  progress: number;
  cursor: Spot | null;
  /** A gesture is on, but the hand can't be read well enough right now, so nothing moves. */
  held: boolean;
  /** A hand must change shape before it can start anything new. */
  letGo: boolean;
  /** Which way the graph is going, for the indicator. */
  trend: { zoom: -1 | 0 | 1; x: -1 | 0 | 1; y: -1 | 0 | 1 };
  hands: HandReading[];
}

export interface EngineInput {
  hands: TrackedHand[];
  /** Milliseconds. */
  time: number;
  /** Width over height of the camera's picture. */
  aspect: number;
  stage: Stage;
  settings: HandSettings;
}

/** Milliseconds a shape must be held before it does anything. */
const HOLD: Record<Exclude<Mode, "idle">, number> = { point: 110, select: 170, pan: 90, rotate: 170, zoom: 120, reset: 380, paused: 180 };
const HOLD_FRAMES = 3;
/** Milliseconds a mode outlives its shape, to ride over a misread picture. Nothing moves meanwhile. */
const RELEASE: Record<Exclude<Mode, "idle" | "paused">, number> = { point: 160, select: 200, pan: 90, rotate: 130, zoom: 110, reset: 90 };
/** The same when the hand itself has gone from sight. */
const LOST_MS = 250;
/** After this long without a picture, a gesture goes on from wherever its hand is by then. */
const LATE_MS = 500;
/** Keep the palm still for this long to reset, once it has been noticed. */
const RESET_MS = 1100;
const RESET_SPEED = 1.5;
const SELECT_MS = 520;
const SELECT_DRIFT = 18;
const RESUME_MS = 280;
/** How long another shape must be seen for a hand to count as having let go. */
const LET_GO_MS = 70;
/**
 * While one hand pinches, the other may do so this much more loosely. One of two
 * hands is often in the other's shadow and read less well, and two hands seldom
 * come close to pinching together by accident.
 */
export const SECOND_HAND = 1.25;
/** Palm lengths to move before a grabbed graph follows. */
const SLACK = 0.07;
const CURSOR_CATCH_UP_SECONDS = 0.09;
/** A cursor older than this is forgotten, and the next one starts afresh. */
const CURSOR_KEPT_MS = 700;
/** Which gesture wins when two hands offer different ones. Zooming, which takes both, comes before all of these. */
const PRIORITY: Mode[] = ["rotate", "pan", "select", "point", "reset", "paused"];

interface Memory {
  pose: Pose;
  /** A shape that has done its work and must be left before it can start anything again. */
  spent: Pose | null;
  differentSince: number | null;
  /** How close the tips have been in this pinch. */
  tightest: number;
}
interface Want {
  mode: Exclude<Mode, "idle">;
  /** The hands doing it. */
  by: number[];
}

const same = (a: Want | null, b: Want | null) => a !== null && b !== null && a.mode === b.mode && a.by.length === b.by.length && a.by.every((id) => b.by.includes(id));
const points = (mode: Mode) => mode === "point" || mode === "select";
const trendOf = (v: number, least: number): -1 | 0 | 1 => (v > least ? 1 : v < -least ? -1 : 0);
const STILL_TREND = { zoom: 0, x: 0, y: 0 } as const;

export class GestureEngine {
  private readonly memory = new Map<number, Memory>();
  private active: Want | null = null;
  private lastGood = 0;
  private time = 0;
  private candidate: { want: Want; since: number; frames: number; spreads: number[] } | null = null;
  /** The hand in charge. It stays in charge until it is lost, so a resting hand can't take over. */
  private owner: number | null = null;

  private cursor: Spot | null = null;
  private cursorAt = 0;
  /** What to add to the pointed-at spot, so that the cursor glides there instead of jumping. */
  private lag = { left: 0, top: 0 };
  /** Where the hand was when it last steered. Null makes the next picture a fresh start. */
  private last: Point | null = null;
  private slack = 0;
  private zoom = { start: 0, asked: 0, shown: 0 };
  private dwell: { at: Spot; since: number; done: boolean } | null = null;
  private stillSince = 0;
  private openSince: number | null = null;
  private trend: EngineState["trend"] = STILL_TREND;

  update({ hands, time, aspect, stage, settings }: EngineInput): { commands: Command[]; state: EngineState } {
    const seconds = Math.min(0.1, Math.max(0, (time - this.time) / 1000));
    if (time - this.time > LATE_MS) [this.last, this.dwell, this.stillSince, this.openSince] = [null, null, time, null];
    this.time = time;
    const limits = caution(settings);
    const readings = this.read(hands, limits);
    const trusted = readings.filter((r) => hands.some((h) => h.id === r.id && h.present && h.steady && h.confidence >= limits.confidence));
    const commands: Command[] = [];

    if (this.active?.mode === "paused") {
      const progress = this.resume(trusted, limits.patience);
      return { commands, state: this.describe(readings, progress, false) };
    }

    const want = this.wanted(trusted, stage, settings);
    const seesHands = this.active?.by.every((id) => trusted.some((r) => r.id === id)) ?? true;
    const isOn = same(this.active, want);
    // A move about to become a zoom hasn't ended: both hands have hold, and the zoom is only being made sure of.
    if (isOn || (want?.mode === "zoom" && this.active?.mode === "pan")) this.lastGood = time;
    else if (this.active && time - this.lastGood > (seesHands ? RELEASE[this.active.mode as keyof typeof RELEASE] : LOST_MS)) this.end(commands);

    // Taking hold with the second hand turns a move into a zoom at once.
    const next = want && !isOn && (!this.active || want.mode === "zoom" || !seesHands || this.changesShape(want)) ? want : null;
    const started = this.consider(next, trusted, limits.patience);
    if (started) {
      if (this.active) this.end(commands, started);
      this.begin(started, trusted);
    }

    if (this.active) this.cursorAt = time;
    else if (time - this.cursorAt > CURSOR_KEPT_MS) this.cursor = null;

    let progress = 0;
    const steering = this.active !== null && (isOn || started !== null);
    if (steering) progress = this.steer(trusted, { stage, settings, aspect, seconds, commands, patience: limits.patience });
    else {
      // Whatever happens while a hand can't be read must not be made up for afterwards.
      this.last = null;
      this.dwell = null;
      this.stillSince = time;
      this.trend = STILL_TREND;
    }
    return { commands, state: this.describe(readings, progress, this.active !== null && !steering && !this.candidate) };
  }

  /** No picture has come for a while. A hand that is still there when one does carries on. */
  suspend(): Command[] {
    this.candidate = null;
    return this.active && points(this.active.mode) ? [{ do: "leave" }] : [];
  }

  /** Lets go of everything at once: the camera stopped, the graph changed, or the mouse took over. */
  release(): Command[] {
    const commands: Command[] = [];
    if (this.active) this.end(commands);
    // Hands already in a gesture have to make it again.
    for (const memory of this.memory.values()) memory.spent = memory.pose === "none" ? null : memory.pose;
    this.candidate = null;
    this.cursor = null;
    return commands;
  }

  reset(): void {
    this.release();
    this.active = null;
    this.memory.clear();
    this.owner = null;
  }

  private read(hands: TrackedHand[], limits: { pinch: number }): HandReading[] {
    for (const id of this.memory.keys()) if (!hands.some((h) => h.id === id)) this.memory.delete(id);
    if (this.owner !== null && !this.memory.has(this.owner)) this.owner = null;
    return hands.filter((h) => h.present).map((hand) => {
      const features = readFeatures(hand);
      const known = this.memory.get(hand.id);
      const isSecond = hands.some((h) => h.id !== hand.id && this.memory.get(h.id)?.pose === "pinch");
      const limit = limits.pinch * (isSecond ? SECOND_HAND : 1);
      const release = releaseOf(limit, known?.tightest ?? limit);
      const pose = classifyPose(features, known?.pose ?? "none", { pinch: limit, release });
      // A hand that comes into view already pinching hasn't taken hold of anything.
      const memory: Memory = known ?? { pose, spent: pose === "pinch" ? "pinch" : null, differentSince: null, tightest: features.pinch };
      // Follows a tightening pinch quickly, and an opening one hardly at all.
      memory.tightest = pose === "pinch" && memory.pose === "pinch" ? memory.tightest + (features.pinch - memory.tightest) * (features.pinch < memory.tightest ? 0.4 : 0.005) : features.pinch;
      memory.pose = pose;
      if (memory.spent === pose) memory.differentSince = null;
      else if (memory.spent !== null) {
        memory.differentSince ??= this.time;
        if (this.time - memory.differentSince >= LET_GO_MS) [memory.spent, memory.differentSince] = [null, null];
      }
      this.memory.set(hand.id, memory);
      return { id: hand.id, side: hand.side, pose, isClosed: features.pinch <= limit, confidence: hand.confidence, features };
    });
  }

  /** What the hands in view ask for, if nothing were already going on. */
  private wanted(hands: HandReading[], stage: Stage, { hand: preferred }: HandSettings): Want | null {
    const isBusy = (r: HandReading) => this.active !== null && this.active.by.includes(r.id) && (this.active.mode === "pan" || this.active.mode === "zoom");
    // Fingers that are only near each other can keep hold of a graph, but not take it.
    const isFree = (r: HandReading) => this.memory.get(r.id)?.spent !== r.pose && (r.pose !== "pinch" || r.isClosed || isBusy(r));
    if (hands.length === 2 && hands.every((r) => r.pose === "pinch" && isFree(r))) return { mode: "zoom", by: hands.map((r) => r.id) };
    // Half of a zoom isn't a move: the hand still pinching waits for the other, and the zoom then ends.
    if (this.active?.mode === "zoom" && hands.some((r) => r.pose === "pinch")) return null;

    const offers = hands.flatMap((r): (Want & { mode: Mode })[] => {
      if (preferred !== "either" && r.side !== preferred) return [];
      const mode = modeFor(r.pose, stage);
      return mode && isFree(r) ? [{ mode, by: [r.id] }] : [];
    });
    const owned = offers.find((o) => o.by[0] === this.owner);
    // A fist or an open palm beside a hand in charge is only a hand at rest.
    const usable = offers.filter((o) => (o.mode !== "paused" && o.mode !== "reset") || o === owned || hands.length === 1 || offers.length === hands.length);
    if (owned && usable.includes(owned) && owned.mode !== "paused" && owned.mode !== "reset") return owned;
    return usable.sort((a, b) => PRIORITY.indexOf(a.mode) - PRIORITY.indexOf(b.mode))[0] ?? null;
  }

  /** Pointing and selecting change nothing on the graph, so they give way to each other and to a grab without a gap. */
  private changesShape(want: Want): boolean {
    return this.active !== null && (points(this.active.mode) || this.active.mode === "reset") && want.by[0] === this.active.by[0];
  }

  private consider(want: Want | null, hands: HandReading[], patience: number): Want | null {
    if (!want) {
      this.candidate = null;
      return null;
    }
    if (!same(this.candidate?.want ?? null, want)) this.candidate = { want, since: this.time, frames: 0, spreads: [] };
    const candidate = this.candidate!;
    candidate.frames += 1;
    if (want.mode === "zoom") candidate.spreads.push(this.spread(want, hands));
    // With a second hand in view, one hand waits a little, in case both are about to take hold.
    const wait = want.mode === "pan" && hands.length === 2 ? 1.8 : 1;
    const isReady = candidate.frames >= HOLD_FRAMES && this.time - candidate.since >= HOLD[want.mode] * patience * wait;
    return isReady ? want : null;
  }

  private spread(want: Want, hands: HandReading[]): number {
    const [a, b] = want.by.map((id) => hands.find((r) => r.id === id)!);
    return handsApart(a!.features.grip, b!.features.grip);
  }

  private begin(want: Want, hands: HandReading[]): void {
    this.active = want;
    this.lastGood = this.time;
    this.last = null;
    this.slack = 0;
    this.dwell = null;
    this.stillSince = this.time;
    if (want.by.length === 1) this.owner = want.by[0]!;
    if (want.mode === "zoom") {
      // The usual distance while both hands took hold, rather than whatever the last picture showed.
      const spreads = [...(this.candidate?.spreads ?? [])].sort((a, b) => a - b);
      this.zoom = { start: spreads[Math.floor(spreads.length / 2)] ?? this.spread(want, hands), asked: 0, shown: 0 };
    }
    if (want.mode === "paused" || want.mode === "reset" || want.mode === "zoom") this.cursor = null;
    this.openSince = null;
    this.candidate = null;
  }

  private end(commands: Command[], next: Want | null = null): void {
    const { mode, by } = this.active!;
    this.active = null;
    this.trend = STILL_TREND;
    if (points(mode) && !(next && points(next.mode))) commands.push({ do: "leave" });
    // A hand still pinching after a zoom, or after it was lost, has to open before it can take hold again.
    if ((mode === "zoom" || mode === "pan") && next?.mode !== "zoom") for (const id of by) this.spend(id, "pinch");
  }

  private spend(id: number, pose: Pose): void {
    const memory = this.memory.get(id);
    if (memory && memory.pose === pose) [memory.spent, memory.differentSince] = [pose, null];
  }

  private steer(
    hands: HandReading[],
    { stage, settings, aspect, seconds, commands, patience }: { stage: Stage; settings: HandSettings; aspect: number; seconds: number; commands: Command[]; patience: number },
  ): number {
    const { mode, by } = this.active!;
    const hand = hands.find((r) => r.id === by[0]);
    if (!hand) return 0;
    const f = hand.features;
    const area = trackingArea(aspect, stage, settings.area);
    this.trend = STILL_TREND;

    switch (mode) {
      case "point":
      case "select": {
        const at = this.glide(spotAt(mode === "point" ? f.indexTip : f.pairTip, area, stage, settings.sensitivity), seconds);
        commands.push({ do: "point", at });
        return mode === "select" ? this.rest(at, patience, commands) : 0;
      }
      case "pan":
      case "rotate": {
        const now = mode === "pan" ? f.grip : f.centre;
        let from = this.last;
        if (!from) {
          this.last = now;
          return 0;
        }
        if (this.slack < SLACK) {
          this.slack = flatDistance(from, now) / f.palm;
          if (this.slack < SLACK) return 0;
          // Only the slack is left out. When pictures are far apart, the rest of this one's movement matters.
          const share = SLACK / this.slack;
          from = { x: from.x + (now.x - from.x) * share, y: from.y + (now.y - from.y) * share, z: 0 };
        }
        const scale = gain(area, stage) * settings.sensitivity * (mode === "pan" ? settings.pan : settings.rotate);
        const { dx, dy } = displacement(from, now, scale, stage);
        this.last = now;
        if (dx === 0 && dy === 0) return 0;
        commands.push({ do: mode, dx, dy });
        this.trend = { zoom: 0, x: trendOf(dx, 1.2), y: trendOf(dy, 1.2) };
        if (this.cursor) this.cursor = { left: this.cursor.left + dx, top: this.cursor.top + dy };
        else this.cursor = spotAt(now, area, stage, settings.sensitivity);
        return 0;
      }
      case "zoom": {
        this.zoom.asked = zoomAsked(this.zoom.start, this.spread(this.active!, hands), settings.zoom);
        const step = zoomStep(this.zoom.shown, this.zoom.asked, seconds);
        if (Math.abs(step) < 1e-4) return 0;
        this.zoom.shown += step;
        commands.push({ do: "zoom", factor: Math.exp(step), at: stage.focus });
        this.trend = { zoom: trendOf(step, 0.002), x: 0, y: 0 };
        return 0;
      }
      case "reset": {
        // A hand waving past is not a hand held up.
        if (f.speed > RESET_SPEED) this.stillSince = this.time;
        const progress = (this.time - this.stillSince) / (RESET_MS * patience);
        if (progress < 1) return progress;
        commands.push({ do: "reset" });
        this.end(commands);
        this.spend(hand.id, "palm");
        return 0;
      }
      default:
        return 0;
    }
  }

  /** Moves the cursor to where the hand points, closing any gap left by a change of gesture over a moment. */
  private glide(to: Spot, seconds: number): Spot {
    if (this.last === null) {
      this.lag = this.cursor ? { left: this.cursor.left - to.left, top: this.cursor.top - to.top } : { left: 0, top: 0 };
      this.last = { x: 0, y: 0, z: 0 };
    }
    const left = Math.exp(-seconds / CURSOR_CATCH_UP_SECONDS);
    this.lag = { left: this.lag.left * left, top: this.lag.top * left };
    this.cursor = { left: to.left + this.lag.left, top: to.top + this.lag.top };
    return this.cursor;
  }

  /** Selecting takes a moment's rest on one spot, and then moving away before it can happen again. */
  private rest(at: Spot, patience: number, commands: Command[]): number {
    const { dwell } = this;
    if (!dwell || Math.hypot(at.left - dwell.at.left, at.top - dwell.at.top) > SELECT_DRIFT) {
      this.dwell = { at, since: this.time, done: false };
      return 0;
    }
    if (dwell.done) return 0;
    const progress = (this.time - dwell.since) / (SELECT_MS * patience);
    if (progress < 1) return progress;
    dwell.done = true;
    commands.push({ do: "select", at });
    return 0;
  }

  /** Paused is left by opening a hand and keeping it open for a moment. */
  private resume(hands: HandReading[], patience: number): number {
    const open = hands.find((r) => r.features.openness > 0.72 && r.pose !== "pinch");
    if (!open) {
      this.openSince = null;
      return 0;
    }
    this.openSince ??= this.time;
    const progress = (this.time - this.openSince) / (RESUME_MS * patience);
    if (progress < 1) return progress;
    this.active = null;
    this.openSince = null;
    this.owner = open.id;
    // The hand that opened to go on isn't asking for a reset.
    this.spend(open.id, "palm");
    return 0;
  }

  private describe(hands: HandReading[], progress: number, held: boolean): EngineState {
    return {
      mode: this.active?.mode ?? "idle",
      coming: this.candidate?.want.mode ?? null,
      progress,
      cursor: this.active ? this.cursor : null,
      held,
      letGo: !this.active && hands.some((r) => r.pose !== "none" && r.pose !== "palm" && this.memory.get(r.id)?.spent === r.pose),
      trend: this.trend,
      hands,
    };
  }
}

/** What a shape means on this kind of graph. */
function modeFor(pose: Pose, stage: Stage): Exclude<Mode, "idle" | "zoom"> | null {
  switch (pose) {
    case "pinch": return "pan";
    // A flat graph can't be turned. The shape is close to pointing, so that is what it does there.
    case "rotate": return stage.kind === "space" ? "rotate" : "point";
    case "two": return stage.selects ? "select" : "point";
    case "point": return "point";
    case "palm": return "reset";
    case "fist": return "paused";
    case "none": return null;
  }
}
