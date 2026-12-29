import type { Plot } from "@/lib/math/plot";
import type { Viewport } from "@/lib/notebook/model";

/** Beyond these spans, double precision makes plots misleading. */
export const MIN_SPAN = 1e-6;
export const MAX_SPAN = 1e9;

const widthOf = (v: Viewport) => v.xMax - v.xMin;
const heightOf = (v: Viewport) => v.yMax - v.yMin;

export const sameViewport = (a: Viewport, b: Viewport): boolean => {
  const close = (p: number, q: number, span: number) => Math.abs(p - q) <= span * 1e-9;
  return (
    close(a.xMin, b.xMin, widthOf(a)) &&
    close(a.xMax, b.xMax, widthOf(a)) &&
    close(a.yMin, b.yMin, heightOf(a)) &&
    close(a.yMax, b.yMax, heightOf(a))
  );
};

/** Keeps the horizontal range and centre, and sets the height so units match. */
export function equalizeScale(v: Viewport, width: number, height: number): Viewport {
  if (width <= 0 || height <= 0) return v;
  const middle = (v.yMin + v.yMax) / 2;
  const half = (widthOf(v) * height) / width / 2;
  return { ...v, yMin: middle - half, yMax: middle + half };
}

/** Scales about a fixed point, given as fractions from the left and the bottom. */
export function zoomViewport(v: Viewport, factor: number, fx = 0.5, fy = 0.5): Viewport {
  const w = widthOf(v) * factor;
  const h = heightOf(v) * factor;
  if (Math.min(w, h) < MIN_SPAN || Math.max(w, h) > MAX_SPAN) return v;
  const x = v.xMin + widthOf(v) * fx;
  const y = v.yMin + heightOf(v) * fy;
  return { xMin: x - w * fx, xMax: x + w * (1 - fx), yMin: y - h * fy, yMax: y + h * (1 - fy) };
}

export function panViewport(v: Viewport, right: number, up: number): Viewport {
  const dx = widthOf(v) * right;
  const dy = heightOf(v) * up;
  return { xMin: v.xMin + dx, xMax: v.xMax + dx, yMin: v.yMin + dy, yMax: v.yMax + dy };
}

/** Rounds a coordinate to what the current zoom can meaningfully show. */
export function formatCoordinate(value: number, span: number): string {
  const digits = Math.min(12, Math.max(0, 3 - Math.floor(Math.log10(span))));
  const text = value.toFixed(digits);
  const trimmed = text.includes(".") ? text.replace(/\.?0+$/, "") : text;
  return (trimmed === "-0" ? "0" : trimmed).replace("-", "−");
}

/**
 * Where a point's label goes so that the curve through it doesn't run across
 * the words: under a lowest point, over a highest, and to the clear side of a slope.
 */
export function labelOffset(point: { x: number; y: number }, plots: Plot[], length: number): [number, number] {
  const through = plots.find((p) => p.kind === "y-of-x" && Math.abs(p.f(point.x) - point.y) <= 1e-6 * (1 + Math.abs(point.y)));
  if (through?.kind !== "y-of-x") return [8, 12];
  const step = 0.05 * (1 + Math.abs(point.x));
  const [before, after] = [through.f(point.x - step) - point.y, through.f(point.x + step) - point.y];
  const middle = -3.2 * length;
  if (before >= 0 && after >= 0) return [middle, -15];
  if (before <= 0 && after <= 0) return [middle, 15];
  return [8, after > before ? -13 : 13];
}

/** A point as it is written beside it, to three decimal places at most. */
export const coordinatesOf = ({ x, y }: { x: number; y: number }): string => `(${formatCoordinate(x, 1)}, ${formatCoordinate(y, 1)})`;
