import { createStore, type StoreApi } from "zustand/vanilla";
import type { Camera, OpenCamera } from "./camera";
import { GestureEngine, type Command, type EngineState, type Mode, type Stage } from "./engine";
import { Glide } from "./glide";
import { Introduction, type IntroState } from "./introduction";
import { Pace, type Verdict } from "./pace";
import type { Pose } from "./poses";
import { isProblem, problem, type HandProblem, type ProblemCode } from "./problems";
import type { CreateRecognizer, Recognizer } from "./recognizer";
import { DEFAULT_SETTINGS, loadSettings, saveSettings, type HandSettings } from "./settings";
import { smoothingFor } from "./smoothing";
import type { GraphTarget, Targets } from "./targets";
import { HandTracker, type TrackedHand } from "./tracker";
import type { RawHand, Side } from "./types";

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
  trend: EngineState["trend"];
  hands: { id: number; side: Side; pose: Pose; /** In steps of 5 of 100. */ confidence: number }[];
  /** Set when the last attempt to select found nothing there. */
  missed: boolean;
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
}

/** With no new picture for this long, whatever was going on ends. */
const STALLED_MS = 500;
const WATCH_MS = 200;
/** How long a graph may be away, as while its expression is being edited, before the camera is turned off. */
const GRAPH_GONE_MS = 1500;
const MOST_ERRORS = 5;
const QUIET: Pick<HandsState, "mode" | "coming" | "held" | "letGo" | "trend" | "hands" | "missed"> = {
  mode: "idle", coming: null, held: false, letGo: false, trend: { zoom: 0, x: 0, y: 0 }, hands: [], missed: false,
};

export class HandSession {
  readonly store: StoreApi<HandsState>;
  private readonly tracker = new HandTracker();
  private readonly engine = new GestureEngine();
  private readonly glide = new Glide();
  private readonly listeners = new Set<(frame: LiveFrame | null) => void>();
  private pace = new Pace();
  private introduction: Introduction | null = null;
  private camera: Camera | null = null;
  private recognizer: Recognizer | null = null;
  /** Raised by every start and stop, so that whatever an earlier one was waiting for is thrown away. */
  private run = 0;
  private isBusy = false;
  private lastAsked = -Infinity;
  private lastPicture = 0;
  private errors = 0;
  private watchdog: ReturnType<typeof setInterval> | undefined;
  private gone: ReturnType<typeof setTimeout> | undefined;
  private cancelFrame: (() => void) | null = null;
  private lastFrame = 0;
  private stopYielding: (() => void) | null = null;
  private yieldingTo: HTMLElement | null = null;
  private missing: string | null = null;
  private isHidden = false;

