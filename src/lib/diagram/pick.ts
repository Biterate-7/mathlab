import { areaOfPieces, awayFromSegment, boxAround, distance, isInside, middle, onEllipse, ellipseAt, rotated, share, along, foot, type Box, type Pt } from "./geometry";
import { findIn, imageNames, seenIn } from "./describe";
import { gridStep, type DrawnLabel } from "./draw";
import { boundsOf, nearestShare, type Draft } from "./edit";
import { idIn, isModel, sideIn, sideRef, type DiagramObject, type Model, type Parts } from "./model";
import { drawModel, textSize, type Grip, type Slot } from "./models";
import { cornersOf, hasInside, meetings, piecesOf, placeOn, shownAt, sidesOf, within, type Resolved, type Shown } from "./resolve";

/** What is under the pointer, and where on the drawing a new point would go. */

export interface Looking {
  parts: Parts;
  resolved: Resolved;
  scale: number;
}
export interface Hit {
  id: string;
  /** The side of it that was hit, or the object itself. */
  ref: string;
  /** Inside it, and not on its edge. */
  isInside: boolean;
}

/** How near a pointer has to be, in pixels. A finger covers more than a mouse shows. */
export const NEAR = { mouse: { point: 10, edge: 7 }, touch: { point: 20, edge: 14 } };
export type Pointer = keyof typeof NEAR;

/** How far a place is from the lines of an object, in the units of the plane, with the side that is nearest. */
function awayFrom(shown: Shown, p: Pt): { away: number; side: number | null } {
  switch (shown.kind) {
    case "point": return { away: distance(p, shown.at), side: null };
    case "line": {
      const t = within(share(p, shown.a, shown.b), shown.extent);
      return { away: distance(p, along(shown.a, shown.b, t)), side: null };
    }
    case "polygon": {
      const sides = sidesOf(shown).map(([a, b]) => awayFromSegment(p, a, b));
      const least = Math.min(...sides);
      return { away: least, side: sides.indexOf(least) };
    }
    case "circle": return { away: Math.abs(distance(p, shown.c) - shown.r), side: null };
    case "ellipse": return { away: distance(p, ellipseAt(onEllipse(p, shown.c, shown.rx, shown.ry, shown.tilt), shown.c, shown.rx, shown.ry, shown.tilt)), side: null };
    case "arc": {
      const t = nearestShare(shown, p)!;
      const edge = rotated([shown.c[0] + shown.r * Math.cos(shown.from), shown.c[1] + shown.r * Math.sin(shown.from)], shown.c, shown.by * t);
      return { away: distance(p, edge), side: null };
    }
    case "curve": {
      const { plot } = shown;
      if (plot.kind === "point") return { away: distance(p, [plot.x, plot.y]), side: null };
      if (plot.kind !== "y-of-x" && plot.kind !== "x-of-y") return { away: Infinity, side: null };
      const [u, v] = plot.kind === "y-of-x" ? p : [p[1], p[0]];
      const h = 1e-4 * Math.max(1, Math.abs(u));
      const slope = (plot.f(u + h) - plot.f(u - h)) / (2 * h);
      const away = Math.abs(plot.f(u) - v) / Math.hypot(1, Number.isFinite(slope) ? slope : 0);
      return { away: Number.isFinite(away) ? away : Infinity, side: null };
    }
    case "path": {
      const dots = shown.dots.map(([x, y]): Pt => [x, y]);
      return { away: dots.length === 1 ? distance(p, dots[0]!) : Math.min(...dots.slice(1).map((d, i) => awayFromSegment(p, dots[i]!, d))), side: null };
    }
    case "cells": return { away: Math.min(Infinity, ...shown.cuts.map(([a, b]) => awayFromSegment(p, a, b))), side: null };
    default: return { away: Infinity, side: null };
  }
}

const holds = (shown: Shown, p: Pt): boolean => (hasInside(shown) ? piecesOf(shown).some((piece) => isInside(p, piece)) : false);

