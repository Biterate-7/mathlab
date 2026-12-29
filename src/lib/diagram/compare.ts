import { TURN, distance, insideAngles, middle, reflected, type Pt } from "./geometry";
import { findIn, imageNames, titleOf } from "./describe";
import { Draft } from "./edit";
import type { Parts } from "./model";
import { rounded } from "./numbers";
import { sidesOf, type Resolved, type Shown } from "./resolve";

/** Whether two shapes are the same but for where they are, how they are turned and how large they are. */
export interface Comparison {
  kind: "congruent" | "similar" | "different";
  /** How many times as long the second one's sides are. */
  factor: number;
  /** For polygons, the corner of the second that goes with each of the first. */
  pairs: number[];
}
const NOT_ALIKE: Comparison = { kind: "different", factor: 1, pairs: [] };
const SLACK = 1e-5;

export function compared(one: Shown | null, other: Shown | null): Comparison | null {
  if (!one || !other) return null;
  const by = (factor: number, pairs: number[] = []): Comparison => ({ kind: Math.abs(factor - 1) < SLACK ? "congruent" : "similar", factor, pairs });
  if (one.kind === "circle" && other.kind === "circle") return by(other.r / one.r);
  if (one.kind === "ellipse" && other.kind === "ellipse") {
    const [a, b] = [one, other].map(({ rx, ry }) => [Math.max(rx, ry), Math.min(rx, ry)] as const) as [readonly [number, number], readonly [number, number]];
    return Math.abs(a[1] / a[0] - b[1] / b[0]) < SLACK ? by(b[0] / a[0]) : NOT_ALIKE;
  }
  if (one.kind === "arc" && other.kind === "arc" && one.form === other.form) return Math.abs(one.by - other.by) < SLACK ? by(other.r / one.r) : NOT_ALIKE;
  if (one.kind === "line" && other.kind === "line") return by(distance(other.a, other.b) / distance(one.a, one.b), [0, 1]);
  if (one.kind !== "polygon" || other.kind !== "polygon") return one.kind === other.kind ? null : NOT_ALIKE;
  const n = one.points.length;
  if (other.points.length !== n) return NOT_ALIKE;
  const measure = (points: readonly Pt[]) => ({ sides: sidesOf({ kind: "polygon", points }).map(([a, b]) => distance(a, b)), angles: insideAngles(points) });
  const [a, b] = [measure(one.points), measure(other.points)];
  const factor = b.sides.reduce((sum, s) => sum + s, 0) / a.sides.reduce((sum, s) => sum + s, 0);
  const reach = Math.max(...b.sides);
  for (const way of [1, -1]) {
    for (let start = 0; start < n; start += 1) {
      const corner = (i: number) => (((start + way * i) % n) + n) % n;
      const side = (i: number) => (way === 1 ? corner(i) : corner(i + 1));
      if (a.angles.every((angle, i) => Math.abs(angle - b.angles[corner(i)]!) < SLACK) && a.sides.every((s, i) => Math.abs(s * factor - b.sides[side(i)]!) < reach * SLACK)) return by(factor, a.sides.map((_, i) => corner(i)));
    }
  }
  return NOT_ALIKE;
}

/** The comparison in a sentence, with the corners in the order in which they go together. */
export function comparisonText(parts: Parts, resolved: Resolved, ids: readonly [string, string]): string | null {
  const [one, other] = ids.map((id) => findIn(parts, id));
  const result = compared(resolved.get(ids[0]), resolved.get(ids[1]));
  if (!one || !other || !result) return null;
  const first = titleOf(parts, one);
  const corners = other.kind === "polygon" ? other.points.map((id) => findIn(parts, id)?.name ?? "") : imageNames(parts, other);
  const second = result.pairs.length > 2 && corners.every(Boolean) ? result.pairs.map((i) => corners[i]).join("") : titleOf(parts, other);
  if (result.kind === "different") return `${upper(first)} and ${second} are neither congruent nor similar.`;
  if (result.kind === "congruent") return `${upper(first)} and ${second} are congruent.`;
  return `${upper(first)} and ${second} are similar. Lengths in the second are ${rounded(result.factor, 3)} times those in the first, and its area ${rounded(result.factor ** 2, 3)} times.`;
}
export const upper = (text: string): string => `${text[0]?.toUpperCase() ?? ""}${text.slice(1)}`;

