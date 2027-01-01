import type { SpaceView } from "../project/model";
import type { Size } from "../runtime/view";

/** Where a 3D graph is looked at from. The box always fills the same cube, from −1 to 1, whatever its numbers are. */
export type P3 = readonly [number, number, number];
export const FIELD = 30;
/** Far enough back for the whole cube to fit, with room round it for the numbers. */
const AWAY = 6.6;
const HALF_HEIGHT = AWAY * Math.tan((FIELD * Math.PI) / 360);
const STEEPEST = Math.PI / 2;

export interface Sight {
  eye: P3;
  target: P3;
  right: P3;
  up: P3;
  forward: P3;
  /** Half of what is seen from top to bottom, at the middle of the cube. */
  half: number;
  distance: number;
}
export function sightOf({ turn, tilt, zoom, pan }: Pick<SpaceView, "turn" | "tilt" | "zoom" | "pan">): Sight {
  const [ct, st, cu, su] = [Math.cos(turn), Math.sin(turn), Math.cos(tilt), Math.sin(tilt)];
  const forward: P3 = [-cu * ct, -cu * st, -su];
  const right: P3 = [-st, ct, 0];
  const up: P3 = [-su * ct, -su * st, cu];
  const [half, distance] = [HALF_HEIGHT / zoom, AWAY / zoom];
  const target = right.map((v, i) => -(v * pan[0] + up[i]! * pan[1])) as unknown as P3;
  return { eye: target.map((v, i) => v - forward[i]! * distance) as unknown as P3, target, right, up, forward, half, distance };
}
/** Where a place in the cube is on the screen, and how far off it is. Null behind the eye. */
export function project(p: P3, sight: Sight, isFlat: boolean, { width, height }: Size): { x: number; y: number; depth: number } | null {
  const d = p.map((v, i) => v - sight.eye[i]!) as unknown as P3;
  const along = (a: P3) => d[0] * a[0] + d[1] * a[1] + d[2] * a[2];
  const depth = along(sight.forward);
  if (!isFlat && depth <= 0.05) return null;
  // Half the height of the picture in units, at that depth.
  const half = (isFlat ? sight.half : depth * Math.tan((FIELD * Math.PI) / 360)) * Math.max(1, height / width);
  const k = height / 2 / half;
  return { x: width / 2 + along(sight.right) * k, y: height / 2 - along(sight.up) * k, depth };
}
export const turned = (view: SpaceView, dx: number, dy: number): Pick<SpaceView, "turn" | "tilt"> => ({
  turn: Math.atan2(Math.sin(view.turn - dx), Math.cos(view.turn - dx)), tilt: Math.min(STEEPEST, Math.max(-STEEPEST, view.tilt + dy)),
});
export const zoomedTo = (zoom: number, factor: number): number => Math.min(20, Math.max(0.2, zoom * factor));
