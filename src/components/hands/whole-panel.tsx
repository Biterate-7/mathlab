"use client";

import { useStore } from "zustand";
import type { Placing, Thing } from "@/lib/space/placing";
import { isInPlace, type Lying } from "@/lib/space/placement";
import { FigurePanel, type PanelRow } from "./figure-panel";
import { HandPress } from "./hand-press";

interface WholePanelProps {
  placing: Placing;
  thing: Thing;
  /** What to say of the object as it lies at this moment. */
  rows(lying: Lying): PanelRow[];
  note?: string;
  /** Back to where its equation says it is. */
  onReturn(): void;
}

/** Where an object is while it is moved and turned. Only this is drawn again with every step, not the page around it. */
export function WholePanel({ placing, thing, rows, note, onReturn }: WholePanelProps) {
  const now = useStore(placing.store, (s) => s.now);
  const lying: Lying = now ?? { ...thing.placement, scale: 1 };
  return (
    <FigurePanel rows={rows(lying)} note={note}>
      {!isInPlace(lying) && (
        <HandPress name="put-back" className="pointer-events-auto h-6 rounded-md border border-line px-2 text-muted hover:text-ink" onClick={onReturn}>
          Put back
        </HandPress>
      )}
    </FigurePanel>
  );
}
