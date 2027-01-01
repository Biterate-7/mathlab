import { createStore, type StoreApi } from "zustand/vanilla";
import { createId } from "@/lib/id";
import type { SaveState } from "@/lib/persistence/autosaver";
import type { StoredRecord } from "@/lib/persistence/records";
import { newGraph, readGraph, type Graph, type GraphSummary } from "./model";
import { GraphStore } from "./store";

/** Where graphs are kept. */
export interface GraphRepository {
  allGraphs(): Promise<StoredRecord[]>;
  loadGraph(id: string): Promise<StoredRecord | null>;
  saveGraph(record: StoredRecord): Promise<boolean>;
  deleteGraph(id: string): Promise<void>;
}
export interface LibraryState {
  status: "loading" | "ready" | "error";
  error: unknown;
  /** The most recently changed first. */
  list: GraphSummary[];
  damaged: number;
  save: SaveState;
}
export interface LibraryOptions {
  repository: GraphRepository;
  storage?: Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length"> | null;
  /** Tells other tabs that a graph has changed. */
  announce?(id: string): void;
  delayMs?: number;
}
export type Opened = { store: GraphStore; skipped: number } | "missing" | "damaged";

const JOURNAL = "mathlab:graph:";
const LONGEST_WAIT_MS = 2500;

const summaryOf = ({ id, title, createdAt, updatedAt }: GraphSummary): GraphSummary => ({ id, title, createdAt, updatedAt });
const byAge = (list: GraphSummary[]) => list.sort((a, b) => b.createdAt - a.createdAt);

/** Every graph in this browser: opening them, and saving them as they change. */
export class GraphLibrary {
  readonly state: StoreApi<LibraryState> = createStore<LibraryState>(() => ({ status: "loading", error: null, list: [], damaged: 0, save: { status: "saved" } }));
  private readonly open = new Map<string, { store: GraphStore; saved: Graph; users: number }>();
  private readonly dirty = new Map<string, number>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running: Promise<void> | null = null;

  constructor(private readonly options: LibraryOptions) {}

  async load(): Promise<void> {
    try {
      await this.recover();
      const rows = await this.options.repository.allGraphs();
      const list: GraphSummary[] = [];
      for (const row of rows) {
        const read = readGraph(row);
        if (read) list.push(summaryOf(read.graph));
      }
      // Something made while this was loading isn't stored yet.
      for (const { store } of this.open.values()) if (!list.some((g) => g.id === store.graph.id)) list.push(summaryOf(store.graph));
      this.state.setState({ status: "ready", error: null, list: byAge(list), damaged: rows.length - rows.filter((row) => readGraph(row)).length });
    } catch (error) {
      this.state.setState({ status: "error", error });
    }
  }

  // ------------------------------------------------------------ opening

  /** Opens a graph. The same store is handed out to everyone who has it open. */
  async acquire(id: string): Promise<Opened> {
    const before = this.open.get(id);
    if (before) {
      before.users += 1;
      return { store: before.store, skipped: 0 };
    }
    const row = await this.options.repository.loadGraph(id);
    const meanwhile = this.open.get(id);
    if (meanwhile) {
      meanwhile.users += 1;
      return { store: meanwhile.store, skipped: 0 };
    }
    if (!row) return "missing";
    const read = readGraph(row);
    if (!read) return "damaged";
    return { store: this.hold(read.graph, 1), skipped: read.skipped };
  }
  release(id: string): void {
    const held = this.open.get(id);
    if (!held) return;
    held.users -= 1;
    if (held.users > 0) return;
    void this.flush().then(() => {
      const now = this.open.get(id);
      if (now && now.users <= 0 && !this.dirty.has(id)) this.open.delete(id);
    });
  }
  private hold(graph: Graph, users: number): GraphStore {
    const store = new GraphStore(graph);
    const held = { store, saved: graph, users };
    this.open.set(graph.id, held);
    store.api.subscribe(() => {
      if (store.graph === held.saved || this.open.get(graph.id) !== held) return;
      this.mark(graph.id);
      const { title } = store.graph;
      if (this.state.getState().list.find((g) => g.id === graph.id)?.title !== title) this.list((list) => list.map((g) => (g.id === graph.id ? summaryOf(store.graph) : g)));
    });
    return store;
  }

  // ----------------------------------------------------- the whole graph

