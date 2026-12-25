"use client";

import { useEffect, useMemo, useRef } from "react";
import { focusNeighbour, removeBlock } from "@/lib/block-actions";
import type { SeriesValue } from "@/lib/math/series";
import { MOST_TERMS, SPEED, type Summation } from "@/lib/notebook/figures";
import { readSum, sumLatex } from "@/lib/notebook/figure-definitions";
import { registerFocus } from "@/lib/store/ui";
import { progress, sumScene } from "@/lib/visualisation/sum-scene";
import { MathField, type MathFieldHandle } from "@/components/math/math-field";
import { MathStatic } from "@/components/math/math-static";
import { useMath } from "@/components/math/use-math";
import { Choice, Fact, NumberBox, Options, Problem, Slider, Toggle, Transport, Value, WithMath, useWidth } from "./controls";
import { SceneSvg } from "./scene-svg";
import type { FigureViewProps } from "./use-figure";

export function SummationView({ block, figure, live, playing, update, play, pause }: FigureViewProps<"summation">) {
  const { term, index, from, to, infinite } = figure;
  const { result, pending } = useMath(block.id, "series", { term, index, from, to, infinite });
  const [measure, width] = useWidth();
  const field = useRef<MathFieldHandle>(null);
  useEffect(() => registerFocus(block.id, (edge) => field.current?.focus(edge)), [block.id]);

  const value = result?.status === "done" ? result.value : null;
  // While a changed sum is worked out, the count belongs to the one still on screen.
  const count = value ? value.terms.length : to - from + 1;
  const shown = Math.min(live.shown ?? count, count);
  const { done } = progress(shown, count);
  const height = block.content.height;
  const scene = useMemo(
    () => value && width > 0 && sumScene({ value, view: live.view, index, shown, width, height }),
    [value, live.view, index, shown, width, height],
  );
  const setTerm = (latex: string) => {
    // Pasting a whole sum fills in the limits as well.
    const parts = readSum(latex);
    update(parts ? { ...parts, shown: null } : { term: latex, shown: null });
  };
  const setShown = (next: number) => update({ shown: next >= count ? null : Math.max(0, next) });

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-2">
        <div className="flex min-w-52 flex-1 items-center gap-2 text-[19px]">
          <span aria-hidden className="shrink-0">
            <MathStatic latex={`\\sum_{${index}=${from}}^{${infinite ? "\\infty" : to}}`} display />
          </span>
          <MathField
            ref={field}
            label="Term"
            placeholder="Term, such as k^2"
            className="min-w-24 flex-1"
            value={term}
            onChange={setTerm}
            onRemove={() => removeBlock(block.id)}
            onLeave={(direction) => focusNeighbour(block.id, direction)}
          />
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <label className="flex items-center gap-1.5 text-muted">
            <span className="font-serif text-[16px] italic">{index}</span> from
            <NumberBox label="Lower limit" whole className="w-14" value={from} min={-10_000} max={to} onChange={(next) => update({ from: Math.max(next, to - MOST_TERMS + 1), shown: null })} />
          </label>
          <label className="flex items-center gap-1.5 text-muted">
            to
            <NumberBox label="Upper limit" whole className="w-14" value={to} min={from} max={from + MOST_TERMS - 1} onChange={(next) => update({ to: next, shown: null })} />
          </label>
          <Slider label="Number of terms" text={null} value={to - from + 1} min={1} max={Math.max(50, to - from + 1)} step={1} onChange={(n) => update({ to: from + n - 1, shown: null })} />
          <Toggle label="Infinite" checked={infinite} onChange={(next) => update({ infinite: next, shown: null })} />
        </div>
      </div>
      {result?.status === "issue" && <Problem issue={result.issue} />}
      <div ref={measure} data-pending={pending} className={`border-t border-line ${pending && value ? "opacity-60" : ""}`} style={{ height }}>
        {scene && <SceneSvg scene={scene} />}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line px-3 py-1.5">
        <Transport
          playing={playing}
          playLabel="Add up the terms"
          onPlay={play}
          onPause={pause}
          onReset={() => update({ shown: 0 })}
          back={done > 0 ? () => setShown(done - 1) : null}
          forward={done < count ? () => setShown(done + 1) : null}
        />
        <Slider label="Terms added" text={null} value={done} min={0} max={count} step={1} describe={(n) => `${n} of ${count} terms`} onChange={setShown} />
        <span className="text-muted tabular-nums">
          {done} of {count} terms
        </span>
        <span className="ml-auto flex items-center gap-2">
          <Choice
            label="Show as"
            value={live.view === "geometric" && !value?.arrangement ? "terms" : live.view}
            options={[
              { value: "terms", label: "Terms" },
              { value: "partial-sums", label: "Running total" },
              ...(value?.arrangement ? [{ value: "geometric" as const, label: "Shapes" }] : []),
            ]}
            onChange={(view: Summation["view"]) => update({ view })}
          />
          <Options label="Animation settings">
            <Slider label="Speed" value={figure.speed} min={SPEED.min} max={SPEED.max} step={0.5} describe={(s) => `${s} terms a second`} onChange={(speed) => update({ speed })} />
            <p className="text-[13px] text-muted">{figure.speed} terms a second</p>
          </Options>
        </span>
      </div>
      {value && <Findings value={value} figure={figure} done={done} />}
    </>
  );
}

