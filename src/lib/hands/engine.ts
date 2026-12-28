import { readFeatures, type Features } from "./features";
import { flatDistance } from "./landmarks";
import { displacement, gain, handsApart, isBeyond, spotAt, stretchAsked, trackingArea, zoomAsked, zoomStep, type Size } from "./mapping";
import { classifyPose, releaseOf, type Pose } from "./poses";
import { caution, type HandSettings } from "./settings";
import type { TrackedHand } from "./tracker";
import type { Point, Side, Spot } from "./types";

/**
 * Decides what hands are asking for. It is a state machine with one mode at a
 * time, so two gestures can never act together:
 *
 *   idle → (a shape held for long enough) → one of the other modes → idle
 *
 * Every mode ends when its shape does, or when the hand is lost. `paused` is
 * left only by opening the hand. Nothing here knows about cameras or graphs.
 *
 * What a shape starts depends on the activity the person has chosen, so that a
 * finger never draws while someone is only looking around, and an open hand
 * never throws a view away while they are building something.
 */
export type Mode = "idle" | "point" | "select" | "pan" | "rotate" | "zoom" | "reset" | "paused" | "grab" | "stretch" | "draw" | "finish" | "clear";

/**
 * What hands are for at the moment. `navigate` moves only the view. `grab` moves
 * the thing itself, `rotate` turns it, and `manipulate` changes its shape.
 * `draw` and `create` make something new.
 */
export type Activity = "navigate" | "grab" | "rotate" | "manipulate" | "draw" | "create";

