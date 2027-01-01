/**
 * The graphs that are on the page, by the block that holds them. What is typed
 * into the line for words is often about one of them, and what has just been
 * moved on them has to be saved when the page is closed.
 *
 * This knows nothing of how graphs work, so that the page needn't load it.
 */
export interface OpenGraph {
  /** The line of the graph that is chosen. */
  selected(): string | null;
  /** Writes what is still being moved into the notebook. */
  save(): void;
}

const open = new Map<string, OpenGraph>();

export function addOpenGraph(blockId: string, graph: OpenGraph): () => void {
  open.set(blockId, graph);
  return () => {
    if (open.get(blockId) === graph) open.delete(blockId);
  };
}
export const selectedLine = (blockId: string): string | null => open.get(blockId)?.selected() ?? null;
export function saveOpenGraphs(): void {
  for (const graph of open.values()) graph.save();
}
