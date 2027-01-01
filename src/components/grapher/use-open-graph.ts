"use client";

import { useCallback, useState, useSyncExternalStore } from "react";
import { linkGraph } from "@/lib/grapher/project/link";
import { GraphStore } from "@/lib/grapher/project/store";
import { Session } from "@/lib/grapher/runtime/session";
import { workspace } from "@/lib/store";
import { addOpenGraph } from "@/lib/store/open-graphs";
import { useTheme } from "@/lib/theme/store";

/** One graph on the page, at work for as long as its block is there. */
class Opening {
  session: Session | null = null;
  private holders = 0;
  private close: (() => void) | null = null;

  constructor(private readonly blockId: string) {}

  hold = (): (() => void) => {
    this.holders += 1;
    this.open();
    return () => {
      this.holders -= 1;
      this.session?.flush();
      // React lets go and takes hold again at once while it checks a component. That needn't begin the graph anew.
      setTimeout(() => {
        if (this.holders > 0) return;
        this.close?.();
        this.close = null;
        this.session = null;
      });
    };
  };

  private open(): void {
    const { blockId } = this;
    const read = () => {
      const block = workspace.state.blocks[blockId];
      return block?.type === "graph" ? block.content : null;
    };
    const graph = this.session ? null : read();
    if (!graph) return;
    const store = new GraphStore(graph);
    const unlink = linkGraph(store, { read, write: (change) => workspace.updateBlock(blockId, "graph", change), subscribe: (listener) => workspace.store.subscribe(listener) });
    const session = new Session(store);
    const wear = () => session.wear(useTheme.getState().theme);
    wear();
    const unfollow = useTheme.subscribe(wear);
    const remove = addOpenGraph(blockId, { selected: () => session.selected, save: () => session.flush() });
    this.session = session;
    this.close = () => {
      remove();
      unfollow();
      // What was still moving is written as it closes, so the notebook has to hear of it until then.
      session.dispose();
      unlink();
    };
  }
}

/** The graph a block holds, ready to be used. Null for the moment before it is on the page. */
export function useOpenGraph(blockId: string): Session | null {
  const [opening] = useState(() => new Opening(blockId));
  const read = useCallback(() => opening.session, [opening]);
  return useSyncExternalStore(opening.hold, read, () => null);
}
