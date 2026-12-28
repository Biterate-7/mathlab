"use client";

import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { FigurePanel, measured } from "@/components/hands/figure-panel";
import { HandPress } from "@/components/hands/hand-press";
import type { SpaceEditing } from "@/components/hands/space-hands";
import { useCreation } from "@/components/hands/use-creation";
import { WholePanel } from "@/components/hands/whole-panel";
import { DIMENSIONS, equationOf, sectionArea, topOf } from "@/lib/math/solids";
import { SHAPES, SIZE, type Shape, type Solid, type Vector } from "@/lib/notebook/figures";
import { registerFocus } from "@/lib/store/ui";
import { label as short } from "@/lib/visualisation/scene";
import { fromAngles, type Lying } from "@/lib/space/placement";
import type { Thing } from "@/lib/space/placing";
import { solidScene } from "@/lib/space/space-scene";
import type { SolidValue } from "@/lib/math/solids";
import { gatherSolid, quickSolid, solidHandles, type SolidChange } from "@/lib/visualisation/solid-handles";
import { placementRows, wholeSolid } from "@/lib/visualisation/whole";
import { MathStatic } from "@/components/math/math-static";
import { useMath } from "@/components/math/use-math";
import { Fact, NumberBox, Options, Problem, Select, Slider, Toggle, Transport, Value } from "./controls";
import { SpaceViewport } from "./space-viewport";
import { useChange, usePlacing, type FigureViewProps } from "./use-figure";

const SHAPE_NAMES: Record<Shape, string> = { cube: "Cube", cuboid: "Cuboid", sphere: "Sphere", cylinder: "Cylinder", cone: "Cone", plane: "Plane" };

const ACTIVITIES = ["navigate", "grab", "rotate", "manipulate", "draw", "create"] as const;
const patchOf = (change: SolidChange) => change;

export function SolidView({ block, figure, live, playing, update, play, pause }: FigureViewProps<"solid">) {
  const { shape, radius, height, width, length, section } = figure;
  const { result, pending } = useMath(block.id, "solid", { shape, radius, height, width, length, section });
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => registerFocus(block.id, () => root.current?.querySelector<HTMLElement>("select, input")?.focus()), [block.id]);

  const value = result?.status === "done" ? result.value : null;
  const { change, now, isHeld } = useChange<SolidChange, "solid">(block.id, patchOf, pending);
  const creation = useCreation(block.id);
  const shown = useMemo<Solid>(() => (now ? { ...live, ...now } : live), [live, now]);
  const scene = useMemo(() => solidScene(shown), [shown]);
  const placing = usePlacing(block.id, scene);
  const thing = useMemo<Thing>(
    () => ({ placement: { position: shown.position, turn: fromAngles(shown.rotation) }, mesh: scene.whole, grows: true, settle: (lying, label) => change.make(label, wholeSolid(shown, lying)) }),
    [change, scene, shown],
  );
  const editing = useMemo<SpaceEditing>(
    () => ({
      activities: ACTIVITIES,
      whole: { placing, thing },
      handles: (sight) => solidHandles(shown, sight, change.hold),
      gather: (sight, hands) => gatherSolid(shown, sight, hands, change.hold),
      paper: creation.paper,
      panel: (activity) =>
        activity === "grab" || activity === "rotate" ? (
          <WholePanel placing={placing} thing={thing} rows={(lying) => rowsOf({ ...shown, ...wholeSolid(shown, lying) }, lying)} onReturn={() => change.make("Solid put back", { position: [0, 0, 0], rotation: [0, 0, 0] })} />
        ) : activity !== "manipulate" ? creation.panel(activity) : (
          <Made solid={shown} value={isHeld || pending ? null : value}>
            {shown.shape !== "plane" && (
              <HandPress name="cut-across" aria-pressed={shown.section !== null} className="pointer-events-auto h-6 rounded-md border border-line px-2 text-muted hover:text-ink aria-pressed:bg-panel-strong aria-pressed:text-ink" onClick={() => update({ section: shown.section === null ? topOf(shown) / 2 : null })}>
                {shown.section === null ? "Cut across it" : "Take the cut away"}
              </HandPress>
            )}
          </Made>
        ),
    }),
    [change, creation, placing, thing, shown, value, isHeld, pending, update],
  );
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
        <SpaceViewport id={block.id} scene={scene} camera={figure.camera} label={`${SHAPE_NAMES[shape]} in three dimensions`} onCameraChange={(camera) => update({ camera })} editing={editing} />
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

const sizesOf = (solid: Solid) => ({ name: SHAPE_NAMES[solid.shape], text: DIMENSIONS[solid.shape].map(({ key, symbol }) => `${symbol} = ${short(solid[key])}`).join(", ") });
/** Its equation says where it is too, unless it is turned out of line with the axes. */
function rowsOf(solid: Solid, lying: Lying) {
  const equation = equationOf(solid);
  const [, turned] = placementRows(lying);
  return [sizesOf(solid), ...(equation ? [{ name: "Equation", latex: equation }] : []), { name: "Centre", text: `(${lying.position.map((v) => short(v)).join(", ")})` }, turned!];
}

/** What the solid measures at this moment. The exact values take their place once they have been worked out. */
function Made({ solid, value, children }: { solid: Solid; value: SolidValue | null; children: ReactNode }) {
  const quick = quickSolid(solid);
  const equation = equationOf(solid);
  const written = (name: string, rough: number) => {
    const found = value?.measurements.find((m) => m.name === name);
    return found ? { name, latex: measured(found.symbol, found) } : { name, text: `≈ ${short(rough, 5)}` };
  };
  return (
    <FigurePanel
      rows={[
        sizesOf(solid),
        ...(equation ? [{ name: "Equation", latex: equation }] : []),
        ...(quick.volume === null ? [written("Area", quick.surface)] : [written("Volume", quick.volume), written("Surface area", quick.surface)]),
        ...(solid.section === null ? [] : [{ name: "Cut", text: `${short(solid.section)} above the base, area ${short(sectionArea(solid, solid.section), 5)}` }]),
      ]}
    >
      {children}
    </FigurePanel>
  );
}