  create(given: Partial<Graph> = {}): string {
    const graph = newGraph(given);
    this.hold(graph, 0);
    this.list((list) => byAge([...list, summaryOf(graph)]));
    this.mark(graph.id);
    return graph.id;
  }
  async rename(id: string, title: string): Promise<void> {
    await this.edit(id, (store) => store.rename(title));
  }
  async duplicate(id: string): Promise<string | null> {
    const opened = await this.acquire(id);
    if (typeof opened === "string") return null;
    const { graph } = opened.store;
    this.release(id);
    const now = Date.now();
    return this.create({ ...graph, id: createId("gr"), title: graph.title ? `${graph.title} copy`.slice(0, 200) : "", createdAt: now, updatedAt: now });
  }
  async remove(id: string): Promise<void> {
    this.open.delete(id);
    this.dirty.delete(id);
    this.list((list) => list.filter((g) => g.id !== id));
    this.forget(id);
    // A save already under way would otherwise bring it back.
    await this.running;
    await this.options.repository.deleteGraph(id);
    this.options.announce?.(id);
  }
  private async edit(id: string, change: (store: GraphStore) => void): Promise<void> {
    const opened = await this.acquire(id);
    if (typeof opened === "string") return;
    change(opened.store);
    this.release(id);
  }
  private list(change: (list: GraphSummary[]) => GraphSummary[]): void {
    this.state.setState((s) => ({ list: change([...s.list]) }));
  }

  // ------------------------------------------------------------- saving

  get hasUnsaved(): boolean {
    return this.dirty.size > 0 || this.running !== null;
  }
  private mark(id: string): void {
    const since = this.dirty.get(id) ?? Date.now();
    this.dirty.set(id, since);
    if (this.state.getState().save.status !== "saving") this.state.setState({ save: { status: "saving" } });
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), Math.max(0, Math.min(this.options.delayMs ?? 500, since + LONGEST_WAIT_MS - Date.now())));
  }
  async flush(): Promise<void> {
    clearTimeout(this.timer);
    while (this.running) await this.running;
    if (this.dirty.size === 0) return;
    this.running = this.save().finally(() => {
      this.running = null;
    });
    await this.running;
  }
  private async save(): Promise<void> {
    const batch = [...this.dirty.keys()];
    this.dirty.clear();
    try {
      for (const id of batch) {
        const held = this.open.get(id);
        if (!held) continue;
        const { graph } = held.store;
        await this.options.repository.saveGraph(graph as unknown as StoredRecord);
        held.saved = graph;
        this.forget(id);
        this.options.announce?.(id);
      }
      if (this.dirty.size === 0) this.state.setState({ save: { status: "saved" } });
    } catch (error) {
      for (const id of batch) if (this.open.has(id)) this.dirty.set(id, this.dirty.get(id) ?? Date.now());
      this.state.setState({ save: { status: "error", error } });
      this.timer = setTimeout(() => void this.flush(), 4000);
    }
  }

  /** Call when the page may be about to go. Writes to storage that doesn't have to be waited for. */
  protect(): void {
    for (const [id, { store, saved }] of this.open) {
      if (store.graph === saved && !this.dirty.has(id)) continue;
      try {
        this.options.storage?.setItem(JOURNAL + id, JSON.stringify(store.graph));
      } catch { /* Full or blocked. The ordinary save is still under way. */ }
    }
    void this.flush();
  }
  private forget(id: string): void {
    try {
      this.options.storage?.removeItem(JOURNAL + id);
    } catch { /* Nothing to forget where there is no storage. */ }
  }
  /** Brings back what a tab that closed too soon had not saved. Anything newer stays. */
  private async recover(): Promise<void> {
    const { storage, repository } = this.options;
    if (!storage) return;
    const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter((key): key is string => key?.startsWith(JOURNAL) ?? false);
    for (const key of keys) {
      try {
        const read = readGraph(JSON.parse(storage.getItem(key) ?? "null"));
        if (read) await repository.saveGraph(read.graph as unknown as StoredRecord);
      } catch (error) {
        console.error("Could not recover a graph from the last session", error);
      }
      storage.removeItem(key);
    }
  }

  /** Another tab has saved a graph. It is taken in unless this tab has changes of its own to it. */
  async refresh(id: string): Promise<void> {
    const row = await this.options.repository.loadGraph(id);
    const read = row ? readGraph(row) : null;
    if (!read) {
      if (!this.open.has(id)) this.list((list) => list.filter((g) => g.id !== id));
      return;
    }
    const held = this.open.get(id);
    if (held && !this.dirty.has(id) && read.graph.updatedAt > held.store.graph.updatedAt) {
      held.saved = read.graph;
      held.store.replace(read.graph);
    }
    this.list((list) => byAge([...list.filter((g) => g.id !== id), summaryOf(read.graph)]));
  }
}
