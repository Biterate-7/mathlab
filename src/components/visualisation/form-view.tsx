"use client";

import { Plus, X } from "lucide-react";
import { useEffect, useMemo, useRef } from "react";
import { FigurePanel } from "@/components/hands/figure-panel";
import type { SpaceEditing } from "@/components/hands/space-hands";
import { useCreation } from "@/components/hands/use-creation";
import { WholePanel } from "@/components/hands/whole-panel";
import { MathField, type MathFieldHandle } from "@/components/math/math-field";
import { MathStatic } from "@/components/math/math-static";
import { useMath } from "@/components/math/use-math";
import { IconButton } from "@/components/ui/button";
import { focusNeighbour, removeBlock } from "@/lib/block-actions";
import type { Measure } from "@/lib/form/build";
import { equationOf, onlyNames, pathName } from "@/lib/form/equation";
import { pathLatex } from "@/lib/form/from-drawing";
import { unsuitedTo } from "@/lib/form/read";
import { heldPath } from "@/lib/form/shape";
import { MOST_PATHS, SIZE, type Form } from "@/lib/notebook/figures";
import { canWrite } from "@/lib/math/formula";
import { formScene } from "@/lib/space/form-scene";
import { IN_PLACE } from "@/lib/space/placement";
import type { Thing } from "@/lib/space/placing";
import type { FormPath } from "@/lib/form/read";
import { placementNote, placementRows, wholeForm } from "@/lib/visualisation/whole";
import { registerFocus } from "@/lib/store/ui";
import { formHandles, gatherForm, type FormChange } from "@/lib/visualisation/form-handles";
import { label as short } from "@/lib/visualisation/scene";
import { Choice, Fact, NumberBox, Options, Problem, Slider, Toggle, Transport } from "./controls";
import { SpaceViewport } from "./space-viewport";
import { useChange, usePlacing, type FigureViewProps } from "./use-figure";

const ACTIVITIES = ["navigate", "grab", "rotate", "manipulate", "draw", "create"] as const;
const patchOf = (change: FormChange) => change.patch;
const MADE: Record<Form["made"], string> = { curve: "Curve", tube: "Tube", extrude: "Raised", revolve: "Turned", blend: "Blended" };

const madeOf = (figure: Form, paths: FormPath[]) => [
  { name: MADE[figure.made], latex: equationOf(figure, paths, "panel").latex },
  ...(figure.made === "curve" && !onlyNames(figure, paths, "panel") ? [] : figure.paths.slice(0, 3).map((latex, i) => ({ name: pathName(figure.made, i, figure.paths.length), latex }))),
];

