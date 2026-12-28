"use client";

import { useEffect, useMemo, useRef } from "react";
import type { Activity } from "@/lib/hands/engine";
import { FigurePanel } from "@/components/hands/figure-panel";
import { HandPress } from "@/components/hands/hand-press";
import type { SpaceEditing } from "@/components/hands/space-hands";
import { useCreation } from "@/components/hands/use-creation";
import { WholePanel } from "@/components/hands/whole-panel";
import { focusNeighbour, removeBlock } from "@/lib/block-actions";
import { registerFocus } from "@/lib/store/ui";
import { label as short } from "@/lib/visualisation/scene";
import { compile } from "@/lib/math/compile";
import { canWrite, latexOf } from "@/lib/math/formula";
import type { MathJson } from "@/lib/math/types";
import { formulaOf } from "@/lib/notebook/figure-definitions";
import type { Surface } from "@/lib/notebook/figures";
import { substituted } from "@/lib/shape/read";
import { readSurface } from "@/lib/visualisation/figure-scenes";
import { gatherSurface, surfaceHandles, type SurfaceChange } from "@/lib/visualisation/surface-handles";
import { IN_PLACE } from "@/lib/space/placement";
import type { Thing } from "@/lib/space/placing";
import { surfaceScene } from "@/lib/space/space-scene";
import { placementNote, placementRows, wholeSurface } from "@/lib/visualisation/whole";
import { MathStatic } from "@/components/math/math-static";
import { MathField, type MathFieldHandle } from "@/components/math/math-field";
import { useMath } from "@/components/math/use-math";
import { Choice, NumberBox, Options, Parameters, Problem, Slider, Toggle } from "./controls";
import { SpaceViewport } from "./space-viewport";
import { useChange, usePlacing, type FigureViewProps } from "./use-figure";

const ACTIVITIES = ["navigate", "grab", "rotate", "manipulate", "draw", "create"] as const;
/** For a surface with parts that can’t be written as an equation again. */
const WITHOUT_HANDLES = ["navigate", "grab", "rotate", "draw", "create"] as const;
const patchOf = (change: SurfaceChange) => change.patch;
type Slice = NonNullable<Surface["slice"]>;
const SLICES = [{ value: "none", label: "None" }, { value: "x", label: "Across x" }, { value: "y", label: "Across y" }, { value: "z", label: "Level" }] as const;

