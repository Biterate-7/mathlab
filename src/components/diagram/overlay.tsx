"use client";

import { memo } from "react";
import { FRAME_GAP, TURN_GAP, ERASER, type Editor, type HandleName } from "@/lib/diagram/editor";
import { findIn } from "@/lib/diagram/describe";
import { outlineOf, spot } from "@/lib/diagram/draw";
import { boundsOfAll } from "@/lib/diagram/edit";
import { distance, type Box, type Pt } from "@/lib/diagram/geometry";
import { idIn, sideIn, type DiagramSettings, type Parts } from "@/lib/diagram/model";
import { rounded } from "@/lib/diagram/numbers";
import type { Snap } from "@/lib/diagram/pick";
import { cornersOf, placeOf, type Resolved } from "@/lib/diagram/resolve";
import { TOOLS, type ToolId } from "@/lib/diagram/tools";
import { useEditorState } from "./use-editor";

const FAR = 1e5;
const EVERYWHERE: Box = { left: -FAR, right: FAR, bottom: -FAR, top: FAR };
const CURSOR: Record<HandleName, string> = { nw: "cursor-nwse-resize", se: "cursor-nwse-resize", ne: "cursor-nesw-resize", sw: "cursor-nesw-resize", turn: "cursor-grab" };

interface Drawn {
  editor: Editor;
  parts: Parts;
  resolved: Resolved;
  scale: number;
  settings: DiagramSettings;
}

/** What is drawn over a diagram while it is worked on: what is chosen and how to take hold of it, and where the next point would go. */
export function Overlay({ editor, parts, resolved, scale, settings }: Drawn) {
  const { selection, under, hover, picks, marquee, mode, isDragging, writing } = useEditorState(editor, (s) => ({
    selection: s.selection, under: s.under, hover: s.hover, picks: s.picks, marquee: s.marquee, mode: s.mode, isDragging: s.isDragging, writing: s.writing,
  }));
  const chosen = selection.filter((ref) => resolved.get(idIn(ref)));
  const isTool = mode in TOOLS;
  const pickedRefs = picks.flatMap((pick) => (pick.ref && resolved.get(idIn(pick.ref)) ? [pick.ref] : []));
  const frame = mode === "select" && !writing ? editor.frame(parts) : null;
  return (
    <g>
      {under && !isDragging && !chosen.includes(under) && <Outline refs={[under]} resolved={resolved} scale={scale} width={5} opacity={0.18} hasBox />}
      <Outline refs={isTool ? pickedRefs : chosen} resolved={resolved} scale={scale} width={isTool ? 5 : 4} opacity={0.28} hasBox={!frame} />
      {!isTool && <Corners refs={chosen} parts={parts} resolved={resolved} scale={scale} />}
      {frame && <Frame box={frame.box} canTurn={frame.canTurn} scale={scale} handles={editor.handles(parts)} />}
      {editor.gripsShown().map(({ key, at, axis }) => (
        <rect key={key} data-grip={key} x={at[0] - 4} y={at[1] - 8} width={8} height={16} rx={3} className={`fill-canvas stroke-accent ${axis === "x" ? "cursor-ew-resize" : "cursor-ns-resize"}`} strokeWidth={1.4} transform={axis === "y" ? `rotate(90 ${at[0]} ${at[1]})` : undefined} />
      ))}
      {isTool && picks.map(({ snap, ref }, i) => (ref === null ? <circle key={i} cx={snap.at[0] * scale} cy={-snap.at[1] * scale} r={4} className="fill-accent stroke-canvas" strokeWidth={1.2} /> : null))}
      {isTool && hover && <Marker snap={hover} scale={scale} settings={settings} from={(TOOLS[mode as ToolId].isOpen ? picks.at(-1) : picks.length === 1 ? picks[0] : undefined)?.snap.at ?? null} />}
      {marquee && <rect x={marquee.left * scale} y={-marquee.top * scale} width={(marquee.right - marquee.left) * scale} height={(marquee.top - marquee.bottom) * scale} className="fill-accent/8 stroke-accent" strokeWidth={1} />}
      {mode === "eraser" && <Rubber editor={editor} />}
    </g>
  );
}

/** Goes over the lines of what is chosen, beneath nothing and wider than they are. */
const Outline = memo(
  function Outline({ refs, resolved, scale, width, opacity, hasBox }: { refs: readonly string[]; resolved: Resolved; scale: number; width: number; opacity: number; hasBox: boolean }) {
    return refs.map((ref) => {
      const lines = outlineOf(resolved, ref, EVERYWHERE);
      const shown = resolved.get(idIn(ref));
      if (shown?.kind === "point") return <circle key={ref} cx={shown.at[0] * scale} cy={-shown.at[1] * scale} r={8.5} className="fill-accent/15 stroke-accent" strokeWidth={1.2} />;
      if (lines.length === 0) {
        // The frame shows where something without lines of its own is.
        const box = hasBox && boundsOfAll(resolved, [ref]);
        return box ? <rect key={ref} x={box.left * scale - 4} y={-box.top * scale - 4} width={(box.right - box.left) * scale + 8} height={(box.top - box.bottom) * scale + 8} rx={3} fill="none" className="stroke-accent" strokeOpacity={opacity * 2.2} strokeWidth={1.2} /> : null;
      }
      return <path key={ref} d={lines.map((line) => `M${line.map((p) => spot(p, scale).map((v) => v.toFixed(1)).join(" ")).join("L")}`).join("")} fill="none" className="stroke-accent" strokeOpacity={opacity} strokeWidth={width + 2} strokeLinecap="round" strokeLinejoin="round" />;
    });
  },
  (a, b) => a.scale === b.scale && a.resolved === b.resolved && a.hasBox === b.hasBox && a.refs.join() === b.refs.join(),
);

