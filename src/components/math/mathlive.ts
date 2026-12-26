"use client";

import { useSyncExternalStore } from "react";

type MathLive = typeof import("mathlive");

let library: MathLive | null = null;
let loading: Promise<MathLive> | null = null;
const listeners = new Set<() => void>();

/** Loads MathLive once, on first use, and only in the browser. */
export function loadMathLive(): Promise<MathLive> {
  loading ??= import("mathlive").then(
    (module) => {
      // Fonts come from the stylesheet; the typing sounds and the shortcuts that read a formula out loud are not wanted.
      module.MathfieldElement.fontsDirectory = null;
      module.MathfieldElement.soundsDirectory = null;
      module.MathfieldElement.speakHook = () => {};
      library = module;
      for (const notify of listeners) notify();
      return module;
    },
    (error: unknown) => {
      loading = null;
      throw error;
    },
  );
  return loading;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  loadMathLive().catch((error: unknown) => console.error("MathLive failed to load", error));
  return () => void listeners.delete(listener);
}

export const useMathLive = (): MathLive | null =>
  useSyncExternalStore(subscribe, () => library, () => null);
