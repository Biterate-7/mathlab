"use client";

import { useState } from "react";
import { sizeIn } from "@/lib/diagram/terms";
import { clamp } from "@/lib/store/workspace";

/**
 * A size that can be typed as it is written in maths, such as 2√3 or 3/4. It is
 * taken on Enter or on leaving, and put back if it can't be read.
 */
export function SizeBox({ label, value, shown = String(Number(value.toPrecision(8))), min = -1e6, max = 1e6, className = "w-18", onChange }: { label: string; value: number; shown?: string; min?: number; max?: number; className?: string; onChange(value: number): void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const take = () => {
    if (draft === null) return;
    const next = sizeIn(draft);
    setDraft(null);
    if (next !== null && draft !== shown) onChange(clamp(next, min, max));
  };
  return (
    <input
      aria-label={label}
      value={draft ?? shown}
      onChange={(event) => setDraft(event.target.value)}
      onFocus={(event) => event.currentTarget.select()}
      onBlur={take}
      onKeyDown={(event) => {
        const by = { ArrowUp: 1, ArrowDown: -1 }[event.key];
        if (event.key === "Enter") take();
        else if (event.key === "Escape") setDraft(null);
        else if (by && !event.altKey) {
          setDraft(null);
          onChange(clamp(Number((value + by).toPrecision(10)), min, max));
        } else return;
        event.preventDefault();
        event.stopPropagation();
      }}
      className={`h-7 rounded border border-line-strong bg-canvas px-2 tabular-nums ${className}`}
    />
  );
}
