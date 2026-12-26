import { problem } from "./problems";
import type { Delegate, RecognizerReply, RecognizerRequest } from "./recognizer.worker";
import type { RawHand } from "./types";

export type { Delegate } from "./recognizer.worker";
export interface Sighting {
  hands: RawHand[];
  /** Milliseconds it took to find them. */
  took: number;
}
export interface Recognizer {
  readonly delegate: Delegate;
  /** One picture at a time. Takes ownership of the picture. */
  find(picture: ImageBitmap, time: number): Promise<Sighting>;
  /** Changes between graphics card and processor. */
  switchTo(delegate: Delegate): Promise<void>;
  close(): void;
}
export type CreateRecognizer = () => Promise<Recognizer>;
export interface RecognizerWorker {
  postMessage(message: RecognizerRequest, transfer?: Transferable[]): void;
  terminate(): void;
  onmessage: ((event: MessageEvent<RecognizerReply>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
}

const LONGEST_LOAD_MS = 45_000;

/** Rejects with a HandProblem if the model can't be loaded. */
export async function createRecognizer(makeWorker: () => RecognizerWorker): Promise<Recognizer> {
  const worker = makeWorker();
  let delegate: Delegate = "CPU";
  let loading: { resolve(): void; reject(error: unknown): void } | null = null;
  let finding: { resolve(sighting: Sighting): void; reject(error: unknown): void } | null = null;
  let isClosed = false;

  const fail = (detail: string) => {
    if (isClosed) return;
    console.error("Hand tracking engine:", detail);
    loading?.reject(problem("model"));
    finding?.reject(problem("failed"));
    [loading, finding] = [null, null];
  };
  worker.onerror = (event) => fail(event.message);
  worker.onmessage = ({ data }) => {
    if ("ready" in data) {
      delegate = data.ready;
      loading?.resolve();
      loading = null;
    } else if ("failed" in data) fail(data.failed);
    else {
      if ("error" in data) finding?.reject(new Error(data.error));
      else finding?.resolve({ hands: data.hands, took: data.took });
      finding = null;
    }
  };
  const switchTo = (wanted: Delegate) =>
    new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => fail("It took too long to load."), LONGEST_LOAD_MS);
      const done = (then: () => void) => () => {
        clearTimeout(timer);
        then();
      };
      loading = { resolve: done(resolve), reject: (error) => done(() => reject(error as Error))() };
      worker.postMessage({ load: wanted });
    });
  const close = () => {
    isClosed = true;
    worker.terminate();
    // Ended at once, so nothing it was doing can answer any more.
    loading?.reject(problem("failed"));
    finding?.reject(problem("failed"));
    [loading, finding] = [null, null];
  };

  try {
    await switchTo("GPU");
  } catch (error) {
    close();
    throw error;
  }
  return {
    get delegate() {
      return delegate;
    },
    find: (picture, time) =>
      new Promise((resolve, reject) => {
        finding = { resolve, reject };
        worker.postMessage({ picture, time }, [picture]);
      }),
    switchTo,
    close,
  };
}
