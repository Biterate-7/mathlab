import type { Transport } from "@/lib/commands/agent";
import type { Block } from "@/lib/notebook/model";
import { SpokenSession, type Source } from "@/lib/spoken/session";
import { math, notebook } from "./command-kit";

export const noTransport: Transport = async () => {
  throw new Error("Nothing said may be sent to Claude by itself");
};

/** A real workspace and the real engine, with a session that is told what was said. */
export async function spoken({ autoInsert = false } = {}) {
  const page = await notebook();
  const settings = { autoInsert, angleUnit: "radians" as const };
  let active: string | null = null;
  let clock = 1_000_000;
  let stops = 0;
  const session = new SpokenSession({
    api: page.api, math, settings: () => settings, now: () => clock, onStop: () => (stops += 1),
    selection: { get: () => active, set: (id) => (active = id) },
  });
  session.open(page.notebookId, page.pageId);
  const state = () => session.store.getState();
  const latexOf = (block: Block) => (block.type === "equation" || block.type === "calculation" ? block.content.latex : block.type === "text" ? page.api.getBlock(block.id) && textOf(block) : `[${block.type}]`);
  return {
    ...page, session, settings, state,
    get active() { return active; },
    get stops() { return stops; },
    select: (id: string | null) => (active = id),
    wait: (ms: number) => (clock += ms),
    say: (transcript: string, source: Source = "continuous") => session.hear({ transcript, source }),
    type: (transcript: string) => session.hear({ transcript, source: "typed" }),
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
