import { copiesOf } from "@/lib/grapher/project/model";
import { createId } from "@/lib/id";
import { blockDefinitions } from "./block-definitions";
import type { Block, BlockContent, BlockLink, BlockType, Notebook, Page, Settings } from "./model";

export function createNotebook(title = ""): Notebook {
  const now = Date.now();
  return {
    id: createId("nb"),
    title,
    description: "",
    pageIds: [],
    metadata: {},
    createdAt: now,
    updatedAt: now,
  };
}

export function createPage(notebookId: string, title = ""): Page {
  const now = Date.now();
  return {
    id: createId("pg"),
    notebookId,
    title,
    description: "",
    blockIds: [],
    metadata: {},
    createdAt: now,
    updatedAt: now,
  };
}

/** Describes a block to be created. Omitted content falls back to the type's default. */
export type NewBlock = {
  [T in BlockType]: { type: T; content?: BlockContent<T>; links?: BlockLink[]; metadata?: Block["metadata"] };
}[BlockType];

export function createBlock(pageId: string, spec: NewBlock, settings: Settings): Block {
  const now = Date.now();
  return {
    id: createId("blk"),
    pageId,
    type: spec.type,
    content: spec.content ?? blockDefinitions[spec.type].createContent(settings),
    links: spec.links ?? [],
    metadata: spec.metadata ?? {},
    createdAt: now,
    updatedAt: now,
  } as Block;
}

/** Copies a block under a new identity, including identities nested inside it. */
export function duplicateBlock(source: Exclude<Block, { type: "unreadable" }>): Block {
  const now = Date.now();
  const copy = structuredClone(source);
  copy.id = createId("blk");
  copy.createdAt = now;
  copy.updatedAt = now;
  // Two equations can't both be equation one.
  delete copy.metadata.name;
  if (copy.type === "graph") {
    copy.content.items = copiesOf(copy.content.items);
  }
  return copy;
}
