import type { Journal } from "./journal";
import type { WriteBatch } from "./repository";

/** Ids of objects changed since the last save. Contents are read at save time. */
export interface ChangeSet {
  notebooks?: string[];
  pages?: string[];
  blocks?: string[];
  deletedNotebooks?: string[];
  deletedPages?: string[];
  deletedBlocks?: string[];
  settings?: boolean;
}

type Kind = "notebooks" | "pages" | "blocks";
type Pending = Record<Kind, Map<string, "put" | "delete">> & { settings: boolean };

const KINDS: Kind[] = ["notebooks", "pages", "blocks"];
const DELETED = {
  notebooks: "deletedNotebooks",
  pages: "deletedPages",
  blocks: "deletedBlocks",
} as const;

const emptyPending = (): Pending => ({
  notebooks: new Map(),
  pages: new Map(),
  blocks: new Map(),
  settings: false,
});

const isEmpty = (p: Pending) => !p.settings && KINDS.every((kind) => p[kind].size === 0);

export type SaveState =
  | { status: "saved" }
  | { status: "saving" }
  | { status: "error"; error: unknown };

export interface PendingIds {
  puts: Record<Kind, string[]>;
  deletes: Record<Kind, string[]>;
  settings: boolean;
}

export interface AutosaverOptions {
  /** Reads the current contents of the changed objects. */
  snapshot(ids: PendingIds): WriteBatch;
  write(batch: WriteBatch): Promise<void>;
  onState(state: SaveState): void;
  onSaved?(ids: PendingIds): void;
  journal?: Journal;
  debounceMs?: number;
  maxWaitMs?: number;
  retryMs?: number;
}

/**
 * Collects changes and writes them in batches: shortly after typing pauses, or
 * at the latest `maxWaitMs` after the first unsaved change. Reports "saved"
 * only once the write has been committed and nothing newer is waiting.
 */
export class Autosaver {
  private pending = emptyPending();
  private inFlight: Pending | null = null;
  private running: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private firstChangeAt: number | null = null;
  private failures = 0;

  constructor(private readonly options: AutosaverOptions) {}

  mark(change: ChangeSet): void {
    for (const kind of KINDS) {
      for (const id of change[kind] ?? []) this.pending[kind].set(id, "put");
      for (const id of change[DELETED[kind]] ?? []) this.pending[kind].set(id, "delete");
    }
    if (change.settings) this.pending.settings = true;
    if (isEmpty(this.pending)) return;
    this.firstChangeAt ??= Date.now();
    this.options.onState({ status: "saving" });
    const { debounceMs = 400, maxWaitMs = 2500 } = this.options;
    const deadline = this.firstChangeAt + maxWaitMs - Date.now();
    this.schedule(Math.max(0, Math.min(debounceMs, deadline)));
  }

  /** True while an object has changes that are not yet committed. */
  isPending(kind: Kind, id: string): boolean {
    return this.pending[kind].has(id) || (this.inFlight?.[kind].has(id) ?? false);
  }

  get hasUnsaved(): boolean {
    return !isEmpty(this.pending) || this.inFlight !== null;
  }

  /** Writes everything outstanding. Resolves when it is committed or has failed. */
  async flush(): Promise<void> {
    this.cancelTimer();
    if (this.running) {
      await this.running;
      if (isEmpty(this.pending) || this.failures > 0) return;
    }
    if (isEmpty(this.pending)) return;
    this.running = this.run().finally(() => {
      this.running = null;
    });
    await this.running;
  }

  /** Call when the page may be about to go away. */
  protect(): void {
    if (!this.hasUnsaved) return;
    const all = emptyPending();
    for (const source of [this.inFlight, this.pending]) {
      if (!source) continue;
      for (const kind of KINDS) for (const [id, op] of source[kind]) all[kind].set(id, op);
    }
    this.options.journal?.write(this.options.snapshot(toIds(all)));
    void this.flush();
  }

  dispose(): void {
    this.cancelTimer();
  }

  private async run(): Promise<void> {
    const batch = this.pending;
    this.inFlight = batch;
    this.pending = emptyPending();
    this.firstChangeAt = null;
    this.options.onState({ status: "saving" });
    try {
      const ids = toIds(batch);
      await this.options.write(this.options.snapshot(ids));
      this.inFlight = null;
      this.failures = 0;
      this.options.onSaved?.(ids);
      if (isEmpty(this.pending)) {
        this.options.journal?.clear();
        this.options.onState({ status: "saved" });
      }
    } catch (error) {
      // Put the batch back, letting anything newer take precedence.
      const newer = this.pending;
      for (const kind of KINDS) for (const [id, op] of newer[kind]) batch[kind].set(id, op);
      batch.settings ||= newer.settings;
      this.pending = batch;
      this.inFlight = null;
      this.failures += 1;
      this.options.onState({ status: "error", error });
      const { retryMs = 3000 } = this.options;
      this.schedule(Math.min(retryMs * 2 ** (this.failures - 1), 60_000));
    }
  }

  private schedule(delay: number): void {
    this.cancelTimer();
    this.timer = setTimeout(() => void this.flush(), delay);
  }

  private cancelTimer(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }
}

function toIds(pending: Pending): PendingIds {
  const pick = (kind: Kind, wanted: "put" | "delete") =>
    [...pending[kind]].filter(([, op]) => op === wanted).map(([id]) => id);
  return {
    puts: { notebooks: pick("notebooks", "put"), pages: pick("pages", "put"), blocks: pick("blocks", "put") },
    deletes: {
      notebooks: pick("notebooks", "delete"),
      pages: pick("pages", "delete"),
      blocks: pick("blocks", "delete"),
    },
    settings: pending.settings,
  };
}
