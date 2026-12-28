import { createStore, type StoreApi } from "zustand/vanilla";
import type { Camera, OpenCamera } from "./camera";
import { GestureEngine, type Activity, type Command, type EngineState, type Mode, type Stage } from "./engine";
import { Glide, type Seen } from "./glide";
import { handleAt, type Grip, type Handle, type Pull, type Wrist } from "./handles";
import { Introduction, type IntroState } from "./introduction";
import { Lead, easedBy } from "./lead";
import { Pace, type Verdict } from "./pace";
import type { Pose } from "./poses";
import { isProblem, problem, type HandProblem, type ProblemCode } from "./problems";
import type { CreateRecognizer, Recognizer } from "./recognizer";
import { DEFAULT_SETTINGS, loadSettings, saveSettings, type HandSettings } from "./settings";
import { smoothingFor, type Need } from "./smoothing";
import { ONLY_LOOKING, type GraphTarget, type Targets } from "./targets";
import { HandTracker, type TrackedHand } from "./tracker";
import type { RawHand, Side, Spot } from "./types";

/**
 * Hand tracking from start to finish: the camera, the model, the gestures and
 * the graph they act on. The camera is on only between `start` and any of
 * `pause`, `stop`, a fault, the page being hidden, or the graph going away.
 */
export type Status = "off" | "asking" | "loading" | "on" | "paused" | "failed";

/** What the interface shows. Changes only when something a person could notice does, not with every picture. */
export interface HandsState {
  isOpen: boolean;
  status: Status;
  problem: HandProblem | null;
  /** Why it was paused, when nobody asked for that. */
  pausedBy: "person" | "hidden" | null;
  /** For the preview. */
  stream: MediaStream | null;
  mode: Mode;
  coming: Mode | null;
  held: boolean;
  letGo: boolean;
  isOff: boolean;
  trend: EngineState["trend"];
  hands: { id: number; side: Side; pose: Pose; /** In steps of 5 of 100. */ confidence: number }[];
  /** Set when the last attempt to select found nothing there. */
  missed: boolean;
  activity: Activity;
  /** What the hand is over, or has hold of. */
  over: { id: string; label: string; isHeld: boolean } | null;
  verdict: Verdict;
  settings: HandSettings;
  introduction: IntroState | null;
}

/** Everything about one picture, for what is drawn with each one. */
export interface LiveFrame {
  engine: EngineState;
  hands: TrackedHand[];
  aspect: number;
}

export interface SessionParts {
  openCamera: OpenCamera;
  createRecognizer: CreateRecognizer;
  targets: Targets;
  storage: Pick<Storage, "getItem" | "setItem"> | null;
  /** The screen's rhythm. Returns how to cancel. */
  onNextFrame(run: (time: number) => void): () => void;
  /** Tells the person something they may not be looking at the panel for. */
  notify(message: string): void;
  /** The buttons on screen that hands can press, placed as they are over the graph. */
  presses?(graph: HTMLElement): Handle[];
}

/** With no new picture for this long, whatever was going on ends. */
const STALLED_MS = 500;
const WATCH_MS = 200;
/** However old a picture says it is, no more than this is made up for. */
const MOST_AGE_MS = 80;
/** How still a hand has to be held for what it is doing. */
const NEEDS: Partial<Record<Mode, Need>> = { draw: "fine", pan: "broad", rotate: "broad", zoom: "broad", stretch: "broad" };
/** How long a graph may be away, as while its expression is being edited, before the camera is turned off. */
const GRAPH_GONE_MS = 1500;
/** The same for one that was chosen before it was there, whose mathematics may still have to be worked out. */
const GRAPH_COMING_MS = 10_000;
const MOST_ERRORS = 5;
const QUIET: Pick<HandsState, "mode" | "coming" | "held" | "letGo" | "isOff" | "trend" | "hands" | "missed" | "over"> = {
  mode: "idle", coming: null, held: false, letGo: false, isOff: false, trend: { zoom: 0, x: 0, y: 0 }, hands: [], missed: false, over: null,
};

