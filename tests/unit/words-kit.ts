import type { Block } from "@/lib/notebook/model";
import { WordsSession } from "@/lib/words/session";
import { math, notebook } from "./command-kit";

/** A real workspace and the real engine, with a session that is given what was written. */
export async function words() {
  const page = await notebook();
  let active: string | null = null;
  const session = new WordsSession({
    api: page.api, math, settings: () => ({ angleUnit: "radians" }),
    selection: { get: () => active, set: (id) => (active = id) },
  });
  session.open(page.notebookId, page.pageId);
  const state = () => session.store.getState();
  const latexOf = (block: Block) => (block.type === "equation" || block.type === "calculation" ? block.content.latex : block.type === "text" ? page.api.getBlock(block.id) && textOf(block) : `[${block.type}]`);
  return {
    ...page, session, state,
    get active() { return active; },
    select: (id: string | null) => (active = id),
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
