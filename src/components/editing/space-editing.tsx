"use client";

import { useEffect, useMemo, useRef, type ReactNode, type RefObject } from "react";
import { ONLY_LOOKING, offerEditing, useActivity, useEditing, type Activity } from "@/lib/editing";
import type { Handle, Spot } from "@/lib/editing/handles";
import type { Camera, Vector } from "@/lib/notebook/figures";
import type { Pad } from "@/lib/sketch/pad";
import type { Candidate } from "@/lib/sketch/reconstruct";
import type { Dot } from "@/lib/sketch/stroke";
import type { Placing, Thing } from "@/lib/space/placing";
import { Sight } from "@/lib/space/sight";
import { HandleLayer } from "./handle-layer";
import { Ink } from "./ink";
import { Proposed } from "./use-creation";
import { useGrips } from "./use-grips";
import { useSize } from "./use-size";

/** Paper somewhere in the scene. A dot on it may have two numbers, or three if it is drawn on the air itself. */
export interface SpacePaper {
  pad: Pad;
  place(sight: Sight, at: Spot): Dot | null;
  /** Scene units to a pixel, for each number of a dot. */
  unit(sight: Sight): number[];
  toSpace(sight: Sight, dot: Dot): Vector;
  /** What the numbers of a dot are called. */
  names?(sight: Sight): readonly string[];
  /** What curves look like that a drawing has been read as. */
  proposed?(curves: Candidate[]): Dot[][];
}
/** What can be done to the mathematics of a figure in space, besides looking at it. */
export interface SpaceEditing {
  activities: readonly Activity[];
  /** What of its mathematics can be taken hold of. */
  handles?(sight: Sight): Handle[];
  /** The object as a whole, to be moved and turned. */
  whole?: { placing: Placing; thing: Thing };
  paper?(activity: Activity): SpacePaper | null;
  /** What to show over the figure while it is changed or drawn on. */
  panel?(activity: Activity): ReactNode;
}
interface SpaceEditorProps {
  id: string;
  frame: RefObject<HTMLElement | null>;
  camera: Camera;
  editing?: SpaceEditing;
  /** Keeps looking from where it does now, even if the figure grows. */
  steady(): void;
}
const NO_HANDLES: Handle[] = [];

/** Lets a three-dimensional figure be moved, turned, taken hold of and drawn beside. */
export function SpaceEditor({ id, frame, camera, editing, steady }: SpaceEditorProps) {
  const isActive = useEditing((s) => s.activeId === id);
  const activity = useActivity(id);
  const size = useSize(frame);
  const sight = useMemo(() => new Sight(camera, size.width, size.height), [camera, size]);
  const paper = isActive ? (editing?.paper?.(activity) ?? null) : null;
  const pad = paper?.pad ?? null;

  /** What can be taken hold of, for what the figure is being used for. */
  const offered = (): Handle[] => {
    if (activity === "manipulate") return editing?.handles?.(sight) ?? NO_HANDLES;
    if ((activity === "grab" || activity === "rotate") && editing?.whole) return editing.whole.placing.handles(activity, editing.whole.thing, sight);
    return NO_HANDLES;
  };
  const handles = (): Handle[] =>
    offered().map((handle) => ({
      ...handle,
      grab(at) {
        // The usual view fits the figure, and would move while its size does.
        steady();
        return handle.grab(at);
      },
    }));
  const at = useGrips(frame, { activity, handles, pad });

  const latest = useRef({ paper, sight });
  useEffect(() => {
    latest.current = { paper, sight };
  });
  useEffect(
    () =>
      pad?.attach({
        place: (spot) => latest.current.paper?.place(latest.current.sight, spot) ?? null,
        unit: () => latest.current.paper?.unit(latest.current.sight) ?? [1, 1],
      }),
    [pad],
  );
  const activities = editing?.activities ?? ONLY_LOOKING;
  useEffect(() => offerEditing(id, { activities, pad: () => latest.current.paper?.pad ?? null }), [id, activities]);

  return (
    <>
      {isActive && activity === "manipulate" && <HandleLayer handles={offered()} at={at} width={size.width} />}
      {paper && <Ink pad={paper.pad} toSpot={(dot) => sight.spot(paper.toSpace(sight, dot))} />}
      {paper && <Proposed paper={paper} toSpot={(dot) => sight.spot(paper.toSpace(sight, dot))} />}
      {isActive && editing?.panel?.(activity)}
    </>
  );
}