/** A shape made from paths: a curve in space, a tube, or a solid from an outline or a profile. */
export function FormView({ block, figure, live, playing, update, play, pause }: FigureViewProps<"form">) {
  const { made, paths, height, radius, axis } = figure;
  const { result, pending } = useMath(block.id, "paths", { latex: paths });
  const field = useRef<MathFieldHandle>(null);
  useEffect(() => registerFocus(block.id, (edge) => field.current?.focus(edge)), [block.id]);

  const { change, now } = useChange<FormChange, "form">(block.id, patchOf, pending);
  const creation = useCreation(block.id);
  const read = now?.paths ?? (result?.status === "done" ? result.value : null);
  const unsuited = read && unsuitedTo(made, read);
  // While paths are being read there may for a moment be more or fewer of them than there were.
  const isDrawn = read !== null && !unsuited;
  const shown = useMemo<Form>(() => (now ? { ...live, ...now.patch } : live), [live, now]);
  const drawn = useMemo(() => (isDrawn ? formScene(shown, read) : null), [shown, read, isDrawn]);
  const equation = useMemo(() => (isDrawn ? equationOf(shown, read) : null), [shown, read, isDrawn]);
  const placing = usePlacing(block.id, drawn);
  const thing = useMemo<Thing | null>(
    () =>
      drawn && read
        ? { placement: shown.placement ?? IN_PLACE, mesh: drawn.scene.whole, grows: read.every((path) => path.parts.every(canWrite)), settle: (lying, label) => change.make(label, wholeForm(shown, read, lying)) }
        : null,
    [change, drawn, shown, read],
  );
  const editing = useMemo<SpaceEditing | undefined>(
    () =>
      drawn && equation && read && thing
        ? {
            activities: ACTIVITIES,
            whole: { placing, thing },
            handles: (sight) => (shown.paths.length === read.length ? formHandles(shown, read, drawn.built.mesh, sight.within(shown.placement), change.hold) : []),
            gather: (sight, hands) => gatherForm(shown, read, sight.within(shown.placement), hands, change.hold),
            paper: creation.paper,
            panel: (activity) =>
              activity === "manipulate" ? (
                <FigurePanel
                  rows={[
                    ...madeOf(shown, read),
                    ...drawn.built.measures.map((m) => ({ name: m.name, text: `≈ ${short(m.value, 5)}` })),
                  ]}
                  note={drawn.built.note}
                />
              ) : activity === "grab" || activity === "rotate" ? (
                <WholePanel
                  placing={placing}
                  thing={thing}
                  rows={(lying) => {
                    const { patch, paths } = wholeForm(shown, read, lying);
                    return [...madeOf({ ...shown, ...patch }, paths), ...placementRows(lying, { isTurnedUp: made === "revolve" })];
                  }}
                  onReturn={() => change.make("Shape put back", { patch: { placement: null }, paths: read })}
                />
              ) : (
                creation.panel(activity)
              ),
          }
        : undefined,
    [change, creation, placing, thing, drawn, equation, read, shown, made],
  );

  const isFlat = result?.status === "done" && result.value.every((path) => path.parts.length === 2);
  const options = (paths.length > 1 ? ["blend"] : isFlat || made === "extrude" || made === "revolve" ? ["curve", "tube", "extrude", "revolve"] : ["curve", "tube"]) as Form["made"][];
  const addOutline = () => {
    if (result?.status !== "done") return;
    // A smaller one above it, so that there is something to see at once.
    const last = result.value.at(-1)!;
    update({ made: "blend", paths: [...paths, pathLatex(heldPath(last, [1, 1]).scale(0.6))] });
  };
  const removeOutline = (i: number) => {
    const left = paths.toSpliced(i, 1);
    update({ paths: left, ...(left.length === 1 ? { made: "extrude" as const } : {}) });
  };
  const sizes = made === "extrude" || made === "blend" ? { label: "Height", value: height, set: (v: number) => update({ height: v }) } : made === "tube" ? { label: "Radius", value: radius, set: (v: number) => update({ radius: v }) } : null;

  return (
    <>
      <div className="space-y-1 px-4 py-1.5 text-[17px]">
        {paths.map((path, i) => (
          // Outlines have no identity but their place.
          <div key={i} className="flex items-center gap-2">
            <MathField
              ref={i === 0 ? field : undefined}
              label={paths.length > 1 ? `Outline ${i + 1}` : "Path"}
              placeholder="Path, such as (\cos t,\sin t)"
              className="min-w-44 flex-1"
              value={path}
              onChange={(latex) => update({ paths: paths.with(i, latex) })}
              onRemove={() => (paths.length > 1 ? removeOutline(i) : removeBlock(block.id))}
              onLeave={(direction) => focusNeighbour(block.id, direction)}
            />
            {paths.length > 1 && (
              <IconButton label={`Remove outline ${i + 1}`} onClick={() => removeOutline(i)}>
                <X size={14} />
              </IconButton>
            )}
          </div>
        ))}
      </div>
      {result?.status === "issue" && <Problem issue={result.issue} />}
      {unsuited && <Problem issue={unsuited} />}
      <div data-pending={pending} className="border-t border-line" style={{ height: block.content.height }}>
        {drawn ? (
          <SpaceViewport id={block.id} scene={drawn.scene} camera={figure.camera} label="Drawn shape in three dimensions" onCameraChange={(camera) => update({ camera })} editing={editing} />
        ) : (
          <p className="p-4 text-muted">{pending ? "Working…" : ""}</p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line px-3 py-1.5">
        {options.length > 1 && <Choice label="Made into" value={made} options={options.map((value) => ({ value, label: MADE[value] }))} onChange={(next) => update({ made: next })} />}
        {isFlat && paths.length < MOST_PATHS && (
          <button type="button" className="flex h-7 items-center gap-1 rounded px-1.5 text-muted hover:bg-panel hover:text-ink" onClick={addOutline}>
            <Plus size={14} aria-hidden /> Add an outline
          </button>
        )}
        {sizes && (
          <>
            <Slider label={sizes.label} value={sizes.value} min={Math.min(0.05, sizes.value)} max={Math.max(made === "tube" ? 2 : 10, sizes.value)} step={0.05} onChange={(v) => sizes.set(Number(v.toPrecision(6)))} />
            <NumberBox label={`${sizes.label} value`} value={sizes.value} min={SIZE.min} max={SIZE.max} onChange={sizes.set} />
          </>
        )}
        {made === "revolve" && (
          <>
            <Choice label="Axis" value={axis} options={[{ value: "x", label: "About x" }, { value: "y", label: "About y" }]} onChange={(next) => update({ axis: next })} />
            <Transport playing={playing} playLabel="Turn the profile" onPlay={play} onPause={pause} />
            <Slider label="Angle turned" text="Turn" value={live.angle} min={0} max={360} step={1} describe={(d) => `${Math.round(d)} degrees`} onChange={(angle) => update({ angle })} />
            <span className="w-9 text-muted tabular-nums">{Math.round(live.angle)}°</span>
          </>
        )}
        <span className="ml-auto">
          <Options label="3D settings">
            <Toggle label="Axes" checked={figure.showAxes} onChange={(showAxes) => update({ showAxes })} />
            <Toggle label="Grid" checked={figure.showGrid} onChange={(showGrid) => update({ showGrid })} />
            <Toggle label="Lines on the surface" checked={figure.showEdges} onChange={(showEdges) => update({ showEdges })} />
          </Options>
        </span>
      </div>
      {drawn && equation && <Findings latex={equation.latex} where={equation.where} note={[drawn.built.note, placementNote(figure.placement, { isTurnedUp: made === "revolve" })].filter(Boolean).join(" ") || null} measures={drawn.built.measures} />}
    </>
  );
}

function Findings({ latex, where, note, measures }: { latex: string; where: string | null; note: string | null; measures: Measure[] }) {
  return (
    <dl aria-label="Results" className="space-y-1.5 rounded-b-[5px] border-t border-line bg-panel px-4 py-2.5">
      <Fact name="Equation">
        <span className="overflow-x-auto"><MathStatic latex={latex} /></span>
      </Fact>
      {measures.map((m) => (
        <Fact key={m.name} name={m.name} hint="Added up in small pieces, so it is not exact.">
          <MathStatic latex={`${m.symbol}\\approx ${Number(m.value.toPrecision(6))}`} />
        </Fact>
      ))}
      {where && <p className="text-[13px] text-muted">{where}</p>}
      {note && <p className="text-[13px] text-muted">{note}</p>}
    </dl>
  );
}
