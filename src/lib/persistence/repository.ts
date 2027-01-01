import Dexie, { type Table } from "dexie";
import {
  DEFAULT_SETTINGS,
  settingsSchema,
  type Block,
  type Notebook,
  type Page,
  type Settings,
} from "@/lib/notebook/model";
import { createId } from "@/lib/id";
import { diffContents, isUnchanged } from "@/lib/versions/diff";
import { VersionError, checksumOf, commitSchema, damaged, readContents, verified, type Commit, type Snapshot } from "@/lib/versions/model";
import { GRAPHS_NOTEBOOK_ID, adopted, graphsNotebook, isMoved, markMoved } from "./graphs";
import {
  NewerVersionError,
  isRecord,
  readBlock,
  readNotebook,
  readPage,
  toStoredBlock,
  toStoredNotebook,
  toStoredPage,
  type StoredRecord,
} from "./records";

/** One atomic set of writes, expressed as stored records so it can be journalled. */
export interface WriteBatch {
  notebooks: StoredRecord[];
  pages: StoredRecord[];
  blocks: StoredRecord[];
  deletedNotebooks: string[];
  deletedPages: string[];
  deletedBlocks: string[];
  settings: Settings | null;
}

export interface WorkspaceRecords {
  notebooks: Notebook[];
  pages: Page[];
  settings: Settings;
  /** Rows too damaged to show. They stay in the database untouched. */
  skipped: number;
}

export interface NotebookRepository {
  loadWorkspace(): Promise<WorkspaceRecords>;
  loadBlocks(pageId: string): Promise<Block[]>;
  write(batch: WriteBatch): Promise<void>;
  /** Applies a batch left over from an interrupted session; newer rows win. */
  replay(batch: WriteBatch): Promise<void>;

  /** Newest first. Damaged entries are counted and left where they are. */
  listCommits(notebookId: string): Promise<{ commits: Commit[]; damaged: number }>;
  loadSnapshot(commitId: string): Promise<Snapshot>;
  /** A notebook's records as they are stored now. */
  currentRecords(notebookId: string): Promise<Omit<Snapshot, "id">>;
  commit(notebookId: string, name: string, description: string): Promise<Commit>;
  /** Commits what is there, then replaces it with a snapshot. Either all of it happens or none. */
  restore(commitId: string): Promise<{ commit: Commit; safety: Commit | null }>;
}

const SETTINGS_KEY = "workspace";

class MathLabDatabase extends Dexie {
  notebooks!: Table<StoredRecord, string>;
  pages!: Table<StoredRecord, string>;
  blocks!: Table<StoredRecord, string>;
  settings!: Table<{ key: string; value: unknown }, string>;
  commits!: Table<StoredRecord, string>;
  snapshots!: Table<StoredRecord, string>;
  graphs!: Table<StoredRecord, string>;

  constructor(name: string) {
    // "strict" waits for the disk before a transaction reports success, so
    // "Saved" means saved.
    super(name, { chromeTransactionDurability: "strict" });
    // Table layout versions. Record shape is versioned separately, per record.
    this.version(1).stores({
      notebooks: "id",
      pages: "id, notebookId",
      blocks: "id, pageId",
      settings: "key",
    });
    // Adds history. The other tables carry over as they are. Snapshots are kept
    // apart so that listing commits doesn't read whole notebooks.
    this.version(2).stores({ commits: "id, notebookId", snapshots: "id, notebookId" });
    // Graphs that didn't belong to a notebook. They are moved into one when the
    // app opens, so this holds only those that could not be read in full.
    this.version(3).stores({ graphs: "id, updatedAt" });
  }
}

const updatedAt = (record: unknown): number =>
  isRecord(record) && typeof record.updatedAt === "number" ? record.updatedAt : 0;

/** Maps rows through a reader, counting those that yield nothing usable. */
function readAll<T>(rows: unknown[], read: (raw: unknown) => T | null): { items: T[]; skipped: number } {
  const items: T[] = [];
  let skipped = 0;
  for (const row of rows) {
    const item = read(row);
    if (item) items.push(item);
    else skipped += 1;
  }
  return { items, skipped };
}

export class IndexedDbRepository implements NotebookRepository {
  private readonly db: MathLabDatabase;

  constructor(name = "mathlab") {
    this.db = new MathLabDatabase(name);
  }

  async loadWorkspace(): Promise<WorkspaceRecords> {
    const [notebookRows, pageRows, settingsRow, graphRows] = await Promise.all([
      this.db.notebooks.toArray(),
      this.db.pages.toArray(),
      this.db.settings.get(SETTINGS_KEY),
      this.db.graphs.toArray(),
    ]);
    const notebooks = readAll(notebookRows, readNotebook);
    const pages = readAll(pageRows, readPage);
    return {
      notebooks: notebooks.items,
      pages: pages.items,
      settings: settingsSchema.safeParse(settingsRow?.value).data ?? DEFAULT_SETTINGS,
      skipped: notebooks.skipped + pages.skipped + graphRows.filter((row) => !isMoved(row) && adopted(row) === null).length,
    };
  }