/** The graph being controlled. */
export interface Stage extends Size {
  kind: "plane" | "space";
  /** Whether it has anything to select. */
  selects: boolean;
  /** What to zoom about. The middle, if null. */
  focus: Spot | null;
  activity: Activity;
  /** Whether there is something at a spot to take hold of. `isAimed` says that the hand was pointing there first. */
  reaches?(at: Spot, isAimed: boolean): boolean;
  /** Both hands together make the thing larger or smaller, and not the view of it. */
  stretches?: boolean;
  /** A second hand may take hold of what the first already holds. Without this, whatever has been taken hold of stays with one hand. */
  joins?: boolean;
  /** `inked` once something is drawn, and `waiting` while the person decides about what was made of it. */
  sketch?: "none" | "inked" | "waiting";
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
  | { do: "leave" }
  /** Takes hold of what is at a spot, or of the whole thing with both hands if null. Then `between` says where they are. */
  | { do: "grab"; at: Spot | null; isAimed: boolean; between?: [Spot, Spot] }
  /** `nearer` is the logarithm of how much larger the hand now looks, and `twist` the degrees it has turned in the picture, clockwise. */
  | { do: "drag"; dx: number; dy: number; nearer?: number; twist?: number }
  /** Above 1 makes what is held larger. The rest is how the middle between the hands has moved, and the line from one to the other turned. */
  | { do: "stretch"; factor: number; dx?: number; dy?: number; twist?: number }
  | { do: "drop" }
  /** `reach` is the length of the palm in the picture. It grows as the hand comes nearer. */
  | { do: "ink"; at: Spot; time: number; reach: number }
  /** The finger was last straight at `from`. Whatever came after that was it folding away. */
  | { do: "lift"; from: number }
  | { do: "finish" }
  | { do: "clear" };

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
  /** A drawing hand points past the edge of the graph, where it leaves no line. */
  isOff: boolean;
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
const HOLD: Record<Exclude<Mode, "idle">, number> = { point: 100, select: 170, pan: 80, rotate: 170, zoom: 120, reset: 380, paused: 180, grab: 65, stretch: 120, draw: 115, finish: 180, clear: 380 };
/** However slowly pictures come, one alone proves nothing. The time above does the rest, so that a slow computer isn't made slower still. */
const HOLD_FRAMES = 2;
/** Milliseconds a mode outlives its shape, to ride over a misread picture. Nothing moves meanwhile. */
const RELEASE: Record<Exclude<Mode, "idle" | "paused">, number> = { point: 160, select: 200, pan: 90, rotate: 130, zoom: 110, reset: 90, grab: 90, stretch: 110, draw: 150, finish: 90, clear: 90 };
/** The same when the hand itself has gone from sight. */
const LOST_MS = 250;
/** After this long without a picture, a gesture goes on from wherever its hand is by then. */
const LATE_MS = 500;
/** Keep the palm still for this long to reset, once it has been noticed. */
const RESET_MS = 1100;
const RESET_SPEED = 1.5;
/** Keep a fist for this long to finish, once it has been noticed. */
const FINISH_MS = 340;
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
/** The same for one thing on it, which is aimed at more finely. */
const FINE_SLACK = 0.03;
/** A pinch that has opened by this much is letting go, and takes nothing with it. */
const LETTING_GO = 0.07;
/** A finger this much less straight than it was is folding away. */
const FOLDING = 0.88;
const CURSOR_CATCH_UP_SECONDS = 0.06;
/**
 * How large a hand looks says how near it is, and trembles far more than where
 * it is. So do the turns of a wrist. Both are smoothed over this long, and do
 * nothing until they have clearly been meant: a share of the size, and degrees.
 */
const DEPTH_SECONDS = 0.11;
const TWIST_SECONDS = 0.07;
const DEPTH_SLACK = 0.07;
const TWIST_SLACK = 9;
/** The same for the line between two hands, which is long and so far steadier. */
const TURN_SLACK = 4;
/** A cursor older than this is forgotten, and the next one starts afresh. */
const CURSOR_KEPT_MS = 700;
/** Which gesture wins when two hands offer different ones. Zooming, which takes both, comes before all of these. */
const PRIORITY: Mode[] = ["draw", "grab", "rotate", "pan", "select", "point", "finish", "clear", "reset", "paused"];
/** A hand at rest makes these shapes too, so they count for nothing beside a hand that is doing something. */
const AT_REST: ReadonlySet<Mode> = new Set(["paused", "reset", "finish", "clear"]);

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
const usesBoth = (mode: Mode) => mode === "zoom" || mode === "stretch";
/** Leaves out the first part of a movement without a jump at its edge. */
const beyond = (v: number, slack: number): number => Math.sign(v) * Math.max(0, Math.abs(v) - slack);
/** The shorter way round, in degrees. */
const round = (degrees: number): number => ((((degrees + 180) % 360) + 360) % 360) - 180;
const trendOf = (v: number, least: number): -1 | 0 | 1 => (v > least ? 1 : v < -least ? -1 : 0);
const STILL_TREND = { zoom: 0, x: 0, y: 0 } as const;

export class GestureEngine {
  private readonly memory = new Map<number, Memory>();
  private active: Want | null = null;
  /** Whether a pinch is what keeps it going. Turning can be done without one. */
  private isPinched = false;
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
  /** How a holding hand has come nearer and turned since it took hold: evened out, and as much of that as has been passed on. */
  private wrist = { palm: 0, roll: 0, nearer: 0, twist: 0, given: { nearer: 0, twist: 0 } };
  /** The same for the line between two hands. */
  private pair = { angle: 0, turned: 0, given: 0 };
  private dwell: { at: Spot; since: number; done: boolean } | null = null;
  /** The shape the cursor was last taken from. Each points with a different part of the hand. */
  private aimedBy: Pose | null = null;
  /** How straight the drawing finger has been, when it last was, and whether it is past the edge of the graph. */
  private finger = { straightest: 0, straightAt: 0, isOff: false };
  private stillSince = 0;
  private openSince: number | null = null;
  private trend: EngineState["trend"] = STILL_TREND;
  /** As of the picture being read. */
  private stage: Stage | null = null;
  private aspect = 1;
  private share = 1;
  private sensitivity = 1;

