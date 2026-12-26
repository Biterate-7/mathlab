"use client";

import { useEffect, useMemo, useRef } from "react";
import { focusNeighbour, removeBlock } from "@/lib/block-actions";
import type { RevolutionValue } from "@/lib/math/area";
import { readIntegral } from "@/lib/notebook/figure-definitions";
import { registerFocus } from "@/lib/store/ui";
import type { Revolution } from "@/lib/notebook/figures";
import { functionOf } from "@/lib/visualisation/area-layers";
import { regionScene } from "@/lib/visualisation/figure-scenes";
import { label as short } from "@/lib/visualisation/scene";
import { revolutionScene, sliceAt } from "@/lib/space/space-scene";
import { MathField, type MathFieldHandle } from "@/components/math/math-field";
import { MathStatic } from "@/components/math/math-static";
import { useMath } from "@/components/math/use-math";
import { Choice, Fact, Options, Parameters, Problem, Slider, Toggle, Transport, Value, useWidth } from "./controls";
import { SceneSvg } from "./scene-svg";
import { SpaceViewport } from "./space-viewport";
import type { FigureViewProps } from "./use-figure";

export function RevolutionView({ block, figure, live, playing, update, play, pause }: FigureViewProps<"revolution">) {
  const { expression, from, to, axis, parameters } = figure;
  const values = parameters.map(({ symbol, value }) => ({ symbol, value }));
  const { result, pending } = useMath(block.id, "revolution", { expression, from, to, axis, parameters: values });
  const field = useRef<MathFieldHandle>(null);
  useEffect(() => registerFocus(block.id, (edge) => field.current?.focus(edge)), [block.id]);

  const value = result?.status === "done" ? result.value : null;
  const curve = value ?? (result?.status === "issue" ? result.curve : null);
  const scene = useMemo(() => value && revolutionScene(live, value), [live, value]);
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
            <SpaceViewport id={block.id} scene={scene} camera={figure.camera} label={`Solid made by turning the region about the ${axis}-axis`} onCameraChange={(camera) => update({ camera })} />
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
      {figure.angle < 360 && <p className="text-[13px] text-muted">The volume is for the whole turn. {Math.round(figure.angle)}° of it is drawn.</p>}
    </dl>
  );
}
