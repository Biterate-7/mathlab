import { createStore, type StoreApi } from "zustand/vanilla";
import { problem, type SpeechPhase, type SpeechProblem, type SpeechProvider, type SpeechSession, type Utterance } from "./provider";

/** Off, or listening while a button is held, or listening until told to stop. */
export type ListeningMode = "off" | "push" | "continuous";

export interface ListeningState {
  mode: ListeningMode;
  /** What the microphone is doing. Null means it is off. */
  phase: SpeechPhase | null;
  interim: string;
  /** Speech still being turned into words. */
  waiting: number;
  /** How much of the speech model has been downloaded. */
  progress: number | null;
  problem: SpeechProblem | null;
}

export interface ListeningOptions {
  /** Null when nothing can recognise speech here. */
  provider(): SpeechProvider | null;
  lang(): string;
  onUtterance(utterance: Utterance, mode: "push" | "continuous"): void;
}

/** One time the microphone was opened. It may still be finishing its words after the next has begun. */
interface Turn {
  session: SpeechSession | null;
  waiting: number;
  isFinishing: boolean;
}

const OFF: ListeningState = { mode: "off", phase: null, interim: "", waiting: 0, progress: null, problem: null };

/**
 * Keeps the microphone under the person's control. It starts off, opens only
 * when they press to speak or turn on continuous listening, and closes at once
 * when they stop, leave, or something goes wrong.
 */
export class Listening {
  readonly store: StoreApi<ListeningState> = createStore(() => OFF);
  private readonly turns = new Set<Turn>();
  private current: Turn | null = null;

  constructor(private readonly options: ListeningOptions) {}

  private set(change: Partial<ListeningState>): void {
    this.store.setState(change);
  }
  private count(): void {
    this.set({ waiting: [...this.turns].reduce((sum, t) => sum + Math.max(t.waiting, t.isFinishing ? 1 : 0), 0) });
  }
  get isOpen(): boolean {
    return this.store.getState().phase !== null;
  }

  /** Continuous listening begins as soon as it is chosen. Push to speak waits for `press`. */
  setMode(mode: ListeningMode): void {
    if (this.store.getState().mode === mode) return;
    this.release();
    this.set({ mode, problem: null });
    if (mode === "continuous") this.begin(true);
  }

  press(): void {
    if (this.store.getState().mode === "push" && !this.isOpen) this.begin(false);
  }

  /** Turns the microphone off and finishes with what was already said. Continuous listening ends with it. */
  release(): void {
    const turn = this.current;
    this.current = null;
    this.set({ phase: null, interim: "", progress: null, ...(this.store.getState().mode === "continuous" ? { mode: "off" } : {}) });
    if (!turn) return;
    turn.isFinishing = true;
    this.count();
    turn.session?.finish();
  }

  /** Turns the microphone off and forgets everything that was said and not yet written. */
  close(): void {
    const turns = [...this.turns];
    this.turns.clear();
    this.current = null;
    for (const { session } of turns) session?.cancel();
    this.store.setState(OFF);
  }

  clearProblem(): void {
    this.set({ problem: null });
  }

  private begin(continuous: boolean): void {
    const provider = this.options.provider();
    if (!provider) return this.set({ mode: "off", problem: problem("unsupported") });
    const turn: Turn = { session: null, waiting: 0, isFinishing: false };
    this.turns.add(turn);
    this.current = turn;
    this.set({ problem: null, phase: "starting", interim: "" });
    const show = (change: Partial<ListeningState>) => {
      if (this.current === turn) this.set(change);
    };
    turn.session = provider.open({ continuous, lang: this.options.lang() }, {
      onPhase: (phase) => show(phase === "loading" ? { phase } : { phase, progress: null }),
      onInterim: (interim) => show({ interim }),
      onProgress: (progress) => show({ progress }),
      onWaiting: (waiting) => {
        if (!this.turns.has(turn)) return;
        turn.waiting = waiting;
        this.count();
      },
      onProblem: (reason) => {
        if (this.turns.has(turn)) this.set({ problem: reason });
      },
      onUtterance: (utterance) => {
        if (this.turns.has(turn)) this.options.onUtterance(utterance, continuous ? "continuous" : "push");
      },
      onEnd: () => {
        if (!this.turns.delete(turn)) return;
        this.count();
        if (this.current !== turn) return;
        this.current = null;
        this.set({ phase: null, interim: "", progress: null, ...(continuous ? { mode: "off" } : {}) });
      },
    });
  }
}
