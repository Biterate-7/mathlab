"use client";

import { focusNeighbour, insertAfter, removeBlock, replaceWith } from "@/lib/block-actions";
import { workspace } from "@/lib/store";
import { registerFocus } from "@/lib/store/ui";
import { MathField } from "@/components/math/math-field";
import type { BlockViewProps } from "./types";

export function EquationBlock({ block }: BlockViewProps<"equation">) {
  const { latex } = block.content;
  return (
    <MathField
      label="Equation"
      placeholder="Type an equation"
      className="text-[23px]"
      value={latex}
      onChange={(next) => workspace.updateBlock(block.id, "equation", { latex: next })}
      // Enter continues the working. On an empty line it goes back to writing.
      onEnter={(current) => {
        if (current.trim()) insertAfter(block.id, { type: "equation" });
        else replaceWith(block.id, { type: "text" });
      }}
      onRemove={() => removeBlock(block.id)}
      onLeave={(direction) => focusNeighbour(block.id, direction)}
      onReady={(handle) => registerFocus(block.id, handle.focus)}
    />
  );
}
