"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Dictation, findRecognition, type DictationState } from "./dictation";

const isApple = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent);
const UNSUPPORTED = `This browser can’t turn speech into text. ${isApple ? "Your device’s own dictation works here too." : "On Windows, press Windows key + H to dictate instead."}`;

/** Voice input for a text field. `onText` receives the whole field: what was there, then what was heard. */
export function useDictation(onText: (text: string) => void) {
  const [state, setState] = useState<DictationState>("idle");
  const [problem, setProblem] = useState<string | null>(null);
  const dictation = useRef<Dictation | null>(null);
  const latest = useRef(onText);
  useEffect(() => {
    latest.current = onText;
  });
  useEffect(() => () => dictation.current?.cancel(), []);

  const start = useCallback((existing: string) => {
    setProblem(null);
    const Recognition = findRecognition();
    if (!Recognition) return setProblem(UNSUPPORTED);
    dictation.current?.cancel();
    const before = existing.trim();
    dictation.current = new Dictation(Recognition, {
      onState: setState,
      onText: (heard) => latest.current(before ? `${before} ${heard}` : heard),
      onProblem: setProblem,
    });
    dictation.current.start(navigator.language || "en-GB");
  }, []);
  const stop = useCallback(() => dictation.current?.stop(), []);
  const cancel = useCallback(() => dictation.current?.cancel(), []);
  const clearProblem = useCallback(() => setProblem(null), []);
  return { state, problem, start, stop, cancel, clearProblem };
}
