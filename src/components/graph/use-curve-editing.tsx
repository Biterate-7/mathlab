"use client";

import { useEffect, useMemo, useState } from "react";
import { useStore } from "zustand";
import { graphColors } from "@/lib/graph/colors";
import { CurveEditor, type EditableCurve } from "@/lib/graph/curve-editor";
import type { Curve } from "@/lib/graph/types";
import { coordinatesOf, labelOffset } from "@/lib/graph/viewport";
import { chooseActivity, useEditing } from "@/lib/editing";
import { mathClient } from "@/lib/math/client";
import { createPlot } from "@/lib/math/plot";
import type { MathJson } from "@/lib/math/types";
import { createGraphExpression } from "@/lib/notebook/block-definitions";
import type { GraphExpression } from "@/lib/notebook/model";
import { Pad, shownIn, type QuickKeep } from "@/lib/sketch/pad";
import type { Candidate } from "@/lib/sketch/reconstruct";
import { steps, workspace } from "@/lib/store";
import type { PlaneEditing } from "@/components/editing/plane-editing";
import { SketchPanel, type Make } from "@/components/editing/sketch-panel";
import { NOTHING_TO_MAKE, makesOf } from "@/components/editing/use-creation";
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
  const [{ editor, pad, makes, solids, isPut }] = useState(() => {
    const editor = new CurveEditor((id, latex, label) =>
      steps.change(blockId, label, () => saveExpressions(blockId, expressionsOf(blockId).map((e) => (e.id === id ? { ...e, latex } : e)))),
    );
    /** The expressions that the last drawing became: what each says, by its name. */
    let put = new Map<string, string>();
    const isPut = () => put.size > 0 && [...put].every(([id, latex]) => expressionsOf(blockId).some((e) => e.id === id && e.latex === latex));
    const add = (curves: Candidate[], isAgain: boolean) => {
      setSeeds(Object.fromEntries(curves.map((c) => [c.latex, c.json])));
      const ids = [...put.keys()];
      const isChange = isAgain && isPut() && ids.length === curves.length;
      const kept = isAgain && !isChange ? expressionsOf(blockId).filter((e) => !put.has(e.id)) : expressionsOf(blockId);
      const next = isChange ? kept.map((e) => (put.has(e.id) ? { ...e, latex: curves[ids.indexOf(e.id)]!.latex } : e)) : withNew(kept, curves.map((c) => c.latex));
      steps.change(blockId, isAgain ? "Drawing read another way" : curves.length === 1 ? "Curve drawn" : `${curves.length} curves drawn`, () => saveExpressions(blockId, next));
      put = new Map(isChange ? ids.map((id, i) => [id, curves[i]!.latex]) : next.slice(-curves.length).map((e) => [e.id, e.latex]));
      editor.select([...put.keys()].at(-1) ?? null);
    };
    const quick: QuickKeep = {
      isOn: () => useEditing.getState().activity !== "create",
      put: add,
      takeBack: () => steps.change(blockId, "Drawing taken back", () => saveExpressions(blockId, expressionsOf(blockId).filter((e) => !put.has(e.id)))),
    };
    const makes = (): Make[] => [{ id: "adjust", name: "Adjust", hint: "Take hold of its points", make: () => { pad.clear(); chooseActivity("manipulate"); } }];
    const solids = (curves: Candidate[]) => makesOf(makingsFrom(curves), blockId, pad);
    const pad: Pad = new Pad(
      // Each drawing is asked about by itself, since a later one doesn’t take the place of an earlier one.
      (drawing) => mathClient.request(`${blockId}:drawing:${(count += 1)}`, "reconstruct", drawing),
      (curves) => {
        const [first] = solids(curves);
        if (!first) showToast(NOTHING_TO_MAKE);
        first?.make(curves);
        // Making a solid takes a moment, and the drawing stays until it is there.
        return false;
      },
      { quick, manner: () => useEditing.getState().manner },
    );
    let count = 0;
    return { editor, pad, makes, solids, isPut };
  });

  const { live, selectedId } = useStore(editor.store);
  const drawing = useStore(pad.store);

  // What was drawn may have been undone, changed or deleted since. Then there is nothing left to say about it.
  useEffect(() => {
    if (drawing.phase === "kept" && !isPut()) pad.clear();
  }, [drawing.phase, expressions, isPut, pad]);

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
    () => {
      const curves = expressions.flatMap((e): Curve[] => {
        if (!e.visible) return [];
        const read = plots[e.id];
        const seed = seeds[e.latex];
        const result = live?.id === e.id ? held : read?.latex !== e.latex && seed !== undefined ? createPlot(seed) : read?.result;
        if (result?.status !== "plot") return [];
        const { plot } = result;
        return [{ id: e.id, color: graphColors[e.color].hex, plot, ...(e.isMarked && plot.kind === "point" ? { label: coordinatesOf(plot) } : {}) }];
      });
      return curves.map((c) => (c.label !== undefined && c.plot.kind === "point" ? { ...c, labelOffset: labelOffset(c.plot, curves.map((x) => x.plot), c.label.length) } : c));
    },
    [expressions, plots, live, held, seeds],
  );
  const proposed = useMemo<Curve[]>(() => {
    const shown = drawing.phase === "waiting" ? shownIn(drawing) : [];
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
