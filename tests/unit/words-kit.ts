import "fake-indexeddb/auto";
import { operations } from "@/lib/math/dispatch";
import type { Block, BlockOf, BlockType } from "@/lib/notebook/model";
import { Editors } from "@/lib/diagram/editors";
import { createWorkspaceApi } from "@/lib/notebook/workspace-api";
import { IndexedDbRepository } from "@/lib/persistence/repository";
import { UndoStack } from "@/lib/store/undo";
import { Workspace } from "@/lib/store/workspace";
import type { Calculate } from "@/lib/visualisation/worked";
import { WordsSession } from "@/lib/words/session";

/** The real engine, on the same thread. */
export const math: Calculate = async (operation, input) => operations[operation](input);

let databases = 0;
async function notebook() {
  const ws = new Workspace({ repository: new IndexedDbRepository(`words-${process.pid}-${(databases += 1)}`), debounceMs: 5, retryMs: 20 });
  await ws.load();
  const { notebookId, pageId } = ws.createNotebook("Calculus");
  const blocks = (): Block[] => ws.state.pages[pageId]!.blockIds.map((id) => ws.state.blocks[id]!);
  return {
    ws, api: createWorkspaceApi(ws), notebookId, pageId, blocks,
    equation: (latex: string) => ws.insertBlock(pageId, { type: "equation", content: { latex } })!,
    only: <T extends BlockType>(type: T) => blocks().filter((b) => b.type === type) as BlockOf<T>[],
  };
}

/** A real workspace and the real engine, with a session that is given what was written. */
export async function words() {
  const page = await notebook();
  let active: string | null = null;
  let line: string | null = null;
  const desk = new Editors(page.ws, new UndoStack(page.ws, () => {}));
  const begin = () => {
    const started = new WordsSession({
      api: page.api, math, settings: () => ({ angleUnit: "radians" }),
      selection: { get: () => active, set: (id) => (active = id), line: () => line },
      desk: async () => desk,
    });
    started.open(page.notebookId, page.pageId);
    return started;
  };
  let session = begin();
  const state = () => session.store.getState();
  const latexOf = (block: Block) => (block.type === "equation" || block.type === "calculation" ? block.content.latex : block.type === "text" ? page.api.getBlock(block.id) && textOf(block) : `[${block.type}]`);
  return {
    ...page, state, desk,
    get session() { return session; },
    /** As when the app is closed and opened again: the page is as it was, and nothing is selected. */
    reopen: () => {
      active = null;
      session = begin();
    },
    get active() { return active; },
    select: (id: string | null) => (active = id),
    /** The line that is chosen on the graph that is selected. */
    choose: (id: string | null) => (line = id),
    /** What is written on each line of the last graph. */
    drawn: () => (page.only("graph").at(-1)?.content.items ?? []).flatMap((item) => (item.type === "expression" ? [item.latex] : [])),
    write: (text: string) => session.submit(text),
    /** Everything on the page, top to bottom. */
    page: () => page.blocks().map(latexOf),
    pending: () => state().proposals.map((p) => ({ options: p.options.map((o) => o.latex), chosen: p.chosen, reason: p.reason, summary: p.summary })),
    settled: async () => { while (state().working > 0) await new Promise((r) => setTimeout(r, 1)); },
  };
}

/** Text with its mathematics between dollar signs. */
function textOf(block: Extract<Block, { type: "text" }>): string {
  const visit = (node: { type?: string; text?: string; attrs?: Record<string, unknown>; content?: unknown[] }): string =>
    node.text ?? (node.attrs && "latex" in node.attrs ? `$${node.attrs.latex}$` : (node.content ?? []).map((n) => visit(n as never)).join(""));
  return visit(block.content.doc as never);
}