/** Everything under a place, the one most likely meant first. */
export function hitsAt(p: Pt, { parts, resolved, scale }: Looking, pointer: Pointer = "mouse", accept: (object: DiagramObject) => boolean = () => true): Hit[] {
  const near = NEAR[pointer];
  const [points, edges, insides]: [[Hit, number][], [Hit, number][], [Hit, number][]] = [[], [], []];
  seenIn(parts.objects).forEach((object, layer) => {
    const shown = resolved.get(object.id);
    if (!shown || !accept(object)) return;
    const { away, side } = awayFrom(shown, p);
    const pixels = away * scale;
    if (object.kind === "point") {
      if (pixels < near.point) points.push([{ id: object.id, ref: object.id, isInside: false }, pixels]);
    } else if (object.kind === "text") {
      const box = textBox(object, scale);
      if (p[0] >= box.left && p[0] <= box.right && p[1] >= box.bottom && p[1] <= box.top) insides.push([{ id: object.id, ref: object.id, isInside: true }, 0]);
    } else if (isModel(object)) {
      const pad = 4 / scale;
      if (p[0] >= object.x - pad && p[0] <= object.x + object.width + pad && p[1] >= object.y - pad && p[1] <= object.y + object.height + pad) insides.push([{ id: object.id, ref: object.id, isInside: true }, object.width * object.height]);
    } else if (shown.kind === "angle") {
      const turn = distance(p, shown.v) * scale;
      const at = ((Math.atan2(p[1] - shown.v[1], p[0] - shown.v[0]) - shown.from) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
      if (turn < 28 && turn > 4 && at < shown.by) edges.push([{ id: object.id, ref: object.id, isInside: false }, 3]);
    } else if (pixels < near.edge) {
      // Of two that are as near, the one in front was meant.
      edges.push([{ id: object.id, ref: side === null ? object.id : sideRef(object.id, side), isInside: false }, Math.round(pixels / 2) - layer * 1e-4]);
    } else if (holds(shown, p)) {
      insides.push([{ id: object.id, ref: object.id, isInside: true }, areaOfPieces(piecesOf(shown)) * (1 - layer * 1e-7)]);
    }
  });
  const sorted = (list: [Hit, number][]) => list.toSorted((a, b) => a[1] - b[1]).map(([hit]) => hit);
  return [...sorted(points), ...sorted(edges), ...sorted(insides)];
}

function textBox(object: Extract<DiagramObject, { kind: "text" }>, scale: number): Box {
  const size = textSize(scale, object.size);
  const lines = object.text.split("\n");
  const [width, height] = [Math.max(24, ...lines.map((line) => line.length * size * 0.56)), lines.length * size * 1.3];
  return { left: object.x - 4 / scale, right: object.x + (width + 4) / scale, top: object.y + size * 0.75 / scale, bottom: object.y - (height - size * 0.6) / scale };
}

/** The label under a place, both in pixels from the origin. */
export function labelAt([x, y]: readonly [number, number], labels: readonly DrawnLabel[]): DrawnLabel | null {
  return labels.findLast((label) => Math.abs(x - label.x) < Math.max(9, label.text.length * label.size * 0.3 + 3) && Math.abs(y - label.y) < label.size * 0.75) ?? null;
}

/** The part of a model under a place in pixels. The smallest one that holds it was meant. */
export function slotAt(model: Model, p: Pt, scale: number): Slot | null {
  const { slots } = drawModel(model, scale);
  const under = slots.filter((slot) => (slot.pieces ? slot.pieces.some((piece) => isInside(p, piece)) : isInside(p, slot.outline)));
  const size = (slot: Slot) => { const box = boxAround(slot.outline)!; return slot.pieces ? 1e6 : (box.right - box.left) * (box.top - box.bottom); };
  return under.toSorted((a, b) => size(a) - size(b))[0] ?? null;
}
export function gripAt(grips: readonly Grip[], p: Pt, pointer: Pointer): Grip | null {
  return grips.map((grip) => ({ grip, away: distance(grip.at, p) })).filter(({ away }) => away < NEAR[pointer].point).toSorted((a, b) => a.away - b.away)[0]?.grip ?? null;
}

/** The objects that lie wholly inside a box dragged round them. */
export function idsInside(box: Box, { parts, resolved }: Looking): string[] {
  return seenIn(parts.objects).filter((object) => {
    const bounds = boundsOf(resolved.get(object.id));
    return bounds && bounds.left >= box.left && bounds.right <= box.right && bounds.bottom >= box.bottom && bounds.top <= box.top;
  }).map((object) => object.id);
}

// ------------------------------------------------------------------ snapping

/** Where a point would go: onto another, where two things meet, halfway along a side, somewhere on a line, or by itself. */
export type Snap =
  | { kind: "point"; at: Pt; id: string }
  | { kind: "meeting"; at: Pt; of: [string, string]; n: number }
  | { kind: "midpoint"; at: Pt; of: [string, string] }
  /** A corner of an image, which has no point of its own until something is built on it. */
  | { kind: "corner"; at: Pt; of: string; n: number }
  | { kind: "on"; at: Pt; of: string; t: number }
  | { kind: "grid" | "free"; at: Pt };

export interface Snapping extends Looking {
  isSnapping: boolean;
  pointer?: Pointer;
  /** Objects that are being moved, which nothing can be put on. */
  except?: ReadonlySet<string>;
}

export function snapAt(p: Pt, looking: Snapping): Snap {
  const { parts, resolved, scale, isSnapping, pointer = "mouse", except } = looking;
  const near = NEAR[pointer];
  const isAllowed = (object: DiagramObject) => !except?.has(object.id);
  const hits = hitsAt(p, looking, pointer, (object) => isAllowed(object) && object.kind !== "text" && object.kind !== "stroke" && !isModel(object)).filter((hit) => !hit.isInside);
  const isPoint = (id: string) => parts.objects.some((object) => object.id === id && object.kind === "point");
  const [point] = hits.filter((hit) => isPoint(hit.id));
  if (point) {
    const shown = resolved.get(point.id);
    if (shown?.kind === "point") return { kind: "point", at: shown.at, id: point.id };
  }
  const lines = hits.filter((hit) => !isPoint(hit.id)).slice(0, 5);
  const reach = near.point / scale;
  let best: { snap: Snap; away: number } | null = null;
  const offer = (snap: Snap) => {
    const away = distance(p, snap.at);
    if (away < reach && away < (best?.away ?? Infinity)) best = { snap, away };
  };
  for (const { id } of lines) {
    if (parts.objects.some((object) => object.id === id && object.kind === "image")) cornersOf(resolved.get(id)).forEach((at, n) => offer({ kind: "corner", at, of: id, n }));
  }
  for (const [i, one] of lines.entries()) {
    for (const other of lines.slice(i + 1)) {
      if (one.id === other.id) continue;
      meetings(shownAt(resolved.get, one.ref), shownAt(resolved.get, other.ref)).forEach((at, n) => { if (at) offer({ kind: "meeting", at, of: [one.ref, other.ref], n }); });
    }
  }
  if (best) return (best as { snap: Snap }).snap;
  if (isSnapping) {
    for (const { ref } of lines) {
      const ends = endsOf(parts, ref);
      const line = ends && shownAt(resolved.get, ref);
      if (ends && line?.kind === "line") offer({ kind: "midpoint", at: middle(line.a, line.b), of: ends });
    }
    if (best) return (best as { snap: Snap }).snap;
  }
  const [line] = lines;
  if (line) {
    const shown = shownAt(resolved.get, line.ref);
    const t = nearestShare(shown, p);
    const at = t === null ? null : placeOn(shown, t);
    if (at && t !== null) return { kind: "on", at, of: line.ref, t };
  }
  if (isSnapping) {
    const { minor } = gridStep(scale);
    const at: Pt = [caught(p[0], minor), caught(p[1], minor)];
    // The lines of a fine grid are close enough together for a point to always catch on one.
    if (distance(at, p) * scale < Math.max(near.point, minor * scale * 0.75)) return { kind: "grid", at };
  }
  return { kind: "free", at: p };
}
/** To the nearest line of the grid, without the digits that multiplying leaves behind. */
export const caught = (v: number, step: number): number => {
  const put = Number((Math.round(v / step) * step).toPrecision(10));
  return put === 0 ? 0 : put;
};

/** The two points at the ends of a segment or a side. */
export function endsOf(parts: Pick<Parts, "objects">, ref: string): [string, string] | null {
  const [id, n] = ref.split("#");
  const object = parts.objects.find((o) => o.id === id);
  if (object?.kind === "polygon") {
    const i = Number(n ?? 0);
    return [object.points[i]!, object.points[(i + 1) % object.points.length]!];
  }
  return object?.kind === "line" && object.course.by === "points" ? [...object.course.of] as [string, string] : null;
}

/** The point at a corner of an image. It is made the first time it is needed. */
function cornerPoint(draft: Draft, of: string, n: number): string {
  const known = draft.objects.find((object) => object.kind === "point" && object.at.by === "corner" && object.at.of === of && object.at.n === n);
  const image = findIn(draft, of);
  return known?.id ?? draft.add({ kind: "point", at: { by: "corner", of, n }, isDot: true, name: (image && imageNames(draft, image)[n]) || draft.nextName() });
}

/** The points at the ends of a side, even a side of an image. Null for a line that goes on for ever. */
export function endPoints(draft: Draft, ref: string, resolved: Resolved): [string, string] | null {
  const ends = endsOf(draft, ref);
  const id = idIn(ref);
  if (ends || findIn(draft, id)?.kind !== "image") return ends;
  const shown = resolved.get(id);
  if (shown?.kind === "polygon") {
    const n = sideIn(ref) ?? 0;
    return [cornerPoint(draft, id, n), cornerPoint(draft, id, (n + 1) % shown.points.length)];
  }
  return shown?.kind === "line" && (shown.extent === "segment" || shown.extent === "vector") ? [cornerPoint(draft, id, 0), cornerPoint(draft, id, 1)] : null;
}

/** The point that a snap stands for: one that is there already, or a new one. */
export function pointFrom(draft: Draft, snap: Snap, options: { isDot?: boolean; name?: string } = {}): string {
  switch (snap.kind) {
    case "point": return snap.id;
    case "corner": return cornerPoint(draft, snap.of, snap.n);
    case "meeting": return draft.add({ kind: "point", at: { by: "meet", of: snap.of, n: snap.n }, isDot: true, name: options.name ?? draft.nextName() });
    case "midpoint": return draft.add({ kind: "point", at: { by: "midpoint", of: snap.of }, isDot: true, name: options.name ?? draft.nextName() });
    case "on": return draft.add({ kind: "point", at: { by: "on", of: snap.of, t: snap.t }, isDot: true, name: options.name ?? draft.nextName() });
    default: return draft.point(snap.at, options);
  }
}

/** The way from one place turned to the nearest multiple of 15°, as holding Shift does. */
export function levelled(from: Pt, to: Pt): Pt {
  const step = Math.PI / 12;
  const angle = Math.round(Math.atan2(to[1] - from[1], to[0] - from[0]) / step) * step;
  return foot(to, from, [from[0] + Math.cos(angle), from[1] + Math.sin(angle)]);
}
