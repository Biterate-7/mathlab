"use client";

import { ArrowDownToLine, ArrowUpToLine, ChevronRight, Copy, Eye, EyeOff, Group, Lock, LockOpen, SquareEqual, Trash2, Ungroup, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { comparisonText, upper } from "@/lib/diagram/compare";
import { findIn, relationText, shortName, titleOf } from "@/lib/diagram/describe";
import { styleOf } from "@/lib/diagram/draw";
import { boundsOfAll } from "@/lib/diagram/edit";
import { PANEL, WIDE, type Editor } from "@/lib/diagram/editor";
import { angleKind, describe, measuresOf, valueLatex, type Measure } from "@/lib/diagram/measure";
import { boundBy, idIn, isModel, sideIn, type Diagram, type DiagramObject, type ObjectOf, type Parts } from "@/lib/diagram/model";
import { areaEquation } from "@/lib/diagram/models";
import { rounded } from "@/lib/diagram/numbers";
import { lineAt, type Resolved } from "@/lib/diagram/resolve";
import { isClosed } from "@/lib/diagram/shade";
import { calculationWith, canCalculateWith } from "@/lib/diagram/values";
import { modeOf, useStage } from "@/lib/graph/stage";
import { insertAfter } from "@/lib/block-actions";
import type { NewBlock } from "@/lib/notebook/factory";
import { focusBlock, showToast } from "@/lib/store/ui";
import { MathStatic } from "@/components/math/math-static";
import { Button, IconButton } from "@/components/ui/button";
import { Select, Slider, Toggle } from "@/components/visualisation/controls";
import { ModelSettings } from "./model-settings";
import { SizeBox } from "./size-box";
import { PatternChoice, Swatches, WidthChoice } from "./style-controls";
import { useEditorState, type Shown } from "./use-editor";

/** What can be read and changed about whatever is chosen. Only what applies to it is there. */
export function Properties({ blockId, editor, diagram, shown, onDone }: { blockId: string; editor: Editor; diagram: Diagram; shown: Shown; onDone(): void }) {
  const selection = useEditorState(editor, (s) => s.selection);
  const [choice, setOpen] = useState<boolean | null>(null);
  // On a narrow drawing it would cover nearly everything, so there it starts closed.
  const isOpen = choice ?? editor.size.width >= WIDE;
  const [placed, setPlaced] = useState({ of: "", isLeft: false });
  const { parts, resolved } = shown;
  const refs = selection.filter((ref) => resolved.get(idIn(ref)));
  const objects = refs.map((ref) => findIn(parts, idIn(ref))!);
  const [first] = objects;
  if (!first) return null;
  // It goes to the side with more room when something else is chosen, and stays there while that is moved about.
  const of = refs.join();
  if (placed.of !== of) setPlaced({ of, isLeft: isOnTheRight(editor, shown, refs) });
  const title = refs.length === 1 ? headingOf(parts, refs[0]!) : `${refs.length} things chosen`;
  return (
    <section aria-label="Properties" className={`elevated absolute top-2.5 flex w-64 ${placed.isLeft ? "left-2.5 max-h-[calc(100%-4rem)]" : "right-2.5 max-h-[calc(100%-1.25rem)]"} flex-col overflow-hidden rounded-md border border-line bg-canvas text-[13px] shadow-sm`}>
      <header className="flex h-9 shrink-0 items-center gap-1 border-b border-line pr-1.5 pl-3">
        <h3 className="min-w-0 flex-1 truncate font-medium">{title}</h3>
        <IconButton label={isOpen ? "Hide the properties" : "Show the properties"} aria-expanded={isOpen} className="size-6" onClick={() => setOpen(!isOpen)}>
          <ChevronRight size={14} className={`transition-transform ${isOpen ? "rotate-90" : ""}`} />
        </IconButton>
      </header>
      {isOpen && (
        <div className="min-h-0 divide-y divide-line overflow-y-auto overscroll-contain">
          {refs.length === 1 ? <One blockId={blockId} editor={editor} diagram={diagram} parts={parts} resolved={resolved} object={first} side={sideIn(refs[0]!)} /> : <Several editor={editor} parts={parts} resolved={resolved} refs={refs} />}
          {refs.every((ref) => sideIn(ref) === null) && <Look key={refs.join()} editor={editor} objects={objects} resolved={resolved} />}
          <Arrange editor={editor} objects={objects} isSide={refs.length === 1 && sideIn(refs[0]!) !== null} onDone={onDone} />
        </div>
      )}
    </section>
  );
}

/** Whether the panel would cover what is chosen if it were on the right, and not if it were on the left. */
function isOnTheRight(editor: Editor, { resolved, view }: Shown, refs: readonly string[]): boolean {
  const box = boundsOfAll(resolved, refs.map(idIn));
  if (!box) return false;
  const { width } = editor.size;
  const x = (at: number) => width / 2 + (at - view.x) * view.scale;
  return x(box.right) > width - PANEL && width - x(box.right) < x(box.left);
}

function headingOf(parts: Parts, ref: string): string {
  const object = findIn(parts, idIn(ref))!;
  return sideIn(ref) === null ? upper(titleOf(parts, object)) : upper(`${shortName(parts, ref)} of ${titleOf(parts, object)}`);
}

const Section = ({ label, children }: { label?: string; children: ReactNode }) => (
  <div role="group" aria-label={label} className="space-y-2 px-3 py-2.5">
    {label && <h4 className="text-xs font-medium text-muted">{label}</h4>}
    {children}
  </div>
);
const Row = ({ name, children }: { name: ReactNode; children: ReactNode }) => (
  <div className="flex min-h-7 items-center justify-between gap-2">
    <span className="min-w-0 truncate text-muted">{name}</span>
    <span className="flex shrink-0 items-center gap-1">{children}</span>
  </div>
);

interface OneProps {
  blockId: string;
  editor: Editor;
  diagram: Diagram;
  parts: Parts;
  resolved: Resolved;
  object: DiagramObject;
  /** The side that is chosen, if only one is. */
  side: number | null;
}
function One({ blockId, editor, diagram, parts, resolved, object, side }: OneProps) {
  const own = resolved.get(object.id);
  const kind = side !== null ? null : own?.kind === "polygon" ? describe(own.points) : own?.kind === "angle" ? angleKind((own.by * 180) / Math.PI) : null;
  const relations = parts.constraints.filter((c) => (side === null ? boundBy(c).includes(object.id) : c.kind !== "shape" && c.kind !== "angle" && (Array.isArray(c.of) ? c.of : [c.of]).includes(`${object.id}#${side}`)));
  return (
    <>
      {(kind || object.kind === "point") && (
        <Section>
          {kind && <p className="text-muted">{kind}</p>}
          {object.kind === "point" && <TextRow label="Name" value={object.name} onChange={(name) => editor.rename(object.id, name)} />}
        </Section>
      )}
      <Measures blockId={blockId} editor={editor} diagram={diagram} parts={parts} resolved={resolved} object={object} side={side} />
      {side === null && <Definition editor={editor} parts={parts} object={object} />}
      {side === null && isModel(object) && <Section label="Contents"><ModelSettings editor={editor} model={object} /></Section>}
      {relations.length > 0 && (
        <Section label="Always true">
          <ul className="space-y-0.5">
            {relations.map((relation) => (
              <li key={relation.id} className="flex items-center gap-1">
                <span className="min-w-0 flex-1">{relationText(parts, relation)}</span>
                <IconButton label={`Remove: ${relationText(parts, relation)}`} className="size-6" onClick={() => editor.unrelate(relation.id)}>
                  <X size={13} />
                </IconButton>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}

/** Text that is taken on Enter or on leaving. */
function TextRow({ label, value, placeholder, onChange }: { label: string; value: string; placeholder?: string; onChange(value: string): void }) {
  return (
    <Row name={label}>
      <input
        key={value}
        aria-label={label}
        defaultValue={value}
        placeholder={placeholder}
        maxLength={60}
        onBlur={(event) => event.target.value !== value && onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") event.currentTarget.value = value;
          else if (event.key !== "Enter") return;
          event.preventDefault();
          event.currentTarget.blur();
        }}
        className="h-7 w-30 rounded border border-line-strong bg-canvas px-2"
      />
    </Row>
  );
}

// ------------------------------------------------------------ measurements

/** Those that have no place of their own on the drawing. */
const UNSHOWN = /^(?:x|y|angle-sum|parts|height:.*|median:.*|diagonal:.*|chord|midpoint)$/;

function Measures({ blockId, editor, diagram, parts, resolved, object, side }: OneProps) {
  const [hasAll, setHasAll] = useState(false);
  const all = measuresOf(parts, resolved, object.id).filter(({ part }) => (side === null ? !(object.kind === "point" && ["x", "y"].includes(part) && object.at.by !== "free") && !(part === "coordinates" && object.kind === "point" && object.at.by === "free") : part === `side:${side}`));
  if (all.length === 0) return null;
  const extra = all.filter((measure) => measure.isExtra);
  const listed = hasAll ? all : all.filter((measure) => !measure.isExtra);
  const label = side === null ? (object.kind === "line" ? "length" : object.kind === "angle" ? "angle" : null) : `side:${side}`;
  return (
    <Section label="Measurements">
      <div className="space-y-0.5">
        {listed.map((measure) => (
          <MeasureRow key={measure.part} blockId={blockId} editor={editor} diagram={diagram} object={object} measure={measure} />
        ))}
      </div>
      {object.kind === "point" && object.at.by === "free" && <ShowRow editor={editor} object={object} part="coordinates" label="Show the coordinates" />}
      {label && <TextRow label="Label" value={object.labels[label]?.text ?? ""} placeholder="x" onChange={(text) => editor.setLabel(object.id, label, { text: text.trim() })} />}
      {extra.length > 0 && (
        <button type="button" aria-expanded={hasAll} className="rounded text-accent hover:underline" onClick={() => setHasAll(!hasAll)}>
          {hasAll ? "Show less" : "Show more"}
        </button>
      )}
    </Section>
  );
}

function ShowRow({ editor, object, part, label }: { editor: Editor; object: DiagramObject; part: string; label: string }) {
  return <Toggle label={label} checked={object.labels[part]?.hasValue === true} onChange={(hasValue) => editor.setLabel(object.id, part, { hasValue })} />;
}

function MeasureRow({ blockId, editor, diagram, object, measure }: { blockId: string; editor: Editor; diagram: Diagram; object: DiagramObject; measure: Measure }) {
  const { part, name, value, set } = measure;
  const { settings } = diagram;
  const isShown = object.labels[part]?.hasValue === true;
  const isFilled = useStage((s) => modeOf(s, blockId)) !== "page";
  const canShow = !isModel(object) && !UNSHOWN.test(part);
  const canSet = set !== undefined && !object.isLocked && Number.isFinite(value);
  const put = (block: NewBlock, name: string) => {
    const id = insertAfter(blockId, block);
    if (id) focusBlock(id, "end");
    if (isFilled) showToast(`Added ${name} under the diagram.`);
  };
  const equation = object.kind === "area-model" && part === "sum" ? areaEquation(object) : null;
  const suffix = measure.of === "angle" ? "°" : measure.of === "number" || settings.unit === "none" ? "" : `${settings.unit}${measure.of === "area" ? "²" : ""}`;
  const small = "flex size-6 items-center justify-center rounded text-muted hover:bg-panel-strong hover:text-ink";
  return (
    <div data-measure={part} className="flex min-h-7 items-center gap-1">
      <span className="min-w-0 flex-1 truncate text-muted" title={name}>{name}</span>
      {canSet ? (
        <>
          <SizeBox label={name} value={value} shown={rounded(value, measure.of === "angle" ? Math.min(1, settings.decimals) : settings.decimals)} min={part === "x" || part === "y" ? -1e6 : 1e-6} className="w-17" onChange={(next) => editor.setMeasure(object.id, part, next)} />
          <span className={`text-muted ${settings.unit === "none" ? "w-1.5" : "w-6"}`}>{suffix}</span>
        </>
      ) : (
        <span className="max-w-36 overflow-x-auto text-[14px]"><MathStatic latex={valueLatex(measure, settings)} /></span>
      )}
      {canShow && (
        <button type="button" aria-label={`${isShown ? "Hide" : "Show"} ${name} on the drawing`} title={isShown ? "Hide on the drawing" : "Show on the drawing"} aria-pressed={isShown} className={`${small} aria-pressed:text-accent`} onClick={() => editor.setLabel(object.id, part, { hasValue: !isShown })}>
          {isShown ? <Eye size={14} /> : <EyeOff size={14} />}
        </button>
      )}
      {equation && (
        <button type="button" aria-label="Write as an equation" title="Write as an equation" className={small} onClick={() => put({ type: "equation", content: { latex: equation } }, "an equation")}>
          <SquareEqual size={14} />
        </button>
      )}
      {canCalculateWith(measure) && object.kind !== "point" && (
        <button type="button" aria-label={`Use ${name} in a calculation`} title="Use in a calculation" className={small} onClick={() => put(calculationWith(blockId, object.id, measure), "a calculation")}>
          <SquareEqual size={14} />
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------- how it is defined

/** The numbers and choices an object was made with, where they aren't measurements. */
function Definition({ editor, parts, object }: { editor: Editor; parts: Parts; object: DiagramObject }) {
  if (object.kind === "image") return <ImageSettings editor={editor} parts={parts} object={object} />;
  if (object.kind === "partition") return <PartitionSettings editor={editor} object={object} />;
  if (object.kind === "text") {
    return (
      <Section>
        <Row name="Size">
          <SizeBox label="Text size" value={object.size} min={8} max={72} onChange={(size) => editor.change("Text changed", object.id, (o) => (o.kind === "text" ? { ...o, size } : o))} />
        </Row>
      </Section>
    );
  }
  if (object.kind === "curve") return <Section label="Graph"><MathStatic latex={object.latex.includes("=") ? object.latex : `y=${object.latex}`} /></Section>;
  if (object.kind === "angle") return <Section><Toggle label="The larger angle" checked={object.isReflex} onChange={(isReflex) => editor.change("Angle changed", object.id, (o) => (o.kind === "angle" ? { ...o, isReflex } : o))} /></Section>;
  if (object.kind === "line" && object.course.by === "points") {
    return (
      <Section>
        <Row name="Drawn as">
          <Select label="Drawn as" value={object.extent} options={[{ value: "segment", label: "Segment" }, { value: "ray", label: "Ray" }, { value: "line", label: "Line" }, { value: "vector", label: "Vector" }]} onChange={(extent) => editor.change("Line changed", object.id, (o) => (o.kind === "line" ? { ...o, extent } : o))} />
        </Row>
      </Section>
    );
  }
  return null;
}

const MIRRORS: Record<string, string> = { "x-axis": "the x-axis", "y-axis": "the y-axis", "y=x": "y = x", "y=-x": "y = −x" };
function ImageSettings({ editor, parts, object }: { editor: Editor; parts: Parts; object: ObjectOf<"image"> }) {
  const { move } = object;
  const set = (next: typeof move) => editor.change("Transformation changed", object.id, (o) => (o.kind === "image" ? { ...o, move: next } : o));
  const about = (centre: string | null) => (centre === null ? "the origin" : upper(titleOf(parts, findIn(parts, centre)!)));
  return (
    <Section label={{ translate: "Translation", rotate: "Rotation", reflect: "Reflection", enlarge: "Enlargement" }[move.by]}>
      {move.by === "translate" && (
        <>
          <Row name="Across"><SizeBox label="Across" value={move.x} onChange={(x) => set({ ...move, x })} /></Row>
          <Row name="Up"><SizeBox label="Up" value={move.y} onChange={(y) => set({ ...move, y })} /></Row>
        </>
      )}
      {move.by === "rotate" && (
        <>
          <Row name="Anticlockwise"><SizeBox label="Degrees anticlockwise" value={move.degrees} min={-3600} max={3600} onChange={(degrees) => set({ ...move, degrees })} />°</Row>
          <p className="text-muted">About {about(move.centre)}</p>
        </>
      )}
      {move.by === "reflect" && <p className="text-muted">In {MIRRORS[move.line] ?? shortName(parts, move.line)}</p>}
      {move.by === "enlarge" && (
        <>
          <Row name="Scale factor"><SizeBox label="Scale factor" value={move.factor} min={-1000} max={1000} onChange={(factor) => factor !== 0 && set({ ...move, factor })} /></Row>
          <p className="text-muted">From {about(move.centre)}</p>
        </>
      )}
      <Toggle label="Show the working lines" checked={object.hasWorking} onChange={(hasWorking) => editor.change("Transformation changed", object.id, (o) => (o.kind === "image" ? { ...o, hasWorking } : o))} />
    </Section>
  );
}

function PartitionSettings({ editor, object }: { editor: Editor; object: ObjectOf<"partition"> }) {
  const { division } = object;
  // Parts are counted differently once there are more or fewer of them, so the shading starts again.
  const set = (next: typeof division) => editor.change("Parts changed", object.id, (o) => (o.kind === "partition" ? { ...o, division: next, shaded: o.shaded.filter((i) => i < partsIn(next)) } : o));
  const count = (label: string, value: number, least: number, most: number, change: (n: number) => void) => (
    <Row name={label}><SizeBox label={label} value={value} min={least} max={most} onChange={(n) => change(Math.round(n))} /></Row>
  );
  return (
    <Section label="Division">
      {division.by === "grid" && (
        <>
          {count("Across", division.columns, 1, 100, (columns) => set({ ...division, columns }))}
          {count("Down", division.rows, 1, 100, (rows) => set({ ...division, rows }))}
        </>
      )}
      {division.by === "sectors" && count("Parts", division.parts, 2, 120, (n) => set({ ...division, parts: n }))}
      {division.by === "strips" && count("Parts", division.parts, 2, 60, (n) => set({ ...division, parts: n }))}
      <p className="text-muted">Use Shade on a part to colour it in.</p>
    </Section>
  );
}
const partsIn = (division: ObjectOf<"partition">["division"]): number => (division.by === "grid" ? division.columns * division.rows : "parts" in division ? division.parts : Infinity);

// ------------------------------------------------------------ several of them

function Several({ editor, parts, resolved, refs }: { editor: Editor; parts: Parts; resolved: Resolved; refs: readonly string[] }) {
  const ids = [...new Set(refs.map(idIn))];
  const areClosed = ids.length === refs.length && ids.every((id) => isClosed(findIn(parts, id)!, resolved));
  const [one, other] = refs as [string, string];
  const areLines = refs.length === 2 && refs.every((ref) => lineAt(resolved.get, ref) !== null && (sideIn(ref) !== null || resolved.get(ref)?.kind === "line"));
  const comparison = refs.length === 2 && areClosed ? comparisonText(parts, resolved, [one, other]) : null;
  const wide = "!h-7 flex-1 px-2 whitespace-nowrap";
  if (!areClosed && !areLines) return null;
  return (
    <>
      {comparison && <Section label="Compared"><p>{comparison}</p></Section>}
      {areLines && (
        <Section label="Make them">
          <div className="flex flex-wrap gap-1.5">
            <Button className={wide} onClick={() => editor.relate({ kind: "equal", of: [one, other] })}>Equal</Button>
            <Button className={wide} onClick={() => editor.relate({ kind: "parallel", of: [one, other] })}>Parallel</Button>
            <Button className={wide} onClick={() => editor.relate({ kind: "perpendicular", of: [one, other] })}>Perpendicular</Button>
          </div>
        </Section>
      )}
      {areClosed && (
        <Section label="Shade">
          <div className="flex flex-wrap gap-1.5">
            <Button className={wide} onClick={() => editor.shadeChosen("intersection")}>Overlap</Button>
            <Button className={wide} onClick={() => editor.shadeChosen("union")}>All</Button>
            <Button className={wide} onClick={() => editor.shadeChosen("difference")}>Only the first</Button>
          </div>
        </Section>
      )}
    </>
  );
}

// ------------------------------------------------------------------- style

const LINED = new Set(["line", "circle", "ellipse", "arc", "polygon", "curve", "stroke", "image", "partition"]);

function Look({ editor, objects, resolved }: { editor: Editor; objects: readonly DiagramObject[]; resolved: Resolved }) {
  const first = objects[0]!;
  const style = styleOf(first);
  const areModels = objects.every(isModel);
  const isLined = objects.some(({ kind }) => LINED.has(kind));
  const isFilled = objects.some((object) => object.kind === "region" || object.kind === "partition" || isClosed(object, resolved));
  // A shaded part has no line round it, and a model has one colour throughout.
  const hasColor = objects.some((object) => object.kind !== "region" && !isModel(object));
  if (first.kind === "venn" || first.kind === "two-way-table" || first.kind === "tree" || first.kind === "number-line" || first.kind === "bars" || first.kind === "area-model") {
    return areModels ? <Section label="Colour"><Swatches label="Colour" value={first.style?.fill ?? first.style?.color ?? "blue"} onChange={(color) => editor.setStyle({ color, fill: color })} /></Section> : null;
  }
  return (
    <Section label="Style">
      {hasColor && <Swatches label="Line colour" value={style.color} hasInk onChange={(color) => editor.setStyle({ color: color === "ink" ? undefined : color })} />}
      {isLined && (
        <div className="flex items-center gap-3">
          <WidthChoice value={style.width} onChange={(width) => editor.setStyle({ width })} />
          <Toggle label="Dashed" checked={style.isDashed} onChange={(isDashed) => editor.setStyle({ isDashed: isDashed || undefined })} />
        </div>
      )}
      {isFilled && (
        <>
          <h4 className="pt-1 text-xs font-medium text-muted">Fill</h4>
          <Swatches label="Fill" value={style.fill} hasNone={first.kind !== "region" && first.kind !== "partition"} onChange={(fill) => editor.setStyle({ fill: fill ?? undefined })} />
          {style.fill && (
            <div className="flex items-center gap-2">
              <PatternChoice value={style.pattern} onChange={(pattern) => editor.setStyle({ pattern })} />
              <Slider label="Strength of the fill" text={null} value={style.opacity} min={0.05} max={1} step={0.05} describe={(value) => `${Math.round(value * 100)}%`} onChange={(opacity) => editor.setStyle({ opacity })} />
            </div>
          )}
        </>
      )}
    </Section>
  );
}

function Arrange({ editor, objects, isSide, onDone }: { editor: Editor; objects: readonly DiagramObject[]; isSide: boolean; onDone(): void }) {
  const isLocked = objects.every((object) => object.isLocked);
  const isGrouped = objects.some((object) => object.group);
  if (isSide) return null;
  return (
    <div role="group" aria-label="Arrange" className="flex flex-wrap items-center gap-0.5 px-2 py-1.5">
      <IconButton label="Bring to the front" onClick={() => editor.layer("front")}><ArrowUpToLine size={15} /></IconButton>
      <IconButton label="Send to the back" onClick={() => editor.layer("back")}><ArrowDownToLine size={15} /></IconButton>
      {objects.length > 1 && !isGrouped && <IconButton label="Group" onClick={() => editor.group()}><Group size={15} /></IconButton>}
      {isGrouped && <IconButton label="Ungroup" onClick={() => editor.ungroup()}><Ungroup size={15} /></IconButton>}
      <IconButton label={isLocked ? "Unlock" : "Lock"} aria-pressed={isLocked} onClick={() => editor.lock(!isLocked)}>{isLocked ? <Lock size={15} className="text-accent" /> : <LockOpen size={15} />}</IconButton>
      <IconButton label="Hide" onClick={() => { editor.hide(); onDone(); }}><EyeOff size={15} /></IconButton>
      <IconButton label="Duplicate" onClick={() => editor.duplicate()}><Copy size={15} /></IconButton>
      <IconButton label="Delete" className="ml-auto hover:text-danger" onClick={() => { editor.remove(); onDone(); }}><Trash2 size={15} /></IconButton>
    </div>
  );
}
