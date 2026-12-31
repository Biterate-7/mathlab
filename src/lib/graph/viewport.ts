import type { View } from "@/lib/grapher/project/model";
import type { Viewport } from "@/lib/notebook/model";

/** Beyond these spans, double precision makes plots misleading. */
export const MIN_SPAN = 1e-6;
export const MAX_SPAN = 1e9;

export const viewportOf = ({ x, y }: View): Viewport => ({ xMin: x[0], xMax: x[1], yMin: y[0], yMax: y[1] });
export const viewFrom = ({ xMin, xMax, yMin, yMax }: Viewport): View => ({ x: [xMin, xMax], y: [yMin, yMax] });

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
