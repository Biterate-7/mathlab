import { isRecord } from "./records";
import type { WriteBatch } from "./repository";

/**
 * A safety net for page unload. IndexedDB writes are asynchronous and a
 * closing tab may not wait for them, so unsaved changes are also written
 * synchronously to localStorage and replayed the next time the app opens.
 */
const PREFIX = "mathlab:journal:";

export interface Journal {
  write(batch: WriteBatch): void;
  clear(): void;
}

/** localStorage, or null where the browser forbids access to it. */
export function getLocalStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

const strings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((v) => typeof v === "string");
const records = (value: unknown): value is Record<string, unknown>[] =>
  Array.isArray(value) && value.every((v) => isRecord(v) && typeof v.id === "string");

export function parseBatch(text: string): WriteBatch | null {
  try {
    const value: unknown = JSON.parse(text);
    if (!isRecord(value)) return null;
    const { notebooks, pages, blocks, deletedNotebooks, deletedPages, deletedBlocks } = value;
    if (!records(notebooks) || !records(pages) || !records(blocks)) return null;
    if (!strings(deletedNotebooks) || !strings(deletedPages) || !strings(deletedBlocks)) return null;
    // Settings are left out: a stale preference is not worth overwriting a newer one.
    return { notebooks, pages, blocks, deletedNotebooks, deletedPages, deletedBlocks, settings: null };
  } catch {
    return null;
  }
}

export function createJournal(storage: Storage, sessionId: string): Journal {
  const key = PREFIX + sessionId;
  return {
    write(batch) {
      try {
        storage.setItem(key, JSON.stringify(batch));
      } catch {
        // Storage full or blocked. The IndexedDB flush is still under way.
      }
    },
    clear() {
      try {
        storage.removeItem(key);
      } catch {
        // Nothing to clean up if storage is unavailable.
      }
    },
  };
}

/** Replays journals left by sessions that closed before their last save finished. */
export async function replayJournals(
  storage: Storage,
  replay: (batch: WriteBatch) => Promise<void>,
): Promise<number> {
  const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter(
    (key): key is string => key !== null && key.startsWith(PREFIX),
  );
  let replayed = 0;
  for (const key of keys) {
    const batch = parseBatch(storage.getItem(key) ?? "");
    if (batch) {
      await replay(batch);
      replayed += 1;
    }
    storage.removeItem(key);
  }
  return replayed;
}

const GRAPH_PREFIX = "mathlab:graph:";
/**
 * Has graphs that were kept outside notebooks moved into one, along with what
 * a tab that was closed too soon had left of them. That is forgotten only once
 * it has been moved. Says how many there were.
 */
export async function adoptGraphs(storage: Storage | null, adopt: (unsaved: Record<string, unknown>[]) => Promise<number>): Promise<number> {
  const keys = Array.from({ length: storage?.length ?? 0 }, (_, i) => storage!.key(i)).filter((key): key is string => key !== null && key.startsWith(GRAPH_PREFIX));
  const left = keys.flatMap((key): { key: string; graph: Record<string, unknown> }[] => {
    try {
      const graph: unknown = JSON.parse(storage!.getItem(key) ?? "null");
      return isRecord(graph) && typeof graph.id === "string" ? [{ key, graph }] : [];
    } catch {
      return [];
    }
  });
  const count = await adopt(left.map(({ graph }) => graph));
  for (const { key } of left) storage!.removeItem(key);
  return count;
}
