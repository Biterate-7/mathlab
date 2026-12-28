"use client";

import { useEffect, useMemo, useRef } from "react";
import type { SpaceEditing } from "@/components/hands/space-hands";
import { useCreation } from "@/components/hands/use-creation";
import { WholePanel } from "@/components/hands/whole-panel";
import { FigurePanel, measured } from "@/components/hands/figure-panel";
import { focusNeighbour, removeBlock } from "@/lib/block-actions";
import type { RevolutionResult, RevolutionValue } from "@/lib/math/area";
import { formulaOf, readIntegral } from "@/lib/notebook/figure-definitions";
import { gatherRevolution, quickRevolution, revolutionHandles, type RevolutionChange, type Turned } from "@/lib/visualisation/revolution-handles";
import { registerFocus } from "@/lib/store/ui";
import type { Revolution } from "@/lib/notebook/figures";
import { functionOf } from "@/lib/visualisation/area-layers";
import { regionScene } from "@/lib/visualisation/figure-scenes";
import { regionWithoutArea } from "@/lib/visualisation/profile";
import { label as short } from "@/lib/visualisation/scene";
import { IN_PLACE, type Lying } from "@/lib/space/placement";
import type { Thing } from "@/lib/space/placing";
import { revolutionScene, sliceAt } from "@/lib/space/space-scene";
import { canWrite } from "@/lib/math/formula";
import { placementNote, placementRows, wholeRevolution } from "@/lib/visualisation/whole";
import { MathField, type MathFieldHandle } from "@/components/math/math-field";
import { MathStatic } from "@/components/math/math-static";
import { useMath } from "@/components/math/use-math";
import { Choice, Fact, Options, Parameters, Problem, Slider, Toggle, Transport, Value, useWidth } from "./controls";
import { SceneSvg } from "./scene-svg";
import { SpaceViewport } from "./space-viewport";
import { useChange, usePlacing, type FigureViewProps } from "./use-figure";

const ACTIVITIES = ["navigate", "grab", "rotate", "manipulate", "draw", "create"] as const;
const patchOf = (change: RevolutionChange) => change.patch;

/** The region to turn if the engine had no time for its volume. Turned about the y-axis it can’t lie on both sides of it. */
function roughly(result: RevolutionResult | null, { from, to, axis }: Revolution): Turned | null {
  const region = regionWithoutArea(result, from, to);
  if (!region) return null;
  const [low, high] = [Math.min(region.low, region.high), Math.max(region.low, region.high)];
  return axis === "y" && low < 0 && high > 0 ? null : { ...region, low, high };
}

