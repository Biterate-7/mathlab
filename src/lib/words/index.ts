"use client";

import { useStore } from "zustand";
import { createId } from "@/lib/id";
import { mathClient } from "@/lib/math/client";
import { createWorkspaceApi } from "@/lib/notebook/workspace-api";
import { workspace } from "@/lib/store";
import { selectedLine } from "@/lib/store/open-graphs";
import { useUi } from "@/lib/store/ui";
import { pauseFigure, playFigure } from "@/lib/visualisation/play";
import { WordsSession, type WordsState } from "./session";

/** Picks out what was made, changed or asked for, and brings it into view once the page has drawn it. */
function pick(blockId: string | null): void {
  useUi.setState({ activeBlockId: blockId });
  if (blockId === null) return;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    document.querySelector(`[data-block-id="${blockId}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }));
}

/** What was written in words, on its way into the open page. */
export const words = new WordsSession({
  api: createWorkspaceApi(workspace),
  // Each request has its own owner, since a newer request replaces an owner's older one.
  math: (operation, input) => mathClient.request(createId("job"), operation, input),
  settings: () => ({ angleUnit: workspace.state.settings.defaultAngleUnit }),
  selection: { get: () => useUi.getState().activeBlockId, set: pick, line: selectedLine },
  player: { play: playFigure, pause: pauseFigure },
  desk: () => import("@/lib/diagram/desk").then((m) => m.desk),
});

export const useWords = <T,>(selector: (state: WordsState) => T): T => useStore(words.store, selector);
