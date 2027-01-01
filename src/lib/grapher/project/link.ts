import type { Graph } from "./model";
import type { GraphStore } from "./store";

/** Where a graph is kept: its block of a page. */
export interface Holder {
  /** What the notebook has now, or null once the block is gone. */
  read(): Graph | null;
  write(change: Partial<Graph>): void;
  subscribe(listener: () => void): () => void;
}
const KEYS = ["title", "items", "view", "home", "space", "settings", "seed", "height", "hasList"] as const satisfies readonly (keyof Graph)[];

/** The parts of one graph that aren't the very same objects as in another. */
function changed(next: Graph, before: Graph): Partial<Graph> | null {
  const keys = KEYS.filter((key) => next[key] !== before[key]);
  return keys.length > 0 ? Object.fromEntries(keys.map((key) => [key, next[key]])) : null;
}

/**
 * Keeps a graph that is being worked on and the block it belongs to the same.
 * What is done on the graph is written to the notebook at once, which saves it
 * like anything else on the page, and what is done to the block from outside is
 * taken in. Returns how to stop.
 */
export function linkGraph(store: GraphStore, holder: Holder): () => void {
  let known = holder.read();
  // Taking in a change must not write it back, or two tabs would go on telling each other about it for ever.
  let isTaking = false;
  const stopStore = store.api.subscribe((state, before) => {
    if (isTaking || state.graph === before.graph) return;
    const kept = holder.read();
    const change = kept && changed(state.graph, kept);
    if (change) holder.write(change);
  });
  const stopHolder = holder.subscribe(() => {
    const now = holder.read();
    if (now === known) return;
    known = now;
    if (!now || !changed(now, store.graph)) return;
    isTaking = true;
    try {
      store.take(now);
    } finally {
      isTaking = false;
    }
  });
  return () => {
    stopStore();
    stopHolder();
  };
}
