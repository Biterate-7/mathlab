import { flatDistance } from "./landmarks";
import type { Point, Spot } from "./types";

/** From where hands are in the camera's picture to pixels on a graph. */
export interface Size {
  width: number;
  height: number;
}

/** The part of the picture that stands for the graph. Mirrored, in heights of the picture. */
export interface Area extends Spot, Size {}

/**
 * The largest box in the middle of the picture with the graph's own shape, so
 * that a hand moving equally far sideways and upwards moves the graph equally.
 */
export function trackingArea(pictureAspect: number, graph: Size, share: number): Area {
  const shape = graph.width / graph.height;
  const width = Math.min(pictureAspect * share, share * shape);
  const height = width / shape;
  return { width, height, left: (pictureAspect - width) / 2, top: (1 - height) / 2 };
}

/** Pixels of graph for each picture height a hand moves. The same in every direction. */
export const gain = (area: Area, graph: Size): number => graph.width / area.width;

/** The spot a hand points at, kept on the graph. */
export function spotAt(p: Pick<Point, "x" | "y">, area: Area, graph: Size, sensitivity: number): Spot {
  const place = (at: number, start: number, length: number, pixels: number) => {
    const share = 0.5 + ((at - start) / length - 0.5) * sensitivity;
    return Math.min(1, Math.max(0, share)) * pixels;
  };
  return { left: place(p.x, area.left, area.width, graph.width), top: place(p.y, area.top, area.height, graph.height) };
}

/** Pixels moved between two places, limited so that a misread hand can't fling the graph. */
export function displacement(from: Point, to: Point, scale: number, graph: Size): { dx: number; dy: number } {
  const most = Math.min(graph.width, graph.height) * 0.4;
  const [dx, dy] = [(to.x - from.x) * scale, (to.y - from.y) * scale];
  const size = Math.hypot(dx, dy);
  const by = size > most ? most / size : 1;
  return { dx: dx * by, dy: dy * by };
}

/** Natural logarithm of the magnification asked for by hands that were `start` apart and are now `now` apart. */
const DEAD_ZONE = 0.035;
export function zoomAsked(start: number, now: number, sensitivity: number): number {
  if (!(start > 0) || !(now > 0)) return 0;
  const change = Math.log(now / start);
  // Hands held still are never quite still. The edge of the dead zone is smooth, so leaving it makes no jump.
  return Math.sign(change) * Math.max(0, Math.abs(change) - DEAD_ZONE) * sensitivity * 1.5;
}

/** The fastest a graph may be magnified: about nine times in a second. */
const FASTEST = 2.2;
const SETTLE_SECONDS = 0.07;
/** The next step from the magnification shown towards the one asked for. Both are logarithms. */
export function zoomStep(shown: number, asked: number, seconds: number): number {
  const step = (asked - shown) * (1 - Math.exp(-seconds / SETTLE_SECONDS));
  const most = FASTEST * seconds;
  return Math.min(most, Math.max(-most, step));
}

export const handsApart = (a: Point, b: Point): number => flatDistance(a, b);
