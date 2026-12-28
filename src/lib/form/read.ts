import { CompileError, compile } from "@/lib/math/compile";
import { parseExpression } from "@/lib/math/evaluate";
import { pathOf } from "@/lib/math/plot";
import { issue, type MathIssue, type MathJson } from "@/lib/math/types";
import type { Form } from "@/lib/notebook/figures";
import { rulesOf } from "@/lib/shape/pieces";

/** A path as numbers can be got from it: one formula for each coordinate, and the range its parameter goes through. */
export interface FormPath {
  parts: MathJson[];
  parameter: string;
  from: number;
  to: number;
}
export type PathsResult = { status: "done"; value: FormPath[] } | { status: "issue"; issue: MathIssue };

const TAU = 2 * Math.PI;

/** Reads the paths a drawn shape is made from, as they are written. */
export function readPaths({ latex }: { latex: string[] }): PathsResult {
  const value: FormPath[] = [];
  for (const text of latex) {
    const parsed = parseExpression({ latex: text });
    if (parsed.status === "issue") return parsed;
    const path = parsed.status === "parsed" ? pathOf(parsed.json) : null;
    if (!path || path.parts.length > 3) return issue("unsupported", "Write a path, such as $(\\cos t,\\ \\sin t),\\ 0\\le t\\le 2\\pi$.");
    try {
      const [from, to] = path.range ? path.range.map((end) => compile(end, [])()) as [number, number] : [0, TAU];
      const at = pointsOf({ parts: path.parts, parameter: path.parameter, from, to });
      if (!(from < to) || !Number.isFinite(to - from)) return issue("undefined-value", "The range of this path has to go from a smaller number to a larger one.");
      if (!evenly(from, to, 40).every((t) => at(t).every(Number.isFinite))) return issue("undefined-value", "This path has no place for some values in its range.");
      value.push({ parts: path.parts, parameter: path.parameter, from, to });
    } catch (error) {
      if (error instanceof CompileError) return { status: "issue", issue: error.issue };
      throw error;
    }
  }
  return value.length > 0 ? { status: "done", value } : issue("incomplete", "Write a path, such as $(\\cos t,\\ \\sin t),\\ 0\\le t\\le 2\\pi$.");
}

/** Why these paths can't be made into that, if they can't. */
export function unsuitedTo(made: Form["made"], paths: FormPath[]): MathIssue | null {
  const isInSpace = made === "curve" || made === "tube";
  return !isInSpace && paths.some((path) => path.parts.length !== 2) ? { code: "unsupported", message: "An outline is flat, so its path has two parts, such as $(\\cos t,\\ \\sin t)$." } : null;
}

const evenly = (from: number, to: number, count: number) => Array.from({ length: count + 1 }, (_, i) => (i === count ? to : from + ((to - from) * i) / count));

export function pointsOf({ parts, parameter }: FormPath): (t: number) => number[] {
  const lines = parts.map((part) => compile(part, [parameter]));
  return (t) => lines.map((f) => f(t));
}

/** Where a path may turn sharply, so that no corner of it is ever cut off. */
export function breaksOf({ parts, parameter, from, to }: FormPath): number[] {
  const inner = parts.flatMap((part) => rulesOf(part, parameter)?.flatMap((rule) => [rule.low, rule.high]) ?? []).filter((t) => t > from && t < to);
  return [from, ...new Set(inner.sort((a, b) => a - b)), to];
}

/** Values of the parameter to draw a path at: about that many, with every corner among them. */
export function placesAlong(path: FormPath, count: number): number[] {
  const breaks = breaksOf(path);
  const span = path.to - path.from;
  return breaks.slice(1).flatMap((end, i) => {
    const start = breaks[i]!;
    const steps = Math.max(2, Math.round((count * (end - start)) / span));
    return evenly(start, end, steps).slice(i === 0 ? 0 : 1);
  });
}

/** Whether a path comes back to where it began, beside its own size. */
export function isLoop(points: readonly number[][]): boolean {
  const spans = points[0]!.map((_, axis) => { const c = points.map((p) => p[axis]!); return Math.max(...c) - Math.min(...c); });
  return points.length > 3 && Math.hypot(...points[0]!.map((v, axis) => v - points.at(-1)![axis]!)) < Math.hypot(...spans) * 1e-3;
}
