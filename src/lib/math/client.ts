import { issue, type MathOperation, type MathRequests } from "./types";
import type { WorkerReply, WorkerRequest } from "./worker";

/**
 * Runs mathematics in a worker, one request at a time. A request that takes too
 * long is stopped by ending the worker, so no expression can freeze the page.
 */
export interface MathWorker {
  postMessage(message: WorkerRequest): void;
  terminate(): void;
  onmessage: ((event: MessageEvent<WorkerReply>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
}

interface Job {
  id: number;
  owner: string;
  key: string;
  operation: MathOperation;
  input: unknown;
  resolve(output: unknown): void;
}

const CACHE_SIZE = 300;
const START_TIMEOUT_MS = 30_000;

export class MathClient {
  private worker: MathWorker | null = null;
  private ready = false;
  private queue: Job[] = [];
  private active: Job | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private nextId = 1;
  private readonly cache = new Map<string, unknown>();

  constructor(
    private readonly createWorker: () => MathWorker,
    private readonly timeoutMs = 4000,
  ) {}

  /** Starts the engine ahead of need, since loading it takes longer than most answers. */
  warm(): void {
    if (!this.worker) this.start();
  }

  /** An answer already worked out, so returning to a page shows it at once. */
  peek<K extends MathOperation>(operation: K, input: MathRequests[K]["input"]): MathRequests[K]["output"] | undefined {
    return this.cache.get(cacheKey(operation, input)) as MathRequests[K]["output"] | undefined;
  }

  /**
   * `owner` names who is asking. A newer request from the same owner replaces
   * one still waiting, whose promise then never settles.
   */
  request<K extends MathOperation>(
    owner: string,
    operation: K,
    input: MathRequests[K]["input"],
  ): Promise<MathRequests[K]["output"]> {
    const key = cacheKey(operation, input);
    this.queue = this.queue.filter((job) => job.owner !== owner);
    if (this.cache.has(key)) return Promise.resolve(this.cache.get(key) as MathRequests[K]["output"]);
    return new Promise((resolve) => {
      this.queue.push({
        id: this.nextId++,
        owner,
        key,
        operation,
        input,
        resolve: resolve as (output: unknown) => void,
      });
      this.advance();
    });
  }

  private advance(): void {
    if (this.active || this.queue.length === 0) return;
    if (!this.worker) this.start();
    if (!this.ready || !this.worker) return;
    const job = this.queue.shift()!;
    this.active = job;
    this.timer = setTimeout(() => {
      this.stop();
      this.finish(issue("too-long", "This takes too long to work out, so it was stopped."), true);
    }, this.timeoutMs);
    this.worker.postMessage({ id: job.id, operation: job.operation, input: job.input });
  }

  private start(): void {
    let worker: MathWorker;
    try {
      worker = this.createWorker();
    } catch (error) {
      this.crash(error);
      return;
    }
    this.worker = worker;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.crash("timed out while loading"), START_TIMEOUT_MS);
    worker.onmessage = ({ data }) => {
      if (worker !== this.worker) return;
      if ("ready" in data) {
        clearTimeout(this.timer);
        this.ready = true;
        this.advance();
      } else if (data.id === this.active?.id) {
        if ("error" in data) {
          console.error("Math engine error:", data.error);
          this.finish(issue("unsupported", "MathLab can’t work this out."), true);
        } else {
          this.finish(data.output, true);
        }
      }
    };
    worker.onerror = (event) => {
      if (worker === this.worker) this.crash(event.message);
    };
  }

  private stop(): void {
    clearTimeout(this.timer);
    this.worker?.terminate();
    this.worker = null;
    this.ready = false;
  }

  /** The engine itself failed. Answer everyone waiting; the next request tries again. */
  private crash(reason: unknown): void {
    console.error("The math engine stopped", reason);
    this.stop();
    const failed = issue("unavailable", "The maths engine couldn’t start. Edit the expression to try again.");
    const waiting = this.queue;
    this.queue = [];
    if (this.active) this.finish(failed, false);
    for (const job of waiting) job.resolve(failed);
  }

  private finish(output: unknown, keep: boolean): void {
    clearTimeout(this.timer);
    const job = this.active;
    this.active = null;
    if (job) {
      if (keep) this.remember(job.key, output);
      job.resolve(output);
    }
    this.advance();
  }

  private remember(key: string, output: unknown): void {
    this.cache.set(key, output);
    if (this.cache.size > CACHE_SIZE) {
      const [oldest] = this.cache.keys();
      if (oldest !== undefined) this.cache.delete(oldest);
    }
  }
}

const cacheKey = (operation: MathOperation, input: unknown) => `${operation}:${JSON.stringify(input)}`;

export const mathClient = new MathClient(
  () => new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }) as unknown as MathWorker,
);
