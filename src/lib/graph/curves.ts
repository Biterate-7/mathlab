import type { Theme } from "@/lib/theme/theme";
import { DEFAULT_SETTINGS, DEFAULT_STYLE, type ShownSettings } from "@/lib/grapher/project/model";
import type { Layer } from "@/lib/grapher/runtime/layers";
import { contour } from "@/lib/grapher/sampling/contour";
import { sampleExplicit, sampleMoving, type Piece, type Window } from "@/lib/grapher/sampling/curve";
import type { Plot } from "@/lib/math/plot";
import type { Curve, GraphDisplay, Region } from "./types";

/**
 * Curves that other parts of a page have worked out for themselves, such as the
 * one an area is under, in the form the graph's own painter draws. They are
 * sampled and painted exactly as the curves of a graph are.
 */
export function piecesOf(plot: Plot, window: Window): Piece[] {
  switch (plot.kind) {
    case "y-of-x": return sampleExplicit(plot.f, window).pieces;
    case "x-of-y": return sampleExplicit(plot.f, window, null, true).pieces;
    case "implicit": return contour(plot.f, window);
    case "parametric": return sampleMoving((t) => [plot.x(t), plot.y(t)], window, [plot.from, plot.to]).pieces;
    case "point": return [];
  }
}

const plain = { isSelected: false, hasArrows: false, isButton: false, space: null, joined: [], shapes: [], label: null };

export const curveLayer = ({ id, color, plot }: Curve, window: Window): Layer => ({
  ...plain, id, item: id, color, style: DEFAULT_STYLE,
  drawn: { strokes: piecesOf(plot, window).map((piece) => ({ ...piece, isDashed: false, branch: 0 })), fills: [], dots: [] },
  marks: plot.kind === "point" ? [{ at: [plot.x, plot.y], handle: null }] : [],
});

export function regionLayer({ id, color, opacity, outline, polygons }: Region): Layer {
  const loops = polygons.map((polygon) => Float64Array.from(polygon.flat()));
  const edges = outline ? polygons.map((polygon) => ({ points: Float64Array.from([...polygon, polygon[0]!].flat()), at: new Float64Array(0), isDashed: false, branch: 0 })) : [];
  return { ...plain, id, item: id, color, style: { ...DEFAULT_STYLE, width: 1, fill: opacity }, drawn: { strokes: edges, fills: loops.length > 0 ? [{ loops, sign: 1 }] : [], dots: [] }, marks: [] };
}

export const settingsOf = ({ showGrid, showAxes, showLabels, equalScale }: GraphDisplay, theme: Theme): ShownSettings => ({
  ...DEFAULT_SETTINGS, theme, grid: showGrid ? "major" : "none", hasAxes: showAxes, hasNumbers: showLabels, isLocked: equalScale,
});
