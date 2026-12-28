"use client";

import { ChevronLeft, ChevronRight, LoaderCircle, X } from "lucide-react";
import { useStore } from "zustand";
import { accuracyOf, formName } from "@/lib/sketch/describe";
import { isCutShort, shownIn, type Pad } from "@/lib/sketch/pad";
import type { Candidate } from "@/lib/sketch/reconstruct";
import { label as short } from "@/lib/visualisation/scene";
import { MathStatic } from "@/components/math/math-static";
import { HandPress } from "./hand-press";

const small = "inline-flex h-7 items-center justify-center rounded-md px-2.5 font-medium whitespace-nowrap disabled:opacity-40";
const QUIET = `${small} border border-line-strong hover:bg-panel-strong`;
const MAIN = `${small} bg-accent text-white hover:bg-[#2a62a6]`;
const MOST_SHOWN = 3;

/** Something that can be made of a drawing. The first is what a held fist means as well. */
export interface Make {
  id: string;
  name: string;
  hint?: string;
  make(curves: Candidate[]): void;
}

/** What has been drawn, what it was read as, and what to do with it. Small, since the graph behind it is what matters. */
export function SketchPanel({ pad, makes, axes = ["x", "y"], hint }: { pad: Pad; makes(curves: Candidate[]): Make[]; axes?: string[]; /** What to draw, shown until something is. */ hint?: string }) {
  const state = useStore(pad.store);
  const { phase, curves, chosen, isCut, problem, isMaking, isReverted } = state;
  if (phase === "none") return hint ? <p data-testid="sketch-hint" className="hud pointer-events-none absolute bottom-3 left-3 z-20 max-w-80 rounded-lg px-3 py-2 text-muted shadow-pop">{hint}</p> : null;
  // A drawing that is read by itself needs no buttons while it is being drawn.
  if ((phase === "inked" && pad.isQuick) || (phase === "working" && pad.state === "none")) return null;
  const shown = shownIn(state);
  const isRead = phase === "waiting" || phase === "kept";
  const made = isRead ? makes(shown) : [];
  /** The curves that would go on past where they were drawn. */
  const endless = curves.map((found, i) => found[chosen[i] ?? 0]).filter((found) => found?.drawn);
  const isShort = endless.length > 0 && endless.every((found) => isCutShort(found!, isCut));
  return (
    <section
      aria-label="Drawing"
      data-testid="sketch-panel"
      data-phase={phase}
      className={`hud absolute bottom-3 left-3 z-20 max-h-[calc(100%-1.5rem)] max-w-[calc(100%-5rem)] space-y-2.5 overflow-y-auto rounded-lg p-3 shadow-pop ${phase === "kept" ? "w-76" : "w-84"}`}
      onPointerDown={(event) => event.stopPropagation()}
    >
      {phase === "working" && (
        <p role="status" className="flex items-center gap-2">
          <LoaderCircle size={14} aria-hidden className="animate-spin text-muted" /> Reading the drawing…
        </p>
      )}
      {phase === "inked" && (
        <>
          {problem && <p role="alert">{problem}</p>}
          <div className="flex flex-wrap gap-2">
            <HandPress name="finish" className={MAIN} onClick={() => pad.finish()}>Done drawing</HandPress>
            {isReverted && !problem && <HandPress name="as-drawn" title="Follow the drawing itself, without its tremble" className={QUIET} onClick={() => pad.finish("smooth")}>Keep as drawn</HandPress>}
            <HandPress name="back" className={QUIET} onClick={() => pad.back()}>Undo line</HandPress>
            <HandPress name="clear" className={QUIET} onClick={() => pad.clear()}>Clear</HandPress>
          </div>
        </>
      )}
      {isRead && (
        <>
          <div role="status" className="space-y-2.5">
            {shown.slice(0, MOST_SHOWN).map((candidate, i) => (
              <Reading key={i} index={i} candidate={candidate} choice={chosen[i] ?? 0} count={curves[i]!.length} axes={axes} onChoose={(next) => pad.choose(i, next)} onClose={phase === "kept" && i === 0 ? () => pad.clear() : undefined} />
            ))}
            {shown.length > MOST_SHOWN && <p className="text-muted">And {shown.length - MOST_SHOWN} more.</p>}
          </div>
          {endless.length > 0 && (
            <div className="flex gap-1 rounded-md border border-line p-0.5" role="group" aria-label="How much of the curve">
              {[false, true].map((cut) => (
                <HandPress key={String(cut)} name={cut ? "cut" : "whole"} aria-pressed={isShort === cut} className="h-6 flex-1 rounded px-2 text-muted hover:text-ink aria-pressed:bg-panel-strong aria-pressed:text-ink" onClick={() => pad.cut(cut)}>
                  {cut ? "Only where drawn" : "Whole curve"}
                </HandPress>
              ))}
            </div>
          )}
          {made.length === 0 && <p role="status">Nothing solid can be made of this. Draw one outline, a curve without gaps, or outlines that are all closed.</p>}
          {isMaking && (
            <p role="status" className="flex items-center gap-2">
              <LoaderCircle size={14} aria-hidden className="animate-spin text-muted" /> Making it…
            </p>
          )}
          <div className={`flex flex-wrap gap-2 ${isMaking ? "hidden" : ""}`}>
            {made.map(({ id, name, hint, make }, i) => (
              <HandPress key={id} name={`make-${id}`} title={hint} className={i === 0 && phase === "waiting" ? MAIN : QUIET} onClick={() => make(shown)}>
                {name}
              </HandPress>
            ))}
            <HandPress name="original" title="Go back to the line as you drew it" className={QUIET} onClick={() => pad.revert()}>Original</HandPress>
            {phase === "waiting" && <HandPress name="discard" className={QUIET} onClick={() => pad.clear()}>Discard</HandPress>}
          </div>
        </>
      )}
    </section>
  );
}

function Reading({ index, candidate, choice, count, axes, onChoose, onClose }: { index: number; candidate: Candidate; choice: number; count: number; axes: string[]; onChoose(next: number): void; onClose?(): void }) {
  const { name, latex, parameters } = candidate;
  const step = "flex size-6 items-center justify-center rounded text-muted hover:bg-panel-strong hover:text-ink";
  return (
    <div className="space-y-1 not-first:border-t not-first:border-line not-first:pt-2.5">
      <div className="flex items-center gap-1">
        <h3 className="min-w-0 flex-1 truncate text-[13px] font-medium" data-testid="reading-name">{name}</h3>
        {count > 1 && (
          <>
            <HandPress name={`previous-${index}`} aria-label="Previous reading" className={step} onClick={() => onChoose(choice - 1)}><ChevronLeft size={14} /></HandPress>
            <span className="text-muted tabular-nums">{choice + 1} of {count}</span>
            <HandPress name={`next-${index}`} aria-label="Next reading" className={step} onClick={() => onChoose(choice + 1)}><ChevronRight size={14} /></HandPress>
          </>
        )}
        {onClose && <HandPress name="done-with" aria-label="Close" className={step} onClick={onClose}><X size={14} /></HandPress>}
      </div>
      <div className="max-h-28 overflow-auto py-0.5 text-[15px]" data-testid="reading-equation"><MathStatic latex={latex} /></div>
      <p className="text-muted">
        {formName(candidate).replace("x and y", axes.join(" and "))}
        {parameters.length > 0 && `: ${parameters.map((p) => `${p.symbol} = ${short(p.value)}`).join(", ")}`}
      </p>
      <p className="text-muted" data-testid="reading-accuracy">{accuracyOf(candidate)}</p>
    </div>
  );
}
