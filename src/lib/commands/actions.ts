import { getBlockPlainText } from "@/lib/notebook/block-definitions";
import type { NewBlock } from "@/lib/notebook/factory";
import type { Block, BlockContent, BlockLink, BlockOf, BlockType } from "@/lib/notebook/model";
import { nameMetadata, nameOf } from "@/lib/notebook/names";
import { originMetadata, type Origin } from "@/lib/notebook/origin";
import type { WorkspaceApi } from "@/lib/notebook/workspace-api";
import { CommandIssue } from "./refs";

type Change =
  | { kind: "added"; blockId: string }
  | { kind: "updated"; blockId: string; before: Exclude<Block, { type: "unreadable" }> }
  | { kind: "linked"; blockId: string; before: BlockLink[] }
  | { kind: "named"; blockId: string; before: string | null }
  | { kind: "deleted"; undo: NonNullable<ReturnType<WorkspaceApi["deleteBlock"]>> }
  | { kind: "moved"; blockId: string; from: number };

export interface Addition<T extends BlockType = BlockType> {
  type: T;
  content: BlockContent<T>;
  links: BlockLink[];
  /** Null for something the person said or wrote themselves. */
  origin: Omit<Origin, "fingerprint"> | null;
}

/**
 * The changes one command makes to one page. Each is made through the
 * workspace, so it shows at once and is saved like any other edit, and all of
 * them can be undone together.
 */
export class NotebookActions {
  private readonly changes: Change[] = [];
  private lastAdded: string | null = null;
  /** When each block was last changed here. A later time means the person has edited it. */
  private readonly touched = new Map<string, number>();

  constructor(
    private readonly api: WorkspaceApi,
    readonly pageId: string,
    private readonly signal?: AbortSignal,
  ) {}

  /** Work under way when the person stops a command must not change the page afterwards. */
  private requireRunning(): void {
    if (this.signal?.aborted) throw new CommandIssue("The command was stopped.");
  }

  get createdBlockIds(): string[] {
    return this.changes.flatMap((c) => (c.kind === "added" && this.api.getBlock(c.blockId) ? [c.blockId] : []));
  }
  get hasChanges(): boolean {
    return this.changes.length > 0;
  }

  /** `after` is a block named by Claude; `near` are blocks the new one derives from. */
  async add<T extends BlockType>(addition: Addition<T>, after: string | null, near: string[]): Promise<string> {
    const { type, content, links, origin } = addition;
    const spec = { type, content, links: uniqueLinks(links), metadata: origin ? originMetadata(type, content, origin) : {} } as unknown as NewBlock;
    const afterBlockId = await this.placeFor(after, near);
    this.requireRunning();
    const id = await this.api.addBlock(this.pageId, spec, afterBlockId ? { afterBlockId } : undefined);
    if (!this.api.getBlock(id)) throw new CommandIssue("The block could not be added to the page.");
    this.changes.push({ kind: "added", blockId: id });
    this.touch(id);
    this.lastAdded = id;
    return id;
  }

  /** Below what this command last added, or below the source and what already follows from it. */
  private async placeFor(after: string | null, near: string[]): Promise<string | null> {
    const page = await this.api.getPage(this.pageId);
    if (!page) throw new CommandIssue("The page this command started on is no longer available.");
    const ids = page.blocks.map((b) => b.id);
    if (after !== null) {
      if (!ids.includes(after)) throw new CommandIssue(`${after} is not on the open page, so nothing can be placed after it.`);
      return after;
    }
    if (this.lastAdded && ids.includes(this.lastAdded)) return this.lastAdded;
    const start = Math.max(-1, ...near.map((id) => ids.indexOf(id)));
    if (start < 0) return null;
    const family = new Set(near);
    let end = start;
    for (const block of page.blocks.slice(start + 1)) {
      if (!block.links.some((l) => family.has(l.blockId))) break;
      family.add(block.id);
      end += 1;
    }
    return ids[end]!;
  }

  update<T extends BlockType>(block: BlockOf<T>, patch: Partial<BlockContent<T>>): void {
    this.requireRunning();
    this.api.updateBlock(block.id, block.type, patch);
    this.changes.push({ kind: "updated", blockId: block.id, before: block as Exclude<Block, { type: "unreadable" }> });
    this.touch(block.id);
  }

  link(block: Block, links: BlockLink[]): void {
    this.requireRunning();
    this.api.setLinks(block.id, links);
    this.changes.push({ kind: "linked", blockId: block.id, before: block.links });
    this.touch(block.id);
  }

  name(block: Block, name: string | null): void {
    this.requireRunning();
    this.api.setMetadata(block.id, nameMetadata(name));
    this.changes.push({ kind: "named", blockId: block.id, before: nameOf(block) });
    this.touch(block.id);
  }

  private touch(blockId: string): void {
    const block = this.api.getBlock(blockId);
    if (block) this.touched.set(blockId, block.updatedAt);
  }

  delete(blockId: string): void {
    this.requireRunning();
    const undo = this.api.deleteBlock(blockId);
    if (!undo) throw new CommandIssue(`${blockId} could not be deleted.`);
    this.changes.push({ kind: "deleted", undo });
  }

  async move(blockId: string, after: string | null): Promise<void> {
    const ids = (await this.api.getPage(this.pageId))?.page.blockIds ?? [];
    this.requireRunning();
    if (!ids.includes(blockId)) throw new CommandIssue(`${blockId} is not on the open page.`);
    if (after === blockId) throw new CommandIssue("A block can’t be placed after itself.");
    const rest = ids.filter((id) => id !== blockId);
    const index = after === null ? 0 : rest.indexOf(after) + 1;
    if (after !== null && index === 0) throw new CommandIssue(`${after} is not on the open page.`);
    this.changes.push({ kind: "moved", blockId, from: this.api.moveBlock(blockId, index) });
  }

  /** Reverses everything, newest first. Blocks edited since are left as they are and counted. */
  undo(): { kept: number } {
    let kept = 0;
    for (const change of this.changes.splice(0).reverse()) {
      if (change.kind === "deleted") {
        if (!this.api.restoreBlock(change.undo)) kept += 1;
        continue;
      }
      const block = this.api.getBlock(change.blockId);
      if (!block) continue;
      if (change.kind === "moved") {
        this.api.moveBlock(change.blockId, change.from);
      } else if (block.updatedAt !== this.touched.get(block.id)) {
        kept += 1;
      } else if (change.kind === "linked") {
        this.api.setLinks(change.blockId, change.before);
        this.touch(block.id);
      } else if (change.kind === "named") {
        this.api.setMetadata(change.blockId, nameMetadata(change.before));
        this.touch(block.id);
      } else if (change.kind === "added") {
        this.api.deleteBlock(change.blockId);
      } else {
        this.api.updateBlock(change.blockId, change.before.type, change.before.content);
        this.touch(block.id);
      }
    }
    return { kept };
  }
}

const uniqueLinks = (links: BlockLink[]): BlockLink[] =>
  links.filter((l, i) => links.findIndex((other) => other.blockId === l.blockId && other.relation === l.relation) === i);

/** A short sample of a block, for asking about it. */
export const previewOf = (block: Block): string => {
  const text = getBlockPlainText(block).replace(/\$\$/g, "$").trim();
  return text.length > 400 ? `${text.slice(0, 400)}…` : text;
};
