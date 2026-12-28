import type { FormPath } from "@/lib/form/read";
import { DIMENSIONS } from "@/lib/math/solids";
import type { Form, Placement, Revolution, Solid, Surface, Vector } from "@/lib/notebook/figures";
import { asDrawn } from "@/lib/space/geometry";
import { IN_PLACE, axisOf, isInPlace, toAngles, type Lying } from "@/lib/space/placement";
import type { FormChange } from "./form-handles";
import type { RevolutionChange, Turned } from "./revolution-handles";
import { label as short } from "./scene";
import { resized, type SolidChange } from "./solid-handles";
import { grownForm, legal, stretchedRevolution, stretchedSurface } from "./stretch";
import type { SurfaceChange } from "./surface-handles";

/**
 * What becomes of a figure when the whole of it has been moved, turned, or made
 * larger by two hands. Where it lies is kept beside its equation, which goes on
 * being about its own axes. Its size is always written into the equation itself.
 */
const kept = ({ position, turn }: Lying): Placement | null => (isInPlace({ position, turn }) ? null : { position, turn });

export const wholeSolid = (solid: Solid, lying: Lying): SolidChange => ({
  position: lying.position,
  rotation: toAngles(lying.turn),
  ...(lying.scale === 1 ? {} : resized(solid, Object.fromEntries(DIMENSIONS[solid.shape].map(({ key }) => [key, legal(solid[key] * lying.scale)])))),
});
export function wholeRevolution(figure: Revolution, region: Turned, lying: Lying): RevolutionChange {
  const change: RevolutionChange = lying.scale === 1 ? { patch: {}, region } : stretchedRevolution(figure, region, lying.scale, lying.scale);
  return { ...change, patch: { ...change.patch, placement: kept(lying) } };
}
export function wholeSurface(figure: Surface, now: Pick<SurfaceChange, "json" | "stretch">, lying: Lying): SurfaceChange {
  const change: SurfaceChange = lying.scale === 1 ? { patch: {}, ...now } : stretchedSurface(figure, now, [lying.scale, lying.scale], lying.scale);
  return { ...change, patch: { ...change.patch, placement: kept(lying) } };
}
export function wholeForm(figure: Form, paths: FormPath[], lying: Lying): FormChange {
  const change: FormChange = lying.scale === 1 ? { patch: {}, paths } : grownForm(figure, paths, lying.scale);
  return { ...change, patch: { ...change.patch, placement: kept(lying) } };
}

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
