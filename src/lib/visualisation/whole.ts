import type { FormPath } from "@/lib/form/read";
import type { Placement, Vector } from "@/lib/notebook/figures";
import { asDrawn } from "@/lib/space/geometry";
import { IN_PLACE, axisOf, isInPlace, toAngles } from "@/lib/space/placement";
import type { FormChange } from "./form-handles";
import type { RevolutionChange, Turned } from "./revolution-handles";
import { label as short } from "./scene";
import type { SolidChange } from "./solid-handles";
import type { SurfaceChange } from "./surface-handles";

/**
 * What becomes of a figure when the whole of it has been moved or turned. Where it
 * lies is kept beside its equation, which goes on being about its own axes.
 */
const kept = (lying: Placement): Placement | null => (isInPlace(lying) ? null : lying);

export const wholeSolid = ({ position, turn }: Placement): SolidChange => ({ position, rotation: toAngles(turn) });
export const wholeRevolution = (region: Turned, lying: Placement): RevolutionChange => ({ patch: { placement: kept(lying) }, region });
export const wholeSurface = (now: Pick<SurfaceChange, "json" | "stretch">, lying: Placement): SurfaceChange => ({ patch: { placement: kept(lying) }, ...now });
export const wholeForm = (paths: FormPath[], lying: Placement): FormChange => ({ patch: { placement: kept(lying) }, paths });

// ------------------------------------------------------------ saying where it is

/** What the axes of a figure are like, for saying where something is on them. */
interface Axes {
  /** How many times their size the heights of a surface are drawn. */
  stretch?: number;
  /** Whether y goes upwards, as it does for whatever is made from a flat curve. */
  isTurnedUp?: boolean;
}
const place = (v: Vector) => `(${v.map((n) => short(n)).join(", ")})`;
export const turnWords = (turn: Placement["turn"], { isTurnedUp = false }: Axes = {}): string => {
  if (Math.abs(turn[3]) > 1 - 1e-9) return "0°";
  const { axis: seen, degrees } = axisOf(turn);
  const axis = isTurnedUp ? asDrawn(seen) : seen;
  const own = axis.findIndex((v) => Math.abs(v) > 0.99995);
  return own >= 0
    ? `${short(Number((degrees * Math.sign(axis[own]!)).toFixed(1)))}° about the ${"xyz"[own]}-axis`
    : `${short(Number(degrees.toFixed(1)))}° about ${place(axis.map((v) => Number(v.toFixed(2))) as Vector)}`;
};
export const placementRows = ({ position: [x, y, z], turn }: Placement, axes: Axes = {}): { name: string; text: string }[] => [
  { name: "Moved by", text: place(axes.isTurnedUp ? asDrawn([x, y, z]) : [x, y, z / (axes.stretch ?? 1)]) },
  { name: "Turned by", text: turnWords(turn, axes) },
];
/** For the page and its printed copy, where an object is not where its equation says. */
export function placementNote(placement: Placement | null, axes: Axes = {}): string | null {
  if (isInPlace(placement)) return null;
  const { position, turn } = placement ?? IN_PLACE;
  const [moved, turned] = placementRows({ position, turn }, axes);
  const parts = [...(position.some((v) => v !== 0) ? [`moved by ${moved!.text}`] : []), ...(turned!.text === "0°" ? [] : [`turned ${turned!.text}`])];
  return `The equation is in the object’s own axes. Here it is ${parts.join(" and ")}.`;
}
