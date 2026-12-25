"use client";

import { Link2 } from "lucide-react";
import type { ComponentType } from "react";
import { figureLabel } from "@/lib/notebook/figure-definitions";
import { FIGURE_HEIGHT, type FigureKind } from "@/lib/notebook/figures";
import { blockLabel } from "@/lib/notebook/block-definitions";
import { useWorkspace, workspace } from "@/lib/store";
import { focusBlock } from "@/lib/store/ui";
import { HeightHandle } from "@/components/ui/height-handle";
import { figureViews } from "@/components/visualisation/registry";
import { useFigure, type FigureViewProps } from "@/components/visualisation/use-figure";
import type { BlockViewProps } from "./types";

export function VisualisationBlock({ block }: BlockViewProps<"visualisation">) {
  const { id } = block;
  const { title, height, figure } = block.content;
  const state = useFigure(block);
  const View = figureViews[figure.kind] as unknown as ComponentType<FigureViewProps<FigureKind>>;
  const sourceId = block.links.find((l) => l.relation === "visualises")?.blockId;
  const source = useWorkspace((s) => (sourceId ? s.blocks[sourceId] : undefined));

  return (
    <div className="@container my-1" data-figure={figure.kind} data-playing={state.playing}>
      <div className="overflow-hidden rounded-md border border-line focus-within:border-line-strong">
        <div className="flex items-center gap-3 border-b border-line bg-panel px-4 py-1">
          <input
            aria-label="Title"
            value={title}
            placeholder={figureLabel(figure.kind)}
            onChange={(e) => workspace.updateBlock(id, "visualisation", { title: e.target.value })}
            className="min-w-0 flex-1 bg-transparent py-0.5 font-medium placeholder:text-ink focus-visible:outline-none"
          />
          {source && (
            <button
              type="button"
              onClick={() => {
                document.querySelector(`[data-block-id="${source.id}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
                focusBlock(source.id, "end");
              }}
              className="flex shrink-0 items-center gap-1.5 rounded px-1.5 py-0.5 text-[13px] text-muted hover:bg-panel-strong hover:text-ink"
            >
              <Link2 size={13} aria-hidden />
              From the {blockLabel(source).toLowerCase()}
            </button>
          )}
        </div>
        <View block={block} {...state} />
        <HeightHandle label="Figure height" range={FIGURE_HEIGHT} height={height} onChange={(next) => workspace.updateBlock(id, "visualisation", { height: next })} />
      </div>
    </div>
  );
}
