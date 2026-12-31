import type { LineInput, Options } from "../engine/engine";
import type { Window } from "../sampling/curve";
import type { Drawn, Findings } from "../sampling/draw";
import type { Box, DrawnInSpace } from "../sampling/space";
import { SamplerCore, type SampleReply, type SampleRequest } from "./sampler-core";

export interface SamplerPort {
  postMessage(request: SampleRequest): void;
  /** Puts it away, because the graph is gone or because it no longer answers. */
  terminate(isHung?: boolean): void;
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
}

/** Longer than any one line is allowed to take, so this only passes when the worker itself hangs. */
const HANGING_MS = 8000;
const MOST_LOSSES = 3;

/**
 * The page's side of the sampler. It has one request out at a time and remembers
 * only the newest after that, so that quick changes never pile up.
 */
export class Sampler {
  private port: SamplerPort | null = null;
  private sent = new Map<string, LineInput>();
  private taught = new Set<string>();
  private waiting: Wanted | null = null;
  /** What was last asked for, to ask again if the worker is lost before it answers. */
  private asked: Wanted | null = null;
  private losses = 0;
  private serial = 0;
  private isBusy = false;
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

  /** Whether everything that was asked for has been answered, or never will be. */
  get isIdle(): boolean {
    return !this.isBusy && (this.waiting === null || this.port === null);
  }

  private advance(): void {
    if (this.isBusy || !this.waiting) return;
    const port = this.port ?? this.start();
    if (!port) return;
    const { lines, options, ids, window, box, find, learned } = this.waiting;
    this.asked = this.waiting;
    this.waiting = null;
    const changed = lines.filter((line) => this.sent.get(line.id) !== line);
    this.sent = new Map(lines.map((line) => [line.id, line]));
    const fresh = [...learned].filter(([key]) => !this.taught.has(key));
    for (const [key] of fresh) this.taught.add(key);
    for (const line of changed) if (this.stuck.get(line.id) !== JSON.stringify(line)) this.stuck.delete(line.id);
    this.serial += 1;
    this.isBusy = true;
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
    if (reply.serial !== this.serial) return;
    this.losses = 0;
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
  /** Begins again with a new worker, which knows nothing yet. One that can't even start is not tried for ever. */
  private restart(): void {
    clearTimeout(this.timer);
    this.losses += 1;
    if (this.isBusy && this.losses <= MOST_LOSSES) this.waiting ??= this.asked;
    this.port?.terminate(true);
    this.port = null;
    this.sent = new Map();
    this.taught = new Set();
    this.isBusy = false;
    this.drawing = null;
    this.advance();
  }
}

/** What goes between the page and the worker, with the number of the graph it is about. */
export interface ToWorker {
  graph: number;
  /** Null once the graph is gone. */
  request: SampleRequest | null;
}
export interface FromWorker {
  graph: number;
  reply: SampleReply;
}
/** The one worker that draws for every graph on the page. */
let shared: { worker: Worker; ports: Map<number, SamplerPort> } | null = null;
let graphs = 0;
/** How long it is kept with nothing to do, since the next page may well have graphs too. */
const IDLE_MS = 20_000;

function start(): NonNullable<typeof shared> {
  const worker = new Worker(new URL("./sampler.worker.ts", import.meta.url), { type: "module" });
  const own = { worker, ports: new Map<number, SamplerPort>() };
  worker.onmessage = ({ data }: MessageEvent<FromWorker>) => own.ports.get(data.graph)?.onmessage?.({ data: data.reply });
  worker.onerror = (event) => stop(own, event);
  return own;
}
/** Ends a worker that has stopped answering. Every graph that was using it is told, and begins again with a new one. */
function stop(own: NonNullable<typeof shared>, event: unknown): void {
  own.worker.terminate();
  if (shared === own) shared = null;
  const ports = [...own.ports.values()];
  own.ports.clear();
  for (const port of ports) port.onerror?.(event);
}

/** The sampler in the worker or, where a browser has none, in the page between other work. */
export function openSampler(): SamplerPort {
  if (typeof Worker !== "undefined") {
    const own = (shared ??= start());
    const graph = (graphs += 1);
    const port: SamplerPort = {
      onmessage: null, onerror: null,
      postMessage: (request) => own.worker.postMessage({ graph, request } satisfies ToWorker),
      terminate: (isHung = false) => {
        if (!own.ports.delete(graph)) return;
        if (isHung) return stop(own, "A graph took too long to draw");
        own.worker.postMessage({ graph, request: null } satisfies ToWorker);
        setTimeout(() => shared === own && own.ports.size === 0 && stop(own, null), IDLE_MS);
      },
    };
    own.ports.set(graph, port);
    return port;
  }
  const port: SamplerPort = {
    onmessage: null, onerror: null, terminate: () => { port.onmessage = null; },
    postMessage: (request) => void setTimeout(() => void core.handle(request), 0),
  };
  const core = new SamplerCore((data) => port.onmessage?.({ data }), () => new Promise((resolve) => setTimeout(resolve, 0)));
  return port;
}
