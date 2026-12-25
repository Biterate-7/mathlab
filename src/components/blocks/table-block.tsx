"use client";

import { useEffect, useRef, type KeyboardEvent } from "react";
import { focusNeighbour, removeBlock } from "@/lib/block-actions";
import { registerFocus } from "@/lib/store/ui";
import { ValuesTable } from "@/components/static/values-table";
import type { BlockViewProps } from "./types";

/** Values a command worked out. Read-only: they would no longer match the formula if typed over. */
export function TableBlock({ block }: BlockViewProps<"table">) {
  const { columns, rows } = block.content;
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => registerFocus(block.id, () => frame.current?.focus()), [block.id]);

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.target !== event.currentTarget || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    if (event.key === "ArrowUp") focusNeighbour(block.id, "previous");
    else if (event.key === "ArrowDown") focusNeighbour(block.id, "next");
    else if (event.key === "Backspace" || event.key === "Delete") removeBlock(block.id);
    else return;
    event.preventDefault();
  };

  return (
    <div ref={frame} tabIndex={0} role="group" aria-label="Table of values" onKeyDown={onKeyDown} className="my-1 overflow-x-auto rounded">
      <ValuesTable columns={columns} rows={rows} />
    </div>
  );
}
