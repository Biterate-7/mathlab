"use client";

import { useEffect, useMemo, useRef, type KeyboardEvent, type PointerEvent } from "react";
import { FigurePanel, measured } from "@/components/hands/figure-panel";
import type { PlaneEditing } from "@/components/hands/plane-hands";
import { areaHandles, gatherArea, regionNow, type AreaChange } from "@/lib/visualisation/area-handles";
import { regionWithoutArea } from "@/lib/visualisation/profile";
import { focusNeighbour, removeBlock } from "@/lib/block-actions";
import type { GraphView, Region } from "@/lib/graph/types";
import { useActivity } from "@/lib/hands";
import type { AreaValue } from "@/lib/math/area";
import { SUM_METHODS, approximate, type SumMethod } from "@/lib/math/riemann";
import { formulaOf, readIntegral } from "@/lib/notebook/figure-definitions";
import { MOST_STRIPS, type AreaMethod } from "@/lib/notebook/figures";
import { DEFAULT_VIEWPORT, type Viewport } from "@/lib/notebook/viewport";
import { registerFocus } from "@/lib/store/ui";
import { curvesOf, functionOf, regionBetween, stripRegions, viewOf } from "@/lib/visualisation/area-layers";
import { label as short } from "@/lib/visualisation/scene";
import { GraphPlot } from "@/components/graph/graph-plot";
import { MathField, type MathFieldHandle } from "@/components/math/math-field";
import { MathStatic } from "@/components/math/math-static";
import { useMath } from "@/components/math/use-math";
import { Fact, NumberBox, Options, Parameters, Problem, Select, Slider, Toggle, Transport, Value } from "./controls";
import { useChange, type FigureViewProps } from "./use-figure";

export const METHODS: { value: AreaMethod; label: string }[] = [
  { value: "none", label: "Exact area" },
  { value: "left", label: "Left rectangles" },
  { value: "right", label: "Right rectangles" },
  { value: "midpoint", label: "Midpoint rectangles" },
  { value: "trapezium", label: "Trapeziums" },
];

const ACTIVITIES = ["navigate", "manipulate"] as const;
const patchOf = (change: AreaChange) => change.patch;

