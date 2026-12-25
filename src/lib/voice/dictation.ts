/**
 * Speech to text through the browser's own recogniser. MathLab never handles or
 * stores the sound. Some browsers send it to their maker's speech service.
 */
interface RecognitionResult {
  isFinal: boolean;
  0?: { transcript: string };
}
export interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onstart: (() => void) | null;
  onresult: ((event: { results: ArrayLike<RecognitionResult> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
}
export type RecognitionConstructor = new () => Recognition;

export type DictationState = "idle" | "starting" | "listening" | "stopping";

export interface DictationEvents {
  onState(state: DictationState): void;
  /** Everything heard so far, including words that may still change. */
  onText(text: string): void;
  onProblem(message: string): void;
}

const PROBLEMS: Record<string, string> = {
  "not-allowed": "The microphone is blocked. Allow it for this site in the browser’s settings, then try again.",
  "service-not-allowed": "This browser doesn’t allow speech recognition here.",
  "no-speech": "Nothing was heard. Check the microphone and try again.",
  "audio-capture": "No microphone was found.",
  network: "The browser’s speech service couldn’t be reached.",
  "language-not-supported": "Speech recognition doesn’t support this browser’s language.",
};

export const findRecognition = (): RecognitionConstructor | null => {
  if (typeof window === "undefined") return null;
  const w = window as { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};

/** One recording at a time, started and stopped only by the person. */
export class Dictation {
  private current: Recognition | null = null;

  constructor(
    private readonly create: RecognitionConstructor,
    private readonly events: DictationEvents,
  ) {}

  start(lang: string): void {
    if (this.current) return;
    const recognition = new this.create();
    this.current = recognition;
    recognition.lang = lang;
    recognition.continuous = true;
    recognition.interimResults = true;
    let heard = "";
    let hadProblem = false;
    const isCurrent = () => this.current === recognition;

    recognition.onstart = () => isCurrent() && this.events.onState("listening");
    recognition.onresult = ({ results }) => {
      if (!isCurrent()) return;
      heard = Array.from(results, (r) => r[0]?.transcript.trim() ?? "").filter(Boolean).join(" ");
      this.events.onText(heard);
    };
    recognition.onerror = ({ error }) => {
      if (!isCurrent() || error === "aborted") return;
      hadProblem = true;
      this.events.onProblem(PROBLEMS[error] ?? "Speech recognition stopped working. You can type instead.");
    };
    recognition.onend = () => {
      if (!isCurrent()) return;
      this.current = null;
      this.events.onState("idle");
      if (!heard && !hadProblem) this.events.onProblem(PROBLEMS["no-speech"]!);
    };

    this.events.onState("starting");
    try {
      recognition.start();
    } catch {
      this.current = null;
      this.events.onState("idle");
      this.events.onProblem("Speech recognition couldn’t start. You can type instead.");
    }
  }

  /** Stops listening and keeps what was heard. */
  stop(): void {
    if (!this.current) return;
    this.events.onState("stopping");
    this.current.stop();
  }

  /** Stops at once and says nothing more. */
  cancel(): void {
    const recognition = this.current;
    this.current = null;
    recognition?.abort();
    if (recognition) this.events.onState("idle");
  }
}
