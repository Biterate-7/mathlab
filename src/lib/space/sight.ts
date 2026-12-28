import type { Spot } from "@/lib/editing/handles";
import type { Camera, Placement, Vector } from "@/lib/notebook/figures";
import { FIELD_OF_VIEW, basis, eyeOf } from "./camera";
import { add, cross, dot, scaled, size, subtract, unit, type Mesh } from "./geometry";
import { isInPlace, returner, turnedBy, undone } from "./placement";

/** A line or plane seen more nearly end-on than this can't be aimed at: a pixel would be a mile. */
const TOO_FLAT = 0.1;

/**
 * A scene as it is seen at one moment. It says where a place in space is on
 * screen and, the other way round, what a spot on screen means in space, which
 * is always a whole line of places until something says which of them is meant.
 */
export class Sight {
  private readonly eye: Vector;
  private readonly axes: ReturnType<typeof basis>;
  private readonly focal: number;

  /** With a placement, everything is said in the coordinates of the object that lies there. */
  constructor(
    readonly camera: Camera,
    readonly width: number,
    readonly height: number,
    placement: Placement | null = null,
  ) {
    const [eye, { right, up, back }] = [eyeOf(camera), basis(camera)];
    if (placement && !isInPlace(placement)) {
      const turn = undone(placement.turn);
      this.eye = returner({ position: placement.position, turn: placement.turn })(eye);
      this.axes = { right: turnedBy(turn, right), up: turnedBy(turn, up), back: turnedBy(turn, back) };
    } else [this.eye, this.axes] = [eye, { right, up, back }];
    this.focal = height / 2 / Math.tan((FIELD_OF_VIEW * Math.PI) / 360);
  }
  /** The same view, said in the coordinates of an object that lies somewhere else. */
  within(placement: Placement | null): Sight {
    return isInPlace(placement) ? this : new Sight(this.camera, this.width, this.height, placement);
  }

  get right(): Vector { return this.axes.right; }
  get up(): Vector { return this.axes.up; }
  /** Towards the viewer. */
  get back(): Vector { return this.axes.back; }

  spot(place: Vector): Spot {
    const depth = this.depthOf(place);
    const from = subtract(place, this.eye);
    return { left: this.width / 2 + (this.focal * dot(from, this.axes.right)) / depth, top: this.height / 2 - (this.focal * dot(from, this.axes.up)) / depth };
  }
  /** How far in front of the eye a place is. */
  depthOf(place: Vector): number {
    return Math.max(1e-6, -dot(subtract(place, this.eye), this.axes.back));
  }
  /** The place seen at a spot that is that far in front of the eye. */
  atDepth(at: Spot, depth: number): Vector {
    return add(this.eye, scaled(this.towards(at), depth));
  }
  /** Where to draw a mark, or null if that is off the picture. */
  shown(place: Vector): Spot | null {
    const at = this.spot(place);
    return at.left >= -4 && at.top >= -4 && at.left <= this.width + 4 && at.top <= this.height + 4 ? at : null;
  }

  /** The direction from the eye through a spot. */
  private towards({ left, top }: Spot): Vector {
    const { right, up, back } = this.axes;
    return subtract(add(scaled(right, (left - this.width / 2) / this.focal), scaled(up, (this.height / 2 - top) / this.focal)), back);
  }

  /** The place on a plane that is seen at a spot, or null if the plane is seen edge-on or lies behind. */
  onPlane(at: Spot, through: Vector, normal: Vector): Vector | null {
    const direction = this.towards(at);
    const against = dot(direction, unit(normal));
    if (Math.abs(against) < TOO_FLAT * size(direction)) return null;
    const far = dot(subtract(through, this.eye), unit(normal)) / against;
    return far > 0 ? add(this.eye, scaled(direction, far)) : null;
  }

