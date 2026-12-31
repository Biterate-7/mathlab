import { createStore, type StoreApi } from "zustand/vanilla";
import { createId } from "@/lib/id";
import type { Fields } from "../engine/engine";
import { arranged, withContents, type Graph, type GraphSettings, type Item, type SpaceView, type View } from "./model";

/** What undo goes back to. Where the graph is looked at from isn't part of it, as moving about isn't an edit. */
type Moment = Pick<Graph, "items" | "settings" | "seed">;

export interface GraphState {
  graph: Graph;
  /** The line being worked on. Its curve stands out and its points of interest are shown. */
  selected: string | null;
  past: readonly Moment[];
  future: readonly Moment[];
}
interface Edit {
  /** Edits in a row with the same tag are undone together, such as the letters of one line. */
  tag?: string;
  /** Changes nothing the person did, so there is nothing to undo: the value a stopped animation ends on. */
  isQuiet?: boolean;
}

const MOST_MOMENTS = 200;
const PAUSE_MS = 900;

/** One open graph, with everything that can be done to it. */
export class GraphStore {
  readonly api: StoreApi<GraphState>;
  private tag: { name: string; at: number } | null = null;

  constructor(graph: Graph) {
    this.api = createStore<GraphState>(() => ({ graph, selected: null, past: [], future: [] }));
  }

  get graph(): Graph {
    return this.api.getState().graph;
  }
  get items(): readonly Item[] {
    return this.graph.items;
  }
  item(id: string): Item | undefined {
    return this.items.find((item) => item.id === id);
  }

  // ------------------------------------------------------------ history

  private change(next: Partial<Moment>, { tag, isQuiet = false }: Edit = {}): void {
    const { graph, past } = this.api.getState();
    const now = Date.now();
    const isSame = tag !== undefined && this.tag?.name === tag && now - this.tag.at < PAUSE_MS;
    this.tag = tag === undefined ? null : { name: tag, at: now };
    const { items, settings, seed } = graph;
    this.api.setState({
      graph: { ...graph, ...next, updatedAt: now },
      ...(isQuiet || isSame ? {} : { past: [...past.slice(-MOST_MOMENTS + 1), { items, settings, seed }] }),
      ...(isQuiet ? {} : { future: [] }),
    });
  }
  undo(): void {
    this.step("past", "future");
  }
  redo(): void {
    this.step("future", "past");
  }
  private step(from: "past" | "future", to: "past" | "future"): void {
    const state = this.api.getState();
    const moment = state[from].at(-1);
    if (!moment) return;
    const { items, settings, seed } = state.graph;
    this.tag = null;
    this.api.setState({
      graph: { ...state.graph, ...moment, updatedAt: Date.now() },
      [from]: state[from].slice(0, -1), [to]: [...state[to], { items, settings, seed }],
      selected: moment.items.some((i) => i.id === state.selected) ? state.selected : null,
    });
  }
  /** Takes in a graph from elsewhere, such as another tab. */
  replace(graph: Graph): void {
    this.tag = null;
    this.api.setState({ graph, past: [], future: [], selected: graph.items.some((i) => i.id === this.api.getState().selected) ? this.api.getState().selected : null });
  }

  // ------------------------------------------------------------- choices

  select(id: string | null): void {
    if (this.api.getState().selected !== id) this.api.setState({ selected: id });
  }
  rename(title: string): void {
    this.api.setState({ graph: { ...this.graph, title: title.slice(0, 200), updatedAt: Date.now() } });
  }
  setView(view: View): void {
    this.api.setState({ graph: { ...this.graph, view, updatedAt: Date.now() } });
  }
  setHome(view: View): void {
    this.api.setState({ graph: { ...this.graph, home: view, updatedAt: Date.now() } });
  }
  setSpace(space: Partial<SpaceView>): void {
    this.api.setState({ graph: { ...this.graph, space: { ...this.graph.space, ...space }, updatedAt: Date.now() } });
  }
  setSettings(settings: Partial<GraphSettings>, tag?: string): void {
    this.change({ settings: { ...this.graph.settings, ...settings } }, { tag });
  }
  shuffle(): void {
    this.change({ seed: (this.graph.seed % 1_000_000) + 1 }, { isQuiet: true });
  }

  // --------------------------------------------------------------- items

