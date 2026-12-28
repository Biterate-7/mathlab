"use client";

import { useEffect, useMemo, useState } from "react";
import { useStore } from "zustand";
import { graphColors } from "@/lib/graph/colors";
import { CurveEditor, type EditableCurve } from "@/lib/graph/curve-editor";
import type { Curve } from "@/lib/graph/types";
import { hands } from "@/lib/hands";
import { mathClient } from "@/lib/math/client";
import { createPlot } from "@/lib/math/plot";
import type { MathJson } from "@/lib/math/types";
import { createGraphExpression } from "@/lib/notebook/block-definitions";
import type { GraphExpression } from "@/lib/notebook/model";
import { Pad, shownIn } from "@/lib/sketch/pad";
import type { Candidate } from "@/lib/sketch/reconstruct";
import { steps, workspace } from "@/lib/store";
import type { PlaneEditing } from "@/components/hands/plane-hands";
import { SketchPanel, type Make } from "@/components/hands/sketch-panel";
import { NOTHING_TO_MAKE, makesOf } from "@/components/hands/use-creation";
import { makingsFrom } from "@/lib/form/from-drawing";
import { showToast } from "@/lib/store/ui";
import type { Plotted } from "./expression-row";
import { LiveEquation } from "./live-equation";

const ACTIVITIES = ["navigate", "manipulate", "draw", "create"] as const;

/** Current expressions, read at call time so callbacks can stay stable. */
export const expressionsOf = (blockId: string): GraphExpression[] => {
  const block = workspace.state.blocks[blockId];
  return block?.type === "graph" ? block.content.expressions : [];
};
export const saveExpressions = (blockId: string, expressions: GraphExpression[]) => workspace.updateBlock(blockId, "graph", { expressions });

/** The colours new curves would get. */
function withNew(existing: GraphExpression[], latex: string[]): GraphExpression[] {
  return latex.reduce((all, text) => [...all, createGraphExpression(text, all)], existing.filter((e) => e.latex.trim() !== ""));
}

/**
 * Everything on a flat graph that can be changed on the graph itself. Dragging
 * a curve and drawing one both end in an expression’s LaTeX and nothing else,
 * so what is made by hand is the same as what is typed.
 */
export function useCurveEditing(blockId: string, expressions: GraphExpression[], plots: Record<string, Plotted>): { curves: Curve[]; editing: PlaneEditing } {
  /** What new equations were written from, until the page has read them itself. */
  const [seeds, setSeeds] = useState<Record<string, MathJson>>({});
  const [{ editor, pad, makes, solids }] = useState(() => {
    const editor = new CurveEditor((id, latex, label) =>
      steps.change(blockId, label, () => saveExpressions(blockId, expressionsOf(blockId).map((e) => (e.id === id ? { ...e, latex } : e)))),
    );
    const add = (curves: Candidate[]) => {
      setSeeds(Object.fromEntries(curves.map((c) => [c.latex, c.json])));
      steps.change(blockId, curves.length === 1 ? "Curve drawn" : `${curves.length} curves drawn`, () => saveExpressions(blockId, withNew(expressionsOf(blockId), curves.map((c) => c.latex))));
      editor.select(expressionsOf(blockId).at(-1)?.id ?? null);
      pad.clear();
    };
    const makes = (): Make[] => [
      { id: "keep", name: "Keep", hint: "Add it to the graph", make: add },
      { id: "adjust", name: "Keep and adjust", hint: "Add it to the graph and take hold of it", make: (curves) => { add(curves); hands.choose("manipulate"); } },
    ];
    const solids = (curves: Candidate[]) => makesOf(makingsFrom(curves), blockId, pad);
    const pad: Pad = new Pad(
      (drawing) => mathClient.request(`${blockId}:drawing`, "reconstruct", drawing),
      (curves) => {
        // The same drawing can be kept as a curve or made into a solid. What the hands are for decides.
        const [first] = hands.state.activity === "create" ? solids(curves) : makes();
        if (!first) showToast(NOTHING_TO_MAKE);
        first?.make(curves);
        // Making a solid takes a moment, and the drawing stays until it is there.
        return hands.state.activity !== "create" && first !== undefined;
      },
    );
    return { editor, pad, makes, solids };
  });

  const { live, selectedId } = useStore(editor.store);
  const drawing = useStore(pad.store);

  const editable = useMemo<EditableCurve[]>(
    () =>
      expressions.flatMap((e) => {
        const read = plots[e.id];
        const json = read?.latex === e.latex && read.result.status === "plot" ? read.json : (seeds[e.latex] ?? null);
        return e.visible && e.latex.trim() !== "" ? [{ id: e.id, color: graphColors[e.color].hex, latex: e.latex, json }] : [];
      }),
    [expressions, plots, seeds],
  );
  useEffect(() => editor.update(editable), [editor, editable]);

  const held = useMemo(() => live && createPlot(live.shape.json), [live]);
  const made = useMemo<Curve[]>(
    () =>
      expressions.flatMap((e) => {
        if (!e.visible) return [];
        const read = plots[e.id];
        const seed = seeds[e.latex];
        const result = live?.id === e.id ? held : read?.latex !== e.latex && seed !== undefined ? createPlot(seed) : read?.result;
        return result?.status === "plot" ? [{ id: e.id, color: graphColors[e.color].hex, plot: result.plot }] : [];
      }),
    [expressions, plots, live, held, seeds],
  );
  const proposed = useMemo<Curve[]>(() => {
    const shown = shownIn(drawing);
    if (shown.length === 0) return [];
    const colors = withNew(expressions, shown.map((c) => c.latex)).slice(-shown.length).map((e) => graphColors[e.color].hex);
    return shown.flatMap((candidate, i) => {
      const result = createPlot(candidate.json);
      return result.status === "plot" ? [{ id: `proposed-${i}`, color: colors[i]!, plot: result.plot, look: "proposed" as const }] : [];
    });
  }, [drawing, expressions]);
  const curves = useMemo(() => [...made, ...proposed], [made, proposed]);

  const editing = useMemo<PlaneEditing>(
    () => ({
      activities: ACTIVITIES,
      handles: (viewport, size) => editor.handles(viewport, size),
      gather: (viewport) => editor.gather(viewport),
      pad,
      panel: (activity) =>
        activity === "manipulate" ? <LiveEquation curves={editable} live={live} selectedId={selectedId} /> : activity === "navigate" ? null : activity === "create" ? (
          <SketchPanel pad={pad} makes={solids} hint="Draw an outline to raise, a profile to turn, or two closed outlines to blend." />
        ) : (
          <SketchPanel pad={pad} makes={makes} hint="Draw a curve to get its equation." />
        ),
    }),
    [editor, pad, makes, solids, editable, live, selectedId],
  );
  return { curves, editing };
}