  /** How far along a line, from `through`, the place nearest to a spot is. Null if the line points at the viewer. */
  onLine(at: Spot, through: Vector, direction: Vector): number | null {
    const along = unit(direction);
    const view = unit(subtract(through, this.eye));
    // The plane that holds the line and faces the viewer as far as it can.
    const facing = subtract(view, scaled(along, dot(view, along)));
    if (size(facing) < TOO_FLAT) return null;
    const hit = this.onPlane(at, through, facing);
    return hit && dot(subtract(hit, through), along);
  }

  /** The place seen at a spot that is as deep in the picture as another. */
  beside(at: Spot, through: Vector): Vector {
    return this.onPlane(at, through, this.axes.back) ?? through;
  }

  /** The nearest place of a mesh that is seen at a spot. */
  hit(mesh: Mesh, at: Spot): Vector | null {
    const direction = this.towards(at);
    let least = Infinity;
    for (const [i, j, k] of mesh.triangles) {
      const a = mesh.points[i]!;
      const [e, f] = [subtract(mesh.points[j]!, a), subtract(mesh.points[k]!, a)];
      const p = cross(direction, f);
      const size = dot(e, p);
      if (Math.abs(size) < 1e-14) continue;
      const from = subtract(this.eye, a);
      const u = dot(from, p) / size;
      if (u < 0 || u > 1) continue;
      const q = cross(from, e);
      const v = dot(direction, q) / size;
      if (v < 0 || u + v > 1) continue;
      const far = dot(f, q) / size;
      if (far > 0 && far < least) least = far;
    }
    return least === Infinity ? null : add(this.eye, scaled(direction, least));
  }

  /** The direction from the middle of a ball to the place on it seen at a spot, on its near side or its far one. Beside the ball it is the nearest place on its edge. */
  onBall(at: Spot, centre: Vector, radius: number, isNear: boolean): Vector {
    const direction = unit(this.towards(at));
    const out = subtract(centre, this.eye);
    const along = dot(out, direction);
    const past = subtract(scaled(direction, along), out);
    const deep = radius * radius - dot(past, past);
    return unit(deep > 0 ? add(past, scaled(direction, (isNear ? -1 : 1) * Math.sqrt(deep))) : past);
  }

  /** Whether a direction, or a plane given by its normal, is seen well enough to be moved along. */
  canFollow(through: Vector, direction: Vector): boolean {
    const along = unit(direction);
    const view = unit(subtract(through, this.eye));
    return size(subtract(view, scaled(along, dot(view, along)))) >= TOO_FLAT;
  }
  faces(through: Vector, normal: Vector): boolean {
    return Math.abs(dot(unit(subtract(through, this.eye)), unit(normal))) >= TOO_FLAT * 1.5;
  }

  /** The size of a pixel in the scene, at the depth of a place. */
  unitAt(place: Vector): number {
    return Math.max(1e-9, -dot(subtract(place, this.eye), this.axes.back)) / this.focal;
  }

  /** Pixels from a spot to a line through places. */
  distanceTo(line: readonly Vector[], at: Spot): number {
    let least = Infinity;
    let from = line[0] && this.spot(line[0]);
    for (const place of line.slice(1)) {
      const to = this.spot(place);
      least = Math.min(least, toSegment(at, from!, to));
      from = to;
    }
    return least;
  }

  /** Whether a spot is inside a closed outline, however it is turned. */
  isInside(outline: readonly Vector[], at: Spot): boolean {
    const spots = outline.map((p) => this.spot(p));
    let inside = false;
    for (let i = 0, j = spots.length - 1; i < spots.length; j = i, i += 1) {
      const [a, b] = [spots[i]!, spots[j]!];
      if (a.top > at.top !== b.top > at.top && at.left < ((b.left - a.left) * (at.top - a.top)) / (b.top - a.top) + a.left) inside = !inside;
    }
    return inside;
  }
}

function toSegment(p: Spot, a: Spot, b: Spot): number {
  const [dx, dy] = [b.left - a.left, b.top - a.top];
  const long = dx * dx + dy * dy;
  const t = long > 0 ? Math.min(1, Math.max(0, ((p.left - a.left) * dx + (p.top - a.top) * dy) / long)) : 0;
  return Math.hypot(p.left - a.left - dx * t, p.top - a.top - dy * t);
}
