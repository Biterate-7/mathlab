import { getBlockPlainText } from "@/lib/notebook/block-definitions";
import type { NewBlock } from "@/lib/notebook/factory";
import type { Block, BlockContent, BlockLink, BlockOf, BlockType } from "@/lib/notebook/model";
import { nameMetadata, nameOf } from "@/lib/notebook/names";
import { originMetadata, type Origin } from "@/lib/notebook/origin";
import type { WorkspaceApi } from "@/lib/notebook/workspace-api";
import { PlanIssue } from "./planning";

/** A change that keeps its own history, as those on a diagram do. Each says whether it could be done. */
export interface Stepped {
  undo(): boolean;
  redo(): boolean;
}

type Readable = Exclude<Block, { type: "unreadable" }>;
type Deleted = NonNullable<ReturnType<WorkspaceApi["deleteBlock"]>>;

/** When a block was last changed, before and after a change to it. Any other time means the person has edited it. */
interface Times { was: number; at: number }

type Change =
  /** `removed` is what brings it back, once it has been undone. */
  | { kind: "added"; blockId: string; at: number; removed: Deleted | null; /** What it held, for a diagram, whose view may be moved without changing it. */ drawn: string | null }
  | { kind: "stepped"; blockId: string; step: Stepped }
  | { kind: "updated"; blockId: string; before: Readable["content"]; after: Readable["content"]; type: Readable["type"]; /** Where it came from, when that changed as well. */ origin: { before: unknown; after: unknown } | null } & Times
  | { kind: "named"; blockId: string; before: string | null; after: string | null } & Times
  | { kind: "deleted"; undo: Deleted }
  | { kind: "moved"; blockId: string; from: number };

/** Blocks put back as they were count as unchanged since then, though putting them back was a change as well. */
export type PutBack = Map<string, { now: number; as: number }>;

interface Addition<T extends BlockType = BlockType> {
  type: T;
  content: BlockContent<T>;
  links: BlockLink[];
  /** Null for something the person wrote themselves. */
  origin: Omit<Origin, "fingerprint"> | null;
  metadata?: Block["metadata"];
}
/** What a diagram holds, whatever part of it is in view. Null for any other block. */
const drawnIn = (block: Block | null): string | null => (block?.type === "diagram" ? JSON.stringify([block.content.objects, block.content.constraints, block.content.settings]) : null);

/**
 * The changes one entry makes to one page. Each is made through the
 * workspace, so it shows at once and is saved like any other edit, and all of
 * them can be undone together, and put back.
 */
export class NotebookActions {
  private readonly changes: Change[] = [];

  constructor(
    private readonly api: WorkspaceApi,
    private readonly pageId: string,
    private readonly putBack: PutBack,
  ) {}

  private timeOf(blockId: string): number {
    const time = this.api.getBlock(blockId)?.updatedAt ?? 0;
    const last = this.putBack.get(blockId);
    return last?.now === time ? last.as : time;
  }

  /** Makes a change that puts a block back as it was at a time. */
  private restore(blockId: string, as: number, change: () => void): void {
    change();
    this.putBack.set(blockId, { now: this.api.getBlock(blockId)?.updatedAt ?? 0, as });
  }

  private async idsOnPage(): Promise<string[]> {
    const page = await this.api.getPage(this.pageId);
    if (!page) throw new PlanIssue("The page is no longer available.");
    return page.page.blockIds;
  }

  /** `after` is the block it goes below. Null for the end of the page. */
  async add<T extends BlockType>(addition: Addition<T>, after: string | null): Promise<string> {
    const { type, content, links, origin, metadata = {} } = addition;
    const spec = { type, content, links: uniqueLinks(links), metadata: { ...metadata, ...(origin ? originMetadata(type, content, origin) : {}) } } as unknown as NewBlock;
    if (after !== null && !(await this.idsOnPage()).includes(after)) throw new PlanIssue("The block this follows is no longer on the page.");
    const id = await this.api.addBlock(this.pageId, spec, after ? { afterBlockId: after } : undefined);
    if (!this.api.getBlock(id)) throw new PlanIssue("This could not be added to the page.");
    this.changes.push({ kind: "added", blockId: id, at: this.timeOf(id), removed: null, drawn: drawnIn(this.api.getBlock(id)) });
    return id;
  }

