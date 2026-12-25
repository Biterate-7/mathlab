import { z } from "zod";
import { reconcileOrder } from "@/lib/persistence/integrity";
import { isRecord, readBlock, readNotebook, readPage, type StoredRecord } from "@/lib/persistence/records";
import type { Block, Notebook, Page } from "@/lib/notebook/model";

/**
 * Commits: named moments in a notebook's history. A commit describes a
 * snapshot, which holds the notebook's stored records exactly as they were.
 * Neither is ever changed once written.
 */
const count = z.number().int().min(0).catch(0);
export const changeCountsSchema = z.object({ added: count, removed: count, changed: count, moved: count });
export type ChangeCounts = z.infer<typeof changeCountsSchema>;

export const commitSchema = z.object({
  id: z.string().min(1),
  notebookId: z.string().min(1),
  name: z.string(),
  description: z.string().catch(""),
  /** "safety" was saved by MathLab before restoring, and "restored" records that a restore happened. */
  kind: z.enum(["manual", "safety", "restored"]).catch("manual"),
  /** The commit before this one. Null for the first. */
  parentId: z.string().nullable().catch(null),
  restoredFrom: z.string().nullable().catch(null),
  createdAt: z.number(),
  pages: count,
  blocks: count,
  /** What changed since the parent. Null when there was nothing to compare with. */
  changes: changeCountsSchema.nullable().catch(null),
  /** Fingerprint of the snapshot, to notice damage before it reaches the notebook. */
  checksum: z.string(),
});
export type Commit = z.infer<typeof commitSchema>;

export interface Snapshot {
  /** The commit it belongs to. */
  id: string;
  notebookId: string;
  notebook: StoredRecord;
  pages: StoredRecord[];
  blocks: StoredRecord[];
}

export class VersionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VersionError";
  }
}
export const damaged = () => new VersionError("This version is damaged and can’t be opened. Your notebook hasn’t been changed.");

/** JSON with its keys in order, so that equal values are written alike. */
export const canonical = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map((v) => canonical(v === undefined ? null : v)).join(",")}]`;
  if (isRecord(value)) return `{${Object.keys(value).filter((k) => value[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(",")}}`;
  return JSON.stringify(value) ?? "null";
};
export const same = (a: unknown, b: unknown): boolean => canonical(a) === canonical(b);

/** A 53-bit hash (cyrb53). It finds accidental damage and isn't meant to stop tampering. */
export function checksumOf({ notebook, pages, blocks }: Pick<Snapshot, "notebook" | "pages" | "blocks">): string {
  const text = canonical([notebook, pages, blocks]);
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    a = Math.imul(a ^ code, 2654435761);
    b = Math.imul(b ^ code, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return `${text.length}.${(4294967296 * (2097151 & b) + (a >>> 0)).toString(36)}`;
}

/** Checks a stored snapshot against the commit it belongs to. */
export function verified(raw: unknown, commit: Commit): Snapshot {
  if (!isRecord(raw) || !isRecord(raw.notebook) || !Array.isArray(raw.pages) || !Array.isArray(raw.blocks)) throw damaged();
  if (![...raw.pages, ...raw.blocks].every(isRecord)) throw damaged();
  const snapshot = raw as unknown as Snapshot;
  if (snapshot.notebook.id !== commit.notebookId || checksumOf(snapshot) !== commit.checksum) throw damaged();
  return snapshot;
}

/** A snapshot read into the notebook model, with everything in its order. */
export interface Contents {
  notebook: Notebook;
  pages: { page: Page; blocks: Block[] }[];
}
export function readContents(snapshot: Pick<Snapshot, "notebook" | "pages" | "blocks">): Contents {
  const notebook = readNotebook(snapshot.notebook);
  if (!notebook) throw damaged();
  const pages = new Map(snapshot.pages.flatMap((raw) => {
    const page = readPage(raw);
    return page ? [[page.id, page] as const] : [];
  }));
  const blocks = snapshot.blocks.flatMap((raw) => readBlock(raw) ?? []);
  return {
    notebook,
    pages: reconcileOrder(notebook.pageIds, [...pages.values()]).map((id) => {
      const page = pages.get(id)!;
      const own = new Map(blocks.filter((b) => b.pageId === id).map((b) => [b.id, b]));
      return { page, blocks: reconcileOrder(page.blockIds, [...own.values()]).map((blockId) => own.get(blockId)!) };
    }),
  };
}
