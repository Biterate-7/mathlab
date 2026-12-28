import type { AreaResult, FunctionValue, RevolutionResult } from "@/lib/math/area";
import { compile } from "@/lib/math/compile";
import { latexOf } from "@/lib/math/formula";
import { isBounded } from "@/lib/math/integrate";
import { argsOf } from "@/lib/math/mathjson";
import type { MathJson } from "@/lib/math/types";
import { shapeOf, type Shape, type Window } from "@/lib/shape";
import { outside, restored } from "@/lib/shape/read";

/**
 * The function a figure is made from, as something that can be taken hold of. A
 * figure keeps the function alone, without an equation around it, and may use
 * another letter than x.
 */
export const profileOf = ({ json, variable }: Pick<FunctionValue, "json" | "variable">, window: Window): Shape | null =>
  shapeOf(["Equal", ["InvisibleOperator", "f", ["Delimiter", variable]], json], window);
export const functionIn = (shape: Shape): MathJson => argsOf(shape.json)[1]!;

/** The function as it is to be saved: with the same name on the left as it had, if it had one. */
export function writtenAs(expression: string, json: MathJson): string {
  const at = expression.indexOf("=");
  return (at >= 0 ? `${expression.slice(0, at + 1)}` : "") + latexOf(json);
}

/**
 * The region under a curve whose area the engine ran out of time for, as it may
 * on a busy computer. What it looks like takes no more than numbers, so there is
 * no reason not to draw it. Null for any other trouble, which is with the region itself.
 */
export function regionWithoutArea(result: AreaResult | RevolutionResult | null, from: string, to: string): (Pick<FunctionValue, "json" | "variable"> & { low: number; high: number }) | null {
  if (result?.status !== "issue" || result.issue.code !== "too-long" || !result.curve || from.trim() === "" || to.trim() === "") return null;
  const { json, variable } = result.curve;
  const [low, high] = [Number(from), Number(to)];
  return Number.isFinite(low) && Number.isFinite(high) && low !== high && isBounded(compile(json, [variable]), low, high, 1e7) ? { json, variable, low, high } : null;
}

/** The function made that many times as tall, about the axis. */
export function heightened(json: MathJson, variable: string, by: number): MathJson {
  const { a, core, k } = outside(json, variable);
  const round = (v: number) => Number(v.toPrecision(3));
  return restored(round(a * by), core, round(k * by));
}
