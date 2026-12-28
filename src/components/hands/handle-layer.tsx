"use client";

import { useHands } from "@/lib/hands";
import type { Handle } from "@/lib/hands/handles";

/** The marks on a graph that can be taken hold of. Which one a hand or the mouse is on is shown with its name and value. */
export function HandleLayer({ handles, at, width }: { handles: readonly Handle[]; at: { id: string; isHeld: boolean } | null; width: number }) {
  const over = useHands((s) => s.over);
  const on = at ?? over;
  const track = handles.find((handle) => handle.id === on?.id)?.track;
  return (
    <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden" data-testid="handles">
      {track && (
        <svg aria-hidden className="absolute inset-0 size-full" fill="none">
          <polyline points={track.map((p) => `${p.left.toFixed(1)},${p.top.toFixed(1)}`).join(" ")} className="stroke-accent/45" strokeWidth={1.5} strokeDasharray="4 4" />
        </svg>
      )}
      {handles.map((handle) => handle.spot && handle.look !== "body" && <Mark key={handle.id} handle={handle} spot={handle.spot} state={on?.id !== handle.id ? "idle" : on.isHeld ? "held" : "over"} width={width} />)}
    </div>
  );
}

function Mark({ handle, spot, state, width }: { handle: Handle; spot: NonNullable<Handle["spot"]>; state: "idle" | "over" | "held"; width: number }) {
  const { label, value, color = "var(--color-accent)", look = "dot", moves = "both" } = handle;
  const isOn = state !== "idle";
  return (
    <div className="absolute" style={{ left: spot.left, top: spot.top }} data-handle={label} data-state={state}>
      {isOn && <span className="absolute size-8 -translate-1/2 rounded-full border-2 bg-canvas/40" style={{ borderColor: color }} />}
      <span
        className={`absolute -translate-1/2 rounded-full border-2 transition-[width,height] duration-100 ${isOn ? "size-4" : look === "ring" ? "size-3" : "size-3.5"}`}
        style={look === "ring" ? { borderColor: color, background: "var(--color-canvas)" } : { borderColor: "var(--color-canvas)", background: color, boxShadow: `0 0 0 1px ${color}` }}
      />
      {moves !== "both" && !isOn && (
        <span
          className={`absolute -translate-1/2 rounded-full opacity-60 ${moves === "x" ? "h-0.5 w-7" : "h-7 w-0.5"}`}
          style={{ background: color, maskImage: `linear-gradient(${moves === "x" ? "90deg" : "0deg"}, #000 30%, transparent 30%, transparent 70%, #000 70%)` }}
        />
      )}
      {isOn && (
        <span className={`absolute rounded border border-line bg-canvas px-1.5 py-0.5 text-xs whitespace-nowrap tabular-nums shadow-sm ${spot.left > width - 190 ? "right-5" : "left-5"} ${spot.top < 40 ? "top-4" : "bottom-4"}`}>
          {label}
          {value && <span className="ml-1.5 text-muted">{value}</span>}
        </span>
      )}
    </div>
  );
}
