import { MAX_SPAN, MIN_SPAN } from "@/lib/graph/viewport";
import type { View } from "../project/model";
import type { Window } from "../sampling/curve";

export interface Size {
  width: number;
  height: number;
}
export const spanOf = ([a, b]: readonly [number, number]): number => b - a;

/** Between the graph's numbers and the pixels it is drawn on. */
export interface Scale {
  toX(x: number): number;
  toY(y: number): number;
  fromX(px: number): number;
  fromY(py: number): number;
  /** Pixels to one unit. */
  kx: number;
  ky: number;
}
export function scaleOf(view: View, { width, height }: Size): Scale {
  const [kx, ky] = [width / spanOf(view.x), height / spanOf(view.y)];
  return { kx, ky, toX: (x) => (x - view.x[0]) * kx, toY: (y) => height - (y - view.y[0]) * ky, fromX: (px) => view.x[0] + px / kx, fromY: (py) => view.y[0] + (height - py) / ky };
}

/** One unit as long across as it is up, by changing how much is seen up or across. */
export function squared(view: View, { width, height }: Size, keeps: "x" | "y" = "x"): View {
  if (!(width > 0) || !(height > 0)) return view;
  const around = ([a, b]: readonly [number, number], half: number): [number, number] => [(a + b) / 2 - half, (a + b) / 2 + half];
  return keeps === "x" ? { x: view.x, y: around(view.y, (spanOf(view.x) * height) / width / 2) } : { x: around(view.x, (spanOf(view.y) * width) / height / 2), y: view.y };
}
/** Everything in a view and nothing cut off, with equal scales. */
export function covering(view: View, size: Size): View {
  const wide = squared(view, size, "x");
  return spanOf(wide.y) >= spanOf(view.y) ? wide : squared(view, size, "y");
}
const isUsable = ([a, b]: readonly [number, number]) => Number.isFinite(a) && Number.isFinite(b) && b - a >= MIN_SPAN && b - a <= MAX_SPAN * 1e3 && b - a > Math.max(Math.abs(a), Math.abs(b)) * 1e-11;
export const isSoundView = (view: View): boolean => isUsable(view.x) && isUsable(view.y);

/** Zooms about a place that stays where it is. A factor under one goes closer. */
export function zoomed(view: View, factorX: number, factorY: number, at: { x: number; y: number }): View {
  const about = ([a, b]: readonly [number, number], c: number, k: number): [number, number] => [c + (a - c) * k, c + (b - c) * k];
  const next = { x: about(view.x, at.x, factorX), y: about(view.y, at.y, factorY) };
  return isSoundView(next) ? next : view;
}
export function panned(view: View, dx: number, dy: number): View {
  const next: View = { x: [view.x[0] + dx, view.x[1] + dx], y: [view.y[0] + dy, view.y[1] + dy] };
  return isSoundView(next) ? next : view;
}

/** How much more than what is seen is drawn, so that moving a little needs nothing new. */
const MARGIN = 0.2;
/** What to sample for a view. The window from before is kept while it still serves. */
export function windowFor(view: View, { width, height }: Size, before: Window | null): Window {
  if (before) {
    const near = (a: number, b: number) => Math.abs(a / b - 1) < 1e-9;
    const holds = (seen: readonly [number, number], had: readonly [number, number]) => seen[0] >= had[0] && seen[1] <= had[1];
    if (near(spanOf(before.x) / before.width, spanOf(view.x) / width) && near(spanOf(before.y) / before.height, spanOf(view.y) / height) && holds(view.x, before.x) && holds(view.y, before.y)) return before;
  }
  const [dx, dy] = [spanOf(view.x) * MARGIN, spanOf(view.y) * MARGIN];
  return { x: [view.x[0] - dx, view.x[1] + dx], y: [view.y[0] - dy, view.y[1] + dy], width: width * (1 + 2 * MARGIN), height: height * (1 + 2 * MARGIN) };
}
/** Rounded to what a pixel can tell apart, which is as finely as anything can be placed by hand. */
export function toPixel(v: number, perPixel: number): number {
  const digits = Math.min(14, Math.max(0, Math.ceil(-Math.log10(perPixel))));
  const rounded = Number(v.toFixed(digits));
  return rounded === 0 ? 0 : rounded;
}