  update({ hands, time, aspect, stage, settings }: EngineInput): { commands: Command[]; state: EngineState } {
    const seconds = Math.min(0.1, Math.max(0, (time - this.time) / 1000));
    if (time - this.time > LATE_MS) [this.last, this.dwell, this.stillSince, this.openSince] = [null, null, time, null];
    this.time = time;
    this.stage = stage;
    [this.aspect, this.share, this.sensitivity] = [aspect, settings.area, settings.sensitivity];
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
    if (isOn || (want !== null && usesBoth(want.mode) && (this.active?.mode === "pan" || this.active?.mode === "rotate" || this.active?.mode === "grab"))) this.lastGood = time;
    else if (this.active && time - this.lastGood > (seesHands ? RELEASE[this.active.mode as keyof typeof RELEASE] : LOST_MS)) this.end(commands);

    // Taking hold with the second hand turns a move into a zoom at once.
    const next = want && !isOn && (!this.active || usesBoth(want.mode) || !seesHands || this.changesShape(want)) ? want : null;
    const started = this.consider(next, trusted, limits.patience);
    if (started) {
      if (this.active) this.end(commands, started);
      this.begin(started, trusted, commands);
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
    const isBusy = (r: HandReading) => r.pose === "pinch" && this.isPinched && this.active !== null && this.active.by.includes(r.id);
    // Fingers that are only near each other can keep hold of a graph, but not take it.
    const isFree = (r: HandReading) => this.memory.get(r.id)?.spent !== r.pose && (r.pose !== "pinch" || r.isClosed || isBusy(r));
    // A hand that has hold of one thing keeps it, whatever the other hand does, unless that may take hold of the same thing.
    const holding = this.active?.mode === "grab" ? hands.find((r) => r.id === this.active!.by[0] && r.pose === "pinch") : undefined;
    const isBoth = hands.length === 2 && hands.every((r) => r.pose === "pinch" && isFree(r));
    if (holding && !(isBoth && stage.stretches && stage.joins)) return this.active;
    if (isBoth) return { mode: stage.stretches ? "stretch" : "zoom", by: hands.map((r) => r.id) };
    // Half of a zoom isn't a move: the hand still pinching waits for the other, and the zoom then ends.
    if (this.active && usesBoth(this.active.mode) && hands.some((r) => r.pose === "pinch")) return null;

    const offers = hands.flatMap((r): (Want & { mode: Mode })[] => {
      if (preferred !== "either" && r.side !== preferred) return [];
      const mode = r.pose === "pinch" ? this.pinched(r, stage, isBusy(r)) : modeFor(r.pose, stage);
      return mode && isFree(r) ? [{ mode, by: [r.id] }] : [];
    });
    const owned = offers.find((o) => o.by[0] === this.owner);
    // A fist or an open palm beside a hand in charge is only a hand at rest.
    const usable = offers.filter((o) => !AT_REST.has(o.mode) || o === owned || hands.length === 1 || offers.length === hands.length);
    if (owned && usable.includes(owned) && !AT_REST.has(owned.mode)) return owned;
    return usable.sort((a, b) => PRIORITY.indexOf(a.mode) - PRIORITY.indexOf(b.mode))[0] ?? null;
  }

  /** What a pinch takes hold of: something under the cursor, or else the view. */
  private pinched(hand: HandReading, stage: Stage, isBusy: boolean): Want["mode"] {
    // Decided once, when it closes. A pinch never turns from one into the other.
    if (isBusy && this.active!.by.length === 1) return this.active!.mode;
    const at = this.cursor ?? this.spotOf(hand);
    if (stage.reaches?.(at, this.cursor !== null)) return "grab";
    return stage.activity !== "navigate" && stage.kind === "space" ? "rotate" : "pan";
  }

  /** Pointing and selecting change nothing on the graph, so they give way to each other and to a grab without a gap. Nor does lifting a finger lose anything. */
  private changesShape(want: Want): boolean {
    return this.active !== null && (points(this.active.mode) || ["reset", "clear", "finish", "draw"].includes(this.active.mode)) && want.by[0] === this.active.by[0];
  }

  private consider(want: Want | null, hands: HandReading[], patience: number): Want | null {
    if (!want) {
      this.candidate = null;
      return null;
    }
    if (!same(this.candidate?.want ?? null, want)) this.candidate = { want, since: this.time, frames: 0, spreads: [] };
    const candidate = this.candidate!;
    candidate.frames += 1;
    if (usesBoth(want.mode)) candidate.spreads.push(this.spread(want, hands));
    // With a second hand in view, one hand waits a little, in case both are about to take hold.
    const isPinch = hands.some((r) => r.id === want.by[0] && r.pose === "pinch");
    const wait = isPinch && (want.mode === "pan" || want.mode === "rotate") && hands.length === 2 ? 1.8 : 1;
    const isReady = candidate.frames >= HOLD_FRAMES && this.time - candidate.since >= HOLD[want.mode] * patience * wait;
    return isReady ? want : null;
  }

  private spread(want: Want, hands: HandReading[]): number {
    const [a, b] = want.by.map((id) => hands.find((r) => r.id === id)!);
    return handsApart(a!.features.grip, b!.features.grip);
  }

  /** Where a hand is on the graph. */
  private spotOf(hand: HandReading): Spot {
    return spotAt(hand.features.grip, trackingArea(this.aspect, this.stage!, this.share), this.stage!, this.sensitivity);
  }
  /** Degrees that the line from the left hand to the right one leans, clockwise. */
  private lean(want: Want, hands: HandReading[]): number {
    const [a, b] = want.by.map((id) => hands.find((r) => r.id === id)!.features.grip).sort((p, q) => p.x - q.x) as [Point, Point];
    return (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  }

  private begin(want: Want, hands: HandReading[], commands: Command[]): void {
    this.active = want;
    this.isPinched = hands.some((r) => r.id === want.by[0] && r.pose === "pinch");
    this.lastGood = this.time;
    this.last = null;
    this.slack = 0;
    this.dwell = null;
    this.stillSince = this.time;
    if (want.by.length === 1) this.owner = want.by[0]!;
    if (usesBoth(want.mode)) {
      // The usual distance while both hands took hold, rather than whatever the last picture showed.
      const spreads = [...(this.candidate?.spreads ?? [])].sort((a, b) => a - b);
      this.zoom = { start: spreads[Math.floor(spreads.length / 2)] ?? this.spread(want, hands), asked: 0, shown: 0 };
    }
    if (want.mode === "grab") {
      const hand = hands.find((r) => r.id === want.by[0])!;
      const isAimed = this.cursor !== null;
      this.cursor ??= this.spotOf(hand);
      this.wrist = { palm: hand.features.palm, roll: hand.features.roll, nearer: 0, twist: 0, given: { nearer: 0, twist: 0 } };
      commands.push({ do: "grab", at: this.cursor, isAimed });
    }
    if (want.mode === "stretch") {
      const [a, b] = want.by.map((id) => this.spotOf(hands.find((r) => r.id === id)!)) as [Spot, Spot];
      this.pair = { angle: this.lean(want, hands), turned: 0, given: 0 };
      commands.push({ do: "grab", at: null, isAimed: false, between: [a, b] });
    }
    if (AT_REST.has(want.mode) || usesBoth(want.mode)) this.cursor = null;
    this.aimedBy = null;
    this.finger = { straightest: 0, straightAt: this.time, isOff: false };
    this.openSince = null;
    this.candidate = null;
  }

  private end(commands: Command[], next: Want | null = null): void {
    const { mode, by } = this.active!;
    this.active = null;
    this.trend = STILL_TREND;
    if (points(mode) && !(next && points(next.mode))) commands.push({ do: "leave" });
    if (mode === "grab" || mode === "stretch") commands.push({ do: "drop" });
    if (mode === "draw") commands.push({ do: "lift", from: this.finger.straightAt });
    // A hand still pinching after a zoom, or after it was lost, has to open before it can take hold again.
    if (this.isPinched && !(next && usesBoth(next.mode))) for (const id of by) this.spend(id, "pinch");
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
        // A change of shape moves the part of the hand that points, which isn't a movement of the hand.
        if (this.aimedBy !== hand.pose) [this.aimedBy, this.last] = [hand.pose, null];
        const tip = mode === "select" ? f.pairTip : hand.pose === "palm" || hand.pose === "pinch" ? f.grip : f.indexTip;
        const at = this.glide(spotAt(tip, area, stage, settings.sensitivity), seconds);
        commands.push({ do: "point", at });
        return mode === "select" ? this.rest(at, patience, commands) : 0;
      }
      case "draw": {
        const straight = f.extension.index;
        this.finger.straightest = Math.max(this.finger.straightest, straight);
        if (straight >= this.finger.straightest * FOLDING) this.finger.straightAt = this.time;
        const at = this.glide(spotAt(f.indexTip, area, stage, settings.sensitivity), seconds);
        // The cursor waits at the edge for a hand that has gone past it, but a line along the edge is not what was drawn.
        const isOff = isBeyond(f.indexTip, area, settings.sensitivity);
        if (!isOff) commands.push({ do: "ink", at, time: this.time, reach: f.palm });
        else if (!this.finger.isOff) commands.push({ do: "lift", from: this.time });
        this.finger.isOff = isOff;
        return 0;
      }
      case "pan":
      case "rotate":
      case "grab": {
        const now = mode === "rotate" ? f.centre : f.grip;
        if (mode === "grab" && f.pinch > (this.memory.get(hand.id)?.tightest ?? 0) + LETTING_GO) {
          this.last = null;
          return 0;
        }
        const more = mode === "grab" ? this.turnWrist(f, seconds) : null;
        const from = this.last && this.pastSlack(this.last, now, f.palm, mode === "grab" ? FINE_SLACK : SLACK);
        if (!from) {
          this.last ??= now;
          if (more) commands.push({ do: "drag", dx: 0, dy: 0, ...more });
          return 0;
        }
        const scale = gain(area, stage) * settings.sensitivity * (mode === "grab" ? 1 : mode === "pan" ? settings.pan : settings.rotate);
        const { dx, dy } = displacement(from, now, scale, stage);
        this.last = now;
        if (dx === 0 && dy === 0 && !more) return 0;
        if (mode === "grab") commands.push({ do: "drag", dx, dy, ...more });
        else commands.push({ do: mode, dx, dy });
        this.trend = { zoom: 0, x: trendOf(dx, 1.2), y: trendOf(dy, 1.2) };
        if (this.cursor) this.cursor = { left: this.cursor.left + dx, top: this.cursor.top + dy };
        else this.cursor = spotAt(now, area, stage, settings.sensitivity);
        return 0;
      }
      case "zoom":
      case "stretch": {
        const spread = this.spread(this.active!, hands);
        this.zoom.asked = mode === "zoom" ? zoomAsked(this.zoom.start, spread, settings.zoom) : stretchAsked(this.zoom.start, spread);
        const step = zoomStep(this.zoom.shown, this.zoom.asked, seconds);
        const isStill = Math.abs(step) < 1e-4;
        if (!isStill) this.zoom.shown += step;
        if (mode === "stretch") {
          const moved = this.movePair(hands, gain(area, stage) * settings.sensitivity, stage);
          if (!isStill || moved) commands.push({ do: "stretch", factor: isStill ? 1 : Math.exp(step), ...moved });
        } else if (!isStill) commands.push({ do: "zoom", factor: Math.exp(step), at: stage.focus });
        if (isStill) return 0;
        this.trend = { zoom: trendOf(step, 0.002), x: 0, y: 0 };
        return 0;
      }
      case "reset":
      case "clear":
      case "finish": {
        // A hand waving past is not a hand held up.
        if (mode !== "finish" && f.speed > RESET_SPEED) this.stillSince = this.time;
        const progress = (this.time - this.stillSince) / ((mode === "finish" ? FINISH_MS : RESET_MS) * patience);
        if (progress < 1) return progress;
        commands.push({ do: mode });
        this.end(commands);
        this.spend(hand.id, hand.pose);
        return 0;
      }
      default:
        return 0;
    }
  }

