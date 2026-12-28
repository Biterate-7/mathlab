"use client";

import { useMemo, useState, type ReactNode } from "react";
import { useStore } from "zustand";
import { mathClient } from "@/lib/math/client";
import { makingsFrom, pathFrom, spaceMakingsFrom, type Making } from "@/lib/form/from-drawing";
import { placesAlong, pointsOf } from "@/lib/form/read";
import { hands } from "@/lib/hands";
import type { Activity } from "@/lib/hands/engine";
import { Pad, shownIn } from "@/lib/sketch/pad";
import type { Candidate } from "@/lib/sketch/reconstruct";
import type { Dot } from "@/lib/sketch/stroke";
import { FlatSheet, inTheAir } from "@/lib/space/sheet";
import { showToast } from "@/lib/store/ui";
import { PALETTE } from "@/lib/visualisation/scene";
import { addFigure } from "./add-figure";
import { SketchPanel, type Make } from "./sketch-panel";
import type { SpacePaper } from "./space-hands";

export const NOTHING_TO_MAKE = "Nothing solid can be made of that. Draw one outline, a curve without gaps, or outlines that are all closed.";

/** The buttons for what can be made of a drawing. */
export const makesOf = (makings: Making[], blockId: string, pad: Pad): Make[] =>
  makings.map(({ id, name, hint, figure }) => ({
    id, name, hint,
    make: () => void pad.while(addFigure(blockId, figure, `${name.replace(/^Keep as a curve$/, "Curve")} made`, () => pad.clear())),
  }));

/** Drawing in a figure with depth: a curve in the air, or a flat outline to make a solid of. */
export function useCreation(blockId: string): { paper(activity: Activity): SpacePaper | null; panel(activity: Activity): ReactNode; isDrawing(activity: Activity): boolean } {
  const [tools] = useState(() => {
    const makerOf = (makings: (curves: Candidate[]) => Making[], name: string) => {
      const makes = (curves: Candidate[]) => makesOf(makings(curves), blockId, pad);
      const pad: Pad = new Pad(
        (drawing) => mathClient.request(`${blockId}:${name}`, "reconstruct", drawing),
        (curves) => {
          const [first] = makes(curves);
          if (!first) showToast(NOTHING_TO_MAKE);
          first?.make(curves);
          // The drawing stays until the figure is there.
          return false;
        },
        { manner: () => hands.state.settings.drawing },
      );
      return { pad, makes };
    };
    const air = makerOf(spaceMakingsFrom, "air");
    const flat = makerOf(makingsFrom, "outline");
    const sheet = new FlatSheet(() => flat.pad.store.getState().phase === "none");
    const papers: Partial<Record<Activity, SpacePaper>> = {
      draw: { pad: air.pad, place: inTheAir, unit: (sight) => Array<number>(3).fill(sight.unitAt(sight.camera.target)), toSpace: (_, [x, y, z]) => [x!, y!, z!] },
      create: { pad: flat.pad, place: (sight, at) => sheet.place(sight, at), unit: (sight) => sheet.unit(sight), toSpace: (sight, dot) => sheet.toSpace(sight, dot), names: (sight) => sheet.names(sight) },
    };
    return { air, flat, papers };
  });
  return useMemo(
    () => ({
      isDrawing: (activity) => tools.papers[activity] !== undefined,
      paper: (activity) => {
        const paper = tools.papers[activity];
        return paper ? { ...paper, proposed: proposedIn } : null;
      },
      panel: (activity) =>
        activity === "draw" ? (
          <SketchPanel pad={tools.air.pad} makes={tools.air.makes} hint="Draw a curve in the air. Coming nearer brings it forward." />
        ) : activity === "create" ? (
          <SketchPanel pad={tools.flat.pad} makes={tools.flat.makes} hint="Draw an outline to raise, a profile to turn, or two closed outlines to blend." />
        ) : null,
    }),
    [tools],
  );
}

/** What a drawing is read as, as places on its paper. */
function proposedIn(curves: Candidate[]): Dot[][] {
  return curves.flatMap((curve) => {
    const path = pathFrom(curve);
    return path ? [placesAlong(path, 160).map(pointsOf(path))] : [];
  });
}

/** The same, drawn over the figure. */
export function Proposed({ paper, toSpot }: { paper: SpacePaper; toSpot(dot: Dot): { left: number; top: number } | null }) {
  const state = useStore(paper.pad.store);
  const lines = state.phase === "waiting" ? (paper.proposed?.(shownIn(state)) ?? []) : [];
  if (lines.length === 0) return null;
  return (
    <svg aria-hidden data-testid="proposed" className="pointer-events-none absolute inset-0 z-10 size-full" fill="none" strokeLinecap="round" strokeLinejoin="round">
      {lines.map((line, i) => {
        const points = line.map(toSpot).filter((p) => p !== null).map((p) => `${p.left.toFixed(1)},${p.top.toFixed(1)}`).join(" ");
        return (
          <g key={i}>
            <polyline points={points} className="stroke-canvas" strokeWidth={6} />
            <polyline points={points} stroke={PALETTE.ochre} strokeWidth={3} />
          </g>
        );
      })}
    </svg>
  );
}
