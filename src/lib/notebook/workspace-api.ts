import type { DeletedBlock, Workspace } from "@/lib/store/workspace";
import { getBlockExpressions, getBlockPlainText, type ExpressionRef } from "./block-definitions";
import type { NewBlock } from "./factory";
import {
  blockContentSchemas,
  type Block,
  type BlockContent, type BlockLink,
  type BlockType,
  type Notebook,
  type Page,
} from "./model";

/**
 * Structured access to notebook contents for code outside the interface.
 * Commands go through here: they read and edit the model by id and never touch
 * the DOM. Edits appear in open editors and are autosaved
 * like any other change.
 */
export interface PageSnapshot {
  page: Page;
  blocks: Block[];
}

export interface WorkspaceApi {
  listNotebooks(): Notebook[];
  getNotebook(notebookId: string): { notebook: Notebook; pages: Page[] } | null;
  getPage(pageId: string): Promise<PageSnapshot | null>;
  getBlock(blockId: string): Block | null;
  getExpressions(pageId: string): Promise<ExpressionRef[]>;
  getPlainText(pageId: string): Promise<string>;
  /** Blocks this block refers to, and blocks that refer to it. */
  getRelatedBlocks(blockId: string): { references: Block[]; referencedBy: Block[] };
  addBlock(pageId: string, block: NewBlock, options?: { afterBlockId?: string }): Promise<string>;
  updateBlock<T extends BlockType>(blockId: string, type: T, patch: Partial<BlockContent<T>>): void;
  setLinks(blockId: string, links: BlockLink[]): void;
  /** Adds to a block's metadata. Undefined removes a key. */
  setMetadata(blockId: string, patch: Record<string, unknown>): void;
  /** Returns what `restoreBlock` needs, or null if there was nothing to delete. */
  deleteBlock(blockId: string): DeletedBlock | null;
  /** Returns false if the page has since been deleted. */
  restoreBlock(deleted: DeletedBlock): boolean;
  /** Moves a block to an index on its page. Returns the index it had. */
  moveBlock(blockId: string, toIndex: number): number;
  /** Writes outstanding changes. Resolves to false if they could not be saved. */
  save(): Promise<boolean>;
}

export function createWorkspaceApi(workspace: Workspace): WorkspaceApi {
  const ready = async (pageId: string): Promise<PageSnapshot | null> => {
    await workspace.loadPage(pageId);
    const { pages, blocks, pageStatus } = workspace.state;
    const page = pages[pageId];
    if (!page || pageStatus[pageId] !== "ready") return null;
    return { page, blocks: page.blockIds.flatMap((id) => (blocks[id] ? [blocks[id]] : [])) };
  };

  const validate = (type: BlockType, content: unknown) => {
    const result = blockContentSchemas[type].safeParse(content);
    if (!result.success) throw new TypeError(`Invalid ${type} content: ${result.error.message}`);
  };

  return {
    listNotebooks: () => {
      const { notebookOrder, notebooks } = workspace.state;
      return notebookOrder.flatMap((id) => (notebooks[id] ? [notebooks[id]] : []));
    },
    getNotebook: (notebookId) => {
      const { notebooks, pages } = workspace.state;
      const notebook = notebooks[notebookId];
      if (!notebook) return null;
      return { notebook, pages: notebook.pageIds.flatMap((id) => (pages[id] ? [pages[id]] : [])) };
    },
    getPage: ready,
    setLinks: (blockId, links) => workspace.setBlockLinks(blockId, links),
    setMetadata: (blockId, patch) => workspace.setBlockMetadata(blockId, patch),
    getBlock: (blockId) => workspace.state.blocks[blockId] ?? null,
    getExpressions: async (pageId) => (await ready(pageId))?.blocks.flatMap(getBlockExpressions) ?? [],
    getPlainText: async (pageId) =>
      (await ready(pageId))?.blocks.map(getBlockPlainText).filter(Boolean).join("\n\n") ?? "",
    getRelatedBlocks: (blockId) => {
      const { blocks } = workspace.state;
      return {
        references: (blocks[blockId]?.links ?? []).flatMap((l) => (blocks[l.blockId] ? [blocks[l.blockId]!] : [])),
        referencedBy: Object.values(blocks).filter((b) => b.links.some((l) => l.blockId === blockId)),
      };
    },
    addBlock: async (pageId, block, options) => {
      if (block.content) validate(block.type, block.content);
      const snapshot = await ready(pageId);
      if (!snapshot) throw new Error(`Page ${pageId} is not available`);
      const after = options?.afterBlockId ? snapshot.page.blockIds.indexOf(options.afterBlockId) : -1;
      const id = workspace.insertBlock(pageId, block, after >= 0 ? after + 1 : undefined);
      if (!id) throw new Error(`Could not add a block to page ${pageId}`);
      return id;
    },
    updateBlock: (blockId, type, patch) => {
      const block = workspace.state.blocks[blockId];
      if (!block) throw new Error(`Block ${blockId} does not exist`);
      if (block.type !== type) throw new TypeError(`Block ${blockId} is ${block.type}, not ${type}`);
      validate(type, { ...block.content, ...patch });
      workspace.updateBlock(blockId, type, patch);
    },
    deleteBlock: (blockId) => workspace.deleteBlock(blockId),
    restoreBlock: (deleted) => workspace.restoreBlock(deleted),
    moveBlock: (blockId, toIndex) => {
      const block = workspace.state.blocks[blockId];
      const from = block ? (workspace.state.pages[block.pageId]?.blockIds.indexOf(blockId) ?? -1) : -1;
      if (from < 0) throw new Error(`Block ${blockId} does not exist`);
      workspace.moveBlock(blockId, toIndex);
      return from;
    },
    save: async () => {
      await workspace.autosaver.flush();
      return workspace.state.save.status !== "error";
    },
  };
}