  update<T extends Item>(id: string, change: Partial<T> | ((item: T) => Partial<T>), edit: Edit = {}): void {
    let isChanged = false;
    const items = this.items.map((item) => {
      if (item.id !== id) return item;
      const patch = typeof change === "function" ? change(item as T) : change;
      if (Object.entries(patch).every(([key, value]) => (item as Record<string, unknown>)[key] === value)) return item;
      isChanged = true;
      return { ...item, ...patch } as Item;
    });
    if (isChanged) this.change({ items }, edit);
  }
  /** Several items at once, as one step. */
  updateAll(patches: ReadonlyMap<string, (item: Item) => Item>, edit: Edit = {}): void {
    if (patches.size === 0) return;
    this.change({ items: this.items.map((item) => patches.get(item.id)?.(item) ?? item) }, edit);
  }
  setField(id: string, key: string, value: string): void {
    this.update<Item & { fields: Fields }>(id, ({ fields }) => {
      const next = { ...fields };
      if (value.trim()) next[key] = value;
      else delete next[key];
      return { fields: next };
    }, { tag: `${id}/${key}` });
  }

  /** Adds items after another one, in the same folder as it, or at the end. A line with nothing on it gives up its place. */
  add(added: readonly Item[], after: string | null = null, edit: Edit = {}): void {
    const { items } = this;
    const at = after === null ? undefined : this.item(after);
    if (!at) return this.change({ items: arranged([...items, ...added]) }, edit);
    // After a folder means inside it, if it is open.
    const into = at.type === "folder" && at.isOpen ? at.id : at.folder;
    const own = added.map((item) => (item.folder === null ? { ...item, folder: into } : item));
    const index = at.type === "folder" && !at.isOpen ? items.indexOf(withContents(items, at.id).at(-1)!) : items.indexOf(at);
    const isEmpty = (item: Item) => item.type === "expression" && item.latex.trim() === "";
    const kept = isEmpty(at) && !added.every(isEmpty) ? index : index + 1;
    this.change({ items: arranged([...items.slice(0, kept), ...own, ...items.slice(index + 1)]) }, edit);
  }
  remove(id: string, { keepsContents = false } = {}): void {
    const item = this.item(id);
    if (!item) return;
    const gone = new Set(keepsContents ? [id] : withContents(this.items, id).map((i) => i.id));
    const items = this.items.filter((i) => !gone.has(i.id)).map((i) => (i.folder === id ? { ...i, folder: item.folder } : i));
    if (gone.has(this.api.getState().selected ?? "")) this.api.setState({ selected: null });
    this.change({ items: arranged(items) });
  }
  duplicate(id: string, rename: (item: Item) => Item = (item) => item): string | null {
    const copied = withContents(this.items, id);
    if (copied.length === 0) return null;
    const ids = new Map<string, string>();
    for (const item of copied) {
      ids.set(item.id, createId("gi"));
      if (item.type === "table") for (const c of item.columns) ids.set(c.id, createId("gi"));
    }
    const fresh = copied.map((item): Item => {
      const own = { ...item, id: ids.get(item.id)!, folder: (item.folder && ids.get(item.folder)) ?? item.folder };
      if (own.type === "table") own.columns = own.columns.map((c) => ({ ...c, id: ids.get(c.id)! }));
      if (own.type === "study") return rename({ ...own, of: ids.get(own.of) ?? own.of, with: ids.get(own.with) ?? own.with });
      return rename(own);
    });
    const { items } = this;
    const index = items.indexOf(copied.at(-1)!);
    this.change({ items: arranged([...items.slice(0, index + 1), ...fresh, ...items.slice(index + 1)]) });
    return fresh[0]!.id;
  }
  /** Moves an item, and whatever is in it, to stand before another one. */
  move(id: string, before: string | null, folder: string | null): void {
    const moving = withContents(this.items, id);
    if (moving.length === 0 || moving.some((i) => i.id === before || i.id === folder)) return;
    const rest = this.items.filter((i) => !moving.includes(i));
    const index = before === null ? rest.length : rest.findIndex((i) => i.id === before);
    const own = moving.map((i) => (i.id === id ? { ...i, folder } : i));
    const items = arranged([...rest.slice(0, index), ...own, ...rest.slice(index)]);
    if (items.every((item, i) => item === this.items[i])) return;
    this.change({ items });
  }
  /** One place up or down among what is in the same folder, for the keyboard. */
  shift(id: string, by: -1 | 1): void {
    const item = this.item(id);
    if (!item) return;
    const beside = this.items.filter((i) => i.folder === item.folder);
    const at = beside.indexOf(item);
    const next = beside[at + (by < 0 ? -1 : 2)];
    if (by < 0 ? at === 0 : at === beside.length - 1) {
      // Past either end of a folder is outside it.
      const parent = item.folder === null ? null : this.item(item.folder);
      if (!parent) return;
      const around = this.items.filter((i) => i.folder === parent.folder);
      return this.move(id, by < 0 ? parent.id : (around[around.indexOf(parent) + 1]?.id ?? null), parent.folder);
    }
    this.move(id, next?.id ?? null, item.folder);
  }
}
