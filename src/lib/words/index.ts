"use client";

import { useStore } from "zustand";
import { createId } from "@/lib/id";
import { mathClient } from "@/lib/math/client";
import { createWorkspaceApi } from "@/lib/notebook/workspace-api";
import { workspace } from "@/lib/store";
import { useUi } from "@/lib/store/ui";
import { pauseFigure, playFigure } from "@/lib/visualisation/play";
import { WordsSession, type WordsState } from "./session";

/** What was written in words, on its way into the open page. */
export const words = new WordsSession({
  api: createWorkspaceApi(workspace),
  math: (operation, input) => mathClient.request(createId("job"), operation, input),
  player: { play: playFigure, pause: pauseFigure },
  settings: () => ({ angleUnit: workspace.state.settings.defaultAngleUnit }),
  selection: { get: () => useUi.getState().activeBlockId, set: (activeBlockId) => useUi.setState({ activeBlockId }) },
});

export const useWords = <T,>(selector: (state: WordsState) => T): T => useStore(words.store, selector);
