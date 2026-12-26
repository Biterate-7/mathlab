import type { Microphone, OpenMicrophone } from "./microphone";
import { problem, type OpenOptions, type SpeechEvents, type SpeechProblem, type SpeechProvider, type SpeechSession } from "./provider";
import { Resampler, Segmenter, type Segment } from "./segmenter";
import type { WhisperReply, WhisperRequest } from "./whisper.worker";

export interface WhisperWorker {
  postMessage(message: WhisperRequest, transfer?: Transferable[]): void;
  terminate(): void;
  onmessage: ((event: MessageEvent<WhisperReply>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
}

/** Longer than any utterance takes. Past it the recogniser has stuck. */
const PATIENCE_MS = 90_000;

interface Job {
  id: number;
  segment: Segment;
  done(reply: { transcript: string; confidence: number | null } | SpeechProblem): void;
}

/** One recogniser for the whole app, loaded when first needed and then kept. */
export class DeviceRecogniser {
  private worker: WhisperWorker | null = null;
  private isReady = false;
  private readonly waiting = new Set<{ ready(): void; failed(problem: SpeechProblem): void; progress(fraction: number): void }>();
  private readonly jobs = new Map<number, Job>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private nextId = 1;

  constructor(private readonly createWorker: () => WhisperWorker) {}

  load(progress: (fraction: number) => void): Promise<void> {
    if (this.isReady) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const listener = { ready: resolve, failed: reject, progress };
      this.waiting.add(listener);
      this.start().postMessage({ load: true });
    });
  }

  transcribe(segment: Segment, done: Job["done"]): () => void {
    const id = this.nextId++;
    this.jobs.set(id, { id, segment, done });
    // The sound is handed over rather than copied, so nothing here keeps it.
    this.start().postMessage({ id, audio: segment.audio }, [segment.audio.buffer]);
    this.watch();
    return () => this.jobs.delete(id);
  }

  private watch(): void {
    clearTimeout(this.timer);
    if (this.jobs.size > 0) this.timer = setTimeout(() => this.fail(problem("failed")), PATIENCE_MS);
  }

  private start(): WhisperWorker {
    if (this.worker) return this.worker;
    const worker = this.createWorker();
    this.worker = worker;
    worker.onmessage = ({ data }) => {
      if (worker !== this.worker) return;
      if ("progress" in data) for (const w of this.waiting) w.progress(data.progress);
      else if ("ready" in data) {
        this.isReady = true;
        for (const w of this.waiting) w.ready();
        this.waiting.clear();
      } else if ("failed" in data) {
        console.warn("The speech model could not be loaded:", data.detail);
        this.fail(data.failed === "network" ? problem("network", "The speech model couldn’t be downloaded. Check the connection and try again.") : problem("failed", "The speech model couldn’t be started in this browser."));
      } else {
        const job = this.jobs.get(data.id);
        this.jobs.delete(data.id);
        this.watch();
        if ("error" in data) console.warn("Speech could not be recognised:", data.error);
        job?.done("error" in data ? problem("failed", "That couldn’t be turned into words. Say it again.") : data);
      }
    };
    worker.onerror = (event) => {
      console.warn("The speech recogniser stopped", event.message);
      if (worker === this.worker) this.fail(problem("failed"));
    };
    return worker;
  }

  /** Everyone waiting is told, and the next request starts afresh. */
  private fail(reason: SpeechProblem): void {
    clearTimeout(this.timer);
    this.worker?.terminate();
    this.worker = null;
    this.isReady = false;
    const [waiting, jobs] = [[...this.waiting], [...this.jobs.values()]];
    this.waiting.clear();
    this.jobs.clear();
    for (const w of waiting) w.failed(reason);
    for (const job of jobs) job.done(reason);
  }
}

/** Recognises speech on this device: microphone, then pauses found, then Whisper. */
export class DeviceProvider implements SpeechProvider {
  constructor(
    private readonly recogniser: DeviceRecogniser,
    private readonly openMicrophone: OpenMicrophone,
  ) {}

  open({ continuous }: OpenOptions, events: SpeechEvents): SpeechSession {
    let microphone: Microphone | null = null;
    let state: "opening" | "open" | "finishing" | "over" = "opening";
    let resampler: Resampler | null = null;
    let waiting = 0;
    let heardSpeech = false;
    const cancels = new Set<() => void>();

    const over = () => {
      if (state === "over") return;
      state = "over";
      microphone?.close();
      events.onEnd();
    };
    const settle = () => {
      if (state !== "finishing" || waiting > 0) return;
      if (!heardSpeech && !continuous) events.onProblem(problem("nothing-heard"));
      over();
    };
    const segmenter = new Segmenter(
      (segment) => {
        heardSpeech = true;
        waiting += 1;
        events.onWaiting(waiting);
        const cancel = this.recogniser.transcribe(segment, (reply) => {
          cancels.delete(cancel);
          if (state === "over") return;
          waiting -= 1;
          events.onWaiting(waiting);
          if ("transcript" in reply) events.onUtterance({ ...reply, confidence: isGarbled(reply.transcript, segment) ? 0 : reply.confidence, span: { start: segment.start, end: segment.end } });
          else events.onProblem(reply);
          settle();
        });
        cancels.add(cancel);
      },
      (speaking) => state === "open" && events.onPhase(speaking ? "hearing" : "listening"),
      // Someone pressing to speak means to be heard, and says themself when they have finished.
      continuous ? {} : { pauseMs: 4000, loudestNoise: 0.006 },
    );
    const finish = () => {
      if (state === "opening") return over();
      if (state !== "open") return;
      state = "finishing";
      microphone?.close();
      segmenter.flush();
      settle();
    };
    const stopWith = (reason: SpeechProblem) => {
      if (state === "over") return;
      events.onProblem(reason);
      if (state === "open") finish();
      else over();
    };

    events.onPhase("starting");
    void (async () => {
      try {
        // The microphone opens only once what is said can be used.
        events.onPhase("loading");
        await this.recogniser.load((fraction) => state === "opening" && events.onProgress(fraction));
        if (state !== "opening") return;
        events.onPhase("starting");
        const opened = await this.openMicrophone({
          onAudio: (samples) => {
            if (state !== "open" || !resampler) return;
            segmenter.push(resampler.push(samples));
          },
          onLost: () => stopWith(problem("disconnected")),
        });
        // Stopped while the browser was still asking.
        if (state !== "opening") return opened.close();
        microphone = opened;
        resampler = new Resampler(opened.sampleRate);
        state = "open";
        events.onPhase("listening");
      } catch (reason) {
        stopWith(isProblem(reason) ? reason : problem("failed"));
      }
    })();

    return {
      finish,
      cancel: () => {
        for (const cancel of cancels) cancel();
        over();
      },
    };
  }
}

const isProblem = (value: unknown): value is SpeechProblem => typeof value === "object" && value !== null && "code" in value && "message" in value;

/** Whisper sometimes gets stuck repeating itself, or writes more than could have been said. */
export function isGarbled(transcript: string, { start, end }: { start: number; end: number }): boolean {
  const words = transcript.toLowerCase().split(/\s+/);
  if (words.length > 8 && new Set(words).size / words.length < 0.2) return true;
  return transcript.length / Math.max(0.5, (end - start) / 1000) > 45;
}
