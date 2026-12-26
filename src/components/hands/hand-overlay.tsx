"use client";

import { ArrowDown, ArrowDownLeft, ArrowDownRight, ArrowLeft, ArrowRight, ArrowUp, ArrowUpLeft, ArrowUpRight, CircleAlert, Hand, Move, Pause, Rotate3d, ZoomIn, ZoomOut, type LucideIcon } from "lucide-react";
import { useEffect, useRef } from "react";
import { useShallow } from "zustand/react/shallow";
import { hands, targets, useActiveTarget, useHands } from "@/lib/hands";
import type { EngineState } from "@/lib/hands/engine";

/** What hands are doing, drawn over the graph they control. The mouse goes straight through it. */
export function HandOverlay({ id }: { id: string }) {
  const isActive = useActiveTarget() === id;
  const isOn = useHands((s) => s.status === "on");
  return isActive && isOn ? <Live /> : null;
}

const ARROWS: Record<string, LucideIcon> = {
  "-1,-1": ArrowUpLeft, "0,-1": ArrowUp, "1,-1": ArrowUpRight, "-1,0": ArrowLeft, "1,0": ArrowRight, "-1,1": ArrowDownLeft, "0,1": ArrowDown, "1,1": ArrowDownRight,
};

function Live() {
  const { mode, held, letGo, trend, missed } = useHands(useShallow(({ mode, held, letGo, trend, missed }) => ({ mode, held, letGo, trend, missed })));
  const cursor = useRef<HTMLDivElement>(null);
  const focus = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);

  // Moves with every picture, so it goes around React.
  useEffect(
    () =>
      hands.onPicture((frame) => {
        const at = frame?.engine.cursor ?? null;
        if (cursor.current) {
          cursor.current.style.opacity = at ? "1" : "0";
          if (at) cursor.current.style.transform = `translate(${at.left}px, ${at.top}px)`;
        }
        layer.current?.style.setProperty("--progress", String(frame?.engine.progress ?? 0));
        const about = targets.active?.focus?.();
        if (focus.current) focus.current.style.transform = about ? `translate(${about.left}px, ${about.top}px)` : "";
      }),
    [],
  );

  const note = noteFor({ mode, held, letGo, trend }, missed);
  const isZooming = mode === "zoom";
  return (
    <div ref={layer} aria-hidden data-testid="hand-overlay" data-mode={mode} className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
      <div ref={cursor} className="absolute top-0 left-0 opacity-0">
        <Cursor mode={mode} held={held} />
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
      {mode === "reset" && (
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="flex items-center gap-3 rounded-md border border-line bg-canvas py-2 pr-4 pl-2.5 shadow-pop">
            <Ring size={34} radius={14} />
            Hold still to reset the view
          </div>
        </div>
      )}
      {note && mode !== "reset" && (
        <div className="absolute bottom-2 left-1/2 flex max-w-[calc(100%-1rem)] -translate-x-1/2 items-center gap-1.5 rounded border border-line bg-canvas/95 px-2 py-1 text-[12px] whitespace-nowrap">
          <note.icon size={13} className="shrink-0 text-muted" />
          <span className="truncate">{note.text}</span>
        </div>
      )}
    </div>
  );
}

function noteFor({ mode, held, letGo, trend }: Pick<EngineState, "mode" | "held" | "letGo" | "trend">, missed: boolean): { icon: LucideIcon; text: string } | null {
  if (held) return { icon: CircleAlert, text: "Waiting for a clearer view of your hand" };
  const Arrow = ARROWS[`${trend.x},${trend.y}`];
  switch (mode) {
    case "pan": return { icon: Arrow ?? Move, text: "Moving" };
    case "rotate": return { icon: Arrow ?? Rotate3d, text: "Turning" };
    case "zoom": return { icon: trend.zoom < 0 ? ZoomOut : ZoomIn, text: trend.zoom > 0 ? "Zooming in" : trend.zoom < 0 ? "Zooming out" : "Move your hands apart or together" };
    case "paused": return { icon: Pause, text: "Paused. Open your hand to go on." };
    case "select": return missed ? { icon: CircleAlert, text: "Nothing to select here" } : null;
    case "idle": return letGo ? { icon: Hand, text: "Open your hand to start again" } : null;
    default: return null;
  }
}

function Cursor({ mode, held }: { mode: EngineState["mode"]; held: boolean }) {
  const hasHold = mode === "pan" || mode === "rotate";
  return (
    <svg width={36} height={36} viewBox="-18 -18 36 36" fill="none" className={`absolute -translate-1/2 ${held ? "opacity-40" : ""}`}>
      <circle r={hasHold ? 6 : 8} className="stroke-canvas" strokeWidth={4.5} />
      <circle r={hasHold ? 6 : 8} className={`stroke-ink ${hasHold ? "fill-ink/25" : ""}`} strokeWidth={1.75} />
      {mode === "select" && <Progress radius={13} />}
      {!hasHold && <circle r={1.6} className="fill-ink" />}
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
