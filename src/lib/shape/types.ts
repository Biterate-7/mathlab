import type { MathJson } from "@/lib/math/types";

export interface Place {
  x: number;
  y: number;
}

/** A point on or beside a curve that can be moved to change its equation. */
export interface Control extends Place {
  id: string;
  /** What moving it means: “Vertex”, “Width”. */
  label: string;
  moves: "both" | "x" | "y";
}

/** The part of the plane on screen. It says which controls are worth offering and how finely to round. */
export interface Window {
  left: number;
  right: number;
  bottom: number;
  top: number;
}

/**
 * A curve that can be changed by hand. It is a value: moving a control gives a new
 * shape and leaves the old one as it was, so that a drag always starts from the
 * curve as it was taken hold of and nothing builds up along the way.
 *
 * What is moved is the mathematics. The curve is then drawn from `json`, and
 * the equation written from it, so neither can differ from the other.
 */
export interface Shape {
  /** “Parabola”. */
  name: string;
  /** The whole expression. */
  json: MathJson;
  controls(window: Window): Control[];
  /** The curve once that control is as near to a place as it can go. Unchanged if it can’t go there. */
  drag(id: string, to: Place, window: Window): Shape;
  /** The whole curve moved. */
  shift(dx: number, dy: number, window: Window): Shape;
}

/** 1, 2 or 5 times a power of ten, at least as large as `least`. */
export function niceStep(least: number): number {
  const base = 10 ** Math.floor(Math.log10(least));
  return ([1, 2, 5, 10].find((n) => n * base >= least * (1 - 1e-9)) ?? 10) * base;
}
const onStep = (v: number, step: number) => {
  const digits = Math.min(12, Math.max(0, Math.ceil(-Math.log10(step) - 1e-9)));
  const rounded = Number((Math.round(v / step) * step).toFixed(digits));
  return rounded === 0 ? 0 : rounded;
};
/**
 * Rounds a place to what a hand can aim at, about two pixels, and catches on
 * whole grid lines. Equations stay readable that way: y = (x − 2)², not
 * y = (x − 1.98734)².
 */
export function snap(v: number, span: number): number {
  const major = onStep(v, niceStep(span / 20));
  return Math.abs(v - major) < niceStep(span / 20) * 0.07 ? major : onStep(v, niceStep(span / 500));
}
export const snapX = (x: number, w: Window) => snap(x, w.right - w.left);
export const snapY = (y: number, w: Window) => snap(y, w.top - w.bottom);
/** An error in height too small to see. */
export const slackOf = (w: Window) => (w.top - w.bottom) / 20_000;
