"use client";

import { useEffect, useRef, type KeyboardEvent } from "react";
import { focusNeighbour, insertAfter, removeBlock } from "@/lib/block-actions";
import { workspace } from "@/lib/store";
import { registerFocus } from "@/lib/store/ui";
import { AutoTextarea } from "@/components/ui/auto-textarea";
import type { BlockViewProps } from "./types";

type Level = 1 | 2 | 3;
export const LEVELS: Record<Level, { className: string; name: string }> = {
  1: { className: "text-[27px] leading-[1.25] font-semibold", name: "Large" },
  2: { className: "text-[22px] leading-[1.3] font-semibold", name: "Medium" },
  3: { className: "text-[18px] leading-[1.4] font-semibold italic", name: "Small" },
};

export function HeadingBlock({ block }: BlockViewProps<"heading">) {
  const { text, level } = block.content;
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(
    () =>
      registerFocus(block.id, (edge) => {
        const field = ref.current;
        if (!field) return;
        const at = edge === "start" ? 0 : field.value.length;
        field.focus();
        field.setSelectionRange(at, at);
      }),
    [block.id],
  );

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.nativeEvent.isComposing) return;
    const { selectionStart: start, selectionEnd: end, value } = event.currentTarget;
    const atStart = start === 0 && end === 0;
    const atEnd = start === value.length && end === value.length;
    let handled = false;
    if (event.key === "Enter") {
      insertAfter(block.id, { type: "text" });
      handled = true;
    } else if (event.key === "Backspace" && value === "") {
      removeBlock(block.id);
      handled = true;
    } else if ((event.key === "ArrowUp" || event.key === "ArrowLeft") && atStart) {
      handled = focusNeighbour(block.id, "previous");
    } else if ((event.key === "ArrowDown" || event.key === "ArrowRight") && atEnd) {
      handled = focusNeighbour(block.id, "next");
    }
    if (handled) event.preventDefault();
  };

  return (
    <div role="heading" aria-level={level + 1} className="flex items-baseline gap-3 pt-3">
      <AutoTextarea
        ref={ref}
        aria-label="Heading"
        placeholder="Heading"
        value={text}
        onChange={(e) => workspace.updateBlock(block.id, "heading", { text: e.target.value.replace(/\n/g, " ") })}
        onKeyDown={onKeyDown}
        className={`flex-1 font-serif ${LEVELS[level].className}`}
      />
      <select
        aria-label="Heading size"
        value={level}
        onChange={(e) => workspace.updateBlock(block.id, "heading", { level: Number(e.target.value) as Level })}
        className="block-tools cursor-pointer rounded bg-transparent px-1 text-muted hover:bg-hover focus-visible:opacity-100"
        data-heading-size
      >
        {([1, 2, 3] as const).map((l) => (
          <option key={l} value={l}>
            {LEVELS[l].name}
          </option>
        ))}
      </select>
    </div>
  );
}
