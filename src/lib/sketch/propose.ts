import { compile } from "@/lib/math/compile";
import { parseExpression } from "@/lib/math/evaluate";
import { createPlot, pathOf } from "@/lib/math/plot";
import { issue, type MathIssue, type MathJson } from "@/lib/math/types";
import { isOneFunction, joinStrokes, reconstruct, type Candidate, type Drawing } from "./reconstruct";

/** What a drawing might be. Each curve in it comes with every description that was considered, the best first. */
export type DrawingResult = { status: "read"; curves: Candidate[][] } | { status: "issue"; issue: MathIssue };

/**
 * Reads a drawing, and then reads each equation it came up with back in, as if
 * the person had typed it. One that doesn’t give the very curve it was written
 * for is left out, so that no equation is ever shown beside a curve it isn’t of.
 */
export function readDrawing(drawing: Drawing): DrawingResult {
  const isWhole = drawing.unit.length === 3 || isOneFunction(drawing);
  const parts = isWhole ? [drawing] : joinInUnits(drawing).map((stroke) => ({ ...drawing, strokes: [stroke] }));
  const curves = parts.map((part) => reconstruct(part).filter(saysWhatItDraws)).filter((found) => found.length > 0);
  if (curves.length > 0) return { status: "read", curves };
  return issue("unsupported", drawing.unit.length === 3 && drawing.strokes.length > 1 ? "A curve in space has to be drawn in one go." : "That was too small to read. Try a larger curve.");
}

/** Strokes are joined by how near they look, which is in pixels. */
function joinInUnits({ strokes, unit }: Drawing) {
  const scaled = (by: (v: number, axis: number) => number) => (dots: Drawing["strokes"][number]) => dots.map((dot) => dot.map(by));
  return joinStrokes(strokes.map(scaled((v, axis) => v / unit[axis]!))).map(scaled((v, axis) => v * unit[axis]!));
}

function saysWhatItDraws(found: Candidate): boolean {
  return [found, ...(found.drawn ? [found.drawn] : [])].every(({ json, latex }) => {
    const read = parseExpression({ latex });
    return read.status === "parsed" && sameCurve(json, read.json);
  });
}

const CHECKS = 41;
const agree = (a: number, b: number) => (Number.isFinite(a) || Number.isFinite(b) ? Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a)) : true);

/** Whether two expressions draw the same thing, as far as many places along it can tell. */
export function sameCurve(first: MathJson, second: MathJson): boolean {
  const [a, b] = [pathOf(first), pathOf(second)];
  if (a || b) {
    if (!a || !b || a.parts.length !== b.parts.length) return false;
    const ends = (path: NonNullable<typeof a>) => path.range?.map((end) => compile(end, [])()) ?? [-10, 10];
    const [[from, to], [otherFrom, otherTo]] = [ends(a), ends(b)] as [number[], number[]];
    if (!agree(from!, otherFrom!) || !agree(to!, otherTo!)) return false;
    return a.parts.every((part, i) => {
      const [f, g] = [compile(part, [a.parameter]), compile(b.parts[i]!, [b.parameter])];
      return steps(from!, to!).every((t) => agree(f(t), g(t)));
    });
  }
  const [one, other] = [createPlot(first), createPlot(second)];
  if (one.status !== "plot" || other.status !== "plot") return false;
  const [p, q] = [one.plot, other.plot];
  if (p.kind === "point" && q.kind === "point") return agree(p.x, q.x) && agree(p.y, q.y);
  if (p.kind === "implicit" && q.kind === "implicit") return steps(-9.7, 9.9).every((v) => agree(p.f(v, v * 0.37 + 1), q.f(v, v * 0.37 + 1)));
  if ((p.kind === "y-of-x" && q.kind === "y-of-x") || (p.kind === "x-of-y" && q.kind === "x-of-y")) return steps(-9.7, 9.9).every((v) => agree(p.f(v), q.f(v)));
  return false;
}
const steps = (from: number, to: number) => Array.from({ length: CHECKS }, (_, i) => from + ((to - from) * i) / (CHECKS - 1));