  /** Where a movement is to be counted from, or null while it is still too small to have been meant. */
  private pastSlack(from: Point, to: Point, palm: number, slack: number): Point | null {
    if (this.slack >= slack) return from;
    this.slack = flatDistance(from, to) / palm;
    if (this.slack < slack) return null;
    // Only the slack is left out. When pictures are far apart, the rest of this one's movement matters.
    const share = slack / this.slack;
    return { x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share, z: 0 };
  }

  /** How much nearer a holding hand has come, and how far it has turned, since the last picture. Null if neither. */
  private turnWrist(f: Features, seconds: number): { nearer?: number; twist?: number } | null {
    const { wrist } = this;
    const even = (over: number) => 1 - Math.exp(-seconds / over);
    wrist.nearer += (Math.log(f.palm / wrist.palm) - wrist.nearer) * even(DEPTH_SECONDS);
    wrist.twist += round(f.roll - wrist.roll - wrist.twist) * even(TWIST_SECONDS);
    const [nearer, twist] = [beyond(wrist.nearer, DEPTH_SLACK) - wrist.given.nearer, beyond(wrist.twist, TWIST_SLACK) - wrist.given.twist];
    if (nearer === 0 && twist === 0) return null;
    wrist.given = { nearer: wrist.given.nearer + nearer, twist: wrist.given.twist + twist };
    return { ...(nearer !== 0 && { nearer }), ...(twist !== 0 && { twist }) };
  }

