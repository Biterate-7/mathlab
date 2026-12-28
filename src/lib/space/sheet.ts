import type { Spot } from "@/lib/hands/types";
import type { Vector } from "@/lib/notebook/figures";
import { add, dot, scaled } from "./geometry";
import type { Sight } from "./sight";

/** The upright and level planes a flat drawing can lie on, by the axes it runs along. */
const PLANES = [
  { axes: [0, 1], normal: [0, 0, 1], names: ["x", "y"] },
  { axes: [0, 2], normal: [0, 1, 0], names: ["x", "z"] },
  { axes: [1, 2], normal: [1, 0, 0], names: ["y", "z"] },
] as const satisfies readonly { axes: readonly [number, number]; normal: Vector; names: readonly [string, string] }[];
type Plane = (typeof PLANES)[number];

const facing = (sight: Sight): Plane => PLANES.reduce((best, plane) => (Math.abs(dot(plane.normal as unknown as Vector, sight.back)) > Math.abs(dot(best.normal as unknown as Vector, sight.back)) + 1e-9 ? plane : best) as Plane);

/** A flat sheet in the middle of a scene, on whichever plane faces the viewer most. It stays put once something is drawn on it. */
export class FlatSheet {
  private held: { plane: Plane; through: Vector } | null = null;

  constructor(private readonly isBlank: () => boolean) {}

  private at(sight: Sight): { plane: Plane; through: Vector } {
    if (this.held === null || this.isBlank()) this.held = { plane: facing(sight), through: sight.camera.target };
    return this.held;
  }
  names(sight: Sight): readonly [string, string] {
    return this.at(sight).plane.names;
  }
  place(sight: Sight, spot: Spot): [number, number] | null {
    const { plane, through } = this.at(sight);
    const hit = sight.onPlane(spot, through, plane.normal as unknown as Vector);
    return hit && [hit[plane.axes[0]], hit[plane.axes[1]]];
  }
  unit(sight: Sight): number[] {
    const size = sight.unitAt(this.at(sight).through);
    return [size, size];
  }
  toSpace(sight: Sight, [u, v]: readonly number[]): Vector {
    const { plane, through } = this.at(sight);
    const place: Vector = [...through];
    place[plane.axes[0]] = u!;
    place[plane.axes[1]] = v!;
    return place;
  }
}

/** How far a drawing comes forward for a hand that seems this many times as large as when it began, beside the height of the picture. */
const FORWARD = 1.6;
/**
 * A place in the air. Across the picture it is where the finger points. How deep
 * it is can only be told from how large the hand seems, `nearer` being the
 * logarithm of that, so depth is much rougher than the rest.
 */
export function inTheAir(sight: Sight, spot: Spot, nearer: number): Vector | null {
  const { target } = sight.camera;
  const through = add(target, scaled(sight.back, nearer * FORWARD * sight.height * sight.unitAt(target)));
  return sight.onPlane(spot, through, sight.back);
}
