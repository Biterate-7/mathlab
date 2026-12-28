"use client";

import { ArrowDown, ArrowDownLeft, ArrowDownRight, ArrowLeft, ArrowRight, ArrowUp, ArrowUpLeft, ArrowUpRight, CircleAlert, Eraser, Hand, Move, Pause, Pencil, Rotate3d, Scaling, ZoomIn, ZoomOut, type LucideIcon } from "lucide-react";
import { useEffect, useRef } from "react";
import { useShallow } from "zustand/react/shallow";
import { hands, targets, useActiveTarget, useActivity, useHands } from "@/lib/hands";
import type { Activity, EngineState } from "@/lib/hands/engine";

/** What hands are doing, drawn over the graph they control. The mouse goes straight through it. */
export function HandOverlay({ id }: { id: string }) {
  const isActive = useActiveTarget() === id;
  const isOn = useHands((s) => s.status === "on");
  return isActive && isOn ? <Live id={id} /> : null;
}

const ARROWS: Record<string, LucideIcon> = {
  "-1,-1": ArrowUpLeft, "0,-1": ArrowUp, "1,-1": ArrowUpRight, "-1,0": ArrowLeft, "1,0": ArrowRight, "-1,1": ArrowDownLeft, "0,1": ArrowDown, "1,1": ArrowDownRight,
};

function Live({ id }: { id: string }) {
  const { mode, held, letGo, isOff, trend, missed, over } = useHands(useShallow(({ mode, held, letGo, isOff, trend, missed, over }) => ({ mode, held, letGo, isOff, trend, missed, over })));
  const activity = useActivity(id);
  const cursor = useRef<HTMLDivElement>(null);
  const focus = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);

  // Moves with every frame of the screen, so it goes around React.
  useEffect(
    () =>
      hands.onCursor((at) => {
        if (!cursor.current) return;
        cursor.current.style.opacity = at ? "1" : "0";
        if (at) cursor.current.style.transform = `translate(${at.left}px, ${at.top}px)`;
      }),
    [],
  );
  useEffect(
    () =>
      hands.onPicture((frame) => {
        layer.current?.style.setProperty("--progress", String(frame?.engine.progress ?? 0));
        const about = targets.active?.focus?.();
        if (focus.current) focus.current.style.transform = about ? `translate(${about.left}px, ${about.top}px)` : "";
      }),
    [],
  );

  const pad = targets.active?.sketch?.();
  const sketch = pad?.state ?? "none";
  // What is read by itself needs nobody to finish it.
  const note = noteFor({ mode, held, letGo, isOff, trend }, { missed, over: over?.label ?? null, activity, sketch: pad?.isQuick ? "none" : sketch });
  const holding = HOLDING[mode]?.[sketch === "waiting" ? 1 : 0];
  const isZooming = mode === "zoom";
  return (
    <div ref={layer} aria-hidden data-testid="hand-overlay" data-mode={mode} className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
      <div ref={cursor} className="absolute top-0 left-0 opacity-0">
        <Cursor mode={mode} held={held} isOver={over !== null} />
      </div>
      {isZooming && (
        <div className="absolute top-1/2 left-1/2">
          <div ref={focus}>
            <svg width={22} height={22} viewBox="-11 -11 22 22" className="absolute -translate-1/2">
              <path d="M-9 0H-3M3 0H9M0-9V-3M0 3V9" className="stroke-canvas" strokeWidth={4} />
              <path d="M-9 0H-3M3 0H9M0-9V-3M0 3V9" className="stroke-ink" strokeWidth={1.5} />
            </svg>
          </div>
        </div>
      )}
      {holding && (
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="flex items-center gap-3 rounded-md border border-line bg-canvas py-2 pr-4 pl-2.5 shadow-pop">
            <Ring size={34} radius={14} />
            {holding}
          </div>
        </div>
      )}
      {note && !holding && (
        <div className="absolute bottom-2 left-1/2 flex max-w-[calc(100%-1rem)] -translate-x-1/2 items-center gap-1.5 rounded border border-line bg-canvas/95 px-2 py-1 text-[12px] whitespace-nowrap">
          <note.icon size={13} className="shrink-0 text-muted" />
          <span className="truncate">{note.text}</span>
        </div>
      )}
    </div>
  );
}

/** What holding a shape is about to do: to a drawing, or to what was made of one. */
const HOLDING: Partial<Record<EngineState["mode"], [string, string]>> = {
  reset: ["Hold still to reset the view", "Hold still to reset the view"],
  finish: ["Hold to finish the drawing", "Hold to keep it"],
  clear: ["Hold still to clear the drawing", "Hold still to discard it"],
};
interface Around {
  missed: boolean;
  /** What the hand is over or holds. */
  over: string | null;
  activity: Activity;
  sketch: "none" | "inked" | "waiting";
}

