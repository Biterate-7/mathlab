import { areaOfPieces, intersect, isInside, without, type Pt } from "./geometry";
import { findIn, seenIn } from "./describe";
import { Draft, edited, styled } from "./edit";
import { isModel, type DiagramObject, type ObjectOf, type Parts, type Style } from "./model";
import { slotShaded } from "./models";
import { slotAt } from "./pick";
import { hasInside, piecesOf, type Resolved } from "./resolve";

/** Filling in what lies between shapes, and the parts that shapes are divided into. */

/** Closed shapes that make regions. Regions themselves don't. */
export const isClosed = (object: DiagramObject, resolved: Resolved): boolean => ["polygon", "circle", "ellipse", "arc", "image"].includes(object.kind) && hasInside(resolved.get(object.id));

const contains = (resolved: Resolved, id: string, p: Pt): boolean => piecesOf(resolved.get(id)).some((piece) => isInside(p, piece));

/** Puts a region just in front of the shapes it lies in, so that it covers none of the lines over them. */
function placed(draft: Draft, object: Omit<ObjectOf<"region">, "id" | "name" | "labels">): string {
  const id = draft.add(object);
  const made = draft.objects.at(-1)!;
  const others = draft.objects.slice(0, -1);
  const first = others.findIndex((o) => [...object.inside, ...object.outside].includes(o.id));
  draft.objects = [...others.slice(0, first), made, ...others.slice(first)];
  return id;
}

/**
 * Shades the part of the drawing that a place is in, or takes its shading away.
 * Null if the place isn't inside anything.
 */
export function shadedAt(parts: Parts, resolved: Resolved, p: Pt, scale: number, style: Style): { parts: Parts; ids: string[] } | null {
  // Whatever is in front is what was pointed at.
  for (const object of parts.objects.toReversed()) {
    if (isModel(object)) {
      const slot = slotAt(object, [p[0] * scale, -p[1] * scale], scale);
      if (!slot?.isShadeable) continue;
      const next = edited(parts, new Set([object.id]), (o) => (isModel(o) ? slotShaded(o, slot.key) : o));
      return { parts: next, ids: [object.id] };
    }
    if (object.kind !== "partition") continue;
    const shown = resolved.get(object.id);
    const n = shown?.kind === "cells" ? shown.cells.findIndex((cell) => cell.some((piece) => isInside(p, piece))) : -1;
    if (n < 0) continue;
    const shaded = object.shaded.includes(n) ? object.shaded.filter((i) => i !== n) : [...object.shaded, n].toSorted((a, b) => a - b);
    return { parts: edited(parts, new Set([object.id]), (o) => ({ ...o, shaded, ...(o.style?.fill ? {} : { style: { ...o.style, ...style } }) }) as DiagramObject), ids: [object.id] };
  }
  const shapes = seenIn(parts.objects).filter((object) => isClosed(object, resolved));
  const inside = shapes.filter((object) => contains(resolved, object.id, p));
  if (inside.length === 0) return null;
  const pieces = inside.map((object) => piecesOf(resolved.get(object.id))).reduce(intersect);
  const outside = shapes.filter((object) => !inside.includes(object) && areaOfPieces(intersect(pieces, piecesOf(resolved.get(object.id)))) > areaOfPieces(pieces) * 1e-6);
  const known = parts.objects.find((object) => object.kind === "region" && contains(resolved, object.id, p));
  if (known) return { parts: { ...parts, objects: parts.objects.filter((object) => object !== known) }, ids: [] };
  if (inside.length === 1 && outside.length === 0) {
    const [only] = inside as [DiagramObject];
    return { parts: styled(parts, new Set([only.id]), only.style?.fill ? { fill: undefined, pattern: undefined } : style), ids: [only.id] };
  }
  const draft = new Draft(parts);
  const id = placed(draft, { kind: "region", inside: inside.map((o) => o.id), outside: outside.map((o) => o.id), style });
  return { parts: draft.parts, ids: [id] };
}

