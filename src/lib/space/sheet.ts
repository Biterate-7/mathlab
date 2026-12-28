import type { Spot } from "@/lib/editing/handles";
import type { Vector } from "@/lib/notebook/figures";
import { dot } from "./geometry";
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

/** A place in the air, on the plane through the middle of the scene that faces the viewer. */
export const inTheAir = (sight: Sight, spot: Spot): Vector | null => sight.onPlane(spot, sight.camera.target, sight.back);
