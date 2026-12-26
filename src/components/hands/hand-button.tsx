"use client";

import { Hand } from "lucide-react";
import { hands, targets, useActiveTarget } from "@/lib/hands";
import type { GraphTarget } from "@/lib/hands/targets";
import { IconButton } from "@/components/ui/button";

/** Opens and closes Hand Tracking for one graph. Opening it never turns the camera on. */
export function HandButton({ id, kind }: { id: string; kind: GraphTarget["kind"] }) {
  const isActive = useActiveTarget() === id;
  return (
    <IconButton
      label="Hand Tracking"
      data-hand-button
      aria-pressed={isActive}
      className="aria-pressed:bg-accent-soft aria-pressed:text-accent"
      onClick={() => (isActive ? hands.close() : hands.open(id, kind))}
    >
      <Hand size={14} />
    </IconButton>
  );
}

/** Keyboard focus goes back to the graph that hands were controlling. */
export function closeHands(): void {
  const button = targets.active?.element.querySelector<HTMLElement>("[data-hand-button]");
  hands.close();
  button?.focus({ preventScroll: true });
}
