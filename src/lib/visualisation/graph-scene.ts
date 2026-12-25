import { graphColors } from "@/lib/graph/colors";
import type { Curve } from "@/lib/graph/types";
import { createPlot } from "@/lib/math/plot";
import type { BlockContent } from "@/lib/notebook/model";
import { plotScene } from "./plot-scene";
import type { Scene } from "./scene";
import type { Calculate } from "./worked";

export interface WorkedGraph {
  draw(width: number, height: number): Scene;
  /** The curves that are shown, in order, with why any of them can't be drawn. */
  key: { latex: string; color: string; problem: string | null }[];
}

/** A graph block worked out for drawing once, with the same view and settings as on the page. */
export async function workOutGraph({ expressions, viewport, settings }: BlockContent<"graph">, calculate: Calculate): Promise<WorkedGraph> {
  const curves: Curve[] = [];
  const key: WorkedGraph["key"] = [];
  for (const { id, latex, color, visible } of expressions) {
    if (!visible || !latex.trim()) continue;
    const { hex } = graphColors[color];
    const parsed = await calculate("parse", { latex });
    const plotted = parsed.status === "parsed" ? createPlot(parsed.json) : parsed;
    if (plotted.status === "plot") curves.push({ id, color: hex, plot: plotted.plot });
    key.push({ latex, color: hex, problem: plotted.status === "issue" ? plotted.issue.message : null });
  }
  return { key, draw: (width, height) => plotScene({ curves, viewport, display: settings, width, height, label: "Graph" }) };
}