  /** How the middle between two hands has moved, and the line between them turned, since the last picture. */
  private movePair(hands: HandReading[], scale: number, stage: Stage): { dx?: number; dy?: number; twist?: number } | null {
    const [a, b] = this.active!.by.map((id) => hands.find((r) => r.id === id)!.features) as [Features, Features];
    const middle: Point = { x: (a.grip.x + b.grip.x) / 2, y: (a.grip.y + b.grip.y) / 2, z: 0 };
    this.pair.turned += round(this.lean(this.active!, hands) - this.pair.angle - this.pair.turned);
    const twist = beyond(this.pair.turned, TURN_SLACK) - this.pair.given;
    this.pair.given += twist;
    const from = this.last && this.pastSlack(this.last, middle, (a.palm + b.palm) / 2, SLACK);
    if (!from) {
      this.last ??= middle;
      return twist === 0 ? null : { twist };
    }
    this.last = middle;
    const { dx, dy } = displacement(from, middle, scale, stage);
    return { dx, dy, ...(twist !== 0 && { twist }) };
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
      isOff: this.active?.mode === "draw" && this.finger.isOff,
      trend: this.trend,
      hands,
    };
  }
}

/** What a shape means on this kind of graph, in what the person is doing. A pinch depends on what is under it as well. */
function modeFor(pose: Exclude<Pose, "pinch">, stage: Stage): Exclude<Mode, "idle"> | null {
  if (pose === "none") return null;
  const { activity, sketch = "none" } = stage;
  if (activity === "draw" || activity === "create") {
    switch (pose) {
      // Nothing is added to a drawing while the person is being asked about it.
      case "point": case "rotate": return sketch === "waiting" ? "point" : "draw";
      // Two fingers move the cursor without leaving a line.
      case "two": return "point";
      case "palm": return sketch === "none" ? "point" : "clear";
      case "fist": return sketch === "none" ? "paused" : "finish";
    }
  }
  switch (pose) {
    // A flat graph can't be turned. The shape is close to pointing, so that is what it does there.
    case "rotate": return stage.kind === "space" ? "rotate" : "point";
    case "two": return stage.selects && activity === "navigate" ? "select" : "point";
    case "point": return "point";
    // While things are being moved, an open hand is one about to take hold of something.
    case "palm": return activity === "navigate" ? "reset" : "point";
    case "fist": return "paused";
  }
}
