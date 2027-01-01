import { createStore, type StoreApi } from "zustand/vanilla";
import type { Fields } from "../engine/engine";
import { arranged, copiesOf, withContents, type Graph, type GraphSettings, type Item, type SpaceView, type View } from "./model";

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

const same = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);
const MOST_MOMENTS = 200;
const PAUSE_MS = 900;

/** One graph that is on the page, with everything that can be done to it. */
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
      graph: { ...graph, ...next },
      ...(isQuiet || isSame ? {} : { past: [...past.slice(-MOST_MOMENTS + 1), { items, settings, seed }] }),
      ...(isQuiet ? {} : { future: [] }),
    });
  }
  /** Whether there was anything to take back. */
  undo(): boolean {
    return this.step("past", "future");
  }
  redo(): boolean {
    return this.step("future", "past");
  }
  private step(from: "past" | "future", to: "past" | "future"): boolean {
    const state = this.api.getState();
    const moment = state[from].at(-1);
    if (!moment) return false;
    const { items, settings, seed } = state.graph;
    this.tag = null;
    this.api.setState({
      graph: { ...state.graph, ...moment },
      [from]: state[from].slice(0, -1), [to]: [...state[to], { items, settings, seed }],
      selected: moment.items.some((i) => i.id === state.selected) ? state.selected : null,
    });
    return true;
  }
  /**
   * Takes in what was done to the graph from outside: in words, by undoing on
   * the page, or in another tab. It can be undone here like any other change,
   * unless it was an undoing itself, which is then followed.
   */
  take(graph: Graph): void {
    const { graph: now, past, future, selected } = this.api.getState();
    const isAt = (moment: Moment | undefined) => moment !== undefined && same(moment.items, graph.items) && same(moment.settings, graph.settings) && moment.seed === graph.seed;
    this.tag = null;
    if (isAt(now)) return this.api.setState({ graph: { ...graph, items: now.items, settings: now.settings, view: same(now.view, graph.view) ? now.view : graph.view, space: same(now.space, graph.space) ? now.space : graph.space } });
    const { items, settings, seed } = now;
    const here = { items, settings, seed };
    const [back, on] = [isAt(past.at(-1)), isAt(future.at(-1))];
    this.api.setState({
      graph, selected: graph.items.some((i) => i.id === selected) ? selected : null,
      past: back ? past.slice(0, -1) : [...past.slice(-MOST_MOMENTS + 1), here],
      future: back ? [...future, here] : on ? future.slice(0, -1) : [],
    });
  }

  // ------------------------------------------------------------- choices

  select(id: string | null): void {
    if (this.api.getState().selected !== id) this.api.setState({ selected: id });
  }
  rename(title: string): void {
    this.set({ title: title.slice(0, 200) });
  }
  setView(view: View): void {
    this.set({ view });
  }
  setHome(view: View): void {
    this.set({ home: view });
  }
  setSpace(space: Partial<SpaceView>): void {
    this.set({ space: { ...this.graph.space, ...space } });
  }
  setHeight(height: number): void {
    this.set({ height });
  }
  showList(hasList: boolean): void {
    this.set({ hasList });
  }
  private set(change: Partial<Graph>): void {
    this.api.setState({ graph: { ...this.graph, ...change } });
  }
  setSettings(settings: Partial<GraphSettings>, tag?: string): void {
    this.change({ settings: { ...this.graph.settings, ...settings } }, { tag });
  }
  shuffle(): void {
    this.change({ seed: (this.graph.seed % 1_000_000) + 1 }, { isQuiet: true });
  }

  // --------------------------------------------------------------- items

  /** Any change to the lines that is one step to the person making it. */
  rewrite(make: (items: readonly Item[]) => readonly Item[], edit: Edit = {}): void {
    this.change({ items: arranged(make(this.items)) }, edit);
  }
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
    const fresh = copiesOf(copied).map(rename);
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
