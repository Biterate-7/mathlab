"use client";

import { useStore } from "zustand";
import { getLocalStorage } from "@/lib/persistence/journal";
import { showToast } from "@/lib/store/ui";
import { openCamera } from "./camera";
import { createRecognizer, type RecognizerWorker } from "./recognizer";
import { HandSession, type HandsState } from "./session";
import { Targets } from "./targets";

/** The one session of the app. Nothing here opens the camera or loads the model until the person turns tracking on. */
export const targets = new Targets();
export const hands = new HandSession({
  targets,
  openCamera,
  createRecognizer: () => createRecognizer(() => new Worker(new URL("./recognizer.worker.ts", import.meta.url), { type: "module" }) as unknown as RecognizerWorker),
  storage: getLocalStorage(),
  onNextFrame: (run) => {
    const id = requestAnimationFrame(run);
    return () => cancelAnimationFrame(id);
  },
  notify: showToast,
});

export function useHands<T>(selector: (state: HandsState) => T): T {
  return useStore(hands.store, selector);
}
export const useActiveTarget = (): string | null => useStore(targets.store, (s) => s.activeId);