export function SurfaceView({ block, figure, live, update }: FigureViewProps<"surface">) {
  const { result, pending } = useMath(block.id, "parse", { latex: figure.expression });
  const field = useRef<MathFieldHandle>(null);
  useEffect(() => registerFocus(block.id, (edge) => field.current?.focus(edge)), [block.id]);

  const { parameters } = live;
  const read = useMemo(() => result && readSurface(result, parameters), [result, parameters]);
  const { change, now } = useChange<SurfaceChange, "surface">(block.id, patchOf, pending);
  const { xRange, yRange, slice, placement, expression, showAxes, showGrid, showEdges } = { ...live, ...now?.patch };
  const json = now?.json ?? (read?.status === "done" ? read.json : null);
  // Turning the picture doesn't build the surface again.
  const shown = useMemo<Surface>(
    () => ({ kind: "surface", expression, xRange, yRange, slice, placement, parameters, showAxes, showGrid, showEdges, camera: null }),
    [expression, xRange, yRange, slice, placement, parameters, showAxes, showGrid, showEdges],
  );
  const drawn = useMemo(() => (json === null ? null : surfaceScene(shown, compile(json, ["x", "y"]), now?.stretch)), [json, now?.stretch, shown]);
  const [low, high] = drawn ? [drawn.facts.low, drawn.facts.high] : [0, 0];
  const sliceBy = (axis: (typeof SLICES)[number]["value"]) => {
    const [least, most] = axis === "x" ? xRange : axis === "y" ? yRange : [low, high];
    const middle = Number(((least + most) / 2).toPrecision(3));
    update({ slice: axis === "none" ? null : { axis, at: middle } });
  };
  const creation = useCreation(block.id);
  const placing = usePlacing(block.id, drawn);
  const thing = useMemo<Thing | null>(() => {
    if (!drawn || json === null) return null;
    const { stretch } = drawn.facts;
    return { placement: shown.placement ?? IN_PLACE, mesh: drawn.scene.whole, grows: canWrite(json), settle: (lying, label) => change.make(label, wholeSurface(shown, { json, stretch }, lying)) };
  }, [change, drawn, shown, json]);
  const editing = useMemo<SpaceEditing | undefined>(() => {
    if (!drawn || !thing || json === null) return undefined;
    const now = { json, stretch: drawn.facts.stretch };
    const whole = (
      <WholePanel
        placing={placing}
        thing={thing}
        rows={(lying) => {
          const { patch } = wholeSurface(shown, now, lying);
          return [...madeOf({ ...shown, ...patch }), ...placementRows(lying, { stretch: now.stretch })];
        }}
        onReturn={() => change.make("Surface put back", { patch: { placement: null }, ...now })}
      />
    );
    const others = (activity: Activity) => (activity === "grab" || activity === "rotate" ? whole : creation.panel(activity));
    // A surface with something in it that can’t be written again is only looked at, moved, or drawn beside.
    if (!canWrite(json)) return { activities: WITHOUT_HANDLES, whole: { placing, thing }, paper: creation.paper, panel: others };
    const surface = { ...now, mesh: drawn.scene.whole };
    return {
      activities: ACTIVITIES,
      whole: { placing, thing },
      handles: (sight) => surfaceHandles(shown, surface, sight.within(shown.placement), change.hold),
      gather: (sight, hands) => gatherSurface(shown, surface, sight.within(shown.placement), hands, change.hold),
      paper: creation.paper,
      panel: (activity) =>
        activity !== "manipulate" ? others(activity) : (
          <FigurePanel
            rows={[
              ...madeOf(shown),
              ...(slice ? [{ name: "Slice", latex: sliceLatex(slice, json) }] : []),
            ]}
          >
            <SlicePresses axis={slice?.axis ?? "none"} onChange={(axis) => sliceRef.current(axis)} />
          </FigurePanel>
        ),
    };
  }, [change, creation, placing, thing, drawn, json, shown, slice]);
  const sliceRef = useRef(sliceBy);
  useEffect(() => {
    sliceRef.current = sliceBy;
  });
  const range = (key: "xRange" | "yRange", name: string) => (
    <span className="flex items-center gap-1.5 text-muted">
      <i className="font-serif text-[16px]">{name}</i>
      <NumberBox label={`${name} minimum`} className="w-14" value={figure[key][0]} min={-1000} max={1000} onChange={(low) => low < figure[key][1] && update({ [key]: [low, figure[key][1]] })} />
      to
      <NumberBox label={`${name} maximum`} className="w-14" value={figure[key][1]} min={-1000} max={1000} onChange={(high) => high > figure[key][0] && update({ [key]: [figure[key][0], high] })} />
    </span>
  );

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-1.5">
        <MathField
          ref={field}
          label="Function of x and y"
          placeholder="Function of x and y"
          className="min-w-44 flex-1 text-[19px]"
          value={expression}
          onChange={(next) => update({ expression: next })}
          onRemove={() => removeBlock(block.id)}
          onLeave={(direction) => focusNeighbour(block.id, direction)}
        />
        {range("xRange", "x")}
        {range("yRange", "y")}
        <Options label="3D settings">
          <Toggle label="Axes" checked={showAxes} onChange={(next) => update({ showAxes: next })} />
          <Toggle label="Grid" checked={showGrid} onChange={(next) => update({ showGrid: next })} />
          <Toggle label="Lines on the surface" checked={showEdges} onChange={(next) => update({ showEdges: next })} />
          <Choice label="Slice" value={slice?.axis ?? "none"} options={[...SLICES]} onChange={sliceBy} />
        </Options>
      </div>
      {read?.status === "done" && <Parameters names={read.parameters} values={parameters} onChange={(next) => update({ parameters: next })} />}
      {read?.status === "issue" && <Problem issue={read.issue} />}
      {read?.status === "done" && !drawn && <p className="px-4 py-2 text-muted">The function has no values in this range.</p>}
      <div data-pending={pending} className="border-t border-line" style={{ height: block.content.height }}>
        {drawn && <SpaceViewport id={block.id} scene={drawn.scene} camera={figure.camera} label="Surface in three dimensions" onCameraChange={(camera) => update({ camera })} editing={editing} />}
      </div>
      {drawn && slice && <SliceRow slice={slice} range={slice.axis === "x" ? xRange : slice.axis === "y" ? yRange : [low, high]} json={json!} onChange={(at) => update({ slice: { ...slice, at } })} />}
      {drawn && (
        <p className="rounded-b-[5px] border-t border-line bg-panel px-4 py-2 text-muted" aria-label="Results">
          Heights sampled here run from {short(drawn.facts.low)} to {short(drawn.facts.high)}.
          {placementNote(figure.placement, { stretch: drawn.facts.stretch }) && ` ${placementNote(figure.placement, { stretch: drawn.facts.stretch })}`}
          {drawn.facts.cropped && " Much taller parts are cut off."}
          {drawn.facts.stretch !== 1 && ` Heights are drawn at ${short(drawn.facts.stretch)} times their size, and the axis shows the true values.`}
        </p>
      )}
    </>
  );
}

