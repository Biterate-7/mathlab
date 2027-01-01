import type { Curve, GraphDisplay, Region } from "@/lib/graph/types";
import type { Plot } from "@/lib/math/plot";
import type { Viewport } from "@/lib/notebook/viewport";
import { PALETTE, PAPER, label, ticks, type Scene, type SceneItem, type Spot } from "./scene";

/** A graph drawn once, for paper and for earlier versions. The live graph uses the same curves and regions. */
export interface PlotDrawing {
  curves: Curve[];
  regions?: Region[];
  viewport: Viewport;
  display: GraphDisplay;
  width: number;
  height: number;
  label: string;
}

const SAMPLES = 900;

export function plotScene({ curves, regions = [], viewport, display, width, height, label: description }: PlotDrawing): Scene {
  let v = viewport;
  if (display.equalScale) {
    const middle = (v.yMin + v.yMax) / 2;
    const half = ((v.xMax - v.xMin) * height) / width / 2;
    v = { ...v, yMin: middle - half, yMax: middle + half };
  }
  const px = (x: number) => ((x - v.xMin) / (v.xMax - v.xMin)) * width;
  const py = (y: number) => ((v.yMax - y) / (v.yMax - v.yMin)) * height;
  const items: SceneItem[] = [];
  const [xs, ys] = [ticks(v.xMin, v.xMax, width / 58), ticks(v.yMin, v.yMax, height / 46)];
  if (display.showGrid) {
    items.push({ kind: "path", lines: [...xs.map((x): Spot[] => [[px(x), 0], [px(x), height]]), ...ys.map((y): Spot[] => [[0, py(y)], [width, py(y)]])], stroke: PALETTE.grid, strokeWidth: 0.8 });
  }
  for (const { polygons, color, opacity, outline } of regions) {
    const lines = polygons.map((polygon) => polygon.map(([x, y]): Spot => [clip(px(x), width), clip(py(y), height)]));
    items.push({ kind: "path", lines, closed: true, fill: color, fillOpacity: opacity, ...(outline ? { stroke: color, strokeWidth: 0.7 } : {}) });
  }
  // An axis that is off to one side is drawn along that side, as in the live graph.
  const [ax, ay] = [Math.min(width, Math.max(0, px(0))), Math.min(height, Math.max(0, py(0)))];
  if (display.showAxes) items.push({ kind: "path", lines: [[[ax, 0], [ax, height]], [[0, ay], [width, ay]]], stroke: PALETTE.axis, strokeWidth: 1.1 });
  for (const { plot, color } of curves) items.push(...drawPlot(plot, color, v, width, height, px, py));
  if (display.showLabels) {
    const below = ay > height - 18;
    const inside = ax < 34;
    for (const x of xs) if (x !== 0 && px(x) > 10 && px(x) < width - 10) items.push({ kind: "text", x: px(x), y: below ? ay - 5 : ay + 13, text: label(x), size: 10, color: PALETTE.muted, anchor: "middle" });
    for (const y of ys) if (y !== 0 && py(y) > 10 && py(y) < height - 6) items.push({ kind: "text", x: inside ? ax + 5 : ax - 5, y: py(y) + 3.5, text: label(y), size: 10, color: PALETTE.muted, anchor: inside ? "start" : "end" });
  }
  return { width, height, label: description, items };
}

/** Keeps far-off corners near the edge, where they are cut off without distorting anything visible. */
const clip = (value: number, size: number) => Math.min(size * 3, Math.max(-size * 2, value));

export function drawPlot(plot: Plot, color: string, v: Viewport, width: number, height: number, px: (x: number) => number, py: (y: number) => number): SceneItem[] {
  const style = { kind: "path" as const, stroke: color, strokeWidth: 1.8 };
  switch (plot.kind) {
    case "point":
      return plot.x < v.xMin || plot.x > v.xMax || plot.y < v.yMin || plot.y > v.yMax ? [] : [{ kind: "circle", x: px(plot.x), y: py(plot.y), radius: 3.6, fill: color, stroke: PAPER, strokeWidth: 1 }];
    case "y-of-x":
      return [{ ...style, lines: trail((t) => [t, plot.f(t)], v.xMin, v.xMax, px, py, height) }];
    case "x-of-y":
      return [{ ...style, lines: trail((t) => [plot.f(t), t], v.yMin, v.yMax, px, py, Math.max(width, height)) }];
    case "implicit":
      return [{ ...style, lines: contour(plot.f, v, px, py) }];
    case "parametric":
      return [{ ...style, lines: trail((t) => [plot.x(t), plot.y(t)], plot.from, plot.to, px, py, Math.max(width, height)) }];
  }
}

/** Joins samples of a curve, lifting the pen where it leaves the picture or jumps. */
function trail(at: (t: number) => Spot, from: number, to: number, px: (x: number) => number, py: (y: number) => number, reach: number): Spot[][] {
  const lines: Spot[][] = [];
  let line: Spot[] = [];
  const lift = () => {
    if (line.length > 1) lines.push(line);
    line = [];
  };
  let last: Spot | null = null;
  for (let i = 0; i <= SAMPLES; i += 1) {
    const t = from + ((to - from) * i) / SAMPLES;
    const [x, y] = at(t);
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      lift();
      last = null;
      continue;
    }
    const spot: Spot = [px(x), py(y)];
    const beyond = Math.abs(spot[0]) > reach * 4 || Math.abs(spot[1]) > reach * 4;
    // A pole: the curve leaves one way and comes back the other.
    if (last && Math.abs(spot[1] - last[1]) > reach * 1.5 && Math.sign(spot[1] - reach / 2) !== Math.sign(last[1] - reach / 2)) lift();
    last = spot;
    if (beyond) {
      if (line.length > 0) line.push([spot[0], clip(spot[1], reach)]);
      lift();
    } else line.push(spot);
  }
  lift();
  return lines;
}

const CELLS = 160;
/** Follows F(x, y) = 0 across a grid, cell by cell. */
function contour(f: (x: number, y: number) => number, v: Viewport, px: (x: number) => number, py: (y: number) => number): Spot[][] {
  const [dx, dy] = [(v.xMax - v.xMin) / CELLS, (v.yMax - v.yMin) / CELLS];
  const grid = Array.from({ length: CELLS + 1 }, (_, j) => Array.from({ length: CELLS + 1 }, (_, i) => f(v.xMin + i * dx, v.yMin + j * dy)));
  const lines: Spot[][] = [];
  for (let j = 0; j < CELLS; j += 1) {
    for (let i = 0; i < CELLS; i += 1) {
      const corners = [grid[j]![i]!, grid[j]![i + 1]!, grid[j + 1]![i + 1]!, grid[j + 1]![i]!];
      if (!corners.every(Number.isFinite)) continue;
      const places: Spot[] = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]];
      const crossings: Spot[] = [];
      for (let e = 0; e < 4; e += 1) {
        const [a, b] = [corners[e]!, corners[(e + 1) % 4]!];
        if (a < 0 === b < 0) continue;
        const t = a / (a - b);
        const [p, q] = [places[e]!, places[(e + 1) % 4]!];
        const [x, y] = [v.xMin + (p[0] + (q[0] - p[0]) * t) * dx, v.yMin + (p[1] + (q[1] - p[1]) * t) * dy];
        // A pole also changes sign, but the function is large there instead of small.
        if (Math.abs(f(x, y)) > Math.max(Math.abs(a), Math.abs(b))) continue;
        crossings.push([px(x), py(y)]);
      }
      for (let c = 0; c + 1 < crossings.length; c += 2) lines.push([crossings[c]!, crossings[c + 1]!]);
    }
  }
  return lines;
}
