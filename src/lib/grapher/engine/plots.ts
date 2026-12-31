import type { Program } from "./compile";
import type { Pt, Shape } from "./values";

/** From where to where a letter runs, worked out again whenever it is asked for since sliders may move the ends. */
export type Range = () => readonly [number, number];

/** One side of a condition that can be measured: positive where it holds, zero on its edge. */
export type Rule = { all: Rule[] } | { any: Rule[] } | { not: Rule } | { f: Program; isStrict: boolean };

/** The edge of a region, or of a part of it. */
export interface Edge {
  /** y = f(x), x = f(y), or f(x, y) = 0. */
  axis: "y" | "x" | null;
  f: Program;
  isStrict: boolean;
  /** What else has to hold for this part of the edge to belong to the region. */
  where: Rule | null;
}

/** Everything a line can draw. The programs in it are worked out by whoever samples it. */
export type Plot =
  /** y = f(x), or x = f(y). `range` is null where there is no end but the edge of the screen. */
  | { p: "explicit"; axis: "x" | "y"; f: Program; range: Range | null }
  | { p: "polar"; f: Program; range: Range }
  | { p: "parametric"; f: Program; letter: string; range: Range }
  /** f(x, y) = 0. */
  | { p: "implicit"; f: Program; where: Rule | null }
  | { p: "region"; rule: Rule; edges: Edge[] }
  /** What lies between two curves, from one place to another. */
  | { p: "band"; low: Program; high: Program; range: Range; isSigned: boolean }
  /** The area a moving point encloses, or sweeps out as seen from the origin. */
  | { p: "sweep"; f: Program; range: Range; isFromOrigin: boolean }
  /** Strips under a curve, for sums that come near to an integral. */
  | { p: "strips"; f: Program; range: Range; count: () => number; method: StripMethod }
  /** f(z) = 0 for complex z. */
  | { p: "roots"; f: Program }
  | { p: "sequence"; f: (n: number) => number; from: number }
  | { p: "points"; at: readonly Pt[] }
  | { p: "shapes"; shapes: readonly Shape[] }
  /** z = f(x, y), or the same with another axis upwards. */
  | { p: "surface"; axis: "x" | "y" | "z"; f: Program; where: Rule | null }
  | { p: "surface-parametric"; f: Program; letters: readonly [string, string]; ranges: readonly [Range, Range] }
  /** f(x, y, z) = 0. */
  | { p: "implicit3"; f: Program; where: Rule | null }
  /** Everywhere in space that a condition holds. */
  | { p: "solid"; rule: Rule }
  /** Where the surfaces of other lines pass through f(x, y, z) = 0. */
  | { p: "meet"; of: readonly Plot[]; f: Program }
  /** A curve turned about an axis. */
  | { p: "revolved"; f: Program; about: "x" | "y"; range: Range; turn: () => number };

export type PlotOf<P extends Plot["p"]> = Extract<Plot, { p: P }>;
export type StripMethod = "left" | "right" | "middle" | "trapezium";

/** A plot that has to be sampled, as opposed to points and shapes, which are drawn as they are. */
export const isSampled = (plot: Plot): boolean => plot.p !== "points" && plot.p !== "shapes";

/** How far inside a rule a place is. Below zero is outside, and nowhere counts as outside. */
export function measure(rule: Rule, k: number, x: number, y: number, z = 0): number {
  if ("f" in rule) {
    const value = rule.f.run(x, y, z) as number | readonly number[];
    const v = typeof value === "number" ? value : (value[k] ?? NaN);
    return Number.isNaN(v) ? -Infinity : v;
  }
  if ("not" in rule) return -measure(rule.not, k, x, y, z);
  if ("all" in rule) {
    let least = Infinity;
    for (const part of rule.all) least = Math.min(least, measure(part, k, x, y, z));
    return least;
  }
  let most = -Infinity;
  for (const part of rule.any) most = Math.max(most, measure(part, k, x, y, z));
  return most;
}

/** How many curves a line stands for, which is more than one where a list is used in it. */
export function branches(programs: readonly Program[], ...at: number[]): number {
  let count = 1;
  for (const program of programs) if (program.list) count = Math.max(count === 1 ? 0 : count, (program.run(...at) as readonly unknown[]).length);
  return Math.min(count, 200);
}
export const programsIn = (rule: Rule): Program[] => ("f" in rule ? [rule.f] : "not" in rule ? programsIn(rule.not) : ("all" in rule ? rule.all : rule.any).flatMap(programsIn));

/** One of the curves a list stands for, as an ordinary function. */
export function branch(program: Program, k: number): (...values: number[]) => number {
  const run = program.run as unknown as (...values: number[]) => number;
  if (program.kind === "complex") {
    const real = (z: { re: number; im: number } | undefined) => (z && Math.abs(z.im) <= 1e-9 * Math.max(1, Math.abs(z.re)) ? z.re : NaN);
    const complex = program.run as unknown as (...values: number[]) => { re: number; im: number } & { re: number; im: number }[];
    return program.list ? (...values) => real(complex(...values)[k]) : (...values) => real(complex(...values));
  }
  if (!program.list) return run;
  const many = run as unknown as (...values: number[]) => number[];
  return (...values) => many(...values)[k] ?? NaN;
}