const plain = (v: number) => short(v).replace("−", "-");
const madeOf = ({ expression, xRange, yRange }: Surface) => [
  { name: "Surface", latex: `z=${formulaOf(expression)}` },
  { name: "Drawn", latex: `${plain(xRange[0])}\\le x\\le ${plain(xRange[1])},\\quad ${plain(yRange[0])}\\le y\\le ${plain(yRange[1])}` },
];

/** The curve where a surface meets its slice, as an equation. */
function sliceLatex({ axis, at }: Slice, json: MathJson): string {
  const rounded = Number(at.toPrecision(6));
  if (axis === "z") return `${latexOf(json)}=${latexOf(rounded)}`;
  return `${axis}=${latexOf(rounded)},\\quad z=${latexOf(substituted(json, axis, rounded))}`;
}

function SliceRow({ slice, range, json, onChange }: { slice: Slice; range: readonly [number, number]; json: MathJson; onChange(at: number): void }) {
  return (
    <div className="flex min-h-10 flex-wrap items-center gap-x-4 gap-y-1 border-t border-line px-4 py-1.5">
      <Slider label="Position of the slice" text={<>Slice at <i className="font-serif text-[15px]">{slice.axis}</i></>} value={slice.at} min={range[0]} max={range[1]} step={(range[1] - range[0]) / 200 || 0.01} onChange={(at) => onChange(Number(at.toPrecision(4)))} />
      <NumberBox label="Slice value" value={Number(slice.at.toPrecision(6))} min={-1000} max={1000} onChange={onChange} />
      {canWrite(json) && <MathStatic latex={sliceLatex(slice, json)} />}
    </div>
  );
}

function SlicePresses({ axis, onChange }: { axis: (typeof SLICES)[number]["value"]; onChange(axis: (typeof SLICES)[number]["value"]): void }) {
  return (
    <div className="pointer-events-auto flex gap-1 rounded-md border border-line p-0.5" role="group" aria-label="Slice">
      {SLICES.map(({ value, label }) => (
        <HandPress key={value} name={`slice-${value}`} aria-pressed={axis === value} className="h-6 flex-1 rounded px-2 whitespace-nowrap text-muted hover:text-ink aria-pressed:bg-panel-strong aria-pressed:text-ink" onClick={() => onChange(value)}>
          {value === "none" ? "No slice" : label}
        </HandPress>
      ))}
    </div>
  );
}