function Findings({ value, figure, done }: { value: SeriesValue; figure: Summation; done: number }) {
  const { index, from, infinite } = figure;
  const current = value.terms[done - 1];
  const partial = value.partial[done - 1];
  const { convergence, closedForm, total } = value;
  const upTo = value.terms.at(-1)!.k;
  return (
    <dl className="space-y-1.5 rounded-b-[5px] border-t border-line bg-panel px-4 py-2.5" aria-label="Results">
      <div className="flex flex-wrap gap-x-8 gap-y-1.5">
        <Fact name={<>Term <i className="font-serif">{index}</i> = {current ? current.k : "–"}</>}>{current ? <Value value={{ ...current, decimal: null }} /> : "none yet"}</Fact>
        <Fact name="Running total">{partial ? <Value value={{ ...partial, decimal: null }} /> : <MathStatic latex="0" />}</Fact>
      </div>
      <Fact name={infinite ? `Sum of the terms up to ${upTo}` : "Total"}>
        <MathStatic latex={`${sumLatex(figure, upTo)}`} />
        <span className="font-serif text-muted">{total.exact ? "=" : "≈"}</span>
        <MathStatic latex={total.latex} display />
        {total.exact && total.decimal && (
          <span className="flex items-baseline gap-1.5 text-muted">
            <span className="font-serif">≈</span>
            <MathStatic latex={total.decimal} />
          </span>
        )}
      </Fact>
      {closedForm && !infinite && (
        <Fact name="For any upper limit" hint="Holds for every whole number from the lower limit up">
          <MathStatic latex={`\\sum_{${index}=${from}}^{${closedForm.letter}}${figure.term.trim() ? sumLatex(figure).replace(/^\\sum_\{[^}]*\}\^\{[^}]*\}/, "") : ""}=${closedForm.latex}`} />
        </Fact>
      )}
      {convergence && (
        <div role="status" aria-label="Convergence">
          <p className="font-medium">
            {{ converges: "This series converges", diverges: "This series diverges", oscillates: "This series oscillates", unknown: "Whether this series converges isn’t settled here" }[convergence.verdict]}
            {convergence.limit && (
              <>
                {" to "}
                <span className="text-[17px]">
                  <MathStatic latex={`${convergence.limit.latex}\\approx ${Number(convergence.limit.value.toPrecision(7))}`} />
                </span>
              </>
            )}
          </p>
          <p className="mt-0.5 text-muted">
            <WithMath text={convergence.reason} />
            {convergence.test && <> Settled by: {convergence.test.charAt(0).toLowerCase() + convergence.test.slice(1)}.</>}
          </p>
          <p className="mt-0.5 text-[13px] text-muted">The drawing shows the first {value.terms.length} terms only. It illustrates the conclusion and isn’t what establishes it.</p>
        </div>
      )}
    </dl>
  );
}
