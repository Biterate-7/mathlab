"use client";

import { useEffect, useMemo, useRef, type ReactNode, type RefObject } from "react";
import { targets, useActiveTarget, useActivity } from "@/lib/hands";
import type { Activity } from "@/lib/hands/engine";
import type { Grip, Handle } from "@/lib/hands/handles";
import { ONLY_LOOKING, type GraphTarget } from "@/lib/hands/targets";
import type { Hands } from "@/lib/visualisation/pull";
import type { Placing, Thing } from "@/lib/space/placing";
import type { Spot } from "@/lib/hands/types";
import type { Camera, Vector } from "@/lib/notebook/figures";
import type { Pad } from "@/lib/sketch/pad";
import type { Candidate } from "@/lib/sketch/reconstruct";
import type { Dot } from "@/lib/sketch/stroke";
import { Sight } from "@/lib/space/sight";
import { HandOverlay } from "./hand-overlay";
import { HandleLayer } from "./handle-layer";
import { Ink } from "./ink";
import { Proposed } from "./use-creation";
import { useGrips } from "./use-grips";
import { useSize } from "./use-size";

/** Paper somewhere in the scene. A dot on it may have two numbers, or three if it is drawn on the air itself. */
export interface SpacePaper {
  pad: Pad;
  place(sight: Sight, at: Spot, nearer: number): Dot | null;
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
  gather?(sight: Sight, hands: Hands): Grip | null;
  /** The object as a whole, to be moved and turned. */
  whole?: { placing: Placing; thing: Thing };
  paper?(activity: Activity): SpacePaper | null;
  /** What to show over the figure while it is changed or drawn on. */
  panel?(activity: Activity): ReactNode;
}
interface SpaceHandsProps extends Pick<GraphTarget, "id" | "label" | "pan" | "zoom" | "reset"> {
  frame: RefObject<HTMLElement | null>;
  camera: Camera;
  editing?: SpaceEditing;
  rotate(dx: number, dy: number): void;
  /** Keeps looking from where it does now, even if the figure grows. */
  steady(): void;
}
const NO_HANDLES: Handle[] = [];

/** Lets hands turn, move and zoom a three-dimensional figure with the camera moves the mouse uses, and change what it is made from. */
export function SpaceHands({ id, frame, camera, ...props }: SpaceHandsProps) {
  const { editing, steady } = props;
  const isActive = useActiveTarget() === id;
  const activity = useActivity(id);
  const size = useSize(frame);
  const sight = useMemo(() => new Sight(camera, size.width, size.height), [camera, size]);
  const paper = isActive ? (editing?.paper?.(activity) ?? null) : null;

  /** What can be taken hold of, for what hands are doing. */
  const offered = (doing: Activity): Handle[] => {
    if (doing === "manipulate") return editing?.handles?.(sight) ?? NO_HANDLES;
    if ((doing === "grab" || doing === "rotate") && editing?.whole) return editing.whole.placing.handles(doing, editing.whole.thing, sight);
    return NO_HANDLES;
  };
  const handles = (doing: Activity = activity): Handle[] =>
    offered(doing).map((handle) => ({
      ...handle,
      grab(at) {
        // The usual view fits the figure, and would move while its size does.
        steady();
        return handle.grab(at);
      },
    }));
  const latest = useRef({ ...props, handles, paper, sight });
  useEffect(() => {
    latest.current = { ...props, handles, paper, sight };
  });
  const at = useGrips(frame, { activity, handles, pad: paper?.pad ?? null });

  const pad = paper?.pad ?? null;
  useEffect(
    () =>
      pad?.attach({
        place: (spot, nearer) => latest.current.paper?.place(latest.current.sight, spot, nearer) ?? null,
        unit: () => latest.current.paper?.unit(latest.current.sight) ?? [1, 1],
      }),
    [pad],
  );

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
      activities: () => latest.current.editing?.activities ?? ONLY_LOOKING,
      handles: (doing) => latest.current.handles(doing),
      gathers: (doing) => (doing === "manipulate" ? latest.current.editing?.gather !== undefined : latest.current.editing?.whole !== undefined),
      gather: (doing, between) => {
        const { editing, sight, steady } = latest.current;
        steady();
        return doing === "manipulate" ? (editing?.gather?.(sight, between) ?? null) : (editing?.whole?.placing.gather(editing.whole.thing, sight, between) ?? null);
      },
      sketch: () => latest.current.paper?.pad ?? null,
    });
  }, [id, frame]);
  const activities = editing?.activities;
  useEffect(() => targets.changed(), [activities]);

  return (
    <>
      {isActive && activity === "manipulate" && <HandleLayer handles={offered(activity)} at={at} width={size.width} />}
      {paper && <Ink pad={paper.pad} toSpot={(dot) => sight.spot(paper.toSpace(sight, dot))} />}
      {paper && <Proposed paper={paper} toSpot={(dot) => sight.spot(paper.toSpace(sight, dot))} />}
      {isActive && editing?.panel?.(activity)}
      <HandOverlay id={id} />
    </>
  );
}
