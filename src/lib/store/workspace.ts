import { createStore, type StoreApi } from "zustand/vanilla";
import { createBlock, createNotebook, createPage, duplicateBlock, type NewBlock } from "@/lib/notebook/factory";
import {
  DEFAULT_SETTINGS,
  type Block,
  type BlockContent,
  type BlockLink,
  type BlockType,
  type Notebook,
  type Page,
  type Settings,
} from "@/lib/notebook/model";
import { Autosaver, type ChangeSet, type PendingIds, type SaveState } from "@/lib/persistence/autosaver";
import { reconcilePage, reconcileWorkspace } from "@/lib/persistence/integrity";
import type { Journal } from "@/lib/persistence/journal";
import {
  toStoredBlock,
  toStoredNotebook,
  toStoredPage,
  type NotebookRepository,
  type WriteBatch,
} from "@/lib/persistence/repository";

export type LoadStatus = "idle" | "loading" | "ready" | "error";

export interface DeletedBlock {
  block: Block;
  index: number;
}

export interface WorkspaceState {
  status: LoadStatus;
  loadError: unknown;
  /** Records too damaged to open, reported once rather than hidden. */
  skippedRecords: number;
  notebooks: Record<string, Notebook>;
  notebookOrder: string[];
  pages: Record<string, Page>;
  /** Blocks of every page opened so far. */
  blocks: Record<string, Block>;
  pageStatus: Record<string, LoadStatus>;
  settings: Settings;
  save: SaveState;
}

export interface WorkspaceOptions {
  repository: NotebookRepository;
  journal?: Journal;
  debounceMs?: number;
  retryMs?: number;
  onSaved?(ids: PendingIds): void;
}

const omit = <T>(record: Record<string, T>, ids: string[]): Record<string, T> => {
  const next = { ...record };
  for (const id of ids) delete next[id];
  return next;
};

const pick = <T>(record: Record<string, T>, ids: string[]): T[] =>
  ids.flatMap((id) => (record[id] ? [record[id]] : []));

const byId = <T extends { id: string }>(items: T[]): Record<string, T> =>
  Object.fromEntries(items.map((item) => [item.id, item]));

export const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

function moved(ids: string[], id: string, toIndex: number): string[] {
  const rest = ids.filter((other) => other !== id);
  rest.splice(clamp(toIndex, 0, rest.length), 0, id);
  return rest;
}

/**
 * The live workspace: every read and write of notebook data goes through here.
 * Each mutation updates memory at once and marks what changed for autosave.
 */
export class Workspace {
  readonly store: StoreApi<WorkspaceState>;
  readonly autosaver: Autosaver;
  private readonly repository: NotebookRepository;
  private loading: Promise<void> | null = null;

  constructor(options: WorkspaceOptions) {
    this.repository = options.repository;
    this.store = createStore<WorkspaceState>(() => ({
      status: "idle",
      loadError: null,
      skippedRecords: 0,
      notebooks: {},
      notebookOrder: [],
      pages: {},
      blocks: {},
      pageStatus: {},
      settings: DEFAULT_SETTINGS,
      save: { status: "saved" },
    }));
    this.autosaver = new Autosaver({
      snapshot: (ids) => this.snapshot(ids),
      write: (batch) => this.repository.write(batch),
      onState: (save) => {
        if (save.status !== "saving" || this.state.save.status !== "saving") this.store.setState({ save });
      },
      onSaved: options.onSaved,
      journal: options.journal,
      debounceMs: options.debounceMs,
      retryMs: options.retryMs,
    });
  }

  get state(): WorkspaceState {
    return this.store.getState();
  }

  // ------------------------------------------------------------- loading

  load(): Promise<void> {
    this.loading ??= this.loadOnce().catch((error: unknown) => {
      this.loading = null;
      this.store.setState({ status: "error", loadError: error });
    });
    return this.loading;
  }

  private async loadOnce(): Promise<void> {
    this.store.setState({ status: "loading", loadError: null });
    const records = await this.repository.loadWorkspace();
    const { notebooks, pages, repaired } = reconcileWorkspace(records.notebooks, records.pages);
    this.store.setState({
      status: "ready",
      notebooks: byId(notebooks),
      notebookOrder: notebooks.map((n) => n.id),
      pages: byId(pages),
      settings: records.settings,
      skippedRecords: records.skipped,
    });
    this.autosaver.mark(repaired);
  }

