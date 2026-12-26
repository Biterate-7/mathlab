"use client";

import { useEffect, useMemo, useRef } from "react";
import { focusNeighbour, removeBlock } from "@/lib/block-actions";
import { registerFocus } from "@/lib/store/ui";
import { label as short } from "@/lib/visualisation/scene";
import { readSurface } from "@/lib/visualisation/figure-scenes";
import { surfaceScene } from "@/lib/space/space-scene";
import { MathField, type MathFieldHandle } from "@/components/math/math-field";
import { useMath } from "@/components/math/use-math";
import { NumberBox, Options, Parameters, Problem, Toggle } from "./controls";
import { SpaceViewport } from "./space-viewport";
import type { FigureViewProps } from "./use-figure";

export function SurfaceView({ block, figure, live, update }: FigureViewProps<"surface">) {
  const { result, pending } = useMath(block.id, "parse", { latex: figure.expression });
  const field = useRef<MathFieldHandle>(null);
  useEffect(() => registerFocus(block.id, (edge) => field.current?.focus(edge)), [block.id]);

  const { expression, parameters, xRange, yRange, showAxes, showGrid, showEdges } = live;
  const read = useMemo(() => result && readSurface(result, parameters), [result, parameters]);
  // Turning the picture doesn't build the surface again.
  const drawn = useMemo(
    () => (read?.status === "done" ? surfaceScene({ kind: "surface", expression, xRange, yRange, parameters, showAxes, showGrid, showEdges, camera: null }, read.f) : null),
    [read, expression, xRange, yRange, parameters, showAxes, showGrid, showEdges],
  );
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
        </Options>
      </div>
      {read?.status === "done" && <Parameters names={read.parameters} values={parameters} onChange={(next) => update({ parameters: next })} />}
      {read?.status === "issue" && <Problem issue={read.issue} />}
      {read?.status === "done" && !drawn && <p className="px-4 py-2 text-muted">The function has no values in this range.</p>}
      <div data-pending={pending} className="border-t border-line" style={{ height: block.content.height }}>
        {drawn && <SpaceViewport id={block.id} scene={drawn.scene} camera={figure.camera} label="Surface in three dimensions" onCameraChange={(camera) => update({ camera })} />}
      </div>
      {drawn && (
        <p className="rounded-b-[5px] border-t border-line bg-panel px-4 py-2 text-muted" aria-label="Results">
          Heights sampled here run from {short(drawn.facts.low)} to {short(drawn.facts.high)}.
          {drawn.facts.cropped && " Much taller parts are cut off."}
          {drawn.facts.stretch !== 1 && ` Heights are drawn at ${short(drawn.facts.stretch)} times their size, and the axis shows the true values.`}
        </p>
      )}
    </>
  );
}
