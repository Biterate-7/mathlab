import { createPlot } from "@/lib/math/plot";
import type { Calculate } from "@/lib/visualisation/worked";

/** Has the maths engine read a function to draw, exactly as it does for a graph. */
export async function readGraph(latex: string, calculate: Calculate): Promise<{ json: unknown } | { problem: string }> {
  const parsed = await calculate("parse", { latex });
  if (parsed.status === "empty") return { problem: "Write a function of x first." };
  const plot = parsed.status === "issue" ? parsed : createPlot(parsed.json);
  if (plot.status === "issue") return { problem: plot.issue.message };
  return plot.plot.kind === "point" ? { problem: "That is a point. Use the Point tool, or type its coordinates." } : { json: parsed.status === "parsed" ? parsed.json : null };
}
