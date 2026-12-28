"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { crossings } from "@/lib/graph/near";
import type { Curve, GraphView } from "@/lib/graph/types";
import { pick, placeOf, pointAt, type Picked } from "@/lib/graph/pick";
import { formatCoordinate } from "@/lib/graph/viewport";
import { targets, useActiveTarget, useActivity } from "@/lib/hands";
import { ONLY_LOOKING } from "@/lib/hands/targets";
import type { Activity } from "@/lib/hands/engine";
import type { Grip, Handle } from "@/lib/hands/handles";
import type { Spot } from "@/lib/hands/types";
import type { Viewport } from "@/lib/notebook/model";
import type { Pad } from "@/lib/sketch/pad";
import { HandOverlay } from "./hand-overlay";
import { HandleLayer } from "./handle-layer";
import { Ink } from "./ink";
import { useGrips } from "./use-grips";
import { useSize } from "./use-size";

type Size = { width: number; height: number };
/** What can be done to the mathematics of a flat graph, besides looking at it. */
export interface PlaneEditing {
  activities: readonly Activity[];
  handles?(viewport: Viewport, size: Size): Handle[];
  gather?(viewport: Viewport, size: Size): Grip | null;
  pad?: Pad;
  /** What to show over the graph while it is changed or drawn on. */
  panel?(activity: Activity): ReactNode;
}
const NO_HANDLES: Handle[] = [];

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
  editing,
  onReset,
}: {
  id: string;
  label: string;
  frame: RefObject<HTMLElement | null>;
  view: GraphView;
  curves: Curve[];
  editing?: PlaneEditing;
  onReset(): void;
}) {
  const [aim, setAim] = useState<Aim | null>(null);
  const [marked, setMarked] = useState<Picked | null>(null);
  const isActive = useActiveTarget() === id;
  const activity = useActivity(id);
  const size = useSize(frame);
  const pad = editing?.pad ?? null;
  const isLooking = activity === "navigate";
  // A marked place means nothing once the curve under it has changed.
  const mark = marked && isActive && marked.plots.every((plot) => curves.some((c) => c.plot === plot)) ? marked : null;

  const latest = useRef({ label, curves, onReset, mark, editing, isLooking });
  useEffect(() => {
    latest.current = { label, curves, onReset, mark, editing, isLooking };
  });
  const at = useGrips(frame, { activity, pad, handles: () => editing?.handles?.(view.getViewport(), size) ?? NO_HANDLES });
  useEffect(
    () =>
      pad?.attach({
        place: (spot) => {
          const { x, y } = pointAt(spot, view.getViewport(), size);
          return [x, y];
        },
        unit: () => {
          const v = view.getViewport();
          return [(v.xMax - v.xMin) / size.width, (v.yMax - v.yMin) / size.height];
        },
      }),
    [pad, view, size],
  );

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const size = () => ({ width: element.clientWidth || 1, height: element.clientHeight || 1 });
    const gather = () => latest.current.editing?.gather?.(view.getViewport(), size()) ?? null;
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
      // Coordinates are for reading. While something is being changed or drawn they would only be in the way.
      point: (at) => latest.current.isLooking && setAim({ at: { left: (at.left / size().width) * 100, top: (at.top / size().height) * 100 }, found: find(at) }),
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
      activities: () => latest.current.editing?.activities ?? ONLY_LOOKING,
      handles: () => latest.current.editing?.handles?.(view.getViewport(), size()) ?? NO_HANDLES,
      gathers: () => gather() !== null,
      gather,
      sketch: () => latest.current.editing?.pad ?? null,
    });
  }, [id, frame, view]);
  const offered = editing?.activities;
  useEffect(() => targets.changed(), [offered]);

  if (!isActive) return null;
  // The graph draws itself anew whenever it moves while hands are on it, so this is always what is on screen.
  const shown = view.getViewport();
  return (
    <>
      {mark && <Mark point={mark} shown={shown} />}
      {aim && isLooking && <Reading aim={aim} shown={shown} />}
      {activity === "manipulate" && (
        <>
          {crossings(curves, shown, size).map((p) => <Crossing key={`${p.x},${p.y}`} point={p} shown={shown} />)}
          <HandleLayer handles={editing?.handles?.(shown, size) ?? NO_HANDLES} at={at} width={size.width} />
        </>
      )}
      {pad && (activity === "draw" || activity === "create") && <Ink pad={pad} toSpot={([x, y]) => placeOf({ x: x!, y: y! }, shown, size)} />}
      {editing?.panel?.(activity)}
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

/** Where two curves meet, shown while one of them may be moved. */
function Crossing({ point, shown }: { point: Picked; shown: Viewport }) {
  const place = placeOf(point, shown, WHOLE);
  return (
    <div className="pointer-events-none absolute z-10" style={{ left: `${place.left}%`, top: `${place.top}%` }} data-testid="crossing">
      <span className="absolute size-2 -translate-1/2 rotate-45 border border-ink bg-canvas" />
      <span className={`absolute text-[11px] whitespace-nowrap text-muted tabular-nums ${place.left > 85 ? "right-2.5" : "left-2.5"} ${place.top < 8 ? "top-1" : "bottom-1"}`} style={{ textShadow: "0 0 3px var(--color-canvas), 0 0 3px var(--color-canvas)" }}>
        {describe(point, shown)}
      </span>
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
