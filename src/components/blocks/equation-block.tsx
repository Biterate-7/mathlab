"use client";

import { focusNeighbour, insertAfter, removeBlock, replaceWith } from "@/lib/block-actions";
import { workspace } from "@/lib/store";
import { nameOf } from "@/lib/notebook/names";
import { registerFocus } from "@/lib/store/ui";
import { MathField } from "@/components/math/math-field";
import type { BlockViewProps } from "./types";

export function EquationBlock({ block }: BlockViewProps<"equation">) {
  const { latex } = block.content;
  const name = nameOf(block);
  const field = (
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
  return (
    <div className="flex items-center gap-4">
      <div className="min-w-0 flex-1">{field}</div>
      {name && (
        <button type="button" title="Take this name off" aria-label={`Equation ${name}. Take this name off`} onClick={() => workspace.setBlockMetadata(block.id, { name: undefined })} className="shrink-0 rounded px-1 font-serif text-[17px] text-muted hover:text-ink hover:line-through">
          ({name})
        </button>
      )}
    </div>
  );
}
