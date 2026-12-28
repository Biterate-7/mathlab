"use client";

import { useStore } from "zustand";
import { getLocalStorage } from "@/lib/persistence/journal";
import { showToast } from "@/lib/store/ui";
import { openCamera } from "./camera";
import type { Activity } from "./engine";
import { pressesOver } from "./presses";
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
  presses: pressesOver,
});

export function useHands<T>(selector: (state: HandsState) => T): T {
  return useStore(hands.store, selector);
}
/** What a graph is being used for, by hands and by the mouse. Only the graph in hand is ever used for more than looking. */
export function useActivity(id: string | null): Activity {
  const activeId = useActiveTarget();
  const offered = useOffered();
  const chosen = useHands((s) => (s.isOpen && s.introduction === null ? s.activity : "navigate"));
  return id !== null && id === activeId && offered.includes(chosen) ? chosen : "navigate";
}
/** What the graph in hand can be used for. It says so once it is on the page, and again when that changes. */
export const useOffered = (): readonly Activity[] => useStore(targets.store, () => hands.activities);
export const useActiveTarget = (): string | null => useStore(targets.store, (s) => s.activeId);