export class HandSession {
  readonly store: StoreApi<HandsState>;
  private readonly tracker = new HandTracker();
  private readonly engine = new GestureEngine();
  private readonly glide = new Glide();
  private readonly listeners = new Set<(frame: LiveFrame | null) => void>();
  private readonly followers = new Set<(cursor: Spot | null) => void>();
  private pace = new Pace();
  private introduction: Introduction | null = null;
  private camera: Camera | null = null;
  private recognizer: Recognizer | null = null;
  /** Raised by every start and stop, so that whatever an earlier one was waiting for is thrown away. */
  private run = 0;
  private isBusy = false;
  /** When the last picture was handed to the model. */
  private asked = -Infinity;
  /** The latest picture that came while there was no time for it. */
  private unseen: number | null = null;
  private again: ReturnType<typeof setTimeout> | undefined;
  private lastPicture = 0;
  /** When the last picture that was read had been taken. */
  private lastTaken = -Infinity;
  private errors = 0;
  private watchdog: ReturnType<typeof setInterval> | undefined;
  private gone: ReturnType<typeof setTimeout> | undefined;
  private cancelFrame: (() => void) | null = null;
  private lastFrame = 0;
  private stopYielding: (() => void) | null = null;
  private yieldingTo: HTMLElement | null = null;
  private missing: string | null = null;
  /** One that was chosen before it was on the page. */
  private awaited: string | null = null;
  private isHidden = false;
  /** What a hand has hold of, and where it has taken it. */
  /** What can be taken hold of, as worked out for the latest picture. */
  private readonly known = new Map<Activity, readonly Handle[]>();
  private grip: { grip: Grip; at: Spot; wrist: Wrist; pull: Pull } | null = null;
  /** The cursor as it is on screen, and where the hand was last seen. */
  private pointer: { at: Spot; seen: Spot; lead: Lead } | null = null;

  constructor(private readonly parts: SessionParts) {
    this.store = createStore<HandsState>(() => ({
      isOpen: false, status: "off", problem: null, pausedBy: null, stream: null, verdict: "good", settings: loadSettings(parts.storage), introduction: null, activity: "navigate", ...QUIET,
    }));
    parts.targets.store.subscribe(() => this.followTarget());
  }

  get state(): HandsState {
    return this.store.getState();
  }

