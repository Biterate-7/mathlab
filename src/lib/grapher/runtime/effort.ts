import type { Plot } from "../engine/plots";
import type { Shape } from "../engine/values";

/**
 * How long points and shapes take to draw, in about microseconds. They are drawn
 * on the page itself, every time the graph moves, and a list can hold a hundred
 * thousand of them, so a graph has an allowance for all of them together. It is
 * counted and not timed, so that the same graph looks the same on any computer.
 */
export const MOST_EFFORT = 600_000;
export const POINT_EFFORT = 5;

/** For filling in, which takes longest where a shape covers the whole graph. */
const FILL = 60;
/** A side that crosses many others takes longer to fill, so large polygons cost more for each corner. */
const polygonEffort = (corners: number, inSpace: boolean): number => corners * (5 + 1.6 * corners ** 0.4) + (inSpace ? 100 : FILL);
function shapeEffort(shape: Shape, inSpace: boolean): number {
  switch (shape.s) {
    case "segment": case "line": case "ray": return 2;
    case "vector": return inSpace ? 100 : 10;
    case "circle": case "arc": return 60 + FILL;
    // In space it is a solid ball with a few thousand faces.
    case "sphere": return inSpace ? 1000 : 60 + FILL;
    case "polygon": return polygonEffort(shape.pts.length, inSpace);
  }
}
/** Curves are left out, since they are worked out elsewhere and thinned to what can be seen. */
export function effortOf(plots: readonly Plot[], inSpace: boolean): number {
  let effort = 0;
  for (const plot of plots) {
    if (plot.p === "points") effort += plot.at.length * POINT_EFFORT;
    else if (plot.p === "shapes") for (const shape of plot.shapes) effort += shapeEffort(shape, inSpace);
  }
  return effort;
}
