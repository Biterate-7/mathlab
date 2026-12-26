"use client";

import { useStore } from "zustand";
import { createId } from "@/lib/id";
import { mathClient } from "@/lib/math/client";
import { createWorkspaceApi } from "@/lib/notebook/workspace-api";
import { workspace } from "@/lib/store";
import { useUi } from "@/lib/store/ui";
import { pauseFigure, playFigure } from "@/lib/visualisation/play";
import { BrowserProvider, findRecognition } from "@/lib/voice/browser";
import { DeviceProvider, DeviceRecogniser, type WhisperWorker } from "@/lib/voice/device";
import { Listening, type ListeningState } from "@/lib/voice/listening";
import { openMicrophone } from "@/lib/voice/microphone";
import { SpokenSession, type SpokenState } from "./session";

/** What was said or typed, on its way into the open page. */
export const spoken = new SpokenSession({
  api: createWorkspaceApi(workspace),
  math: (operation, input) => mathClient.request(createId("job"), operation, input),
  player: { play: playFigure, pause: pauseFigure },
  settings: () => ({ autoInsert: workspace.state.settings.autoInsert, angleUnit: workspace.state.settings.defaultAngleUnit }),
  selection: { get: () => useUi.getState().activeBlockId, set: (activeBlockId) => useUi.setState({ activeBlockId }) },
  onStop: () => listening.release(),
});

const recogniser = new DeviceRecogniser(
  () => new Worker(new URL("../voice/whisper.worker.ts", import.meta.url), { type: "module" }) as unknown as WhisperWorker,
);

export const listening = new Listening({
  provider: () => {
    if (workspace.state.settings.speechProvider === "device") return new DeviceProvider(recogniser, openMicrophone);
    const Recognition = findRecognition();
    return Recognition && new BrowserProvider(Recognition);
  },
  // The language of mathematics understood here is English, whatever the browser's is.
  lang: () => (/^en\b/i.test(navigator.language) ? navigator.language : "en-GB"),
  onUtterance: ({ transcript, confidence }, source) => void spoken.hear({ transcript, confidence, source }),
});

export const useSpoken = <T,>(selector: (state: SpokenState) => T): T => useStore(spoken.store, selector);
export const useListening = <T,>(selector: (state: ListeningState) => T): T => useStore(listening.store, selector);
export const canUseBrowserSpeech = (): boolean => findRecognition() !== null;