export function RevolutionView({ block, figure, live, playing, update, play, pause }: FigureViewProps<"revolution">) {
  const { expression, from, to, axis, parameters } = figure;
  const values = parameters.map(({ symbol, value }) => ({ symbol, value }));
  const { result, pending } = useMath(block.id, "revolution", { expression, from, to, axis, parameters: values });
  const field = useRef<MathFieldHandle>(null);
  useEffect(() => registerFocus(block.id, (edge) => field.current?.focus(edge)), [block.id]);

  const value = result?.status === "done" ? result.value : null;
  const curve = value ?? (result?.status === "issue" ? result.curve : null);
  const { change, now, isHeld } = useChange<RevolutionChange, "revolution">(block.id, patchOf, pending);
  const creation = useCreation(block.id);
  // What is drawn: the saved figure, or what the hand has made of it so far.
  const shown = useMemo(() => (now ? { ...live, ...now.patch } : live), [live, now]);
  const rough = useMemo(() => roughly(result, figure), [result, figure]);
  const region = now?.region ?? value ?? rough;
  const scene = useMemo(() => region && revolutionScene(shown, region), [shown, region]);
  const placing = usePlacing(block.id, scene);
  const thing = useMemo<Thing | null>(
    () => (scene && region ? { placement: shown.placement ?? IN_PLACE, mesh: scene.whole, grows: canWrite(region.json), settle: (lying, label) => change.make(label, wholeRevolution(shown, region, lying)) } : null),
    [change, scene, shown, region],
  );
  const editing = useMemo<SpaceEditing | undefined>(
    () =>
      region && thing
        ? {
            activities: ACTIVITIES,
            whole: { placing, thing },
            handles: (sight) => revolutionHandles(shown, region, sight.within(shown.placement), change.hold),
            gather: (sight, hands) => gatherRevolution(shown, region, sight.within(shown.placement), hands, change.hold),
            paper: creation.paper,
            panel: (activity) =>
              activity === "manipulate" ? (
                <Made figure={shown} region={region} value={isHeld || pending ? null : value} />
              ) : activity === "grab" || activity === "rotate" ? (
                <WholePanel placing={placing} thing={thing} rows={(lying) => rowsOf(shown, region, lying)} onReturn={() => change.make("Solid put back", { patch: { placement: null }, region })} />
              ) : (
                creation.panel(activity)
              ),
          }
        : undefined,
    [change, creation, placing, thing, shown, region, value, isHeld, pending],
  );
  const setExpression = (latex: string) => {
    const parts = readIntegral(latex);
    update(parts ?? { expression: latex });
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 px-4 py-1.5 text-[19px]">
        <MathField
          ref={field}
          label="Function"
          placeholder="Function, such as \sqrt{x}"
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
      <div data-pending={pending} className="flex flex-col border-t border-line @2xl:flex-row">
        {value && <Region figure={live} value={value} height={block.content.height} />}
        <div className="min-w-0 @2xl:flex-1" style={{ height: block.content.height }}>
          {scene ? (
            <SpaceViewport id={block.id} scene={scene} camera={figure.camera} label={`Solid made by turning the region about the ${axis}-axis`} onCameraChange={(camera) => update({ camera })} editing={editing} />
          ) : (
            <p className="p-4 text-muted">{pending ? "Working…" : ""}</p>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line px-3 py-1.5">
        <Choice label="Axis" value={axis} options={[{ value: "x", label: "About x" }, { value: "y", label: "About y" }]} onChange={(next) => update({ axis: next })} />
        <Transport playing={playing} playLabel="Turn the region" onPlay={play} onPause={pause} />
        <Slider label="Angle turned" text="Turn" value={live.angle} min={0} max={360} step={1} describe={(d) => `${Math.round(d)} degrees`} onChange={(angle) => update({ angle })} />
        <span className="w-9 text-muted tabular-nums">{Math.round(live.angle)}°</span>
        {figure.slice !== null && (
          <Slider label="Position of the slice" text="Slice" value={figure.slice} min={0} max={1} step={0.005} describe={(s) => (value ? `${value.variable} = ${short(value.low + (value.high - value.low) * s)}` : String(s))} onChange={(slice) => update({ slice })} />
        )}
        <span className="ml-auto">
          <Options label="3D settings">
            <Toggle label="Slice" checked={figure.slice !== null} onChange={(on) => update({ slice: on ? 0.5 : null })} />
            <Toggle label="Axes" checked={figure.showAxes} onChange={(showAxes) => update({ showAxes })} />
            <Toggle label="Grid" checked={figure.showGrid} onChange={(showGrid) => update({ showGrid })} />
            <Toggle label="Lines on the surface" checked={figure.showEdges} onChange={(showEdges) => update({ showEdges })} />
          </Options>
        </span>
      </div>
      {value && <Findings figure={figure} value={value} />}
    </>
  );
}

/** The flat region, next to the solid it makes, with the same slice marked on both. */
function Region({ figure, value, height }: { figure: Revolution; value: RevolutionValue; height: number }) {
  const [measure, width] = useWidth();
  const scene = useMemo(() => width > 0 && regionScene(value, sliceAt(figure, value.low, value.high), width, Math.min(height, Math.round(width * 0.95))), [value, figure, width, height]);
  return (
    <div ref={measure} className="flex shrink-0 items-center border-line @max-2xl:border-b @2xl:w-2/5 @2xl:border-r">
      {scene && <SceneSvg scene={scene} />}
    </div>
  );
}

function Findings({ figure, value }: { figure: Revolution; value: RevolutionValue }) {
  const f = useMemo(() => functionOf(value), [value]);
  const x = sliceAt(figure, value.low, value.high);
  const y = x === null ? null : Math.abs(f(x));
  return (
    <dl aria-label="Results" className="space-y-1.5 rounded-b-[5px] border-t border-line bg-panel px-4 py-2.5">
      <Fact name="Volume" hint={value.volume.check.how}>
        <MathStatic latex={`V=${value.integral}`} />
        {value.volume.exact && <span className="font-serif text-muted">=</span>}
        <Value value={value.volume} />
      </Fact>
      <Fact name="Area of the region">
        <Value value={value.region} />
      </Fact>
      {x !== null && y !== null && Number.isFinite(y) && (
        <Fact name={<>Slice at <i className="font-serif">{value.variable}</i> = {short(x)}</>}>
          <span className="text-[14px]">
            {figure.axis === "x" ? `disc of radius ${short(y)}, area ${short(Math.PI * y * y, 6)}` : `shell of radius ${short(Math.abs(x))} and height ${short(y)}, area ${short(2 * Math.PI * Math.abs(x) * y, 6)}`}
          </span>
        </Fact>
      )}
      <p className="text-[13px] text-muted">{value.method}</p>
      {placementNote(figure.placement, UPWARDS) && <p className="text-[13px] text-muted">{placementNote(figure.placement, UPWARDS)}</p>}
      {figure.angle < 360 && <p className="text-[13px] text-muted">The volume is for the whole turn. {Math.round(figure.angle)}° of it is drawn.</p>}
    </dl>
  );
}

/** The region is flat, with y upwards. */
const UPWARDS = { isTurnedUp: true };
const madeOf = (figure: Revolution, { variable }: Turned) => [
  { name: "Curve", latex: `y=${formulaOf(figure.expression)}` },
  { name: "Region", latex: `${figure.from}\\le ${variable}\\le ${figure.to}` },
];
function rowsOf(figure: Revolution, region: Turned, lying: Lying) {
  const change = wholeRevolution(figure, region, lying);
  return [...madeOf({ ...figure, ...change.patch }, change.region), ...placementRows(lying, UPWARDS)];
}

/** What the solid is made of and measures at this moment. The exact volume takes its place once it has been worked out. */
function Made({ figure, region, value }: { figure: Revolution; region: Turned; value: RevolutionValue | null }) {
  const { json, variable, low, high } = region;
  const quick = useMemo(() => quickRevolution({ json, variable, low, high }, figure.axis), [json, variable, low, high, figure.axis]);
  const x = sliceAt(figure, low, high);
  const y = x === null ? null : Math.abs(functionOf({ json, variable, parameters: [], latex: "" })(x));
  return (
    <FigurePanel
      rows={[
        ...madeOf(figure, region),
        { name: "Turned", text: `${Math.round(figure.angle)}° about the ${figure.axis}-axis` },
        value ? { name: "Volume", latex: measured("V", value.volume) } : { name: "Volume", text: `≈ ${short(quick.volume, 5)}` },
        ...(x !== null && y !== null && Number.isFinite(y)
          ? [{
              name: "Slice",
              text: `${variable} = ${short(x)}: ${figure.axis === "x" ? `disc of radius ${short(y)}, area ${short(Math.PI * y * y, 5)}` : `shell of radius ${short(Math.abs(x))} and height ${short(y)}, area ${short(2 * Math.PI * Math.abs(x) * y, 5)}`}`,
            }]
          : []),
      ]}
    />
  );
}
