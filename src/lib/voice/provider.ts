/**
 * What MathLab needs of a speech recogniser, whichever it is. A recogniser
 * turns sound into words and knows nothing of mathematics.
 */
export interface Utterance {
  transcript: string;
  /** How sure the recogniser is, from 0 to 1, or null if it doesn't say. */
  confidence: number | null;
  /** When it was said, in milliseconds from the start of listening. Null if the recogniser doesn't say. */
  span: { start: number; end: number } | null;
}

export type SpeechProblem = {
  code: "blocked" | "no-microphone" | "disconnected" | "nothing-heard" | "network" | "unsupported" | "failed";
  message: string;
};

/** "starting" covers asking for permission. "hearing" is while someone is speaking. */
export type SpeechPhase = "starting" | "loading" | "listening" | "hearing";

export interface SpeechEvents {
  onPhase(phase: SpeechPhase): void;
  /** Words that may still change. Empty once they have settled. */
  onInterim(text: string): void;
  onUtterance(utterance: Utterance): void;
  /** How many stretches of speech are waiting to be turned into words. */
  onWaiting(count: number): void;
  /** Between 0 and 1, while something large is being fetched. */
  onProgress(fraction: number): void;
  onProblem(problem: SpeechProblem): void;
  /** The microphone is off and nothing more will come. Always the last event. */
  onEnd(): void;
}

export interface SpeechSession {
  /** Turns the microphone off now, and finishes with what was already said. */
  finish(): void;
  /** Turns the microphone off now and forgets what was said. */
  cancel(): void;
}

export interface OpenOptions {
  /** Keep listening through pauses, cutting what is said into separate utterances. */
  continuous: boolean;
  lang: string;
}

export interface SpeechProvider {
  open(options: OpenOptions, events: SpeechEvents): SpeechSession;
}

export const PROBLEMS = {
  blocked: "The microphone is blocked. Allow it for this site in the browser’s settings, then try again.",
  "no-microphone": "No microphone was found.",
  disconnected: "The microphone was disconnected, so listening has stopped.",
  "nothing-heard": "Nothing was heard. Check the microphone and try again.",
  network: "The speech service couldn’t be reached. Check the connection and try again.",
  unsupported: "This browser can’t listen here. You can type instead.",
  failed: "Speech recognition stopped working. You can type instead.",
} as const satisfies Record<SpeechProblem["code"], string>;

export const problem = (code: SpeechProblem["code"], message: string = PROBLEMS[code]): SpeechProblem => ({ code, message });
