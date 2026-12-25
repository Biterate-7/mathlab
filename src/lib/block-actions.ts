import { isBlockEmpty } from "@/lib/notebook/block-definitions";
import type { NewBlock } from "@/lib/notebook/factory";
import { workspace } from "@/lib/store";
import { focusBlock, showToast, useUi } from "@/lib/store/ui";

/** Block operations as the interface performs them: with focus and undo. */

function neighbours(blockId: string) {
  const { blocks, pages } = workspace.state;
  const pageId = blocks[blockId]?.pageId ?? "";
  const blockIds = pages[pageId]?.blockIds ?? [];
  const index = blockIds.indexOf(blockId);
  return { pageId, index, count: blockIds.length, previous: blockIds[index - 1], next: blockIds[index + 1] };
}

export function insertAt(pageId: string, index: number, spec: NewBlock): string | null {
  const id = workspace.insertBlock(pageId, spec, index);
  if (id) focusBlock(id, "start");
  return id;
}

export function insertAfter(blockId: string, spec: NewBlock): string | null {
  const { pageId, index } = neighbours(blockId);
  return insertAt(pageId, index + 1, spec);
}

export function replaceWith(blockId: string, spec: NewBlock): void {
  const id = workspace.replaceBlock(blockId, spec);
  if (id) focusBlock(id, "start");
}

export function openInsertMenuBelow(blockId: string, anchor: Element): void {
  const { pageId, index } = neighbours(blockId);
  useUi.setState({ insertMenu: { pageId, index: index + 1, anchor } });
}

/** Moves the caret out of a block. Returns false at the edge of the page. */
export function focusNeighbour(blockId: string, direction: "previous" | "next"): boolean {
  const target = neighbours(blockId)[direction];
  if (!target) return false;
  focusBlock(target, direction === "previous" ? "end" : "start");
  return true;
}

export function removeBlock(blockId: string): void {
  const block = workspace.state.blocks[blockId];
  if (!block) return;
  const { previous, next } = neighbours(blockId);
  const wasEmpty = isBlockEmpty(block);
  const deleted = workspace.deleteBlock(blockId);
  if (previous) focusBlock(previous, "end");
  else if (next) focusBlock(next, "start");
  if (!deleted || wasEmpty) return;
  showToast("Block deleted", {
    label: "Undo",
    run: () => {
      if (workspace.restoreBlock(deleted)) focusBlock(blockId, "end");
      else showToast("The page this block was on has been deleted");
    },
  });
}

export function duplicate(blockId: string): void {
  const id = workspace.duplicateBlock(blockId);
  if (id) focusBlock(id, "end");
}

export function moveBy(blockId: string, offset: -1 | 1): void {
  const { index, count } = neighbours(blockId);
  if (index + offset < 0 || index + offset >= count) return;
  workspace.moveBlock(blockId, index + offset);
}


