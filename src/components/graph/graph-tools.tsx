"use client";

import { Expand, Maximize, Minus, Plus, RotateCcw } from "lucide-react";
import type { ReactNode } from "react";
import { enterFullScreen, fillWindow, modeOf, useStage } from "@/lib/graph/stage";
import { openEditing, useEditing } from "@/lib/editing";
import { EditButton } from "@/components/editing/edit-button";
import { IconButton } from "@/components/ui/button";

/** Tools that are open for another graph come along, so they never belong to one that can't be seen. */
export function showFullScreen(id: string): void {
  const { activeId } = useEditing.getState();
  if (activeId !== null && activeId !== id) openEditing(id);
  enterFullScreen(id);
}

/** The buttons on a graph. They move to the lower corner once it is enlarged, clear of what floats in the upper one. */
export function GraphTools({ id, onZoomIn, onZoomOut, onReset }: { id: string; onZoomIn(): void; onZoomOut(): void; onReset(): void }) {
  const mode = useStage((s) => modeOf(s, id));
  const isEdited = useEditing((s) => s.activeId === id);
  return (
    <div className="absolute top-2 right-2 flex flex-col gap-2 group-data-[stage]/stage:top-auto group-data-[stage]/stage:right-3 group-data-[stage]/stage:bottom-3">
      <Tools>
        <IconButton label="Zoom in" onClick={onZoomIn}>
          <Plus size={15} />
        </IconButton>
        <IconButton label="Zoom out" onClick={onZoomOut}>
          <Minus size={15} />
        </IconButton>
        <IconButton label="Reset view" onClick={onReset}>
          <RotateCcw size={13} />
        </IconButton>
      </Tools>
      <Tools>
        <EditButton id={id} />
        {mode === "page" && isEdited && (
          <IconButton label="Fill the window" onClick={() => fillWindow(id)}>
            <Expand size={14} />
          </IconButton>
        )}
        {mode === "page" && (
          <IconButton label="Full screen" onClick={() => showFullScreen(id)}>
            <Maximize size={14} />
          </IconButton>
        )}
      </Tools>
    </div>
  );
}

function Tools({ children }: { children: ReactNode }) {
  return <div className="elevated flex flex-col rounded border border-line bg-canvas/95">{children}</div>;
}