  async loadPage(pageId: string): Promise<void> {
    const { pages, pageStatus } = this.state;
    if (!pages[pageId] || pageStatus[pageId] === "ready" || pageStatus[pageId] === "loading") return;
    this.setPageStatus(pageId, "loading");
    try {
      this.adoptBlocks(pageId, await this.repository.loadBlocks(pageId));
    } catch (error) {
      console.error("Could not load page", pageId, error);
      this.setPageStatus(pageId, "error");
    }
  }

  private setPageStatus(pageId: string, status: LoadStatus) {
    this.store.setState((s) => ({ pageStatus: { ...s.pageStatus, [pageId]: status } }));
  }

  private adoptBlocks(pageId: string, blocks: Block[]) {
    const page = this.state.pages[pageId];
    if (!page) return;
    const reconciled = reconcilePage(page, blocks);
    this.store.setState((s) => ({
      blocks: { ...s.blocks, ...byId(blocks) },
      pages: { ...s.pages, [pageId]: reconciled.page },
      pageStatus: { ...s.pageStatus, [pageId]: "ready" },
    }));
    if (reconciled.repaired) this.autosaver.mark({ pages: [pageId] });
  }

  /** Takes in what another tab saved, leaving anything unsaved here alone. */
  async refresh(): Promise<void> {
    if (this.state.status !== "ready") return;
    const records = await this.repository.loadWorkspace();
    const openPages = Object.keys(this.state.pageStatus).filter((id) => this.state.pageStatus[id] === "ready");
    const blockLists = await Promise.all(openPages.map((id) => this.repository.loadBlocks(id)));

    const local = this.state;
    const keepLocal = <T extends { id: string }>(
      kind: "notebooks" | "pages" | "blocks",
      stored: T[],
      current: Record<string, T>,
    ): T[] => {
      const merged = new Map(stored.map((item) => [item.id, item]));
      for (const item of Object.values(current)) {
        if (this.autosaver.isPending(kind, item.id)) merged.set(item.id, item);
      }
      return [...merged.values()].filter((item) => current[item.id] || !this.autosaver.isPending(kind, item.id));
    };
    const { notebooks, pages } = reconcileWorkspace(
      keepLocal("notebooks", records.notebooks, local.notebooks),
      keepLocal("pages", records.pages, local.pages),
    );
    const blocks = keepLocal("blocks", blockLists.flat(), local.blocks);
    const settledPages = pages.map((page) =>
      openPages.includes(page.id)
        ? reconcilePage(page, blocks.filter((b) => b.pageId === page.id)).page
        : page,
    );
    this.store.setState({
      notebooks: byId(notebooks),
      notebookOrder: notebooks.map((n) => n.id),
      pages: byId(settledPages),
      blocks: byId(blocks),
    });
  }

  // ----------------------------------------------------------- notebooks

  /** Creates a notebook with a first page, so there is always somewhere to write. */
  createNotebook(title = ""): { notebookId: string; pageId: string } {
    const notebook = createNotebook(title);
    const page = createPage(notebook.id);
    notebook.pageIds = [page.id];
    this.commit(
      (s) => ({
        notebooks: { ...s.notebooks, [notebook.id]: notebook },
        notebookOrder: [...s.notebookOrder, notebook.id],
        pages: { ...s.pages, [page.id]: page },
        pageStatus: { ...s.pageStatus, [page.id]: "ready" },
      }),
      { notebooks: [notebook.id], pages: [page.id] },
    );
    return { notebookId: notebook.id, pageId: page.id };
  }

  updateNotebook(id: string, patch: Partial<Pick<Notebook, "title" | "description" | "metadata">>): void {
    if (!this.state.notebooks[id]) return;
    this.commit((s) => ({ notebooks: patched<Notebook>(s.notebooks, id, patch) }), { notebooks: [id] });
  }