export function AreaView({ block, figure, live, playing, update, play, pause }: FigureViewProps<"area">) {
  const { expression, from, to, parameters } = figure;
  const values = parameters.map(({ symbol, value }) => ({ symbol, value }));
  const { result, pending } = useMath(block.id, "area", { expression, from, to, parameters: values });
  const field = useRef<MathFieldHandle>(null);
  const plot = useRef<GraphView | null>(null);
  useEffect(() => registerFocus(block.id, (edge) => field.current?.focus(edge)), [block.id]);

  const value = result?.status === "done" ? result.value : null;
  const curve = result?.status === "done" ? result.value : (result?.curve ?? null);
  const { change, now, isHeld } = useChange<AreaChange, "area">(block.id, patchOf, pending);
  // The region as it is drawn: the engine’s, or what the hand has made of it so far.
  const rough = useMemo(() => regionWithoutArea(result, from, to), [result, from, to]);
  const held = useMemo(() => { const region = now?.region ?? rough; return region && regionNow(region); }, [now, rough]);
  const drawn = held ?? curve;
  const f = useMemo(() => (drawn ? functionOf(drawn) : null), [drawn]);
  const { method, strips } = live;
  const region = held ?? value;
  const sum = useMemo(() => (f && region && method !== "none" ? approximate(f, region.low, region.high, strips, method) : null), [f, region, method, strips]);
  const regions = useMemo<Region[]>(
    () => (f && region ? [...regionBetween(f, region, method !== "none"), ...(sum ? stripRegions(sum.strips) : [])] : []),
    [f, region, method, sum],
  );
  const curves = useMemo(() => (f ? curvesOf(f, region) : []), [f, region]);
  const fitted = useMemo(() => (f && value ? viewOf(f, value.low, value.high) : DEFAULT_VIEWPORT), [f, value]);
  const display = useMemo(() => ({ showAxes: true, showGrid: figure.showGrid, showLabels: true, equalScale: false }), [figure.showGrid]);

  const setExpression = (latex: string) => {
    const parts = readIntegral(latex);
    update(parts ? { ...parts, viewport: null } : { expression: latex });
  };
  const comparing = method !== "none";
  // The limits are among the handles then, and a line down the graph would be in the way of the others.
  const isManipulated = useActivity(block.id) === "manipulate";
  const shown = useMemo(() => ({ expression, from, to, ...now?.patch }), [expression, from, to, now]);
  const editing = useMemo<PlaneEditing | undefined>(
    () =>
      region
        ? {
            activities: ACTIVITIES,
            handles: (viewport, size) => areaHandles(shown.expression, region, viewport, size, change.hold),
            gather: () => gatherArea(shown.expression, region, change.hold),
            panel: (activity) =>
              activity === "manipulate" && (
                <FigurePanel
                  rows={[
                    { name: "Curve", latex: `y=${formulaOf(shown.expression)}` },
                    { name: "Region", latex: `${shown.from}\\le ${region.variable}\\le ${shown.to}` },
                    held || isHeld || pending || !value ? { name: "Integral", text: `≈ ${short(held?.signed ?? value?.signed.value ?? 0, 5)}` } : { name: "Integral", latex: measured("\\int", value.signed) },
                    ...(sum ? [{ name: "Strips", text: `${strips}, adding up to ${short(sum.sum, 5)}` }] : []),
                  ]}
                />
              ),
          }
        : undefined,
    [change, region, shown, held, isHeld, pending, value, sum, strips],
  );

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 px-4 py-1.5 text-[19px]">
        <MathField
          ref={field}
          label="Function"
          placeholder="Function, such as x^2"
          className="min-w-44 flex-1"
          value={expression}
          onChange={setExpression}
          onRemove={() => removeBlock(block.id)}
          onLeave={(direction) => focusNeighbour(block.id, direction)}
        />
        <div className="flex items-center gap-2">
          <span className="text-[14px] text-muted">from</span>
          <MathField label="Lower limit" className="w-20 rounded border border-line-strong px-2 text-[16px]" value={from} onChange={(next) => update({ from: next })} />
          <span className="text-[14px] text-muted">to</span>
          <MathField label="Upper limit" className="w-20 rounded border border-line-strong px-2 text-[16px]" value={to} onChange={(next) => update({ to: next })} />
        </div>
      </div>
      {curve && <Parameters names={curve.parameters} values={parameters} onChange={(next) => update({ parameters: next })} />}
      {result?.status === "issue" && <Problem issue={result.issue} />}
      <div data-pending={pending} className="border-t border-line" style={{ height: block.content.height }}>
        <GraphPlot
          id={block.id}
          label={value ? `Region between the curve and the axis from ${short(value.low)} to ${short(value.high)}${sum ? `, with ${strips} strips` : ""}` : "Graph of the function"}
          curves={curves}
          regions={regions}
          viewport={figure.viewport ?? fitted}
          display={display}
          onViewportChange={(viewport) => update({ viewport })}
          onReset={() => update({ viewport: null })}
          viewRef={plot}
          editing={editing}
          overlay={value && !isManipulated ? (shown) => <Limits value={value} shown={shown} onChange={update} /> : undefined}
        />
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line px-3 py-1.5">
        <Select label="Method" value={figure.method} options={METHODS} onChange={(next) => update({ method: next })} />
        {comparing && (
          <>
            <Transport playing={playing} playLabel="Increase the number of strips" onPlay={play} onPause={pause} />
            <span className="flex items-center gap-2">
              <Slider label="Number of strips" text="Strips" value={strips} min={1} max={MOST_STRIPS} step={1} scale="log" onChange={(next) => update({ strips: next })} />
              <NumberBox label="Strips" whole value={strips} min={1} max={MOST_STRIPS} onChange={(next) => update({ strips: next })} />
            </span>
          </>
        )}
        <span className="ml-auto">
          <Options label="Graph settings">
            <Toggle label="Grid" checked={figure.showGrid} onChange={(showGrid) => update({ showGrid })} />
          </Options>
        </span>
      </div>
      {value && (
        <dl aria-label="Results" className="space-y-1.5 rounded-b-[5px] border-t border-line bg-panel px-4 py-2.5">
          <Fact name="Integral" hint={value.signed.check.how}>
            <MathStatic latex={value.integral} />
            {value.signed.exact && <span className="font-serif text-muted">=</span>}
            <Value value={value.signed} />
          </Fact>
          <Signs value={value} />
          {sum && f && <Comparison f={f} value={value} method={method as SumMethod} strips={strips} sum={sum} />}
          {value.notes.map((note) => (
            <p key={note} className="text-[13px] text-muted">{note}</p>
          ))}
        </dl>
      )}
    </>
  );
}