/** The points a chosen shape is held by. One that can be pulled is hollow, and one that follows something else is small and filled. */
function Corners({ refs, parts, resolved, scale }: { refs: readonly string[]; parts: Parts; resolved: Resolved; scale: number }) {
  const seen = new Set<string>();
  const corners: { key: string; at: Pt; isFree: boolean }[] = [];
  for (const ref of refs) {
    const object = findIn(parts, idIn(ref));
    if (!object || sideIn(ref) !== null || object.isLocked) continue;
    const ids = object.kind === "polygon" ? object.points : object.kind === "line" && object.course.by === "points" ? object.course.of : object.kind === "arc" || object.kind === "angle" ? object.of : object.kind === "circle" ? [object.centre, ...(object.radius.by === "point" ? [object.radius.id] : [])] : [];
    for (const id of ids) {
      const at = placeOf(resolved.get, id);
      const point = findIn(parts, id);
      if (!at || seen.has(id) || point?.kind !== "point") continue;
      seen.add(id);
      corners.push({ key: id, at, isFree: !point.isLocked && (point.at.by === "free" || point.at.by === "on") });
    }
    if (object.kind === "image") cornersOf(resolved.get(object.id)).forEach((at, i) => corners.push({ key: `${object.id}:${i}`, at, isFree: false }));
  }
  return corners.map(({ key, at: [x, y], isFree }) =>
    isFree ? <circle key={key} cx={x * scale} cy={-y * scale} r={5} className="cursor-move fill-canvas stroke-accent" strokeWidth={1.6} /> : <circle key={key} cx={x * scale} cy={-y * scale} r={2.6} className="fill-accent" />,
  );
}

function Frame({ box, canTurn, scale, handles }: { box: Box; canTurn: boolean; scale: number; handles: { name: HandleName; at: Pt }[] }) {
  const [x, y] = [box.left * scale - FRAME_GAP, -box.top * scale - FRAME_GAP];
  const [width, height] = [(box.right - box.left) * scale + 2 * FRAME_GAP, (box.top - box.bottom) * scale + 2 * FRAME_GAP];
  return (
    <>
      <rect x={x} y={y} width={width} height={height} fill="none" className="stroke-accent/45" strokeDasharray="4 3" />
      {canTurn && <path d={`M${x + width / 2} ${y}v${-TURN_GAP}`} className="stroke-accent/45" />}
      {handles.map(({ name, at }) =>
        name === "turn" ? <circle key={name} data-handle={name} cx={at[0]} cy={at[1]} r={5} className={`fill-canvas stroke-accent ${CURSOR[name]}`} strokeWidth={1.4} /> : <rect key={name} data-handle={name} x={at[0] - 4} y={at[1] - 4} width={8} height={8} rx={1.5} className={`fill-canvas stroke-accent ${CURSOR[name]}`} strokeWidth={1.4} />,
      )}
    </>
  );
}

const CAUGHT: Partial<Record<Snap["kind"], string>> = { midpoint: "Midpoint", meeting: "Crossing", on: "On the line" };

/** Where the next point would go, and what it has caught on. */
function Marker({ snap, scale, settings, from }: { snap: Snap; scale: number; settings: DiagramSettings; from: Pt | null }) {
  const [x, y] = spot(snap.at, scale);
  const isCaught = snap.kind !== "grid" && snap.kind !== "free";
  const unit = settings.unit === "none" ? "" : ` ${settings.unit}`;
  const places = `(${rounded(snap.at[0], settings.decimals)}, ${rounded(snap.at[1], settings.decimals)})`;
  const long = from && distance(from, snap.at) > 0 ? `${rounded(distance(from, snap.at), settings.decimals)}${unit}` : null;
  const says = [CAUGHT[snap.kind], settings.hasGrid || settings.hasAxes ? places : null, long].filter(Boolean).join("  ·  ");
  return (
    <g pointerEvents="none">
      {isCaught ? <circle cx={x} cy={y} r={7} className="fill-accent/15 stroke-accent" strokeWidth={1.4} /> : <path d={`M${x - 5} ${y}h10M${x} ${y - 5}v10`} className="stroke-accent" strokeWidth={1.4} />}
      <text x={x + 13} y={y - 11} fontSize={11.5} className="graph-label fill-muted tabular-nums">{says}</text>
    </g>
  );
}

/** Shows how far the eraser reaches. */
function Rubber({ editor }: { editor: Editor }) {
  const at = useEditorState(editor, (s) => s.pointer);
  return at && <circle cx={at[0]} cy={at[1]} r={ERASER} className="fill-canvas/70 stroke-muted" strokeWidth={1.2} pointerEvents="none" />;
}