function noteFor({ mode, held, letGo, isOff, trend }: Pick<EngineState, "mode" | "held" | "letGo" | "isOff" | "trend">, { missed, over, activity, sketch }: Around): { icon: LucideIcon; text: string } | null {
  if (held) return { icon: CircleAlert, text: "Waiting for a clearer view of your hand" };
  const Arrow = ARROWS[`${trend.x},${trend.y}`];
  switch (mode) {
    case "pan": return { icon: Arrow ?? Move, text: "Moving" };
    case "rotate": return { icon: Arrow ?? Rotate3d, text: "Turning" };
    case "zoom": return { icon: trend.zoom < 0 ? ZoomOut : ZoomIn, text: trend.zoom > 0 ? "Zooming in" : trend.zoom < 0 ? "Zooming out" : "Move your hands apart or together" };
    case "paused": return { icon: Pause, text: "Paused. Open your hand to go on." };
    case "select": return missed ? { icon: CircleAlert, text: "Nothing to select here" } : null;
    case "grab": return over ? { icon: Move, text: over } : null;
    case "draw": return isOff ? { icon: CircleAlert, text: "Your finger is past the edge of the graph. Bring it back to draw." } : null;
    case "stretch": return { icon: Scaling, text: activity === "manipulate" ? "Move your hands apart or together to stretch it" : "Move, turn or spread your hands" };
    case "idle":
    case "point":
      if (letGo) return { icon: Hand, text: "Open your hand to start again" };
      if (activity === "manipulate") return { icon: Hand, text: over ? `Pinch to take hold: ${over}` : "Point at a handle or a curve, then pinch and move" };
      if (activity === "grab" || activity === "rotate") return { icon: Hand, text: over ? `Pinch and move: ${over}` : "Point at the object, then pinch and move" };
      if (activity === "navigate") return null;
      if (sketch === "waiting") return { icon: Hand, text: "Make a fist to keep it, or hold up your palm to discard it" };
      if (sketch === "inked") return { icon: Eraser, text: "Make a fist to finish, or hold up your palm to clear" };
      return { icon: Pencil, text: "Draw with one finger. Hold out two to move without drawing." };
    default: return null;
  }
}

/** A ring to point with. Over what can be taken hold of it is blue, on a light ground that shows on anything, and it fills once the hand has hold. */
function Cursor({ mode, held, isOver }: { mode: EngineState["mode"]; held: boolean; isOver: boolean }) {
  const hasHold = mode === "pan" || mode === "rotate" || mode === "grab";
  if (mode === "draw") return <Pen held={held} />;
  const [line, fill] = isOver ? ["stroke-accent", "fill-accent"] : ["stroke-ink", "fill-ink"];
  return (
    <svg width={36} height={36} viewBox="-18 -18 36 36" fill="none" className={`absolute -translate-1/2 ${held ? "opacity-40" : ""}`}>
      <circle r={hasHold ? 6 : 8} className="stroke-canvas" strokeWidth={4.5} />
      <circle r={hasHold ? 6 : 8} className={`${line} ${hasHold ? (isOver ? "fill-accent" : "fill-ink/25") : isOver ? "fill-canvas/75" : ""}`} strokeWidth={isOver ? 2.25 : 1.75} />
      {mode === "select" && <Progress radius={13} />}
      {!hasHold && <circle r={1.6} className={fill} />}
    </svg>
  );
}

/** While drawing, a point as fine as the line it leaves. */
function Pen({ held }: { held: boolean }) {
  return (
    <svg width={20} height={20} viewBox="-10 -10 20 20" className={`absolute -translate-1/2 ${held ? "opacity-40" : ""}`}>
      <circle r={5} className="fill-canvas" />
      <circle r={3.5} className="fill-accent" />
    </svg>
  );
}

function Ring({ size, radius }: { size: number; radius: number }) {
  return (
    <svg width={size} height={size} viewBox={`${-size / 2} ${-size / 2} ${size} ${size}`} fill="none">
      <circle r={radius} className="stroke-line" strokeWidth={3} />
      <Progress radius={radius} />
    </svg>
  );
}

/** Fills as a hold goes on. */
function Progress({ radius }: { radius: number }) {
  return <circle r={radius} pathLength={1} strokeDasharray="1 1" transform="rotate(-90)" className="stroke-accent" strokeWidth={3} style={{ strokeDashoffset: "calc(1 - var(--progress, 0))" }} />;
}