  /** Remembers a change that was made some other way, and can be taken back that way. */
  stepped(blockId: string, step: Stepped): void {
    this.changes.push({ kind: "stepped", blockId, step });
  }

  /** `origin` is given when MathLab worked the new content out, so that it still counts as its work. */
  update<T extends BlockType>(block: BlockOf<T>, patch: Partial<BlockContent<T>>, origin: Omit<Origin, "fingerprint"> | null = null): void {
    const { content: before, type } = block as Readable;
    const after = { ...before, ...patch } as Readable["content"];
    const was = this.timeOf(block.id);
    this.api.updateBlock(block.id, block.type, patch);
    const next = origin && originMetadata(type, after as BlockContent, origin).origin;
    if (next) this.api.setMetadata(block.id, { origin: next });
    this.changes.push({ kind: "updated", blockId: block.id, type, before, after, origin: next && { before: block.metadata.origin, after: next }, was, at: this.timeOf(block.id) });
  }

  name(block: Block, name: string | null): void {
    const was = this.timeOf(block.id);
    this.api.setMetadata(block.id, nameMetadata(name));
    this.changes.push({ kind: "named", blockId: block.id, before: nameOf(block), after: name, was, at: this.timeOf(block.id) });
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
    for (const change of this.changes.toReversed()) {
      if (change.kind === "deleted") {
        if (!this.api.restoreBlock(change.undo)) kept += 1;
      } else if (!this.api.getBlock(change.blockId)) {
        continue;
      } else if (change.kind === "moved") {
        this.api.moveBlock(change.blockId, change.from);
      } else if (change.kind === "stepped") {
        if (!change.step.undo()) kept += 1;
      } else if (this.timeOf(change.blockId) !== change.at && !(change.kind === "added" && change.drawn !== null && change.drawn === drawnIn(this.api.getBlock(change.blockId)))) {
        kept += 1;
      } else if (change.kind === "added") {
        change.removed = this.api.deleteBlock(change.blockId);
      } else {
        this.set(change, "before", change.was);
      }
    }
    return { kept };
  }

  /** Makes them all again after `undo`, oldest first, in the blocks they were made in. */
  redo(): { kept: number } {
    let kept = 0;
    for (const change of this.changes) {
      if (change.kind === "added") {
        if (!change.removed || !this.api.restoreBlock(change.removed)) kept += 1;
      } else if (change.kind === "deleted") {
        change.undo = this.api.deleteBlock(change.undo.block.id) ?? change.undo;
      } else if (!this.api.getBlock(change.blockId)) {
        kept += 1;
      } else if (change.kind === "moved") {
        this.api.moveBlock(change.blockId, 0);
      } else if (change.kind === "stepped") {
        if (!change.step.redo()) kept += 1;
      } else if (this.timeOf(change.blockId) !== change.was) {
        kept += 1;
      } else {
        this.set(change, "after", change.at);
      }
    }
    return { kept };
  }

  private set(change: Extract<Change, Times>, to: "before" | "after", as: number): void {
    this.restore(change.blockId, as, () => {
      if (change.kind === "named") return this.api.setMetadata(change.blockId, nameMetadata(change[to]));
      this.api.updateBlock(change.blockId, change.type, change[to]);
      if (change.origin) this.api.setMetadata(change.blockId, { origin: change.origin[to] });
    });
  }
}

const uniqueLinks = (links: BlockLink[]): BlockLink[] =>
  links.filter((l, i) => links.findIndex((other) => other.blockId === l.blockId && other.relation === l.relation) === i);

/** A short sample of a block, for asking about it. */
export const previewOf = (block: Block): string => {
  const text = getBlockPlainText(block).replace(/\$\$/g, "$").trim();
  return text.length > 400 ? `${text.slice(0, 400)}…` : text;
};
