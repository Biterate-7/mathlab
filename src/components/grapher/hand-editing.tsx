"use client";

import { useEffect, useMemo, useReducer, useState, type RefObject } from "react";
import { useStore } from "zustand";
import { makingsFrom } from "@/lib/form/from-drawing";
import { chooseActivity, useEditing, type History } from "@/lib/editing";
import { CurveEditor, type EditableCurve } from "@/lib/graph/curve-editor";
import type { Curve } from "@/lib/graph/types";
import { shadeOf } from "@/lib/grapher/project/colors";
import { DEFAULT_STYLE, isConcealed, newExpression, nextColor, type Expression, type Item } from "@/lib/grapher/project/model";
import type { Session } from "@/lib/grapher/runtime/session";
import { mathClient } from "@/lib/math/client";
import { createPlot } from "@/lib/math/plot";
import type { MathJson } from "@/lib/math/types";
import { Pad, shownIn, type QuickKeep } from "@/lib/sketch/pad";
import type { Candidate } from "@/lib/sketch/reconstruct";
import { steps } from "@/lib/store";
import { showToast } from "@/lib/store/ui";
import { PlaneEditor, type PlaneEditing } from "@/components/editing/plane-editing";
import { SketchPanel, type Make } from "@/components/editing/sketch-panel";
import { NOTHING_TO_MAKE, makesOf } from "@/components/editing/use-creation";
import { LiveEquation } from "@/components/graph/live-equation";
import { useGraph, useSession } from "./context";
import { redoHere, undoHere } from "./undo";

