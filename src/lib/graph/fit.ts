import type { Shown } from "@/lib/grapher/project/outside";
import { DEFAULT_VIEWPORT, type Viewport } from "@/lib/notebook/model";

const SAMPLES = 240;
const inside = (v: Viewport, x: number, y: number) => x >= v.xMin && x <= v.xMax && y >= v.yMin && y <= v.yMax;

/** Whether a view shows enough of each curve to be worth keeping. */
export function showsWell(plots: Shown[], view: Viewport): boolean {
  return plots.every((plot) => {
    if (plot.kind === "point") return inside(view, plot.x, plot.y);
    if (plot.kind !== "y-of-x") return true;
    const ys = Array.from({ length: SAMPLES + 1 }, (_, i) => plot.f(view.xMin + ((view.xMax - view.xMin) * i) / SAMPLES));
    return ys.filter((y) => y >= view.yMin && y <= view.yMax).length >= SAMPLES * 0.12;
  });
}

/**
 * Chooses what part of the plane a new graph shows. The usual view is kept when
 * it shows the curves well; otherwise the axes are scaled apart to fit them.
 */
export function fitGraph(plots: Shown[], xRange: [number, number] | null): { viewport: Viewport; equalScale: boolean } {
  const points = plots.flatMap((p) => (p.kind === "point" ? [p] : []));
  const curves = plots.flatMap((p) => (p.kind === "y-of-x" ? [p.f] : []));
  const usual = { viewport: { ...DEFAULT_VIEWPORT }, equalScale: true };
  const sample = (from: number, to: number) =>
    curves.map((f) => Array.from({ length: SAMPLES + 1 }, (_, i) => f(from + ((to - from) * i) / SAMPLES)).filter(Number.isFinite));

  if (!xRange) {
    const visible = sample(DEFAULT_VIEWPORT.xMin, DEFAULT_VIEWPORT.xMax).every((ys) => {
      const shown = ys.filter((y) => y >= DEFAULT_VIEWPORT.yMin && y <= DEFAULT_VIEWPORT.yMax);
      return ys.length === 0 || shown.length >= SAMPLES * 0.12;
    });
    if (visible && points.every((p) => inside(DEFAULT_VIEWPORT, p.x, p.y))) return usual;
  }

  let [xMin, xMax] = xRange ?? [DEFAULT_VIEWPORT.xMin, DEFAULT_VIEWPORT.xMax];
  if (!xRange && points.length > 0) {
    const xs = points.map((p) => p.x);
    const [low, high] = [Math.min(...xs), Math.max(...xs)];
    const margin = Math.max((high - low) * 0.6, 2);
    [xMin, xMax] = [low - margin, high + margin];
  }
  // The ends of each curve are trimmed, so that one near a pole doesn't flatten the rest.
  const ys = [
    ...points.map((p) => p.y),
    ...sample(xMin, xMax).flatMap((values) => {
      const sorted = values.sort((a, b) => a - b);
      const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
      return sorted.length > 0 ? [at(0.06)!, at(0.94)!] : [];
    }),
  ];
  if (ys.length === 0) {
    const half = ((xMax - xMin) * 0.6) / 2;
    return { viewport: { xMin, xMax, yMin: -half, yMax: half }, equalScale: true };
  }
  let [yMin, yMax] = [Math.min(...ys, 0), Math.max(...ys, 0)];
  const pad = (yMax - yMin) * 0.15 || 1;
  [yMin, yMax] = [yMin - pad, yMax + pad];
  const isUsable = [xMin, xMax, yMin, yMax].every((v) => Math.abs(v) < 1e9) && xMin < xMax && yMin < yMax;
  return isUsable ? { viewport: { xMin, xMax, yMin, yMax }, equalScale: false } : usual;
}
