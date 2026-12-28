"use client";

import { useStore } from "zustand";
import type { Placement } from "@/lib/notebook/figures";
import type { Placing, Thing } from "@/lib/space/placing";
import { isInPlace } from "@/lib/space/placement";
import { FigurePanel, type PanelRow } from "./figure-panel";

interface WholePanelProps {
  placing: Placing;
  thing: Thing;
  /** What to say of the object as it lies at this moment. */
  rows(lying: Placement): PanelRow[];
  note?: string;
  /** Back to where its equation says it is. */
  onReturn(): void;
}

/** Where an object is while it is moved and turned. Only this is drawn again with every step, not the page around it. */
export function WholePanel({ placing, thing, rows, note, onReturn }: WholePanelProps) {
  const lying = useStore(placing.store, (s) => s.now) ?? thing.placement;
  return (
    <FigurePanel rows={rows(lying)} note={note}>
      {!isInPlace(lying) && (
        <button type="button" className="pointer-events-auto h-6 rounded-md border border-line px-2 text-muted hover:text-ink" onClick={onReturn}>
          Put back
        </button>
      )}
    </FigurePanel>
  );
}
