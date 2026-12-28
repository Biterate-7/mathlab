import { fitGraph } from "@/lib/graph/fit";
import { createPlot } from "@/lib/math/plot";
import { blockDefinitions, createGraphExpression } from "@/lib/notebook/block-definitions";
import { figureDefinitions, readIntegral } from "@/lib/notebook/figure-definitions";
import type { Area } from "@/lib/notebook/figures";
import { DEFAULT_SETTINGS, type BlockContent } from "@/lib/notebook/model";
import { workOut, type Calculate } from "@/lib/visualisation/worked";
import { PlanIssue } from "./plan";

/** The pictures that can be asked for in words. Each is refused here if it can't be drawn. */

/** A graph of one expression, with a view chosen to suit it. */
export async function graphOf(latex: string, math: Calculate): Promise<BlockContent<"graph">> {
  const parsed = await math("parse", { latex });
  if (parsed.status === "empty") throw new PlanIssue("There is nothing to draw.");
  const plot = parsed.status === "issue" ? parsed : createPlot(parsed.json);
  if (plot.status === "issue") throw new PlanIssue(`$${latex}$ can’t be graphed: ${plot.issue.message}`);
  const { viewport, equalScale } = fitGraph([plot.plot], null);
  const { settings } = blockDefinitions.graph.createContent(DEFAULT_SETTINGS);
  return { expressions: [createGraphExpression(latex)], viewport, settings: { ...settings, equalScale } };
}

/** The region under a function between two limits. */
export async function areaOf(expression: string, from: string, to: string, math: Calculate): Promise<Area> {
  const figure: Area = { ...figureDefinitions.area.create(), expression: readIntegral(expression)?.expression ?? expression, from, to };
  const { issue } = await workOut(figure, math);
  if (issue) throw new PlanIssue(issue.message);
  return figure;
}

export const isSameArea = (a: Area, b: Area): boolean => (Object.keys(a) as (keyof Area)[]).every((key) => JSON.stringify(a[key]) === JSON.stringify(b[key]));