  async loadBlocks(pageId: string): Promise<Block[]> {
    const rows = await this.db.blocks.where("pageId").equals(pageId).toArray();
    return readAll(rows, readBlock).items;
  }

  async write(batch: WriteBatch): Promise<void> {
    const { db } = this;
    await db.transaction("rw", [db.notebooks, db.pages, db.blocks, db.settings, db.commits, db.snapshots], async () => {
      await Promise.all([
        db.notebooks.bulkPut(batch.notebooks),
        db.pages.bulkPut(batch.pages),
        db.blocks.bulkPut(batch.blocks),
        batch.settings && db.settings.put({ key: SETTINGS_KEY, value: batch.settings }),
      ]);
      await db.blocks.bulkDelete(batch.deletedBlocks);
      // Deletions cascade here because blocks of unopened pages are not in memory.
      if (batch.deletedNotebooks.length > 0) {
        const pages = db.pages.where("notebookId").anyOf(batch.deletedNotebooks);
        const pageIds = await pages.primaryKeys();
        await db.blocks.where("pageId").anyOf(pageIds).delete();
        await db.pages.bulkDelete(pageIds);
        await db.notebooks.bulkDelete(batch.deletedNotebooks);
        await db.commits.where("notebookId").anyOf(batch.deletedNotebooks).delete();
        await db.snapshots.where("notebookId").anyOf(batch.deletedNotebooks).delete();
      }
      if (batch.deletedPages.length > 0) {
        await db.blocks.where("pageId").anyOf(batch.deletedPages).delete();
        await db.pages.bulkDelete(batch.deletedPages);
      }
    });
  }

  async replay(batch: WriteBatch): Promise<void> {
    const newer = async (table: Table<StoredRecord, string>, records: StoredRecord[]) => {
      const stored = await table.bulkGet(records.map((r) => String(r.id)));
      return records.filter((record, i) => updatedAt(record) >= updatedAt(stored[i]));
    };
    const { db } = this;
    await db.transaction("rw", [db.notebooks, db.pages, db.blocks, db.settings, db.commits, db.snapshots], async () => {
      const [notebooks, pages, blocks] = await Promise.all([
        newer(db.notebooks, batch.notebooks),
        newer(db.pages, batch.pages),
        newer(db.blocks, batch.blocks),
      ]);
      await this.write({ ...batch, notebooks, pages, blocks });
    });
  }

  // ------------------------------------------------ graphs of their own

  /**
   * Moves graphs that were kept outside notebooks into one, with a page for
   * each. Either all of it happens or none, and a graph is only taken from
   * where it was once it is in its page. `unsaved` are graphs a tab had no time
   * to save before it was closed. Says how many were moved.
   */
  async adoptGraphs(unsaved: StoredRecord[] = []): Promise<number> {
    const { db } = this;
    if (unsaved.length === 0 && (await db.graphs.count()) === 0) return 0;
    return db.transaction("rw", [db.graphs, db.notebooks, db.pages, db.blocks], async () => {
      for (const graph of unsaved) if (updatedAt(await db.graphs.get(String(graph.id))) <= updatedAt(graph)) await db.graphs.put(graph);
      // In the order they were listed in: the newest first.
      const rows = (await db.graphs.toArray()).filter((row) => !isMoved(row)).sort((x, y) => Number(y.createdAt) - Number(x.createdAt));
      const pageIds: string[] = [];
      for (const row of rows) {
        const first = adopted(row);
        if (!first) continue;
        // One that was moved before may have been worked on since, so this is put beside it.
        const isTaken = (await db.pages.get(first.page.id)) !== undefined || (await db.blocks.get(first.block.id)) !== undefined;
        const { page, block, isWhole } = isTaken ? adopted(row, true)! : first;
        await db.pages.put(toStoredPage(page));
        await db.blocks.put(toStoredBlock(block));
        pageIds.push(page.id);
        if (isWhole) await db.graphs.delete(String(row.id));
        else await db.graphs.put(markMoved(row, block.id));
      }
      if (pageIds.length === 0) return 0;
      const stored = await db.notebooks.get(GRAPHS_NOTEBOOK_ID);
      const notebook = (stored && readNotebook(stored)) || graphsNotebook();
      await db.notebooks.put(toStoredNotebook({ ...notebook, pageIds: [...notebook.pageIds, ...pageIds], updatedAt: Date.now() }));
      return pageIds.length;
    });
  }

  // ------------------------------------------------------------- history

  async listCommits(notebookId: string): Promise<{ commits: Commit[]; damaged: number }> {
    const rows = await this.db.commits.where("notebookId").equals(notebookId).toArray();
    const { items, skipped } = readAll(rows, (raw) => commitSchema.safeParse(raw).data ?? null);
    return { commits: items.sort((a, b) => b.createdAt - a.createdAt), damaged: skipped };
  }

  async loadSnapshot(commitId: string): Promise<Snapshot> {
    const [row, snapshot] = await Promise.all([this.db.commits.get(commitId), this.db.snapshots.get(commitId)]);
    const commit = commitSchema.safeParse(row).data;
    if (!commit) throw damaged();
    return verified(snapshot, commit);
  }

