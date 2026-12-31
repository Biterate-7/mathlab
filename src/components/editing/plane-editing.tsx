"use client";

import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { ONLY_LOOKING, offerEditing, useActivity, useEditing, type Activity, type History } from "@/lib/editing";
import type { Handle } from "@/lib/editing/handles";
import { crossings } from "@/lib/graph/near";
import { placeOf, pointAt } from "@/lib/graph/places";
import type { Curve, GraphView } from "@/lib/graph/types";
import { formatCoordinate } from "@/lib/graph/viewport";
import type { Viewport } from "@/lib/notebook/model";
import type { Pad } from "@/lib/sketch/pad";
import { HandleLayer } from "./handle-layer";
import { Ink } from "./ink";
import { useGrips } from "./use-grips";
import { useSize } from "./use-size";

/** What can be done to the mathematics of a flat graph, besides looking at it. */
export interface PlaneEditing {
  activities: readonly Activity[];
  handles?(viewport: Viewport, size: { width: number; height: number }): Handle[];
  pad?: Pad;
  history?: History;
  /** What to show over the graph while it is changed or drawn on. */
  panel?(activity: Activity): ReactNode;
}
const NO_HANDLES: Handle[] = [];

/** Lets what a flat graph shows be taken hold of and drawn on. */
export function PlaneEditor({ id, frame, view, curves, editing }: { id: string; frame: RefObject<HTMLElement | null>; view: Pick<GraphView, "getViewport">; curves: Curve[]; editing?: PlaneEditing }) {
  const isActive = useEditing((s) => s.activeId === id);
  const activity = useActivity(id);
  const size = useSize(frame);
  const pad = editing?.pad ?? null;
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

  const latest = useRef(pad);
  useEffect(() => {
    latest.current = pad;
  });
  const activities = editing?.activities ?? ONLY_LOOKING;
  const history = editing?.history;
  useEffect(() => offerEditing(id, { activities, pad: () => latest.current, history }), [id, activities, history]);

  if (!isActive) return null;
  // The graph draws itself anew whenever it moves while its tools are open, so this is always what is on screen.
  const shown = view.getViewport();
  return (
    <>
      {activity === "manipulate" && (
        <>
          {crossings(curves, shown, size).map((p) => <Crossing key={`${p.x},${p.y}`} point={p} shown={shown} />)}
          <HandleLayer handles={editing?.handles?.(shown, size) ?? NO_HANDLES} at={at} width={size.width} />
        </>
      )}
      {pad && (activity === "draw" || activity === "create") && <Ink pad={pad} toSpot={([x, y]) => placeOf({ x: x!, y: y! }, shown, size)} />}
      {editing?.panel?.(activity)}
    </>
  );
}

/** Places on the graph in hundredths of its width and height. */
const WHOLE = { width: 100, height: 100 };

/** Where two curves meet, shown while one of them may be moved. */
function Crossing({ point, shown }: { point: { x: number; y: number }; shown: Viewport }) {
  const place = placeOf(point, shown, WHOLE);
  return (
    <div className="pointer-events-none absolute z-10" style={{ left: `${place.left}%`, top: `${place.top}%` }} data-testid="crossing">
      <span className="absolute size-2 -translate-1/2 rotate-45 border border-ink bg-canvas" />
      <span className={`absolute text-[11px] whitespace-nowrap text-muted tabular-nums ${place.left > 85 ? "right-2.5" : "left-2.5"} ${place.top < 8 ? "top-1" : "bottom-1"}`} style={{ textShadow: "0 0 3px var(--color-canvas), 0 0 3px var(--color-canvas)" }}>
        ({formatCoordinate(point.x, shown.xMax - shown.xMin)}, {formatCoordinate(point.y, shown.yMax - shown.yMin)})
      </span>
    </div>
  );
}
