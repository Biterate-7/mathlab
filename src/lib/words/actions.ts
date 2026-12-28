import { getBlockPlainText } from "@/lib/notebook/block-definitions";
import type { NewBlock } from "@/lib/notebook/factory";
import type { Block, BlockContent, BlockLink, BlockOf, BlockType } from "@/lib/notebook/model";
import { nameMetadata, nameOf } from "@/lib/notebook/names";
import { originMetadata, type Origin } from "@/lib/notebook/origin";
import type { WorkspaceApi } from "@/lib/notebook/workspace-api";
import { PlanIssue } from "./plan";

type Change =
  | { kind: "added"; blockId: string }
  | { kind: "updated"; blockId: string; before: Exclude<Block, { type: "unreadable" }> }
  | { kind: "named"; blockId: string; before: string | null }
  | { kind: "deleted"; undo: NonNullable<ReturnType<WorkspaceApi["deleteBlock"]>> }
  | { kind: "moved"; blockId: string; from: number };

interface Addition<T extends BlockType = BlockType> {
  type: T;
  content: BlockContent<T>;
  links: BlockLink[];
  /** Null for something the person wrote themselves. */
  origin: Omit<Origin, "fingerprint"> | null;
}

/**
 * The changes one entry makes to one page. Each is made through the
 * workspace, so it shows at once and is saved like any other edit, and all of
 * them can be undone together.
 */
export class NotebookActions {
  private readonly changes: Change[] = [];
  /** When each block was last changed here. A later time means the person has edited it. */
  private readonly touched = new Map<string, number>();

  constructor(
    private readonly api: WorkspaceApi,
    private readonly pageId: string,
  ) {}

  private async idsOnPage(): Promise<string[]> {
    const page = await this.api.getPage(this.pageId);
    if (!page) throw new PlanIssue("The page is no longer available.");
    return page.page.blockIds;
  }

  /** `after` is the block it goes below. Null for the end of the page. */
  async add<T extends BlockType>(addition: Addition<T>, after: string | null): Promise<string> {
    const { type, content, links, origin } = addition;
    const spec = { type, content, links: uniqueLinks(links), metadata: origin ? originMetadata(type, content, origin) : {} } as unknown as NewBlock;
    if (after !== null && !(await this.idsOnPage()).includes(after)) throw new PlanIssue("The block this follows is no longer on the page.");
    const id = await this.api.addBlock(this.pageId, spec, after ? { afterBlockId: after } : undefined);
    if (!this.api.getBlock(id)) throw new PlanIssue("This could not be added to the page.");
    this.changes.push({ kind: "added", blockId: id });
    this.touch(id);
    return id;
  }

  update<T extends BlockType>(block: BlockOf<T>, patch: Partial<BlockContent<T>>): void {
    this.api.updateBlock(block.id, block.type, patch);
    this.changes.push({ kind: "updated", blockId: block.id, before: block as Exclude<Block, { type: "unreadable" }> });
    this.touch(block.id);
  }

  name(block: Block, name: string | null): void {
    this.api.setMetadata(block.id, nameMetadata(name));
    this.changes.push({ kind: "named", blockId: block.id, before: nameOf(block) });
    this.touch(block.id);
  }

  private touch(blockId: string): void {
    const block = this.api.getBlock(blockId);
    if (block) this.touched.set(blockId, block.updatedAt);
  }

  delete(blockId: string): void {
    const undo = this.api.deleteBlock(blockId);
    if (!undo) throw new PlanIssue("This could not be deleted.");
    this.changes.push({ kind: "deleted", undo });
  }

  async moveToTop(blockId: string): Promise<void> {
    if (!(await this.idsOnPage()).includes(blockId)) throw new PlanIssue("This is no longer on the page.");
    this.changes.push({ kind: "moved", blockId, from: this.api.moveBlock(blockId, 0) });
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
