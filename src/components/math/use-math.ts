"use client";

import { useEffect, useState } from "react";
import { mathClient } from "@/lib/math/client";
import type { MathOperation, MathRequests } from "@/lib/math/types";

const TYPING_PAUSE_MS = 120;

/**
 * Runs a maths operation as its input changes. While a new answer is on its
 * way the previous one is returned with `pending` set, which avoids flicker.
 */
export function useMath<K extends MathOperation>(
  owner: string,
  operation: K,
  input: MathRequests[K]["input"],
): { result: MathRequests[K]["output"] | null; pending: boolean } {
  type Output = MathRequests[K]["output"];
  const key = JSON.stringify(input);
  const [settled, setSettled] = useState<{ key: string; result: Output } | null>(() => {
    const result = mathClient.peek(operation, input);
    return result ? { key, result } : null;
  });

  useEffect(() => {
    let current = true;
    const parsed = JSON.parse(key) as MathRequests[K]["input"];
    const timer = setTimeout(() => {
      void mathClient.request(owner, operation, parsed).then((result) => {
        if (current) setSettled({ key, result });
      });
    }, mathClient.peek(operation, parsed) ? 0 : TYPING_PAUSE_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [owner, operation, key]);

  return { result: settled?.result ?? null, pending: settled?.key !== key };
}
