import type { LineInput, Options } from "../engine/engine";
import type { Window } from "../sampling/curve";
import type { Drawn, Findings } from "../sampling/draw";
import type { Box, DrawnInSpace } from "../sampling/space";
import { SamplerCore, type SampleReply, type SampleRequest } from "./sampler-core";

export interface SamplerPort {
  postMessage(request: SampleRequest): void;
  terminate(): void;
  onmessage: ((event: { data: SampleReply }) => void) | null;
  onerror: ((event: unknown) => void) | null;
}
export interface Wanted {
  lines: readonly LineInput[];
  options: Options;
  ids: string[];
  window: Window;
  box: Box | null;
  find: { id: string; others: string[]; window: Window } | null;
  learned: ReadonlyMap<string, string | null>;
}
export interface SamplerEvents {
  onDrawn(id: string, drawn: Drawn, window: Window): void;
  onSpace(id: string, drawn: DrawnInSpace): void;
  onFailed(id: string, message: string): void;
  onFound(id: string, findings: Findings): void;
  onIdle(took: number): void;
}

/** Longer than any one line is allowed to take, so this only passes when the worker itself hangs. */
const HANGING_MS = 8000;

/**
 * The page's side of the sampler. It has one request out at a time and remembers
 * only the newest after that, so that quick changes never pile up.
 */
export class Sampler {
  private port: SamplerPort | null = null;
  private sent = new Map<string, LineInput>();
  private taught = new Set<string>();
  private waiting: Wanted | null = null;
  private serial = 0;
  private isBusy = false;
  private startedAt = 0;
  private drawing: string | null = null;
  /** Lines that hung the worker, with the text that did it. They are left alone until they change. */
  private readonly stuck = new Map<string, string>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private isClosed = false;

  constructor(private readonly open: () => SamplerPort, private readonly events: SamplerEvents) {}

  want(wanted: Wanted): void {
    if (this.isClosed) return;
    this.waiting = wanted;
    this.advance();
  }
  close(): void {
    this.isClosed = true;
    clearTimeout(this.timer);
    this.port?.terminate();
    this.port = null;
  }

  private advance(): void {
    if (this.isBusy || !this.waiting) return;
    const port = this.port ?? this.start();
    if (!port) return;
    const { lines, options, ids, window, box, find, learned } = this.waiting;
    this.waiting = null;
    const changed = lines.filter((line) => this.sent.get(line.id) !== line);
    this.sent = new Map(lines.map((line) => [line.id, line]));
    const fresh = [...learned].filter(([key]) => !this.taught.has(key));
    for (const [key] of fresh) this.taught.add(key);
    for (const line of changed) if (this.stuck.get(line.id) !== JSON.stringify(line)) this.stuck.delete(line.id);
    this.serial += 1;
    this.isBusy = true;
    this.startedAt = performance.now();
    port.postMessage({ serial: this.serial, changed, order: lines.map((line) => line.id), options, ids: ids.filter((id) => !this.stuck.has(id)), window, box, find, learned: fresh });
    this.watch();
  }

  private start(): SamplerPort | null {
    try {
      const port = this.open();
      port.onmessage = ({ data }) => port === this.port && this.receive(data);
      port.onerror = (event) => {
        if (port !== this.port) return;
        console.error("The graph sampler stopped", event);
        this.restart();
      };
      this.port = port;
      return port;
    } catch (error) {
      console.error("The graph sampler couldn’t start", error);
      return null;
    }
  }

  private receive(reply: SampleReply): void {
    if (reply.kind === "ready" || reply.serial !== this.serial) return;
    this.watch();
    switch (reply.kind) {
      case "drawing": this.drawing = reply.id; return;
      case "drawn": return this.events.onDrawn(reply.id, reply.drawn, reply.window);
      case "space": return this.events.onSpace(reply.id, reply.drawn);
      case "failed": return this.events.onFailed(reply.id, reply.message);
      case "found": return this.events.onFound(reply.id, reply.findings);
      case "done":
        clearTimeout(this.timer);
        this.isBusy = false;
        this.drawing = null;
        this.events.onIdle(performance.now() - this.startedAt);
        this.advance();
    }
  }
  private watch(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (this.drawing !== null) {
        const line = this.sent.get(this.drawing);
        this.stuck.set(this.drawing, JSON.stringify(line));
        this.events.onFailed(this.drawing, "This takes too long to draw, so it was stopped.");
      }
      this.restart();
    }, HANGING_MS);
  }
  /** Begins again with a new worker, which knows nothing yet. */
  private restart(): void {
    clearTimeout(this.timer);
    this.port?.terminate();
    this.port = null;
    this.sent = new Map();
    this.taught = new Set();
    this.isBusy = false;
    this.drawing = null;
    this.advance();
  }
}

/** The sampler in a worker of its own or, where a browser has none, in the page between other work. */
export function openSampler(): SamplerPort {
  if (typeof Worker !== "undefined") return new Worker(new URL("./sampler.worker.ts", import.meta.url), { type: "module" }) as unknown as SamplerPort;
  const port: SamplerPort = {
    onmessage: null, onerror: null, terminate: () => { port.onmessage = null; },
    postMessage: (request) => void setTimeout(() => void core.handle(request), 0),
  };
  const core = new SamplerCore((data) => port.onmessage?.({ data }), () => new Promise((resolve) => setTimeout(resolve, 0)));
  return port;
}