/** Says how signed and geometric area differ, only when they do. */
function Signs({ value }: { value: AreaValue }) {
  const { signed, geometric, crossings } = value;
  const differ = Math.abs(signed.value - geometric.value) > 1e-9 * (1 + geometric.value);
  if (!differ) return null;
  return (
    <>
      <Fact name="Total area">
        <Value value={geometric} />
      </Fact>
      <p className="text-[13px] text-muted">
        {value.high < value.low
          ? "The limits run from right to left, which changes the sign of the integral. "
          : "The integral counts area below the axis (red) as negative. The total area counts all of it as positive. "}
        {crossings.length > 0 && crossings.length <= 6 && (
          <>
            The curve meets the axis at{" "}
            {crossings.map((c, i) => (
              <span key={c.value}>
                {i > 0 && (i === crossings.length - 1 ? " and " : ", ")}
                <MathStatic latex={c.latex} />
              </span>
            ))}
            .
          </>
        )}
      </p>
    </>
  );
}

function Comparison({ f, value, method, strips, sum }: { f: (x: number) => number; value: AreaValue; method: SumMethod; strips: number; sum: ReturnType<typeof approximate> }) {
  const { low, high, signed } = value;
  const rows = useMemo(() => SUM_METHODS.map((m) => ({ method: m, ...approximate(f, low, high, strips, m) })), [f, low, high, strips]);
  const name = (m: SumMethod) => METHODS.find((o) => o.value === m)!.label;
  if (sum.gap !== null) {
    return <p className="text-danger">The function has no value at {short(sum.gap)}, where one of these strips needs its height.</p>;
  }
  return (
    <>
      <Fact name={`${strips} ${strips === 1 ? "strip" : "strips"}`}>
        <span className="font-serif text-muted">≈</span>
        <span data-testid="approximation">{short(sum.sum, 8)}</span>
        <span className="text-[14px] text-muted">off by {short(Math.abs(sum.sum - signed.value), 3)}</span>
      </Fact>
      <details>
        <summary className="cursor-pointer text-[13px] text-muted hover:text-ink">Compare the methods with {strips} {strips === 1 ? "strip" : "strips"}</summary>
        <table className="mt-1.5 text-[13px] tabular-nums">
          <thead>
            <tr className="text-left text-muted">
              <th className="pr-6 font-normal">Method</th>
              <th className="pr-6 text-right font-normal">Sum</th>
              <th className="text-right font-normal">Difference from the integral</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.method} className={row.method === method ? "font-medium" : ""}>
                <th scope="row" className="pr-6 text-left font-[inherit]">{name(row.method)}</th>
                <td className="pr-6 text-right">{row.gap === null ? short(row.sum, 8) : "undefined"}</td>
                <td className="text-right">{row.gap === null ? short(row.sum - signed.value, 3) : "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  );
}

/** Handles on the graph that move the limits. */
function Limits({ value, shown, onChange }: { value: AreaValue; shown: Viewport; onChange(patch: { from?: string; to?: string }): void }) {
  const span = shown.xMax - shown.xMin;
  // Lands on round numbers a person could have typed.
  const step = 10 ** Math.floor(Math.log10(span / 40));
  const set = (key: "from" | "to", x: number) => onChange({ [key]: String(Number((Math.round(x / step) * step).toPrecision(10))) });
  return (["from", "to"] as const).map((key) => {
    const at = key === "from" ? value.low : value.high;
    const left = ((at - shown.xMin) / span) * 100;
    if (left < 0 || left > 100) return null;
    return (
      <div
        key={key}
        role="slider"
        tabIndex={0}
        aria-label={key === "from" ? "Move the lower limit" : "Move the upper limit"}
        aria-valuenow={at}
        aria-valuemin={shown.xMin}
        aria-valuemax={shown.xMax}
        className="group/limit absolute inset-y-0 z-10 w-4 -translate-x-1/2 cursor-ew-resize touch-none"
        style={{ left: `${left}%` }}
        onPointerDown={(e: PointerEvent<HTMLDivElement>) => {
          e.stopPropagation();
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          e.stopPropagation();
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
          const box = e.currentTarget.parentElement!.getBoundingClientRect();
          set(key, shown.xMin + ((e.clientX - box.left) / box.width) * span);
        }}
        onKeyDown={(e: KeyboardEvent) => {
          const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
          if (!by || e.altKey) return;
          e.preventDefault();
          e.stopPropagation();
          set(key, at + by * step * (e.shiftKey ? 10 : 1));
        }}
      >
        <span className="absolute inset-y-0 left-1/2 w-px bg-ink/45 group-hover/limit:bg-accent group-focus/limit:bg-accent" />
        <span className="absolute bottom-2 left-1/2 h-5 w-2 -translate-x-1/2 rounded-sm border border-ink/45 bg-canvas group-hover/limit:border-accent" />
      </div>
    );
  });
}