// ---------------------------------------------------------------- symmetry

/** The two corners or middles of sides that each line of symmetry of a polygon goes through: 0 is the first corner and 0.5 the middle of the first side. */
function mirrorsOf(points: readonly Pt[]): [number, number][] {
  const n = points.length;
  const reach = Math.max(...sidesOf({ kind: "polygon", points }).map(([a, b]) => distance(a, b)));
  const place = (at: number) => (Number.isInteger(at) ? points[at]! : middle(points[Math.floor(at)]!, points[(Math.floor(at) + 1) % n]!));
  const found: [number, number][] = [];
  // Half a turn along its outline from where a mirror goes in is where it comes out.
  for (let k = 0; k < n; k += 1) {
    const [from, to] = [k / 2, k / 2 + n / 2];
    const mirror = [place(from), place(to % n)] as const;
    if (distance(...mirror) < reach * 1e-9) continue;
    const isMirror = points.every((p, i) => distance(reflected(p, ...mirror), points[(((k - i) % n) + n) % n]!) < reach * SLACK);
    if (isMirror) found.push([from, to % n]);
  }
  return found;
}

/** How many times a shape looks the same in one whole turn. */
function turnsOf(shown: Shown | null): number | null {
  if (shown?.kind === "circle") return Infinity;
  if (shown?.kind === "ellipse") return 2;
  if (shown?.kind !== "polygon") return null;
  const { points } = shown;
  const n = points.length;
  const angles = insideAngles(points);
  const sides = sidesOf(shown).map(([a, b]) => distance(a, b));
  const reach = Math.max(...sides);
  let count = 0;
  for (let step = 0; step < n; step += 1) if (sides.every((s, i) => Math.abs(s - sides[(i + step) % n]!) < reach * SLACK && Math.abs(angles[i]! - angles[(i + step) % n]!) < SLACK * TURN)) count += 1;
  return count;
}

/** Draws a shape's lines of symmetry through its own corners and the middles of its sides, so that they move with it. */
export function withMirrors(parts: Parts, resolved: Resolved, id: string): { parts: Parts; ids: string[]; note: string } | null {
  const object = findIn(parts, id);
  const shown = resolved.get(id);
  if (!object || !shown) return null;
  const turns = turnsOf(shown);
  const about = turns !== null && Number.isFinite(turns) ? ` It has rotational symmetry of order ${turns}.` : "";
  if (shown.kind === "circle") return { parts, ids: [], note: "Every line through the centre of a circle is a line of symmetry." };
  if (object.kind !== "polygon" || shown.kind !== "polygon") return null;
  const mirrors = mirrorsOf(shown.points);
  if (mirrors.length === 0) return { parts, ids: [], note: `${upper(titleOf(parts, object))} has no lines of symmetry.${about}` };
  const draft = new Draft(parts);
  const n = object.points.length;
  const point = (at: number) => {
    const i = Math.floor(at);
    return Number.isInteger(at) ? object.points[i]! : draft.add({ kind: "point", at: { by: "midpoint", of: [object.points[i]!, object.points[(i + 1) % n]!] }, isDot: false });
  };
  const ids = mirrors.map(([from, to]) => {
    const line = draft.segment(point(from), point(to), "line");
    draft.change(line, "line", (o) => ({ ...o, style: { color: "red", width: 1, isDashed: true } }));
    return line;
  });
  return { parts: draft.parts, ids, note: `${mirrors.length} ${mirrors.length === 1 ? "line" : "lines"} of symmetry.${about}` };
}