  async currentRecords(notebookId: string): Promise<Omit<Snapshot, "id">> {
    const { db } = this;
    return db.transaction("r", [db.notebooks, db.pages, db.blocks], async () => {
      const notebook = await db.notebooks.get(notebookId);
      if (!notebook) throw new VersionError("This notebook no longer exists.");
      const pages = await db.pages.where("notebookId").equals(notebookId).toArray();
      const blocks = await db.blocks.where("pageId").anyOf(pages.map((p) => String(p.id))).toArray();
      return { notebookId, notebook, pages, blocks };
    });
  }

  async commit(notebookId: string, name: string, description: string): Promise<Commit> {
    const { db } = this;
    return db.transaction("rw", [db.notebooks, db.pages, db.blocks, db.commits, db.snapshots], () =>
      this.addCommit(notebookId, { name, description, kind: "manual", restoredFrom: null }),
    );
  }

  async restore(commitId: string): Promise<{ commit: Commit; safety: Commit | null }> {
    const { db } = this;
    return db.transaction("rw", [db.notebooks, db.pages, db.blocks, db.commits, db.snapshots], async () => {
      const target = commitSchema.safeParse(await db.commits.get(commitId)).data;
      if (!target) throw damaged();
      // Checked in full before anything is touched.
      const snapshot = verified(await db.snapshots.get(commitId), target);
      readContents(snapshot);
      const { notebookId } = target;

      const current = await this.currentRecords(notebookId);
      const alreadyKept = await this.matchesLatest(current);
      const safety = alreadyKept ? null : await this.addCommit(notebookId, { name: `Before restoring “${target.name}”`, description: "", kind: "safety", restoredFrom: null });

      await db.blocks.bulkDelete(current.blocks.map((b) => String(b.id)));
      await db.pages.bulkDelete(current.pages.map((p) => String(p.id)));
      // Marked as changed now, so that work left in another tab from before the
      // restore counts as older. A copy is marked. The snapshot stays as it is.
      const now = Date.now();
      const fresh = (record: StoredRecord): StoredRecord => ({ ...record, updatedAt: now });
      await db.notebooks.put(fresh(snapshot.notebook));
      await db.pages.bulkPut(snapshot.pages.map(fresh));
      await db.blocks.bulkPut(snapshot.blocks.map(fresh));
      const commit = await this.addCommit(notebookId, { name: `Restored “${target.name}”`, description: "", kind: "restored", restoredFrom: target.id });
      return { commit, safety };
    });
  }

  /** Whether the latest commit already holds this. Has to run inside a transaction. */
  private async matchesLatest(current: Omit<Snapshot, "id">): Promise<boolean> {
    const latest = (await this.listCommits(current.notebookId)).commits[0];
    const before = latest && this.readable(await this.db.snapshots.get(latest.id), latest);
    return before ? isUnchanged(diffContents(before, readContents(current))) : false;
  }
  private readable(raw: unknown, commit: Commit) {
    try {
      return readContents(verified(raw, commit));
    } catch {
      return null;
    }
  }

  /** Has to run inside a transaction over the notebook's tables and its history. */
  private async addCommit(notebookId: string, given: Pick<Commit, "name" | "description" | "kind" | "restoredFrom">): Promise<Commit> {
    const { db } = this;
    const records = await this.currentRecords(notebookId);
    const parent = (await this.listCommits(notebookId)).commits[0];
    const before = parent && this.readable(await db.snapshots.get(parent.id), parent);
    const commit: Commit = {
      ...given, id: createId("cmt"), notebookId, parentId: parent?.id ?? null,
      // Later than its parent even if the clock was put back.
      createdAt: Math.max(Date.now(), (parent?.createdAt ?? 0) + 1),
      pages: records.pages.length, blocks: records.blocks.length,
      changes: before ? diffContents(before, readContents(records)).counts : null,
      checksum: checksumOf(records),
    };
    // `add` refuses to replace a row, so history can only grow.
    await db.commits.add(commit);
    await db.snapshots.add({ ...records, id: commit.id });
    return commit;
  }
}

/** Explains a storage failure in terms the person can act on. */
export function describeStorageError(error: unknown): string {
  const name = error instanceof Error ? error.name : "";
  if (error instanceof VersionError) return error.message;
  const inner = (error as { inner?: { name?: string } } | null)?.inner?.name ?? "";
  if (error instanceof NewerVersionError || name === "VersionError") {
    return "These notebooks were saved by a newer version of MathLab. Reload to get the latest version.";
  }
  if (name === "QuotaExceededError" || inner === "QuotaExceededError") {
    return "This browser has run out of storage space. Free some space, then try again.";
  }
  if (name === "MissingAPIError" || name === "SecurityError" || name === "InvalidStateError") {
    return "This browser is blocking local storage, which MathLab needs. Private windows often do this.";
  }
  return "The browser couldn’t write to local storage.";
}

export { toStoredBlock, toStoredNotebook, toStoredPage };
