import type { Placement, Vector } from "@/lib/notebook/figures";
import { add, cross, dot, scaled, size, unit } from "./geometry";

/**
 * Where an object lies in space, and how it is turned. A turn is a unit
 * quaternion, [x, y, z, w]: any two can be joined, in any order and about any
 * axes, and there is no way of lying at which a turn gets stuck or jumps.
 * Angles about x, y and z are only worked out to be shown and saved.
 */
export type Turn = Placement["turn"];
/** While both hands hold an object it may also be larger than it was. */
export interface Lying extends Placement {
  scale: number;
}

export const UNTURNED: Turn = [0, 0, 0, 1];
export const IN_PLACE: Placement = { position: [0, 0, 0], turn: UNTURNED };

const RADIAN = Math.PI / 180;

/** The turn `first`, and then the turn `next`. */
export function joined(next: Turn, first: Turn): Turn {
  const [ax, ay, az, aw] = next;
  const [bx, by, bz, bw] = first;
  const whole = [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz];
  // Rounding would otherwise build up over a long drag, and shear the object.
  const length = Math.hypot(...whole);
  return whole.map((v) => v / length) as Turn;
}
/** Anticlockwise, seen with the axis pointing at the viewer. */
export function about(axis: Vector, degrees: number): Turn {
  const half = (degrees * RADIAN) / 2;
  const [x, y, z] = scaled(unit(axis), Math.sin(half));
  return [x, y, z, Math.cos(half)];
}
export const undone = ([x, y, z, w]: Turn): Turn => [-x, -y, -z, w];

export function turnedBy([x, y, z, w]: Turn, v: Vector): Vector {
  const t = scaled(cross([x, y, z], v), 2);
  return add(add(v, scaled(t, w)), cross([x, y, z], t));
}

/** Turns about x, then y, then z, in degrees, as solids keep them. */
export const fromAngles = ([x, y, z]: Vector): Turn => joined(about([0, 0, 1], z), joined(about([0, 1, 0], y), about([1, 0, 0], x)));
export const toAngles = (turn: Turn): Vector => anglesOf([turnedBy(turn, [1, 0, 0]), turnedBy(turn, [0, 1, 0]), turnedBy(turn, [0, 0, 1])]);

/** The turns about x, then y, then z that bring the axes to these three directions. */
export function anglesOf([x, y, z]: [Vector, Vector, Vector]): Vector {
  const degrees = (v: number) => { const d = Number((v / RADIAN).toFixed(1)); return d === 0 ? 0 : d; };
  const down = -x[2];
  // Turned a quarter about y, the turns about x and z are the same turn.
  if (Math.abs(down) > 1 - 1e-9) return [degrees(Math.atan2(-z[1], y[1])), degrees(Math.asin(Math.sign(down))), 0];
  return [degrees(Math.atan2(y[2], z[2])), degrees(Math.asin(down)), degrees(Math.atan2(x[1], x[0]))];
}
/** One axis and the degrees about it, between 0 and 180. */
export function axisOf([x, y, z, w]: Turn): { axis: Vector; degrees: number } {
  const way = w < 0 ? -1 : 1;
  const long = Math.hypot(x, y, z);
  return { axis: long < 1e-9 ? [0, 0, 1] : [(x * way) / long, (y * way) / long, (z * way) / long], degrees: (2 * Math.atan2(long, Math.abs(w))) / RADIAN };
}

/** From an object’s own coordinates to the scene’s. */
export const placer = ({ position, turn, scale = 1 }: Placement & { scale?: number }) => (p: Vector): Vector => add(turnedBy(turn, scale === 1 ? p : scaled(p, scale)), position);
/** And back. */
export const returner = ({ position, turn, scale = 1 }: Placement & { scale?: number }) => {
  const back = undone(turn);
  return (p: Vector): Vector => scaled(turnedBy(back, [p[0] - position[0], p[1] - position[1], p[2] - position[2]]), 1 / scale);
};

export const isInPlace = (placement: Placement | null | undefined): boolean =>
  !placement || (size(placement.position) === 0 && Math.abs(placement.turn[3]) > 1 - 1e-12);
/** Whether two are the same, give or take what nobody could see. */
export const isSame = (a: Lying, b: Lying): boolean => a.scale === b.scale && a.position.every((v, i) => v === b.position[i]) && Math.abs(dot4(a.turn, b.turn)) > 1 - 1e-12;
const dot4 = (a: Turn, b: Turn) => dot([a[0], a[1], a[2]], [b[0], b[1], b[2]]) + a[3] * b[3];