const ACTIVITIES = ["navigate", "manipulate", "draw", "create"] as const;
/** The f(x) of f(x) = x². A curve that is pulled about keeps its name, since other lines may use it. */
const NAMED = /^\s*([a-zA-Z](?:_(?:\w|\{\w+\}))?(?:\\left)?\(x(?:\\right)?\))\s*=/;
const unnamed = (latex: string): string => latex.replace(NAMED, "y=");
const named = (latex: string, before: string): string => {
  const name = NAMED.exec(before)?.[1];
  return name !== undefined && latex.startsWith("y=") ? `${name}${latex.slice(1)}` : latex;
};
/** The shapes know angles in radians only. */
const TURNS = /\\(?:arc|operatorname\{(?:arc|a))?(?:sin|cos|tan|sec|csc|cot)/;

const isExpression = (item: Item): item is Expression => item.type === "expression";
function visibleIn(items: readonly Item[]): Expression[] {
  return items.filter((item): item is Expression => isExpression(item) && item.latex.trim() !== "" && !isConcealed(items, item));
}

/** What the maths engine reads each equation as, which is asked only while curves can be taken hold of. */
function useRead(blockId: string, wanted: readonly string[]): { json: Readonly<Record<string, MathJson | null>>; know(found: Record<string, MathJson>): void } {
  const [json, setJson] = useState<Record<string, MathJson | null>>({});
  useEffect(() => {
    let isGone = false;
    for (const latex of wanted) {
      if (latex in json) continue;
      void mathClient.request(`${blockId}:shape:${latex}`, "parse", { latex }).then((parsed) => {
        const isDrawn = parsed.status === "parsed" && createPlot(parsed.json).status === "plot";
        if (!isGone) setJson((now) => (latex in now ? now : { ...now, [latex]: isDrawn ? parsed.json : null }));
      });
    }
    return () => {
      isGone = true;
    };
  }, [blockId, wanted, json]);
  const [know] = useState(() => (found: Record<string, MathJson>) => setJson((now) => ({ ...now, ...found })));
  return { json, know };
}

/** Curves that were drawn, in the colours they would get. */
function linesFor(session: Session, curves: readonly Candidate[]): Expression[] {
  const { items } = session.store;
  const blank = items.find((item) => isExpression(item) && item.latex.trim() === "");
  return curves.reduce<Expression[]>((all, { latex }) => [...all, newExpression({ latex, color: nextColor([...items, ...all], blank?.id ?? null) })], []);
}

/**
 * Everything on a flat graph that can be changed on the graph itself. Dragging
 * a curve and drawing one both end in a line’s LaTeX and nothing else, so what
 * is made by hand is the same as what is typed.
 */
function useCurveEditing(blockId: string, session: Session, isActive: boolean): { curves: Curve[]; editing: PlaneEditing } {
  const items = useGraph((s) => s.graph.items);
  const theme = useGraph((s) => s.graph.settings.theme);
  const isDegrees = useGraph((s) => s.graph.settings.isDegrees);
  const lines = useMemo(() => (isActive ? visibleIn(items) : []), [items, isActive]);
  const wanted = useMemo(() => lines.map((line) => unnamed(line.latex)).filter((latex) => !isDegrees || !TURNS.test(latex)), [lines, isDegrees]);
  const { json, know } = useRead(blockId, wanted);

  const [{ editor, pad, makes, solids, isPut, history }] = useState(() => {
    const { store } = session;
    const history: History = {
      undo: () => undoHere(session, blockId),
      redo: () => redoHere(session, blockId),
      canUndo: () => store.api.getState().past.length > 0,
      canRedo: () => store.api.getState().future.length > 0,
      subscribe: (listener) => store.api.subscribe(listener),
    };
    const change = (label: string, make: () => void) => steps.change(blockId, label, make);
    const editor = new CurveEditor((id, latex, label) => change(label, () => store.update<Expression>(id, (item) => ({ latex: named(latex, item.latex) }))));
    /** The lines that the last drawing became: what each says, by its name. */
    let put = new Map<string, string>();
    const isPut = () => put.size > 0 && [...put].every(([id, latex]) => store.items.some((item) => item.id === id && isExpression(item) && item.latex === latex));
    const add = (curves: Candidate[], isAgain: boolean) => {
      know(Object.fromEntries(curves.map((c) => [c.latex, c.json])));
      const before = new Set(put.keys());
      const isChange = isAgain && isPut() && before.size === curves.length;
      const label = isAgain ? "Drawing read another way" : curves.length === 1 ? "Curve drawn" : `${curves.length} curves drawn`;
      if (isChange) {
        put = new Map([...before].map((id, i) => [id, curves[i]!.latex]));
        change(label, () => store.rewrite((all) => all.map((item) => (put.has(item.id) && isExpression(item) ? { ...item, latex: put.get(item.id)! } : item))));
      } else {
        const made = linesFor(session, curves);
        change(label, () => store.rewrite((all) => {
          const kept = isAgain ? all.filter((item) => !before.has(item.id)) : [...all];
          const blank = kept.findIndex((item) => isExpression(item) && item.latex.trim() === "");
          return blank < 0 ? [...kept, ...made] : kept.toSpliced(blank, 1, ...made);
        }));
        put = new Map(made.map((item) => [item.id, item.latex]));
      }
      const last = [...put.keys()].at(-1) ?? null;
      editor.select(last);
      store.select(last);
    };
    const quick: QuickKeep = {
      isOn: () => useEditing.getState().activity !== "create",
      put: add,
      takeBack: () => change("Drawing taken back", () => store.rewrite((all) => all.filter((item) => !put.has(item.id)))),
    };
    const makes = (): Make[] => [{ id: "adjust", name: "Adjust", hint: "Take hold of its points", make: () => { pad.clear(); chooseActivity("manipulate"); } }];
    const solids = (curves: Candidate[]) => makesOf(makingsFrom(curves), blockId, pad);
    let count = 0;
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
    return { editor, pad, makes, solids, isPut, history };
  });

  const { live, selectedId } = useStore(editor.store);
  const drawing = useStore(pad.store);

  // What was drawn may have been undone, changed or deleted since. Then there is nothing left to say about it.
  useEffect(() => {
    if (drawing.phase === "kept" && !isPut()) pad.clear();
  }, [drawing.phase, items, isPut, pad]);

  const editable = useMemo<EditableCurve[]>(
    () => lines.map((line) => ({ id: line.id, color: shadeOf(line.color, theme), latex: unnamed(line.latex), json: wanted.includes(unnamed(line.latex)) ? (json[unnamed(line.latex)] ?? null) : null })),
    [lines, wanted, json, theme],
  );
  useEffect(() => editor.update(editable), [editor, editable]);

  // The curve on the graph follows the hand, and the page hears of it once it is let go.
  const heldId = live?.isHeld ? live.id : null;
  const heldLatex = live?.isHeld ? live.latex : null;
  useEffect(() => {
    const item = heldId === null ? undefined : session.store.item(heldId);
    if (heldId !== null && heldLatex !== null && item && isExpression(item)) session.preview(heldId, named(heldLatex, item.latex));
  }, [session, heldId, heldLatex]);
  useEffect(() => (heldId === null ? undefined : () => session.preview(heldId, null)), [session, heldId]);

  // What was drawn and not decided about yet is shown as it was read.
  useEffect(() => {
    const shown = drawing.phase === "waiting" ? shownIn(drawing) : [];
    session.propose(linesFor(session, shown).map((line, i) => ({ ...line, id: `proposed-${i}`, style: { ...DEFAULT_STYLE, line: "dashed", opacity: 0.8 } })));
  }, [session, drawing]);
  useEffect(() => () => session.propose([]), [session]);

  const curves = useMemo<Curve[]>(
    () =>
      editable.flatMap(({ id, color, json: read }) => {
        const result = live?.id === id ? createPlot(live.shape.json) : read !== null ? createPlot(read) : null;
        return result?.status === "plot" ? [{ id, color, plot: result.plot }] : [];
      }),
    [editable, live],
  );

  const editing = useMemo<PlaneEditing>(
    () => ({
      activities: ACTIVITIES,
      handles: (viewport, size) => editor.handles(viewport, size),
      pad,
      history,
      panel: (activity) =>
        activity === "manipulate" ? <LiveEquation curves={editable} live={live} selectedId={selectedId} /> : activity === "navigate" ? null : activity === "create" ? (
          <SketchPanel pad={pad} makes={solids} hint="Draw an outline to raise, a profile to turn, or two closed outlines to blend." />
        ) : (
          <SketchPanel pad={pad} makes={makes} hint="Draw a curve to get its equation." />
        ),
    }),
    [editor, pad, makes, solids, history, editable, live, selectedId],
  );
  return { curves, editing };
}

/** Lets the curves of a flat graph be taken hold of, and new ones be drawn on it. */
export function HandEditing({ blockId, frame, padRef }: { blockId: string; frame: RefObject<HTMLElement | null>; padRef: RefObject<Pad | null> }) {
  const session = useSession();
  const isActive = useEditing((s) => s.activeId === blockId);
  const { curves, editing } = useCurveEditing(blockId, session, isActive);
  const [, drawAgain] = useReducer((n: number) => n + 1, 0);
  // Handles belong to places on the graph, so they move whenever it does.
  useEffect(() => (isActive ? session.onPaint(drawAgain) : undefined), [session, isActive]);
  useEffect(() => {
    padRef.current = editing.pad ?? null;
  }, [padRef, editing]);
  const [view] = useState(() => ({
    getViewport: () => {
      const { x, y } = session.view;
      return { xMin: x[0], xMax: x[1], yMin: y[0], yMax: y[1] };
    },
  }));
  return <PlaneEditor id={blockId} frame={frame} view={view} curves={curves} editing={editing} />;
}