  constructor(private readonly parts: SessionParts) {
    this.store = createStore<HandsState>(() => ({
      isOpen: false, status: "off", problem: null, pausedBy: null, stream: null, verdict: "good", settings: loadSettings(parts.storage), introduction: null, ...QUIET,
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

  // ------------------------------------------------------------- the panel

  /** Shows the panel for a graph. Doesn't touch the camera. */
  open(targetId: string, kind: GraphTarget["kind"]): void {
    this.letGo();
    this.store.setState({ isOpen: true });
    this.parts.targets.choose(targetId);
    if (!this.state.settings.introduced && this.state.status !== "on") this.introduce(kind);
  }

  /** Closing the panel always turns the camera off, so it can't be on without a sign of it. */
  close(): void {
    this.stop();
    this.introduction = null;
    this.parts.targets.choose(null);
    this.store.setState({ isOpen: false, introduction: null });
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
    this.store.setState({ stream: null, ...QUIET });
    for (const listener of this.listeners) listener(null);
  }

  private begin(camera: Camera, run: number): void {
    this.pace = new Pace();
    this.errors = 0;
    this.lastAsked = -Infinity;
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

  private async look(camera: Camera, time: number, run: number): Promise<void> {
    const { recognizer } = this;
    // A picture that comes while the last is still being read is skipped, never queued, so there is no growing delay.
    if (!recognizer || this.isBusy || time - this.lastAsked < this.pace.interval - 4) return;
    this.isBusy = true;
    this.lastAsked = time;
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
      if (run === this.run) this.isBusy = false;
    }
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
    const hands = this.tracker.update({ time, aspect, hands: raw }, smoothingFor(settings.smoothing));
    const target = this.parts.targets.active;
    const stage = target && stageOf(target);
    // Without a graph the hands are still shown, but there is nothing for them to do.
    const { commands, state } = this.engine.update({ hands: stage ? hands : [], time, aspect, stage: stage ?? NO_STAGE, settings });
    let missed = state.mode === "select" && this.state.missed;
    for (const command of target ? commands : []) {
      const found = this.carryOut(command, target!);
      if (command.do === "select") missed = found === false;
    }
    if (state.held || state.mode === "idle" || state.mode === "paused") this.glide.drop();
    if (this.introduction) {
      const better = this.introduction.observe(state, commands, time, settings);
      if (better) this.change(better);
    }
    this.publish(state, missed);
    for (const listener of this.listeners) listener({ engine: state, hands, aspect });
  }

  /** Only selecting has an answer: whether there was anything to select. */
  private carryOut(command: Command, target: GraphTarget): boolean | void {
    switch (command.do) {
      case "point": return target.point?.(command.at);
      case "select": return target.select?.(command.at) ?? false;
      case "leave": return target.leave?.();
      case "reset":
        this.glide.drop();
        return target.reset();
      default:
        this.glide.add(command);
        this.keepGliding();
    }
  }

  private keepGliding(): void {
    if (this.cancelFrame) return;
    this.lastFrame = performance.now();
    const run = (now: number) => {
      this.cancelFrame = null;
      const target = this.parts.targets.active;
      if (!target) return this.glide.drop();
      const moves = this.glide.step(Math.min(0.05, Math.max(0.004, (now - this.lastFrame) / 1000)));
      this.lastFrame = now;
      for (const move of moves) {
        if (move.do === "pan") target.pan(move.dx, move.dy);
        else if (move.do === "rotate") target.rotate?.(move.dx, move.dy);
        else target.zoom(move.factor, move.at);
      }
      // Nothing runs while nothing moves.
      if (this.glide.isMoving) this.cancelFrame = this.parts.onNextFrame(run);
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
      sameHands && sameTrend && state.mode === now.mode && state.coming === now.coming && state.held === now.held && state.letGo === now.letGo && missed === now.missed && introduction === now.introduction
    ) return;
    const { mode, coming, held, letGo } = state;
    this.store.setState({ mode, coming, held, letGo, missed, introduction, hands: sameHands ? now.hands : hands, trend: sameTrend ? now.trend : state.trend });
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
    this.glide.drop();
    this.cancelFrame?.();
    this.cancelFrame = null;
    const target = this.parts.targets.active;
    for (const command of commands) if (target) this.carryOut(command, target);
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
    } else if (this.missing !== activeId) {
      this.missing = activeId;
      this.letGo();
      clearTimeout(this.gone);
      this.gone = setTimeout(() => {
        if (this.parts.targets.active) return;
        const wasOn = this.camera !== null || this.state.status === "asking";
        this.close();
        if (wasOn) this.parts.notify("The graph was closed, so hand tracking and the camera were turned off.");
      }, GRAPH_GONE_MS);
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

const NO_STAGE: Stage = { kind: "plane", width: 1, height: 1, selects: false, focus: null };

/** The graph's size and abilities now, or null while it isn't laid out. */
function stageOf(target: GraphTarget): Stage | null {
  const { clientWidth: width, clientHeight: height } = target.element;
  if (width < 2 || height < 2) return null;
  return { kind: target.kind, width, height, selects: target.select !== undefined, focus: target.focus?.() ?? null };
}
