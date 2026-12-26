"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import type { Curve, GraphView } from "@/lib/graph/types";
import { pick, placeOf, pointAt, type Picked } from "@/lib/graph/pick";
import { formatCoordinate } from "@/lib/graph/viewport";
import { targets, useActiveTarget } from "@/lib/hands";
import type { Spot } from "@/lib/hands/types";
import type { Viewport } from "@/lib/notebook/model";
import { HandOverlay } from "./hand-overlay";

/** Places on the graph are in hundredths of its width and height from here on. */
const WHOLE = { width: 100, height: 100 };
interface Aim {
  at: Spot;
  found: Picked | null;
}

/** Lets hands do to a flat graph what the mouse does, through the same GraphView, and shows what they point at. */
export function PlaneHands({
  id,
  label,
  frame,
  view,
  curves,
  onReset,
}: {
  id: string;
  label: string;
  frame: RefObject<HTMLElement | null>;
  view: GraphView;
  curves: Curve[];
  onReset(): void;
}) {
  const [aim, setAim] = useState<Aim | null>(null);
  const [marked, setMarked] = useState<Picked | null>(null);
  const isActive = useActiveTarget() === id;
  // A marked place means nothing once the curve under it has changed.
  const mark = marked && isActive && marked.plots.every((plot) => curves.some((c) => c.plot === plot)) ? marked : null;

  const latest = useRef({ label, curves, onReset, mark });
  useEffect(() => {
    latest.current = { label, curves, onReset, mark };
  });

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const size = () => ({ width: element.clientWidth || 1, height: element.clientHeight || 1 });
    const find = (at: Spot) => pick(view, latest.current.curves, size(), at);
    return targets.add({
      id,
      kind: "plane",
      element,
      get label() {
        return latest.current.label;
      },
      pan: (dx, dy) => view.pan(-dx / size().width, dy / size().height),
      zoom: (factor, at) => view.zoom(1 / factor, at ?? undefined),
      reset: () => {
        setMarked(null);
        latest.current.onReset();
      },
      point: (at) => setAim({ at: { left: (at.left / size().width) * 100, top: (at.top / size().height) * 100 }, found: find(at) }),
      select: (at) => {
        const found = find(at);
        setMarked(found);
        return found !== null;
      },
      leave: () => setAim(null),
      focus: () => {
        if (!latest.current.mark) return null;
        const place = placeOf(latest.current.mark, view.getViewport(), size());
        return place.left >= 0 && place.top >= 0 && place.left <= size().width && place.top <= size().height ? place : null;
      },
    });
  }, [id, frame, view]);

  if (!isActive) return null;
  // The graph draws itself anew whenever it moves while hands are on it, so this is always what is on screen.
  const shown = view.getViewport();
  return (
    <>
      {mark && <Mark point={mark} shown={shown} />}
      {aim && <Reading aim={aim} shown={shown} />}
      <HandOverlay id={id} />
    </>
  );
}

const describe = (p: { x: number; y: number }, v: Viewport) => `(${formatCoordinate(p.x, v.xMax - v.xMin)}, ${formatCoordinate(p.y, v.yMax - v.yMin)})`;

/** The selected point. It is kept in the graph's own coordinates, so it stays put as the graph moves. */
function Mark({ point, shown }: { point: Picked; shown: Viewport }) {
  const place = placeOf(point, shown, WHOLE);
  if (place.left < 0 || place.left > 100 || place.top < 0 || place.top > 100) return null;
  return (
    <div className="pointer-events-none absolute z-10" style={{ left: `${place.left}%`, top: `${place.top}%` }} data-testid="hand-mark">
      <span className="absolute size-4 -translate-1/2 rounded-full border-2 border-ink bg-canvas" />
      <span className="absolute size-1.5 -translate-1/2 rounded-full" style={{ background: point.color }} />
      <Label place={place} className="border-ink font-medium">
        {point.isCrossing && "Crossing "}
        {describe(point, shown)}
      </Label>
    </div>
  );
}

/** What the hand points at: a point on a curve, or else just where that is on the plane. */
function Reading({ aim: { at, found }, shown }: { aim: Aim; shown: Viewport }) {
  const place = found ? placeOf(found, shown, WHOLE) : at;
  return (
    <div className="pointer-events-none absolute z-10" style={{ left: `${place.left}%`, top: `${place.top}%` }} data-testid="hand-aim">
      {found && <span className="absolute size-2.5 -translate-1/2 rounded-full ring-2 ring-canvas" style={{ background: found.color }} />}
      <Label place={place} className={found ? "border-line" : "border-line text-muted"}>
        {found?.isCrossing && "Crossing "}
        {describe(found ?? pointAt(at, shown, WHOLE), shown)}
      </Label>
    </div>
  );
}

/** Sits beside its point, clear of the cursor, on whichever side has room. */
function Label({ place, className, children }: { place: Spot; className: string; children: ReactNode }) {
  return (
    <span className={`absolute rounded border bg-canvas px-1.5 py-0.5 text-xs whitespace-nowrap tabular-nums shadow-sm ${place.left > 65 ? "right-4" : "left-4"} ${place.top < 14 ? "top-3" : "bottom-3"} ${className}`}>
      {children}
    </span>
  );
}
