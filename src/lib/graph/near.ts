import type { Plot } from "@/lib/math/plot";
import type { Viewport } from "@/lib/notebook/model";
import { nearestOnPath } from "./path";
import { isLine, meetings, placeOf, pointAt, type Picked } from "./pick";
import type { Curve } from "./types";

interface Size {
  width: number;
  height: number;
}
interface Spot {
  left: number;
  top: number;
}
/** Further away than this it doesn’t matter how far. */
const REACH = 60;
const STEP = 3;

function toSegment(p: Spot, a: Spot, b: Spot): number {
  const [dx, dy] = [b.left - a.left, b.top - a.top];
  const length = dx * dx + dy * dy;
  const along = length > 0 ? Math.min(1, Math.max(0, ((p.left - a.left) * dx + (p.top - a.top) * dy) / length)) : 0;
  return Math.hypot(p.left - a.left - along * dx, p.top - a.top - along * dy);
}

/** Pixels from a spot to a curve, or Infinity if it is nowhere near. */
export function distanceToPlot(plot: Plot, at: Spot, v: Viewport, size: Size): number {
  const place = (x: number, y: number) => placeOf({ x, y }, v, size);
  switch (plot.kind) {
    case "point": {
      const p = place(plot.x, plot.y);
      return Math.hypot(p.left - at.left, p.top - at.top);
    }
    case "parametric":
      return nearestOnPath(plot, place, at)?.away ?? Infinity;
    case "implicit": {
      // How far the value is from zero, over how fast it changes from pixel to pixel.
      const { x, y } = pointAt(at, v, size);
      const [px, py] = [(v.xMax - v.xMin) / size.width, (v.yMax - v.yMin) / size.height];
      const slope = Math.hypot(plot.f(x + px, y) - plot.f(x - px, y), plot.f(x, y + py) - plot.f(x, y - py)) / 2;
      const away = Math.abs(plot.f(x, y)) / slope;
      return away < REACH ? away : Infinity;
    }
    default: {
      const isUpright = plot.kind === "y-of-x";
      let least = Infinity;
      let before: Spot | null = null;
      for (let d = -REACH; d <= REACH; d += STEP) {
        const here = pointAt({ left: at.left + d, top: at.top + d }, v, size);
        const next = isUpright ? place(here.x, plot.f(here.x)) : place(plot.f(here.y), here.y);
        const isThere = Number.isFinite(next.left) && Number.isFinite(next.top);
        // A leap over the whole graph is a break in the curve and not a part of it.
        if (isThere && before && Math.hypot(next.left - before.left, next.top - before.top) < size.width + size.height) least = Math.min(least, toSegment(at, before, next));
        before = isThere ? next : null;
      }
      return least;
    }
  }
}

const MOST_CROSSINGS = 12;
/** Half the length of curve looked along at a time, in pixels. */
const STRETCH = 10;

/** Everywhere on screen that two curves meet. */
export function crossings(curves: Curve[], v: Viewport, size: Size): Picked[] {
  const found: Picked[] = [];
  const [px, py] = [(v.xMax - v.xMin) / size.width, (v.yMax - v.yMin) / size.height];
  curves.forEach((first, i) => {
    for (const second of curves.slice(i + 1)) {
      // One of the two has to be followed along its length.
      const [along, other] = isLine(first.plot) ? [first, second] : [second, first];
      if (!isLine(along.plot) || other.plot.kind === "point") continue;
      const length = along.plot.kind === "y-of-x" ? size.width : size.height;
      for (let d = STRETCH; d < length + STRETCH && found.length < MOST_CROSSINGS; d += 2 * STRETCH) {
        for (const p of meetings(along.plot, other.plot, v, size, { left: d, top: d }, STRETCH)) {
          if (p.x < v.xMin || p.x > v.xMax || p.y < v.yMin || p.y > v.yMax) continue;
          // One on the border of two stretches is found from both.
          if (!found.some((q) => Math.hypot((q.x - p.x) / px, (q.y - p.y) / py) < 3)) found.push({ ...p, color: along.color, isCrossing: true, plots: [first.plot, second.plot] });
        }
      }
    }
  });
  return found.length < MOST_CROSSINGS ? found : [];
}
