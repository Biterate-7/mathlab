"use client";

import { useEffect, useRef, type RefObject } from "react";
import { targets } from "@/lib/hands";
import type { GraphTarget } from "@/lib/hands/targets";
import { HandOverlay } from "./hand-overlay";

interface SpaceHandsProps extends Pick<GraphTarget, "id" | "label" | "pan" | "zoom" | "reset"> {
  frame: RefObject<HTMLElement | null>;
  rotate(dx: number, dy: number): void;
}

/** Lets hands turn, move and zoom a three-dimensional figure with the camera moves the mouse uses. */
export function SpaceHands({ id, frame, ...props }: SpaceHandsProps) {
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    // It offers no pointing at things or selecting, because these figures can't say what is at a spot.
    return targets.add({
      id,
      kind: "space",
      element,
      get label() {
        return latest.current.label;
      },
      pan: (dx, dy) => latest.current.pan(dx, dy),
      zoom: (factor, at) => latest.current.zoom(factor, at),
      rotate: (dx, dy) => latest.current.rotate(dx, dy),
      reset: () => latest.current.reset(),
    });
  }, [id, frame]);
  return <HandOverlay id={id} />;
}
