"use client";

import { useEffect, useRef } from "react";
import { hands } from "@/lib/hands";
import type { Spot } from "@/lib/hands/types";
import type { Pad } from "@/lib/sketch/pad";
import type { Candidate } from "@/lib/sketch/reconstruct";
import type { Dot } from "@/lib/sketch/stroke";
import { prefersCalm } from "@/lib/visualisation/play";

/**
 * A smooth line through what was drawn. A camera sees a hand thirty times a
 * second at best, so in a quick movement the places it was seen at are far
 * apart, and joined up straight they would look like a polygon.
 */
export function inkPath(spots: readonly Spot[]): string {
  const at = ({ left, top }: Spot) => `${left.toFixed(1)} ${top.toFixed(1)}`;
  const [first] = spots;
  if (!first) return "";
  if (spots.length < 3) return `M${at(first)}${spots.length > 1 ? `L${at(spots[1]!)}` : ""}`;
  const bends = spots.slice(1, -1).map((p, i) => {
    const next = spots[i + 2]!;
    const isLast = i === spots.length - 3;
    return `Q${at(p)} ${isLast ? at(next) : at({ left: (p.left + next.left) / 2, top: (p.top + next.top) / 2 })}`;
  });
  return `M${at(first)}${bends.join("")}`;
}

/** Milliseconds that a line takes to become what it was read as, and then to give way to it. */
const LANDS = { turn: 240, fade: 160 };

/** What was drawn on its way to what it was read as: 0 is the one and 1 the other. */
function between({ from, to }: Candidate["trace"], share: number): Dot[] {
  return from.map((dot, i) => dot.map((v, axis) => v + (to[i]![axis]! - v) * share));
}
const isRound = ({ from }: Candidate["trace"]) => {
  const step = (a: Dot, b: Dot) => Math.hypot(...a.map((v, axis) => v - b[axis]!));
  return from.length > 2 && step(from[0]!, from.at(-1)!) < 2.5 * Math.max(...from.slice(1).map((dot, i) => step(dot, from[i]!)));
};

/**
 * The line being drawn. It is kept in the graph’s own coordinates, so it stays
 * on the graph if the view moves, and is redrawn with every point without
 * going through React. Its last bit reaches to the cursor and moves with every
 * frame of the screen. That bit is only shown, never kept. Once it has been
 * read, it is shown moving to where it was put.
 */
export function Ink({ pad, toSpot }: { pad: Pad; toSpot(dot: Dot): Spot | null }) {
  const [under, over] = [useRef<SVGPathElement>(null), useRef<SVGPathElement>(null)];
  const tail = useRef<SVGPathElement>(null);
  const landing = useRef<SVGPathElement>(null);
  const latest = useRef(toSpot);
  useEffect(() => {
    latest.current = toSpot;
    let end: Spot | null = null;
    const draw = () => {
      const lines = pad.strokes.map((stroke) => stroke.map(latest.current).filter((p) => p !== null));
      const d = lines.map(inkPath).join("");
      under.current?.setAttribute("d", d);
      over.current?.setAttribute("d", d);
      end = pad.isDrawing ? (lines.at(-1)?.at(-1) ?? null) : null;
      if (!end) tail.current?.setAttribute("d", "");
    };
    draw();
    const stop = pad.onInk(draw);
    const leave = hands.onCursor((cursor) => end && tail.current?.setAttribute("d", cursor ? inkPath([end, cursor]) : ""));
    return () => {
      stop();
      leave();
    };
  });
  useEffect(() => {
    let frame = 0;
    const rest = () => {
      cancelAnimationFrame(frame);
      landing.current?.setAttribute("d", "");
    };
    const land = (traces: Candidate["trace"][]) => {
      const start = performance.now();
      const step = (now: number) => {
        const [turned, faded] = [Math.min(1, (now - start) / LANDS.turn), (now - start - LANDS.turn) / LANDS.fade];
        if (faded >= 1) return rest();
        const share = 1 - (1 - turned) ** 3;
        landing.current?.setAttribute("d", traces.map((trace) => `${inkPath(between(trace, share).map(latest.current).filter((p) => p !== null))}${isRound(trace) ? "Z" : ""}`).join(""));
        landing.current?.style.setProperty("opacity", String(1 - Math.max(0, faded)));
        frame = requestAnimationFrame(step);
      };
      rest();
      frame = requestAnimationFrame(step);
    };
    const stop = pad.store.subscribe((now, before) => {
      if (before.phase === "working" && (now.phase === "kept" || now.phase === "waiting") && !prefersCalm()) land(pad.shown.map((found) => found.trace));
      else if (now.phase !== before.phase) rest();
    });
    return () => {
      stop();
      rest();
    };
  }, [pad]);
  return (
    <svg aria-hidden className="pointer-events-none absolute inset-0 z-10 size-full" fill="none" strokeLinecap="round" strokeLinejoin="round" data-testid="ink">
      <path ref={under} className="stroke-canvas" strokeWidth={5} />
      <path ref={over} className="stroke-ink/70" strokeWidth={2} />
      <path ref={tail} className="stroke-ink/70" strokeWidth={2} />
      <path ref={landing} className="stroke-ink/70" strokeWidth={2} />
    </svg>
  );
}
