import { distanceToPlot } from "@/lib/graph/near";
import { placeOf, pointAt } from "@/lib/graph/pick";
import { formatCoordinate } from "@/lib/graph/viewport";
import type { Grip, Handle } from "@/lib/hands/handles";
import type { AreaValue, FunctionValue } from "@/lib/math/area";
import { compile } from "@/lib/math/compile";
import { latexOf } from "@/lib/math/formula";
import { integrate, isBounded } from "@/lib/math/integrate";
import type { MathJson } from "@/lib/math/types";
import type { Area } from "@/lib/notebook/figures";
import type { Viewport } from "@/lib/notebook/viewport";
import { snap, type Window } from "@/lib/shape";
import type { Hold } from "./change";
import { functionIn, heightened, profileOf, writtenAs } from "./profile";
import { pulledFrom } from "./pull";
import { PALETTE, label as short } from "./scene";

/** The region under a curve, as numbers. The limits may run from right to left. */
export type Region = Pick<FunctionValue, "json" | "variable"> & { low: number; high: number };
/** What an integral becomes while something of it is held. */
export interface AreaChange {
  patch: Partial<Pick<Area, "expression" | "from" | "to">>;
  region: Region;
}

/** All that is needed to draw a region while it changes: where the curve meets the axis, and its area. */
export function regionNow(region: Region): FunctionValue & Pick<AreaValue, "low" | "high" | "crossings"> & { signed: number } {
  const { json, variable, low, high } = region;
  const f = compile(json, [variable]);
  const [a, b] = [Math.min(low, high), Math.max(low, high)];
  const crossings: AreaValue["crossings"] = [];
  const steps = 200;
  for (let i = 0; i < steps; i += 1) {
    let [left, right] = [a + ((b - a) * i) / steps, a + ((b - a) * (i + 1)) / steps];
    if (!(f(left) * f(right) < 0)) continue;
    for (let n = 0; n < 40; n += 1) {
      const middle = (left + right) / 2;
      if (f(left) * f(middle) <= 0) right = middle;
      else left = middle;
    }
    // It jumps across the axis at a pole, and doesn’t meet it.
    if (Math.abs(f(left)) < 1e-6 * (1 + Math.abs(f(a)) + Math.abs(f(b)))) crossings.push({ value: right, latex: short(right) });
  }
  return { ...region, parameters: [], latex: "", crossings, signed: integrate(f, low, high) };
}

const isWhole = ({ json, variable, low, high }: Region) => low !== high && isBounded(compile(json, [variable]), low, high, 1e9);

/** The limits of an integral, and the curve above it. */
export function areaHandles(expression: string, region: Region, v: Viewport, size: { width: number; height: number }, hold: Hold<AreaChange>): Handle[] {
  const { json, variable, low, high } = region;
  const window: Window = { left: v.xMin, right: v.xMax, bottom: v.yMin, top: v.yMax };
  const span = v.xMax - v.xMin;
  const handles: Handle[] = [];
  const spotOf = (x: number, y: number) => {
    const at = placeOf({ x, y }, v, size);
    return at.left >= -4 && at.top >= -4 && at.left <= size.width + 4 && at.top <= size.height + 4 ? at : null;
  };
  const become = (next: MathJson): AreaChange | null => {
    const changed = { ...region, json: next };
    return isWhole(changed) ? { patch: { expression: writtenAs(expression, next) }, region: changed } : null;
  };

  for (const [key, label, x] of [["from", "Lower limit", low], ["to", "Upper limit", high]] as const) {
    const place = placeOf({ x, y: 0 }, v, size);
    // Beside the axis, or at the edge if the axis is out of sight, and clear of a curve that starts there.
    const mark = { left: place.left, top: Math.min(size.height - 16, Math.max(16, place.top + 22)) };
    handles.push({
      id: key, label, value: `${variable} = ${short(x)}`, color: PALETTE.graphite, moves: "x", spot: place.left >= 0 && place.left <= size.width ? mark : null,
      grab: (from) => {
        const pulled = pulledFrom(mark, from);
        return hold(`${label} moved`, (to) => {
          const next = Number(snap(pointAt(pulled(to), v, size).x, span).toPrecision(6));
          const changed = { ...region, [key === "from" ? "low" : "high"]: next };
          return isWhole(changed) ? { patch: { [key]: latexOf(next) }, region: changed } : null;
        });
      },
    });
  }

  const shape = profileOf(region, window);
  if (!shape) return handles;
  for (const control of shape.controls(window)) {
    const spot = spotOf(control.x, control.y);
    handles.push({
      id: `curve:${control.id}`, label: control.label, value: `(${formatCoordinate(control.x, span)}, ${formatCoordinate(control.y, v.yMax - v.yMin)})`, color: PALETTE.blue, moves: control.moves, spot,
      grab: (from) => {
        if (!spot) return null;
        const pulled = pulledFrom(spot, from);
        return hold(`${control.label} moved`, (to) => become(functionIn(shape.drag(control.id, pointAt(pulled(to), v, size), window))));
      },
    });
  }
  const f = compile(json, [variable]);
  handles.push({
    id: "curve:body", label: shape.name, look: "body", color: PALETTE.blue, spot: null,
    distance: (at) => distanceToPlot({ kind: "y-of-x", f }, at, v, size),
    grab: (from) => {
      const start = pointAt(from, v, size);
      return hold(`${shape.name} moved`, (to) => {
        const end = pointAt(to, v, size);
        return become(functionIn(shape.shift(end.x - start.x, end.y - start.y, window)));
      });
    },
  });
  return handles;
}

/** Both hands make the curve taller or flatter. */
export const gatherArea = (expression: string, region: Region, hold: Hold<AreaChange>): Grip =>
  hold("Height changed", () => null, ({ factor: by }) => {
    const json = heightened(region.json, region.variable, by);
    return { patch: { expression: writtenAs(expression, json) }, region: { ...region, json } };
  });
