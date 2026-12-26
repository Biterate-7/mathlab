"use client";

import { useEffect, useMemo, useRef } from "react";
import { DIMENSIONS, equationOf, sectionArea, topOf } from "@/lib/math/solids";
import { SHAPES, SIZE, type Shape, type Vector } from "@/lib/notebook/figures";
import { registerFocus } from "@/lib/store/ui";
import { label as short } from "@/lib/visualisation/scene";
import { solidScene } from "@/lib/space/space-scene";
import { MathStatic } from "@/components/math/math-static";
import { useMath } from "@/components/math/use-math";
import { Fact, NumberBox, Options, Problem, Select, Slider, Toggle, Transport, Value } from "./controls";
import { SpaceViewport } from "./space-viewport";
import type { FigureViewProps } from "./use-figure";

const SHAPE_NAMES: Record<Shape, string> = { cube: "Cube", cuboid: "Cuboid", sphere: "Sphere", cylinder: "Cylinder", cone: "Cone", plane: "Plane" };

export function SolidView({ block, figure, live, playing, update, play, pause }: FigureViewProps<"solid">) {
  const { shape, radius, height, width, length, section } = figure;
  const { result, pending } = useMath(block.id, "solid", { shape, radius, height, width, length, section });
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => registerFocus(block.id, () => root.current?.querySelector<HTMLElement>("select, input")?.focus()), [block.id]);

  const scene = useMemo(() => solidScene(live), [live]);
  const value = result?.status === "done" ? result.value : null;
  const top = topOf(figure);
  const equation = equationOf(figure);
  const setSize = (key: string, next: number) => {
    const resized = { ...figure, [key]: next };
    // The cut keeps its place in proportion when the solid grows or shrinks.
    update({ [key]: next, ...(section === null || top === 0 ? {} : { section: Number(((section / top) * topOf(resized)).toPrecision(6)) }) });
  };
  const setPart = (key: "position" | "rotation", i: number, next: number) => update({ [key]: figure[key].with(i, next) as Vector });

  return (
    <div ref={root}>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-2">
        <Select
          label="Shape"
          value={shape}
          options={SHAPES.map((s) => ({ value: s, label: SHAPE_NAMES[s] }))}
          onChange={(next) => update({ shape: next, section: section === null || next === "plane" ? null : topOf({ ...figure, shape: next }) / 2 })}
        />
        {DIMENSIONS[shape].map(({ key, label, symbol }) => (
          <span key={key} className="flex items-center gap-2">
            <Slider
              label={label}
              text={<>{label} <i className="font-serif text-[15px]">{symbol}</i></>}
              value={figure[key]}
              min={Math.min(0.1, figure[key])}
              max={Math.max(10, figure[key])}
              step={0.1}
              onChange={(next) => setSize(key, Number(next.toPrecision(6)))}
            />
            <NumberBox label={`${label} value`} value={figure[key]} min={SIZE.min} max={SIZE.max} onChange={(next) => setSize(key, next)} />
          </span>
        ))}
        <span className="ml-auto">
          <Options label="3D settings">
            <Toggle label="Axes" checked={figure.showAxes} onChange={(showAxes) => update({ showAxes })} />
            <Toggle label="Grid" checked={figure.showGrid} onChange={(showGrid) => update({ showGrid })} />
            <Toggle label="Lines on the surface" checked={figure.showEdges} onChange={(showEdges) => update({ showEdges })} />
            {(["position", "rotation"] as const).map((key) => (
              <fieldset key={key} className="border-t border-line pt-2.5">
                <legend className="float-left mb-1.5 w-full">{key === "position" ? "Position of the centre" : "Rotation in degrees"}</legend>
                <span className="flex gap-3">
                  {["x", "y", "z"].map((axis, i) => (
                    <label key={axis} className="flex items-center gap-1.5">
                      <i className="font-serif">{axis}</i>
                      <NumberBox label={`${key === "position" ? "Position" : "Rotation"} ${axis}`} className="w-14" value={figure[key][i]!} min={key === "position" ? -1000 : -360} max={key === "position" ? 1000 : 360} onChange={(next) => setPart(key, i, next)} />
                    </label>
                  ))}
                </span>
              </fieldset>
            ))}
          </Options>
        </span>
      </div>
      <div className="border-t border-line" style={{ height: block.content.height }}>
        <SpaceViewport id={block.id} scene={scene} camera={figure.camera} label={`${SHAPE_NAMES[shape]} in three dimensions`} onCameraChange={(camera) => update({ camera })} />
      </div>
      {shape !== "plane" && (
        <div className="flex min-h-10 flex-wrap items-center gap-x-4 gap-y-1 border-t border-line px-4 py-1.5">
          <Toggle label="Cross-section" checked={section !== null} onChange={(on) => update({ section: on ? top / 2 : null })} />
          {section !== null && (
            <>
              <Transport playing={playing} playLabel="Sweep the cut upwards" onPlay={play} onPause={pause} />
              <Slider label="Height of the cut" text="Height above base" value={live.section ?? 0} min={0} max={top} step={top / 200} onChange={(next) => update({ section: Number(next.toPrecision(4)) })} />
              <NumberBox label="Cut height value" value={Number((live.section ?? 0).toPrecision(4))} min={0} max={top} onChange={(next) => update({ section: next })} />
            </>
          )}
        </div>
      )}
      {result?.status === "issue" && <Problem issue={result.issue} />}
      {value && (
        <dl aria-label="Results" data-pending={pending} className={`space-y-1.5 rounded-b-[5px] border-t border-line bg-panel px-4 py-2.5 ${pending ? "opacity-60" : ""}`}>
          {value.measurements.map((m) => (
            <Fact key={m.name} name={m.name} hint={m.check.how}>
              <MathStatic latex={`${m.symbol}=${m.formula}`} display />
              {m.exact && <span className="font-serif text-muted">=</span>}
              <Value value={m} />
            </Fact>
          ))}
          {equation && (
            <Fact name="Equation">
              <MathStatic latex={equation} />
            </Fact>
          )}
          {value.section && live.section !== null && (
            <Fact name={`${value.section.shape} cut`}>
              {playing ? (
                <>
                  <span className="text-[14px] text-muted">area</span>
                  <span className="font-serif text-muted">≈</span>
                  {short(sectionArea(live, live.section), 6)}
                </>
              ) : (
                <>
                  <MathStatic latex={`A=${value.section.formula}`} display />
                  {value.section.exact && <span className="font-serif text-muted">=</span>}
                  <Value value={value.section} />
                </>
              )}
            </Fact>
          )}
        </dl>
      )}
    </div>
  );
}