  deleteNotebook(id: string): void {
    const notebook = this.state.notebooks[id];
    if (!notebook) return;
    this.commit(
      (s) => ({
        notebooks: omit(s.notebooks, [id]),
        notebookOrder: s.notebookOrder.filter((other) => other !== id),
        pages: omit(s.pages, notebook.pageIds),
        blocks: omit(s.blocks, notebook.pageIds.flatMap((pageId) => s.pages[pageId]?.blockIds ?? [])),
        pageStatus: omit(s.pageStatus, notebook.pageIds),
      }),
      { deletedNotebooks: [id], deletedPages: notebook.pageIds },
    );
  }

  // --------------------------------------------------------------- pages

  createPage(notebookId: string, title = ""): string | null {
    if (!this.state.notebooks[notebookId]) return null;
    const page = createPage(notebookId, title);
    this.commit(
      (s) => ({
        pages: { ...s.pages, [page.id]: page },
        pageStatus: { ...s.pageStatus, [page.id]: "ready" },
        notebooks: patched(s.notebooks, notebookId, {
          pageIds: [...(s.notebooks[notebookId]?.pageIds ?? []), page.id],
        }),
      }),
      { notebooks: [notebookId], pages: [page.id] },
    );
    return page.id;
  }

  updatePage(id: string, patch: Partial<Pick<Page, "title" | "description" | "metadata">>): void {
    if (!this.state.pages[id]) return;
    this.commit((s) => ({ pages: patched<Page>(s.pages, id, patch) }), { pages: [id] });
  }

  movePage(id: string, toIndex: number): void {
    const page = this.state.pages[id];
    const notebook = page && this.state.notebooks[page.notebookId];
    if (!notebook) return;
    this.commit(
      (s) => ({
        notebooks: patched(s.notebooks, notebook.id, { pageIds: moved(notebook.pageIds, id, toIndex) }),
      }),
      { notebooks: [notebook.id] },
    );
  }

  /** Deletes a page and returns the page to show next. A notebook is never left without one. */
  deletePage(id: string): string | null {
    const page = this.state.pages[id];
    const notebook = page && this.state.notebooks[page.notebookId];
    if (!notebook) return null;
    const index = notebook.pageIds.indexOf(id);
    const pageIds = notebook.pageIds.filter((other) => other !== id);
    this.commit(
      (s) => ({
        pages: omit(s.pages, [id]),
        blocks: omit(s.blocks, page.blockIds),
        pageStatus: omit(s.pageStatus, [id]),
        notebooks: patched(s.notebooks, notebook.id, { pageIds }),
      }),
      { notebooks: [notebook.id], deletedPages: [id] },
    );
    return pageIds[Math.min(index, pageIds.length - 1)] ?? this.createPage(notebook.id);
  }

  // -------------------------------------------------------------- blocks

  /** Inserts a block at `index`, or at the end of the page. Returns its id. */
  insertBlock(pageId: string, spec: NewBlock, index?: number): string | null {
    const page = this.state.pages[pageId];
    if (!page || this.state.pageStatus[pageId] !== "ready") return null;
    const block = createBlock(pageId, spec, this.state.settings);
    this.placeBlock(block, index ?? page.blockIds.length);
    return block.id;
  }

  private placeBlock(block: Block, index: number): void {
    this.commit((s) => {
      const blockIds = moved(s.pages[block.pageId]?.blockIds ?? [], block.id, index);
      return {
        blocks: { ...s.blocks, [block.id]: block },
        pages: patched(s.pages, block.pageId, { blockIds }),
      };
    }, { blocks: [block.id], pages: [block.pageId] });
  }

  updateBlock<T extends BlockType>(id: string, type: T, patch: Partial<BlockContent<T>>): void {
    const block = this.state.blocks[id];
    if (!block || block.type !== type) return;
    const now = Date.now();
    this.commit((s) => {
      const content = { ...(block.content as BlockContent<T>), ...patch };
      return {
        blocks: { ...s.blocks, [id]: { ...block, content, updatedAt: now } as Block },
        pages: patched(s.pages, block.pageId, {}),
      };
    }, { blocks: [id], pages: [block.pageId] });
  }

  setBlockLinks(id: string, links: BlockLink[]): void {
    if (!this.state.blocks[id]) return;
    this.commit((s) => ({ blocks: patched(s.blocks, id, { links }) }), { blocks: [id] });
  }

