import { PROBLEMS, problem, type OpenOptions, type SpeechEvents, type SpeechProblem, type SpeechProvider, type SpeechSession } from "./provider";

/**
 * Speech to text through the browser's own recogniser. MathLab never handles or
 * stores the sound. Some browsers, Chrome among them, send it to their maker.
 */
interface RecognitionResult {
  isFinal: boolean;
  0?: { transcript: string; confidence?: number };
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

const REASONS: Record<string, SpeechProblem> = {
  "not-allowed": problem("blocked"),
  "service-not-allowed": problem("unsupported", "This browser doesn’t allow speech recognition here."),
  "no-speech": problem("nothing-heard"),
  "audio-capture": problem("no-microphone"),
  network: problem("network", "The browser’s speech service couldn’t be reached."),
  "language-not-supported": problem("unsupported", "Speech recognition doesn’t support this browser’s language."),
};
const FATAL = new Set(["not-allowed", "service-not-allowed", "audio-capture", "network", "language-not-supported"]);
/** A recogniser that ends this often without a word isn't going to start working. */
const MOST_EMPTY_ENDS = 5;

export const findRecognition = (): RecognitionConstructor | null => {
  if (typeof window === "undefined") return null;
  const w = window as { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};

export class BrowserProvider implements SpeechProvider {
  constructor(private readonly create: RecognitionConstructor) {}

  open({ continuous, lang }: OpenOptions, events: SpeechEvents): SpeechSession {
    let state: "open" | "finishing" | "over" = "open";
    let current: Recognition | null = null;
    let heard = false;
    let hadProblem = false;
    let quickEnds = 0;
    /** Pushing to speak gathers one utterance, however many pieces it comes in. */
    let gathered: { transcript: string; confidence: number | null }[] = [];

    const over = () => {
      if (state === "over") return;
      state = "over";
      events.onInterim("");
      events.onEnd();
    };
    const give = (pieces: typeof gathered) => {
      const transcript = pieces.map((p) => p.transcript.trim()).filter(Boolean).join(" ");
      if (!transcript) return;
      heard = true;
      const sure = pieces.flatMap((p) => (p.confidence ? [p.confidence] : []));
      events.onUtterance({ transcript, confidence: sure.length > 0 ? Math.min(...sure) : null, span: null });
    };

    const listen = () => {
      const recognition = new this.create();
      current = recognition;
      recognition.lang = lang;
      recognition.continuous = true;
      recognition.interimResults = true;
      let given = 0;
      let pieces: typeof gathered = [];
      let interim = "";
      const isCurrent = () => current === recognition && state !== "over";

      recognition.onstart = () => isCurrent() && state === "open" && events.onPhase("listening");
      recognition.onresult = ({ results }) => {
        if (!isCurrent()) return;
        quickEnds = 0;
        const all = Array.from(results);
        const finals = all.filter((r) => r.isFinal).map((r) => ({ transcript: r[0]?.transcript ?? "", confidence: r[0]?.confidence || null }));
        interim = all.filter((r) => !r.isFinal).map((r) => r[0]?.transcript.trim() ?? "").join(" ").trim();
        if (continuous) {
          // Each result is reported again with every later one.
          for (const piece of finals.slice(given)) give([piece]);
          given = Math.max(given, finals.length);
          events.onInterim(interim);
        } else {
          pieces = finals;
          events.onInterim([...gathered, ...pieces, { transcript: interim }].map((p) => p.transcript.trim()).filter(Boolean).join(" "));
        }
        if (state === "open") events.onPhase(interim ? "hearing" : "listening");
      };
      recognition.onerror = ({ error }) => {
        if (!isCurrent() || error === "aborted" || (error === "no-speech" && (continuous || heard))) return;
        if (error !== "no-speech" || state === "finishing") {
          hadProblem = true;
          events.onProblem(REASONS[error] ?? problem("failed"));
        }
        if (FATAL.has(error)) state = "finishing";
      };
      recognition.onend = () => {
        if (!isCurrent()) return;
        // Words still being settled when it was stopped are all there will be.
        if (interim && state === "finishing") pieces = [...pieces, { transcript: interim, confidence: null }];
        if (continuous) give(pieces.slice(given));
        else gathered = [...gathered, ...pieces];
        quickEnds += 1;
        // Browsers stop by themselves after a silence. The person hasn't.
        if (state === "open" && quickEnds <= MOST_EMPTY_ENDS) return listen();
        if (state === "open") {
          hadProblem = true;
          events.onProblem(problem("failed", "The browser’s speech recogniser keeps stopping, so listening has been turned off."));
        }
        if (!continuous) give(gathered);
        if (!heard && !hadProblem && !continuous) events.onProblem(problem("nothing-heard"));
        over();
      };
      try {
        recognition.start();
      } catch {
        current = null;
        events.onProblem(problem("failed", "Speech recognition couldn’t start. You can type instead."));
        over();
      }
    };

    events.onPhase("starting");
    listen();
    return {
      finish: () => {
        if (state !== "open") return;
        state = "finishing";
        current?.stop();
      },
      cancel: () => {
        if (state === "over") return;
        over();
        current?.abort();
      },
    };
  }
}

export const UNSUPPORTED = PROBLEMS.unsupported;
