import type { Camera, Vector } from "@/lib/notebook/figures";
import { add, cross, dot, scaled, subtract, unit } from "./geometry";

/** Looking at a scene. The same arithmetic places the picture, its labels and its printed copy. */
export const FIELD_OF_VIEW = 32;
export interface Bounds {
  center: Vector;
  radius: number;
}

const radians = (d: number) => (d * Math.PI) / 180;
/** Far enough back to see everything, in a tall frame as well as a wide one. */
export const fittingDistance = (radius: number, aspect: number): number =>
  (Math.max(radius, 1e-3) * 1.12) / (Math.sin(radians(FIELD_OF_VIEW / 2)) * Math.min(1, Math.max(0.3, aspect)));

export const VIEWS = {
  usual: { label: "Usual view", azimuth: -58, elevation: 20 },
  front: { label: "Front", azimuth: -90, elevation: 0 },
  side: { label: "Side", azimuth: 0, elevation: 0 },
  above: { label: "From above", azimuth: -90, elevation: 90 },
} as const;
export type ViewName = keyof typeof VIEWS;

export const homeCamera = (bounds: Bounds, aspect: number, view: ViewName = "usual"): Camera => ({
  azimuth: VIEWS[view].azimuth, elevation: VIEWS[view].elevation, distance: fittingDistance(bounds.radius, aspect), target: bounds.center,
});

/** The directions right, up and towards the viewer. Well defined even from straight above. */
export function basis({ azimuth, elevation }: Camera): { right: Vector; up: Vector; back: Vector } {
  const [a, e] = [radians(azimuth), radians(elevation)];
  const back: Vector = [Math.cos(e) * Math.cos(a), Math.cos(e) * Math.sin(a), Math.sin(e)];
  const right: Vector = [-Math.sin(a), Math.cos(a), 0];
  return { right, up: cross(back, right), back };
}
export const eyeOf = (camera: Camera): Vector => add(camera.target, scaled(basis(camera).back, camera.distance));

export interface Projected {
  x: number;
  y: number;
  /** Distance in front of the eye. */
  depth: number;
}
export function projector(camera: Camera, width: number, height: number): (p: Vector) => Projected {
  const { right, up, back } = basis(camera);
  const eye = eyeOf(camera);
  const focal = height / 2 / Math.tan(radians(FIELD_OF_VIEW / 2));
  return (p) => {
    const d = subtract(p, eye);
    const depth = Math.max(1e-6, -dot(d, back));
    return { x: width / 2 + (focal * dot(d, right)) / depth, y: height / 2 - (focal * dot(d, up)) / depth, depth };
  };
}

const wrap = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;
export const orbit = (c: Camera, right: number, up: number): Camera => ({
  ...c, azimuth: wrap(c.azimuth - right), elevation: Math.min(90, Math.max(-90, c.elevation + up)),
});
/** Moves the scene by pixels, keeping what is under the pointer there. */
export function slide(c: Camera, dx: number, dy: number, height: number): Camera {
  const { right, up } = basis(c);
  const perPixel = (2 * c.distance * Math.tan(radians(FIELD_OF_VIEW / 2))) / height;
  return { ...c, target: add(c.target, add(scaled(right, -dx * perPixel), scaled(up, dy * perPixel))) };
}
export const approach = (c: Camera, factor: number, bounds: Bounds): Camera => ({
  ...c, distance: Math.min(bounds.radius * 40 + 1, Math.max(bounds.radius * 0.4, c.distance * factor)),
});
export const lightFrom = (camera: Camera): Vector => {
  const { right, up, back } = basis(camera);
  return unit(add(add(scaled(right, -0.45), scaled(up, 0.7)), scaled(back, 0.9)));
};
