"use client";

import { focusNeighbour, removeBlock } from "@/lib/block-actions";
import { noteKindSchema, type NoteKind, type RichText } from "@/lib/notebook/model";
import { workspace } from "@/lib/store";
import { useUi } from "@/lib/store/ui";
import { RichTextEditor } from "@/components/text/rich-text-editor";
import type { BlockViewProps } from "./types";

function textHandlers(block: { id: string; pageId: string }) {
  return {
    blockId: block.id,
    onSlash: (anchor: DOMRect) => {
      const index = workspace.state.pages[block.pageId]?.blockIds.indexOf(block.id) ?? 0;
      useUi.setState({ insertMenu: { pageId: block.pageId, index, anchor, replaces: block.id } });
    },
    onRemove: () => removeBlock(block.id),
    onLeave: (direction: "previous" | "next") => focusNeighbour(block.id, direction),
  };
}

export function TextBlock({ block }: BlockViewProps<"text">) {
  return (
    <RichTextEditor
      {...textHandlers(block)}
      doc={block.content.doc}
      label="Text"
      placeholder="Write, or press / to choose a block"
      onChange={(doc: RichText) => workspace.updateBlock(block.id, "text", { doc })}
    />
  );
}

export const NOTE_KINDS: Record<NoteKind, { label: string; placeholder: string }> = {
  explanation: { label: "Explanation", placeholder: "Explain the reasoning" },
  definition: { label: "Definition", placeholder: "State what the term means" },
  theorem: { label: "Theorem", placeholder: "State the result" },
  proof: { label: "Proof", placeholder: "Give the argument" },
  example: { label: "Example", placeholder: "Work through a case" },
  remark: { label: "Remark", placeholder: "Add an observation" },
};

export function NoteBlock({ block }: BlockViewProps<"note">) {
  const { kind, doc } = block.content;
  return (
    <div className="my-1 border-l-2 border-accent/60 pl-4">
      <select
        aria-label="Kind of note"
        value={kind}
        onChange={(e) => workspace.updateBlock(block.id, "note", { kind: e.target.value as NoteKind })}
        className="-ml-1 cursor-pointer rounded bg-transparent py-0.5 pr-1 font-medium text-accent hover:bg-accent-soft"
      >
        {noteKindSchema.options.map((option) => (
          <option key={option} value={option}>
            {NOTE_KINDS[option].label}
          </option>
        ))}
      </select>
      <RichTextEditor
        // The placeholder is fixed when the editor is created.
        key={kind}
        {...textHandlers(block)}
        doc={doc}
        label={NOTE_KINDS[kind].label}
        placeholder={NOTE_KINDS[kind].placeholder}
        onChange={(next: RichText) => workspace.updateBlock(block.id, "note", { doc: next })}
      />
      {kind === "proof" && (
        <p aria-label="End of proof" className="-mt-5 text-right text-lg leading-5 text-muted">
          ∎
        </p>
      )}
    </div>
  );
}