  /** Called with every picture while the camera is on, and with null once it is off. */
  onPicture(listener: (frame: LiveFrame | null) => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /**
   * Called with every frame of the screen in which the cursor moves. It is ahead
   * of the pictures by about as much as they are late, and never belongs in the
   * mathematics.
   */
  onCursor(listener: (cursor: Spot | null) => void): () => void {
    this.followers.add(listener);
    return () => void this.followers.delete(listener);
  }

  // ------------------------------------------------------------- the panel

  /** Shows the panel for a graph. Doesn't touch the camera. */
  open(targetId: string, kind: GraphTarget["kind"]): void {
    this.letGo();
    this.store.setState({ isOpen: true });
    // It may still be loading.
    this.awaited = targetId;
    this.parts.targets.choose(targetId);
    if (!this.state.settings.introduced && this.state.status !== "on") this.introduce(kind);
  }

  /** Goes on with another graph, which may be on the page only in a moment. The camera stays on. */
  pass(targetId: string, activity: Activity): void {
    if (!this.state.isOpen) return;
    this.letGo();
    this.store.setState({ activity, over: null });
    this.awaited = targetId;
    this.parts.targets.choose(targetId);
  }

  /** Closing the panel always turns the camera off, so it can't be on without a sign of it. */
  close(): void {
    this.stop();
    this.introduction = null;
    this.parts.targets.choose(null);
    this.store.setState({ isOpen: false, introduction: null, activity: "navigate" });
  }

  /** Changes what hands are for. Whatever they were doing ends first. */
  choose(activity: Activity): void {
    if (activity === this.state.activity || !this.activities.includes(activity)) return;
    this.letGo();
    this.store.setState({ activity, over: null });
  }

  /** What the graph in hand can be used for. */
  get activities(): readonly Activity[] {
    return this.parts.targets.active?.activities?.() ?? ONLY_LOOKING;
  }

  // ------------------------------------------------------------ the camera

  /** Only ever called because the person asked for the camera. */
  async start(): Promise<void> {
    if (["asking", "loading", "on"].includes(this.state.status)) return;
    this.run += 1;
    const { run } = this;
    const isCurrent = () => run === this.run;
    this.store.setState({ status: "asking", problem: null, pausedBy: null });
    try {
      const camera = await this.parts.openCamera(() => isCurrent() && this.fail("lost"));
      // Turned off while the browser was still asking.
      if (!isCurrent()) return camera.close();
      this.camera = camera;
      if (this.isHidden) return this.pause("hidden");
      this.store.setState({ status: "loading", stream: camera.stream });
      if (!this.recognizer) {
        const recognizer = await this.parts.createRecognizer();
        if (!isCurrent()) return recognizer.close();
        this.recognizer = recognizer;
      }
      this.begin(camera, run);
    } catch (error) {
      if (!isCurrent()) return;
      if (!isProblem(error)) console.error("Hand tracking could not start", error);
      this.fail(isProblem(error) ? error.code : "failed");
    }
  }

  /** Turns the camera off but keeps everything ready to go on. */
  pause(by: "person" | "hidden" = "person"): void {
    if (!this.camera) return this.stop();
    this.closeCamera();
    this.store.setState({ status: "paused", pausedBy: by });
  }

  /** Turns everything off and gives back the memory. */
  stop(): void {
    this.closeCamera();
    this.recognizer?.close();
    this.recognizer = null;
    this.store.setState({ status: "off", problem: null, pausedBy: null });
  }

  /** The camera is never on in a page nobody is looking at, and doesn't come back on by itself. */
  setHidden(isHidden: boolean): void {
    this.isHidden = isHidden;
    if (isHidden && this.camera) this.pause("hidden");
  }

  private fail(code: ProblemCode): void {
    this.closeCamera();
    this.recognizer?.close();
    this.recognizer = null;
    this.store.setState({ status: "failed", problem: problem(code) });
  }

  private closeCamera(): void {
    this.run += 1;
    this.letGo();
    clearInterval(this.watchdog);
    clearTimeout(this.gone);
    this.missing = null;
    this.stopYielding?.();
    this.camera?.close();
    this.camera = null;
    this.tracker.reset();
    this.engine.reset();
    this.isBusy = false;
    clearTimeout(this.again);
    this.unseen = null;
    this.follow(null);
    this.store.setState({ stream: null, ...QUIET });
    for (const listener of this.listeners) listener(null);
  }

  private begin(camera: Camera, run: number): void {
    this.pace = new Pace();
    this.errors = 0;
    this.asked = -Infinity;
    this.lastTaken = -Infinity;
    this.lastPicture = performance.now();
    this.store.setState({ status: "on", verdict: "good" });
    if (this.introduction?.state.step === "welcome") this.nextStep();
    camera.watch((time) => void this.look(camera, time, run));
    // Pictures can stop without any error, as when a laptop is closed.
    this.watchdog = setInterval(() => {
      if (this.state.mode !== "idle" && performance.now() - this.lastPicture > STALLED_MS) this.suspend();
    }, WATCH_MS);
    this.followTarget();
  }

  // ---------------------------------------------------------- each picture

  /**
   * Reads the latest picture there is. One that comes while another is being read
   * is never queued, so there is no growing delay, but it isn't thrown away
   * either: as soon as there is time, the newest one is read. Waiting for the
   * camera's next picture instead would halve the rate of a computer that is only
   * a little slower than its camera.
   */
  private async look(camera: Camera, time: number, run: number): Promise<void> {
    const { recognizer } = this;
    if (!recognizer || run !== this.run) return;
    const wait = this.asked + this.pace.interval - 4 - performance.now();
    if (this.isBusy || wait > 0) {
      this.unseen = time;
      clearTimeout(this.again);
      if (!this.isBusy) this.again = setTimeout(() => this.lookAgain(camera, run), wait);
      return;
    }
    this.isBusy = true;
    this.unseen = null;
    this.asked = performance.now();
    try {
      const picture = await camera.grab();
      if (run !== this.run) return picture?.close();
      if (!picture) return;
      const { hands, took } = await recognizer.find(picture, time);
      if (run !== this.run) return;
      this.errors = 0;
      this.lastPicture = performance.now();
      this.read(hands, time, camera.aspect());
      await this.keepPace(recognizer, took);
    } catch (error) {
      if (run !== this.run) return;
      this.errors += 1;
      console.error("A picture could not be read", error);
      this.suspend();
      if (isProblem(error) || this.errors >= MOST_ERRORS) this.fail(isProblem(error) ? error.code : "failed");
    } finally {
      if (run === this.run) {
        this.isBusy = false;
        this.lookAgain(camera, run);
      }
    }
  }
  private lookAgain(camera: Camera, run: number): void {
    if (this.unseen !== null) void this.look(camera, this.unseen, run);
  }

  private async keepPace(recognizer: Recognizer, took: number): Promise<void> {
    const change = this.pace.record(took, recognizer.delegate);
    if (change) {
      this.suspend();
      await recognizer.switchTo(change);
      return;
    }
    const { verdict } = this.pace;
    if (verdict === "hopeless") this.fail("slow");
    else if (verdict !== this.state.verdict) this.store.setState({ verdict });
  }

  /** Public so that tests can stand in for the camera and the model. */
  read(raw: RawHand[], time: number, aspect: number): void {
    if (!Number.isFinite(time)) return;
    const { settings } = this.state;
    const need = NEEDS[this.state.mode];
    const hands = this.tracker.update({ time, aspect, hands: raw }, (trust) => smoothingFor(settings.smoothing, need, trust));
    // The camera's clock is the screen's, but a picture can't be from the future or from long ago.
    const now = performance.now();
    const seen: Seen = { seconds: (time - this.lastTaken) / 1000, taken: Math.min(now, Math.max(now - MOST_AGE_MS, time)) };
    this.lastTaken = time;
    this.known.clear();
    const target = this.parts.targets.active;
    const stage = target && this.stageOf(target);
    // Without a graph the hands are still shown, but there is nothing for them to do.
    const { commands, state } = this.engine.update({ hands: stage ? hands : [], time, aspect, stage: stage ?? NO_STAGE, settings });
    let missed = state.mode === "select" && this.state.missed;
    if (target) this.lookUnder(state, target);
    for (const command of target ? commands : []) {
      const found = this.carryOut(command, target!, seen);
      if (command.do === "select") missed = found === false;
    }
    if (state.held || state.mode === "idle" || state.mode === "paused") this.halt();
    if (this.introduction) {
      const better = this.introduction.observe(state, commands, time, settings);
      if (better) this.change(better);
    }
    this.publish(state, missed);
    this.follow(state.cursor, seen);
    for (const listener of this.listeners) listener({ engine: state, hands, aspect });
  }

  /** Only selecting has an answer: whether there was anything to select. */
  private carryOut(command: Command, target: GraphTarget, seen?: Seen): boolean | void {
    switch (command.do) {
      case "point": return target.point?.(command.at);
      case "select": return target.select?.(command.at) ?? false;
      case "leave": return target.leave?.();
      case "reset":
        this.glide.drop();
        return target.reset();
      case "grab": return this.grab(command, target);
      case "drop": return this.drop();
      case "ink": return target.sketch?.()?.ink(command.at, command.time, command.reach);
      case "lift": return target.sketch?.()?.lift(command.from);
      case "finish": return target.sketch?.()?.finish();
      case "clear": return target.sketch?.()?.clear();
      default:
        this.glide.add(command, seen);
        this.keepGliding();
    }
  }

  /** Notes where the hand points now, for the cursor on screen to go there. */
  private follow(cursor: Spot | null, seen?: Seen): void {
    if (!cursor) {
      if (!this.pointer) return;
      this.pointer = null;
      return this.showCursor(null);
    }
    if (!this.pointer) {
      this.pointer = { at: cursor, seen: cursor, lead: new Lead() };
      return this.showCursor(cursor);
    }
    const { seen: before, lead } = this.pointer;
    if (seen) lead.note(cursor.left - before.left, cursor.top - before.top, seen.seconds, seen.taken);
    this.pointer.seen = cursor;
    this.keepGliding();
  }
  private showCursor(at: Spot | null): void {
    for (const follower of this.followers) follower(at);
  }
  /** Moves the cursor towards where the hand is by now. False once it is there. */
  private moveCursor(seconds: number, now: number): boolean {
    if (!this.pointer) return false;
    const { at, seen, lead } = this.pointer;
    const { dx, dy } = lead.ahead(now);
    const [left, top] = [seen.left + dx - at.left, seen.top + dy - at.top];
    const isThere = dx === 0 && dy === 0 && Math.hypot(left, top) < 0.1;
    const by = isThere ? 1 : easedBy(seconds);
    this.pointer.at = { left: at.left + left * by, top: at.top + top * by };
    if (left !== 0 || top !== 0) this.showCursor(this.pointer.at);
    return !isThere;
  }

  // ------------------------------------------------------- taking hold of things

  private stageOf(target: GraphTarget): Stage | null {
    const { clientWidth: width, clientHeight: height } = target.element;
    if (width < 2 || height < 2) return null;
    const activity = this.introduction ? "navigate" : this.activity(target);
    return {
      kind: target.kind, width, height, selects: target.select !== undefined, focus: target.focus?.() ?? null, activity,
      reaches: (at, isAimed) => this.under(at, isAimed, target, activity) !== null,
      stretches: CHANGES.has(activity) && target.gathers?.(activity) === true,
      joins: activity === "grab" || activity === "rotate",
      sketch: target.sketch?.()?.state ?? "none",
    };
  }

  /** The chosen activity, or only looking if the graph now in hand has nothing for it. */
  private activity(target: GraphTarget): Activity {
    const { activity } = this.state;
    return (target.activities?.() ?? ONLY_LOOKING).includes(activity) ? activity : "navigate";
  }

  /** What a hand would take hold of at a spot. Buttons only if it was pointing at them, so that no pinch presses one by accident. */
  private under(at: Spot, isAimed: boolean, target: GraphTarget, activity = this.activity(target)): Handle | null {
    const presses = isAimed ? (this.parts.presses?.(target.element) ?? []) : [];
    return handleAt([...presses, ...this.handlesOf(target, activity)], at, this.state.over?.id ?? null);
  }
  /** Asked several times about one picture, and slow enough to answer that once has to do. */
  private handlesOf(target: GraphTarget, activity: Activity): readonly Handle[] {
    if (!CHANGES.has(activity)) return [];
    const known = this.known.get(activity) ?? target.handles?.(activity) ?? [];
    this.known.set(activity, known);
    return known;
  }

  /** Notes what the cursor is over, so that it can be shown before anything is taken hold of. */
  private lookUnder(state: EngineState, target: GraphTarget): void {
    if (this.grip) return;
    // While a hand is closing the cursor is out of use for a moment, and what it was over stays marked.
    if (!state.cursor && state.coming === "grab") return;
    const found = state.cursor && (state.mode === "point" || state.mode === "grab") ? this.under(state.cursor, true, target) : null;
    this.mark(found, false);
  }
  private mark(handle: Pick<Handle, "id" | "label"> | null, isHeld: boolean): void {
    const { over } = this.state;
    if (over?.id === handle?.id && over?.label === handle?.label && (over?.isHeld ?? false) === isHeld) return;
    this.store.setState({ over: handle && { id: handle.id, label: handle.label, isHeld } });
  }

  private grab({ at, isAimed, between }: Extract<Command, { do: "grab" }>, target: GraphTarget): void {
    this.drop();
    const handle = at ? this.under(at, isAimed, target) : null;
    const grip = at ? handle?.grab(at) : between && target.gather?.(this.activity(target), between);
    if (!grip) return;
    this.grip = { grip, at: at ?? { left: 0, top: 0 }, wrist: { nearer: 0, twist: 0 }, pull: { factor: 1, dx: 0, dy: 0, twist: 0 } };
    this.mark(handle ?? { id: "", label: "Both hands" }, true);
  }
  private drop(): void {
    if (!this.grip) return;
    // It is left where the hand let go, not where the smoothing had got to.
    this.moveHeld(this.glide.rest());
    const { grip } = this.grip;
    this.grip = null;
    grip.drop();
    this.mark(null, false);
  }
  private moveHeld(moves: ReturnType<Glide["step"]>): void {
    const held = this.grip;
    if (!held) return;
    for (const move of moves) {
      if (move.do === "drag") {
        held.at = { left: held.at.left + move.dx, top: held.at.top + move.dy };
        held.wrist = { nearer: held.wrist.nearer + (move.nearer ?? 0), twist: held.wrist.twist + (move.twist ?? 0) };
        held.grip.move(held.at, held.wrist);
      } else if (move.do === "stretch") {
        const { factor, dx, dy, twist } = held.pull;
        held.pull = { factor: factor * move.factor, dx: dx + (move.dx ?? 0), dy: dy + (move.dy ?? 0), twist: twist + (move.twist ?? 0) };
        held.grip.stretch?.(held.pull);
      }
    }
  }
  /** Stops the view where it is. What a hand has hold of still gets to where the hand has taken it. */
  private halt(): void {
    if (this.grip) this.moveHeld(this.glide.rest());
    this.glide.drop();
  }

  private keepGliding(): void {
    if (this.cancelFrame) return;
    this.lastFrame = performance.now();
    const run = (now: number) => {
      this.cancelFrame = null;
      const target = this.parts.targets.active;
      if (!target) return this.glide.drop();
      const seconds = Math.min(0.05, Math.max(0.004, (now - this.lastFrame) / 1000));
      this.lastFrame = now;
      const isPointing = this.moveCursor(seconds, now);
      const moves = this.glide.step(seconds, now);
      for (const move of moves) {
        if (move.do === "pan") target.pan(move.dx, move.dy);
        else if (move.do === "rotate") target.rotate?.(move.dx, move.dy);
        else if (move.do === "zoom") target.zoom(move.factor, move.at);
        else this.moveHeld([move]);
      }
      // Nothing runs while nothing moves.
      if (this.glide.isMoving || isPointing) this.cancelFrame = this.parts.onNextFrame(run);
    };
    this.cancelFrame = this.parts.onNextFrame(run);
  }

  private publish(state: EngineState, missed: boolean): void {
    const now = this.state;
    const hands = state.hands.map(({ id, side, pose, confidence }) => ({ id, side, pose, confidence: Math.round(confidence * 20) * 5 }));
    const introduction = this.introduction?.state ?? null;
    const sameHands = hands.length === now.hands.length && hands.every((h, i) => { const o = now.hands[i]!; return h.id === o.id && h.side === o.side && h.pose === o.pose && h.confidence === o.confidence; });
    const sameTrend = state.trend.zoom === now.trend.zoom && state.trend.x === now.trend.x && state.trend.y === now.trend.y;
    if (
      sameHands && sameTrend && state.mode === now.mode && state.coming === now.coming && state.held === now.held && state.letGo === now.letGo && state.isOff === now.isOff && missed === now.missed && introduction === now.introduction
    ) return;
    const { mode, coming, held, letGo, isOff } = state;
    this.store.setState({ mode, coming, held, letGo, isOff, missed, introduction, hands: sameHands ? now.hands : hands, trend: sameTrend ? now.trend : state.trend });
  }

  // ------------------------------------------------------------- the graph

  /** Stops whatever hands are doing to the graph, at once. */
  letGo(): void {
    this.rest(this.engine.release());
  }

  /** Stops where it is while pictures are late. The gesture isn't over if the hand is still there afterwards. */
  private suspend(): void {
    this.rest(this.engine.suspend());
  }

  private rest(commands: Command[]): void {
    this.halt();
    this.cancelFrame?.();
    this.cancelFrame = null;
    const target = this.parts.targets.active;
    for (const command of commands) if (target) this.carryOut(command, target);
    // The graph may have gone while something on it was held.
    if (!target) this.drop();
    if (this.state.mode !== "idle") this.store.setState({ mode: "idle", coming: null, held: false, trend: QUIET.trend });
  }

  private followTarget(): void {
    const { active, store } = this.parts.targets;
    const { activeId } = store.getState();
    if (active?.element !== this.yieldingTo) {
      this.stopYielding?.();
      if (active && this.camera) this.yieldTo(active.element);
    }
    if (activeId === null || !this.state.isOpen) return;
    if (active) {
      clearTimeout(this.gone);
      this.missing = null;
      this.awaited = null;
    } else if (this.missing !== activeId) {
      this.missing = activeId;
      this.letGo();
      clearTimeout(this.gone);
      this.gone = setTimeout(() => {
        if (this.parts.targets.active) return;
        const wasOn = this.camera !== null || this.state.status === "asking";
        this.close();
        if (wasOn) this.parts.notify("The graph was closed, so hand tracking and the camera were turned off.");
      }, this.awaited === activeId ? GRAPH_COMING_MS : GRAPH_GONE_MS);
    }
  }

  /** The mouse and keyboard always win: using them on the graph makes hands let go until they start a new gesture. */
  private yieldTo(element: HTMLElement): void {
    const stop = () => this.letGo();
    const events = ["pointerdown", "wheel", "keydown"] as const;
    for (const event of events) element.addEventListener(event, stop, { capture: true, passive: true });
    this.yieldingTo = element;
    this.stopYielding = () => {
      for (const event of events) element.removeEventListener(event, stop, { capture: true });
      this.stopYielding = null;
      this.yieldingTo = null;
    };
  }

  // ------------------------------------------- settings and introduction

  change(patch: Partial<HandSettings>): void {
    const settings = { ...this.state.settings, ...patch };
    this.store.setState({ settings });
    saveSettings(this.parts.storage, settings);
  }

  /** Back to the usual settings. The introduction isn't shown again because of it. */
  restoreDefaults(): void {
    this.change({ ...DEFAULT_SETTINGS, introduced: this.state.settings.introduced });
  }

  introduce(kind = this.parts.targets.active?.kind): void {
    this.introduction = new Introduction(kind === "space");
    this.store.setState({ introduction: this.introduction.state });
    if (this.state.status === "on") this.nextStep();
  }

  nextStep(): void {
    this.introduction?.next();
    this.store.setState({ introduction: this.introduction?.state ?? null });
  }

  /** Finished or skipped: either way it isn't shown again unless asked for. */
  endIntroduction(): void {
    this.introduction = null;
    this.store.setState({ introduction: null });
    this.change({ introduced: true });
  }
}

/** What hands do to the thing itself, and not to the view of it or to a drawing. */
const CHANGES: ReadonlySet<Activity> = new Set(["grab", "rotate", "manipulate"]);
const NO_STAGE: Stage = { kind: "plane", width: 1, height: 1, selects: false, focus: null, activity: "navigate" };