/** Shades a combination of shapes that was named: what is in all of them, in any, or in the first but not the others. */
export function shadedAs(parts: Parts, resolved: Resolved, how: "intersection" | "union" | "difference", ids: readonly string[], style: Style): { parts: Parts; ids: string[] } | null {
  const pieces = ids.map((id) => piecesOf(resolved.get(id)));
  if (pieces.some((p) => p.length === 0)) return null;
  const draft = new Draft(parts);
  if (how === "intersection") {
    if (areaOfPieces(pieces.reduce(intersect)) === 0) return null;
    return { ids: [placed(draft, { kind: "region", inside: [...ids], outside: [], style })], parts: draft.parts };
  }
  if (how === "difference") {
    if (areaOfPieces(pieces.slice(1).reduce(without, pieces[0]!)) === 0) return null;
    return { ids: [placed(draft, { kind: "region", inside: [ids[0]!], outside: ids.slice(1), style })], parts: draft.parts };
  }
  // Everything in any of them, in parts that don't lie over each other.
  const made = ids.map((id, i) => placed(draft, { kind: "region", inside: [id], outside: ids.slice(0, i), style }));
  return { ids: made, parts: draft.parts };
}

export type DivideBy = "parts" | "triangles" | "area";
/** Divides a shape into equal parts, in the way that suits it. Null if it can't be. */
export function divided(parts: Parts, resolved: Resolved, id: string, how: DivideBy, count: number, rows = 1): { parts: Parts; ids: string[] } | null {
  const object = findIn(parts, id);
  const shown = resolved.get(id);
  if (!object || !hasInside(shown) || shown!.kind === "cells" || shown!.kind === "area") return null;
  const isBoxy = shown!.kind === "polygon" && shown!.points.length === 4 && isParallelogram(shown!.points);
  const isRound = shown!.kind === "circle" || shown!.kind === "ellipse" || (shown!.kind === "arc" && shown!.form === "sector");
  if (how === "triangles" && (shown!.kind !== "polygon" || shown!.points.length < 4)) return null;
  if (how !== "triangles" && count * rows < 2) return null;
  const draft = new Draft(parts);
  // Dividing it another way replaces the way it was divided before.
  draft.objects = draft.objects.filter((o) => !(o.kind === "partition" && o.of === id));
  const made = draft.add({
    kind: "partition", of: id, shaded: [],
    division: how === "triangles" ? { by: "triangles" } : how === "parts" && isBoxy ? { by: "grid", columns: count, rows } : how === "parts" && isRound ? { by: "sectors", parts: count * rows } : { by: "strips", parts: count * rows },
  });
  return { parts: draft.parts, ids: [made] };
}
function isParallelogram(points: readonly Pt[]): boolean {
  const [a, b, c, d] = points as [Pt, Pt, Pt, Pt];
  const reach = Math.hypot(c[0] - a[0], c[1] - a[1]);
  return Math.hypot(a[0] + c[0] - b[0] - d[0], a[1] + c[1] - b[1] - d[1]) < reach * 1e-6;
}

/** Cuts a shape along a line that is drawn across it. */
export function cutBy(parts: Parts, id: string, ref: string): { parts: Parts; ids: string[] } | null {
  const draft = new Draft(parts);
  const known = draft.objects.find((o) => o.kind === "partition" && o.of === id && o.division.by === "cuts");
  if (known?.kind === "partition" && known.division.by === "cuts") {
    if (known.division.lines.includes(ref) || known.division.lines.length >= 8) return null;
    const lines = [...known.division.lines, ref];
    draft.change(known.id, "partition", (o) => ({ ...o, division: { by: "cuts", lines }, shaded: [] }));
    return { parts: draft.parts, ids: [known.id] };
  }
  const made = draft.add({ kind: "partition", of: id, shaded: [], division: { by: "cuts", lines: [ref] } });
  return { parts: draft.parts, ids: [made] };
}