  /** Adds to what is kept about a block besides its content. Undefined removes a key. */
  setBlockMetadata(id: string, patch: Record<string, unknown>): void {
    const block = this.state.blocks[id];
    if (!block) return;
    const metadata = Object.fromEntries(Object.entries({ ...block.metadata, ...patch }).filter(([, value]) => value !== undefined));
    this.commit((s) => ({ blocks: patched(s.blocks, id, { metadata }) }), { blocks: [id] });
  }

  /** Swaps an empty block for one of another type, in place. Returns the new id. */
  replaceBlock(id: string, spec: NewBlock): string | null {
    const removed = this.deleteBlock(id);
    return removed && this.insertBlock(removed.block.pageId, spec, removed.index);
  }

  /** Removes a block and returns what `restoreBlock` needs to bring it back. */
  deleteBlock(id: string): DeletedBlock | null {
    const block = this.state.blocks[id];
    const page = block && this.state.pages[block.pageId];
    if (!page) return null;
    this.commit(
      (s) => ({
        blocks: omit(s.blocks, [id]),
        pages: patched(s.pages, page.id, { blockIds: page.blockIds.filter((other) => other !== id) }),
      }),
      { deletedBlocks: [id], pages: [page.id] },
    );
    return { block, index: page.blockIds.indexOf(id) };
  }

  /** Returns false if the page has since been deleted. */
  restoreBlock({ block, index }: DeletedBlock): boolean {
    if (!this.state.pages[block.pageId]) return false;
    this.placeBlock(block, index);
    return true;
  }

  duplicateBlock(id: string): string | null {
    const block = this.state.blocks[id];
    const page = block && this.state.pages[block.pageId];
    if (!page || block.type === "unreadable") return null;
    const copy = duplicateBlock(block);
    this.placeBlock(copy, page.blockIds.indexOf(id) + 1);
    return copy.id;
  }

  /** Reordering touches only the page's order; blocks keep their identity. */
  moveBlock(id: string, toIndex: number): void {
    const block = this.state.blocks[id];
    const page = block && this.state.pages[block.pageId];
    if (!page) return;
    const blockIds = moved(page.blockIds, id, toIndex);
    if (blockIds.every((other, i) => other === page.blockIds[i])) return;
    this.commit((s) => ({ pages: patched(s.pages, page.id, { blockIds }) }), { pages: [page.id] });
  }

  // ------------------------------------------------------------ settings

  updateSettings(patch: Partial<Settings>): void {
    this.commit((s) => ({ settings: { ...s.settings, ...patch } }), { settings: true });
  }

  rememberLocation(notebookId: string, pageId: string): void {
    const { settings } = this.state;
    if (settings.lastNotebookId === notebookId && settings.lastPageByNotebook[notebookId] === pageId) return;
    this.updateSettings({
      lastNotebookId: notebookId,
      lastPageByNotebook: { ...settings.lastPageByNotebook, [notebookId]: pageId },
    });
  }

  // ------------------------------------------------------------- helpers

  private commit(update: (state: WorkspaceState) => Partial<WorkspaceState>, change: ChangeSet): void {
    this.store.setState(update);
    this.autosaver.mark(change);
  }

  private snapshot(ids: PendingIds): WriteBatch {
    const { notebooks, pages, blocks, settings } = this.state;
    return {
      notebooks: pick(notebooks, ids.puts.notebooks).map(toStoredNotebook),
      pages: pick(pages, ids.puts.pages).map(toStoredPage),
      blocks: pick(blocks, ids.puts.blocks).map(toStoredBlock),
      deletedNotebooks: ids.deletes.notebooks,
      deletedPages: ids.deletes.pages,
      deletedBlocks: ids.deletes.blocks,
      settings: ids.settings ? settings : null,
    };
  }
}

function patched<T extends { updatedAt: number }>(
  record: Record<string, T>,
  id: string,
  patch: Partial<NoInfer<T>>,
): Record<string, T> {
  const current = record[id];
  return current ? { ...record, [id]: { ...current, ...patch, updatedAt: Date.now() } } : record;
}
