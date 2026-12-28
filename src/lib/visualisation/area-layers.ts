import type { Curve, Region } from "@/lib/graph/types";
import type { AreaValue, FunctionValue } from "@/lib/math/area";
import { compile } from "@/lib/math/compile";
import type { Strip } from "@/lib/math/riemann";
import type { Viewport } from "@/lib/notebook/viewport";
import { PALETTE, type Spot } from "./scene";

/** What a graph shows of an area: the curve, the region, the strips, and where the curve meets the axis. */
export const functionOf = ({ json, variable }: FunctionValue): ((x: number) => number) => compile(json, [variable]);

const SAMPLES = 400;

/** The region between curve and axis, cut where the sign changes. */
export function regionBetween(f: (x: number) => number, value: Pick<AreaValue, "low" | "high" | "crossings">, faint: boolean): Region[] {
  const [low, high] = [Math.min(value.low, value.high), Math.max(value.low, value.high)];
  const cuts = [low, ...value.crossings.map((c) => c.value), high];
  const above: Spot[][] = [];
  const below: Spot[][] = [];
  for (let i = 0; i + 1 < cuts.length; i += 1) {
    const [a, b] = [cuts[i]!, cuts[i + 1]!];
    if (a === b) continue;
    const count = Math.max(24, Math.round((SAMPLES * (b - a)) / (high - low)));
    const top = Array.from({ length: count + 1 }, (_, j): Spot => {
      const x = a + ((b - a) * j) / count;
      const y = f(x);
      return [x, Number.isFinite(y) ? y : 0];
    });
    (f((a + b) / 2) < 0 ? below : above).push([[a, 0], ...top, [b, 0]]);
  }
  const opacity = faint ? 0.08 : 0.22;
  return [
    ...(above.length > 0 ? [{ id: "above", color: PALETTE.blue, opacity, polygons: above }] : []),
    ...(below.length > 0 ? [{ id: "below", color: PALETTE.red, opacity, polygons: below }] : []),
  ];
}

export function stripRegions(strips: Strip[]): Region[] {
  const outline = strips.length <= 250;
  const polygons = { above: [] as Spot[][], below: [] as Spot[][] };
  for (const { left, right, start, end } of strips) {
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    polygons[start + end < 0 ? "below" : "above"].push([[left, 0], [left, start], [right, end], [right, 0]]);
  }
  return (["above", "below"] as const).flatMap((side) =>
    polygons[side].length > 0 ? [{ id: `strips-${side}`, color: side === "above" ? PALETTE.blue : PALETTE.red, opacity: 0.3, outline, polygons: polygons[side] }] : [],
  );
}

export function curvesOf(f: (x: number) => number, value: Pick<AreaValue, "crossings"> | null): Curve[] {
  const curve: Curve = { id: "curve", color: PALETTE.blue, plot: { kind: "y-of-x", f } };
  if (!value) return [curve];
  return [
    curve,
    ...value.crossings.map((c, i): Curve => ({ id: `crossing-${i}`, color: PALETTE.graphite, plot: { kind: "point", x: c.value, y: 0 } })),
  ];
}

/** Shows the region with room around it, and always the x-axis. */
export function viewOf(f: (x: number) => number, low: number, high: number): Viewport {
  const [a, b] = [Math.min(low, high), Math.max(low, high)];
  const width = b - a || 2;
  const [xMin, xMax] = [a - width * 0.35, b + width * 0.35];
  const values = Array.from({ length: 241 }, (_, i) => f(a + ((b - a) * i) / 240)).filter(Number.isFinite).sort((p, q) => p - q);
  // Trimmed, so that one spike doesn't flatten the rest.
  let [yMin, yMax] = values.length > 0 ? [Math.min(0, values[Math.floor(values.length * 0.01)]!), Math.max(0, values[Math.ceil(values.length * 0.99) - 1]!)] : [-1, 1];
  if (yMin === yMax) [yMin, yMax] = [-1, 1];
  const pad = (yMax - yMin) * 0.18;
  return { xMin, xMax, yMin: yMin - pad, yMax: yMax + pad };
}
