import { COLOR_NAMES } from "@/lib/grapher/project/colors";
import type { Action, GraphChange, Interest } from "./interpret";
import { ASPECT, INTO, ONLY, SIDES, solving } from "./plan";
import { COMPLEX, DIVIDED, MEASURED, VECTOR } from "./plan-maths";
import { MATRIX } from "./plan-results";

/** Says in a few words what an instruction would do, before anything has been worked out. */

const POINTS: Record<Interest, string> = {
  roots: "roots", intercepts: "intercepts", "y-intercept": "y-intercept", stationary_points: "turning points", maximum: "highest point", minimum: "lowest point", inflections: "points of inflection", meeting: "points where they meet", point: "point",
};

function graphHeadline({ zoom, around, size, show, across, upwards, isFitted, isEqual, pan, curve, isUnmarked, sliders }: GraphChange): string {
  if (sliders) return sliders.names.length > 1 ? "Add sliders" : "Add a slider";
  if (curve) return typeof curve.change === "object" ? `Make the curve ${COLOR_NAMES[curve.change.color].toLowerCase()}` : { remove: "Take the curve off the graph", hide: "Hide the curve", show: "Show the curve" }[curve.change];
  if (isUnmarked) return "Take off the marked points";
  if (isFitted) return show ? "Make the graph clearer" : "Fit the graph to its curves";
  if (size !== undefined) return size > 1 ? "Make the graph bigger" : "Make the graph smaller";
  if (isEqual) return "Use equal scales";
  if (across || upwards) return "Change what the graph shows";
  if (pan) return "Move the view";
  if (zoom !== undefined) return `Zoom ${zoom > 1 ? "in" : "out"}${typeof around === "string" ? ` around the ${around === "origin" ? "origin" : POINTS[around]}` : ""}`;
  const [first] = Object.entries(show ?? {}).filter(([, is]) => is !== undefined);
  return first ? `${first[1] ? "Show" : "Hide"} the ${{ grid: "grid", axes: "axes", labels: "numbers" }[first[0]]}` : "Change the graph";
}

/** Null for what can't be done, or still needs something. That is better said once it is asked for. */
export function headlineOf(action: Action): string | null {
  switch (action.do) {
    case "transform": return INTO[action.into];
    case "differentiate": return action.at ? "Find the gradient" : action.order === 2 ? "Differentiate twice" : action.order > 2 ? `Differentiate ${action.order} times` : "Differentiate";
    case "integrate": return "Integrate";
    case "limit": return "Find the limit";
    case "solve": return solving(action);
    case "substitute": return "Substitute";
    case "evaluate": return "Work out";
    case "both-sides": return SIDES[action.operation];
    case "move": return "Move to the other side";
    case "analyse": return action.only ? ONLY[action.only] : ASPECT[action.aspect];
    case "graph": return action.sliders ? "Draw it with a slider" : action.isAdded ? "Add to the graph" : "Draw the graph";
    case "steps": return "Show the steps";
    case "table": return "Make a table";
    case "compare": return action.wants === "meeting" ? "Find where they meet" : "Compare";
    case "matrix": return MATRIX[action.operation];
    case "tangent": return action.at ? `Find the ${action.isNormal ? "normal" : "tangent"}` : null;
    case "between": return "Find the area";
    case "measure": return `Find the ${action.of.map((m) => ({ volume: "volume", surface: "surface area", section: "area of the cut" })[m]).join(" and ")}`;
    case "area": return "Show the area";
    case "revolve": return "Turn it into a solid";
    case "surface": return "Draw the surface";
    case "picture": return "Draw this";
    case "solid": return `Draw a ${action.shape}`;
    case "play": return action.isPlaying ? "Play this" : "Pause this";
    case "change-figure": return "Change this";
    case "polynomial": return action.operation === "coefficient" ? "Find the coefficient" : action.operation === "partial-fractions" ? "Split into partial fractions" : action.operation === "degree" ? "Find the degree" : action.part ? DIVIDED[action.part] : "Divide";
    case "statistics": return MEASURED[action.measure];
    case "data": return "Write these numbers down";
    case "probability": return "Find the probability";
    case "moment": return { mean: "Find the expected value", variance: "Find the variance", "standard-deviation": "Find the standard deviation" }[action.of];
    case "count": return action.ways === "combinations" ? "Count the choices" : "Count the arrangements";
    case "vector": return VECTOR[action.operation][0];
    case "complex": return COMPLEX[action.operation];
    case "move-curve": return action.move.isFlipped || action.move.isMirrored ? "Reflect it" : action.move.stretchAcross || action.move.stretchUp ? "Stretch it" : "Move it";
    case "extreme": return `Find the ${action.wants}`;
    case "mark": return `Mark the ${action.what.map((w) => POINTS[w]).join(" and ")}`;
    case "change-graph": return graphHeadline(action.change);
    case "change-table": return "Change the table";
    case "change-limits": return "Change the limits";
    case "present": {
      const { style } = action;
      if (typeof style === "string") return { exact: "Give the exact value", more: "Show more decimal places", fewer: "Show fewer decimal places" }[style];
      if (style.as === "fraction") return "Write as a fraction";
      if (style.as === "percent") return "Write as a percentage";
      return style.places !== null ? `Round to ${style.places} decimal place${style.places === 1 ? "" : "s"}` : style.figures ? `Round to ${style.figures} significant figure${style.figures === 1 ? "" : "s"}` : "Write as a decimal";
    }
    case "write": return "Write this down";
    case "name": return "Name this";
    case "remove": return "Remove this";
    case "select": return "Work on this";
    case "same-variable": return "Keep the same letter";
    case "either": case "unsupported": case "incomplete": return null;
  }
}
