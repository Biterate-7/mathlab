import { curveLayer, piecesOf, regionLayer, settingsOf } from "@/lib/graph/curves";
import type { Curve, GraphDisplay, Region } from "@/lib/graph/types";
import { equalizeScale, viewFrom } from "@/lib/graph/viewport";
import { paintPlane } from "@/lib/grapher/render/plane";
import { ScenePen } from "@/lib/grapher/render/scene-pen";
import type { Window } from "@/lib/grapher/sampling/curve";
import type { Plot } from "@/lib/math/plot";
import type { Viewport } from "@/lib/notebook/viewport";
import { PAPER, type Scene, type SceneItem, type Spot } from "./scene";

/** A figure's curves and regions drawn once, for paper and for earlier versions, by the painter that draws every graph. */
export interface PlotDrawing {
  curves: Curve[];
  regions?: Region[];
  viewport: Viewport;
  display: GraphDisplay;
  width: number;
  height: number;
  label: string;
}

export function plotScene({ curves, regions = [], viewport, display, width, height, label }: PlotDrawing): Scene {
  const view = viewFrom(display.equalScale ? equalizeScale(viewport, width, height) : viewport);
  const window: Window = { ...view, width, height };
  const pen = new ScenePen();
  paintPlane(pen, {
    view, size: { width, height }, settings: settingsOf(display, "light"), steps: { x: null, y: null },
    layers: [...regions.map(regionLayer), ...curves.map((curve) => curveLayer(curve, window))], pictures: [], imageOf: () => null,
  });
  return { width, height, label, items: pen.items };
}

/** One curve by itself, with nothing round it, for a drawing that has a place for it already. */
export function drawPlot(plot: Plot, color: string, v: Viewport, width: number, height: number, px: (x: number) => number, py: (y: number) => number): SceneItem[] {
  if (plot.kind === "point") {
    return plot.x < v.xMin || plot.x > v.xMax || plot.y < v.yMin || plot.y > v.yMax ? [] : [{ kind: "circle", x: px(plot.x), y: py(plot.y), radius: 3.6, fill: color, stroke: PAPER, strokeWidth: 1 }];
  }
  const lines = piecesOf(plot, { ...viewFrom(v), width, height }).map(({ points }) => Array.from({ length: points.length / 2 }, (_, i): Spot => [px(points[2 * i]!), py(points[2 * i + 1]!)]));
  return [{ kind: "path", lines, stroke: color, strokeWidth: 1.8 }];
}
