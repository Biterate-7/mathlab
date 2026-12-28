"use client";

import { useEffect, useRef } from "react";
import type { Spot } from "@/lib/hands/types";
import type { Pad } from "@/lib/sketch/pad";
import type { Dot } from "@/lib/sketch/stroke";

/**
 * The line being drawn. It is kept in the graph’s own coordinates, so it stays
 * on the graph if the view moves, and is redrawn with every point without
 * going through React.
 */
export function Ink({ pad, toSpot }: { pad: Pad; toSpot(dot: Dot): Spot | null }) {
  const [under, over] = [useRef<SVGPathElement>(null), useRef<SVGPathElement>(null)];
  const latest = useRef(toSpot);
  useEffect(() => {
    latest.current = toSpot;
    const draw = () => {
      const d = pad.strokes
        .map((stroke) => stroke.map(latest.current).filter((p) => p !== null).map((p, i) => `${i === 0 ? "M" : "L"}${p.left.toFixed(1)} ${p.top.toFixed(1)}`).join(""))
        .join("");
      under.current?.setAttribute("d", d);
      over.current?.setAttribute("d", d);
    };
    draw();
    return pad.onInk(draw);
  });
  return (
    <svg aria-hidden className="pointer-events-none absolute inset-0 z-10 size-full" fill="none" strokeLinecap="round" strokeLinejoin="round" data-testid="ink">
      <path ref={under} className="stroke-canvas" strokeWidth={5} />
      <path ref={over} className="stroke-ink/70" strokeWidth={2} />
    </svg>
  );
}
