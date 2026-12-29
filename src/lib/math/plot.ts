import { complexPlot } from "./argand";
import { CompileError, compile } from "./compile";
import { RELATIONS, argsOf, headOf, someNode } from "./mathjson";
import type { MathIssue, MathJson } from "./types";

/** What a graph expression means once understood, ready for any renderer. */
export type Plot =
  | { kind: "y-of-x"; f: (x: number) => number }
  | { kind: "x-of-y"; f: (y: number) => number }
  /** The curve where F(x, y) = 0. */
  | { kind: "implicit"; f: (x: number, y: number) => number }
  | { kind: "point"; x: number; y: number }
  /** The path traced as `t` goes from one end to the other. */
  | { kind: "parametric"; x: (t: number) => number; y: (t: number) => number; from: number; to: number };

export type PlotResult = { status: "plot"; plot: Plot } | { status: "issue"; issue: MathIssue };

const failure = (code: MathIssue["code"], message: string): PlotResult => ({
  status: "issue",
  issue: { code, message },
});

const uses = (json: MathJson, name: string) => someNode(json, (node) => node === name);

/** Recognises `f(x)`, `f'(x)` or `dy/dx` on the left of a definition and returns its parameter. */
export function definedParameter(json: MathJson): string | null {
  const head = headOf(json);
  const args = argsOf(json);
  if (head === "Apply" && headOf(args[0]!) === "Derivative") return typeof args[1] === "string" ? args[1] : null;
  if (head === "D" && args.every((arg) => typeof arg === "string")) return (args[1] as string | undefined) ?? null;
  if (head === "InvisibleOperator" && args.length === 2) {
    const [name, brackets] = args as [MathJson, MathJson];
    if (typeof name !== "string" || name === "x" || name === "y" || headOf(brackets) !== "Delimiter") return null;
    const [parameter] = argsOf(brackets);
    return typeof parameter === "string" ? parameter : null;
  }
  // The parser may already know the letter as a function.
  if (head && /^[a-zA-Z](_\w+)?$/.test(head) && args.length === 1 && typeof args[0] === "string") return args[0];
  return null;
}

export function createPlot(json: MathJson): PlotResult {
  try {
    return classify(json);
  } catch (error) {
    if (error instanceof CompileError) return { status: "issue", issue: error.issue };
    throw error;
  }
}

/** Reads (1, 2) or A = (1, 2). */
function pointOf(json: MathJson): PlotResult | null {
  const [left, right] = argsOf(json);
  if (headOf(json) === "Equal" && typeof left === "string" && right !== undefined) return pointOf(right);
  const inner = headOf(json) === "Delimiter" ? argsOf(json)[0]! : json;
  const coordinates = argsOf(inner);
  if (!["Sequence", "Tuple", "Pair"].includes(headOf(inner) ?? "") || coordinates.length !== 2) return null;
  const [x, y] = coordinates.map((part) => compile(part, [])()) as [number, number];
  if (!Number.isFinite(x) || !Number.isFinite(y)) return failure("undefined-value", "This point has no real position.");
  return { status: "plot", plot: { kind: "point", x, y } };
}

/** How far `t` goes when nothing is said about it: enough for a whole turn, and for most of what fits on a graph. */
const USUAL_RANGE = [-10, 10] as const;

/** The parts of (a, b) or (a, b, c), however the brackets were read. */
export function tupleOf(json: MathJson): MathJson[] | null {
  const inner = headOf(json) === "Delimiter" ? argsOf(json)[0]! : json;
  const parts = argsOf(inner);
  return ["Sequence", "Tuple", "Pair", "Triple"].includes(headOf(inner) ?? "") && parts.length > 1 ? parts : null;
}

/** Reads (x(t), y(t)), or the same with a range after it: (x(t), y(t)), 0 ≤ t ≤ 1. */
export function pathOf(json: MathJson): { parts: MathJson[]; parameter: string; range: [MathJson, MathJson] | null } | null {
  const outer = headOf(json) === "Path" ? argsOf(json) : tupleOf(json);
  if (!outer) return null;
  const [first, limits] = outer as [MathJson, MathJson];
  const path = outer.length === 2 ? tupleOf(first) : null;
  if (path && headOf(first) !== "Sequence") {
    const [from, parameter, to] = argsOf(limits);
    if (!["Less", "LessEqual"].includes(headOf(limits) ?? "") || typeof parameter !== "string" || from === undefined || to === undefined) return null;
    return { parts: path, parameter, range: [from, to] };
  }
  return outer.some((part) => uses(part, "t")) ? { parts: outer, parameter: "t", range: null } : null;
}

function parametricOf(json: MathJson): PlotResult | null {
  const path = pathOf(json);
  if (!path) return null;
  if (path.parts.length !== 2) return failure("unsupported", "A path on this graph needs two parts, one for x and one for y.");
  const [x, y] = path.parts.map((part) => compile(part, [path.parameter])) as [(t: number) => number, (t: number) => number];
  const [from, to] = path.range ? path.range.map((end) => compile(end, [])()) as [number, number] : USUAL_RANGE;
  if (!Number.isFinite(from) || !Number.isFinite(to) || !(from < to)) return failure("undefined-value", "The range of this path has to go from a smaller number to a larger one.");
  return { status: "plot", plot: { kind: "parametric", x, y, from, to } };
}

function classify(json: MathJson): PlotResult {
  const path = parametricOf(json);
  if (path) return path;
  const point = pointOf(json);
  if (point) return point;
  const head = headOf(json) ?? "";
  const complex = head === "Equal" && definedParameter(argsOf(json)[0]!) ? null : complexPlot(json);
  if (complex) return { status: "plot", plot: complex };
  if (!RELATIONS.has(head)) {
    if (uses(json, "y")) return failure("syntax", "Write this as an equation, such as x² + y² = 4.");
    return { status: "plot", plot: { kind: "y-of-x", f: compile(json, ["x"]) } };
  }
  if (head !== "Equal") {
    return failure("unsupported", "Inequalities can’t be shaded yet. Use = to draw the boundary.");
  }

  const sides = argsOf(json);
  if (sides.length !== 2) return failure("unsupported", "Use one equals sign per expression.");
  const [left, right] = sides as [MathJson, MathJson];

  const parameter = definedParameter(left);
  if (parameter) return { status: "plot", plot: { kind: "y-of-x", f: compile(right, [parameter]) } };

  for (const [name, other] of [[left, right], [right, left]] as const) {
    if (name === "y" && !uses(other, "y")) {
      return { status: "plot", plot: { kind: "y-of-x", f: compile(other, ["x"]) } };
    }
    if (name === "x" && !uses(other, "x")) {
      return { status: "plot", plot: { kind: "x-of-y", f: compile(other, ["y"]) } };
    }
  }

  const l = compile(left, ["x", "y"]);
  const r = compile(right, ["x", "y"]);
  if (!uses(json, "x") && !uses(json, "y")) {
    return failure("unsupported", "There’s nothing to graph here without x or y.");
  }
  return { status: "plot", plot: { kind: "implicit", f: (x, y) => l(x, y) - r(x, y) } };
}

/** Whether an equation is worth offering to graph, judged from its text alone. */
export function looksGraphable(latex: string): boolean {
  const withoutCommands = latex.replace(/\\(begin|end)\{[^}]*\}/g, "\\matrix ").replace(/\\[a-zA-Z]+/g, (c) => (c === "\\matrix" ? "#" : " "));
  return !withoutCommands.includes("#") && /(^|[^a-zA-Z])[xy]|[xy]([^a-zA-Z]|$)/.test(withoutCommands);
}

/** The same for complex numbers: 3 + 4i, or an equation about z. */
export function looksComplex(latex: string): boolean {
  if (/\\(begin|sum|prod|int)(?![a-zA-Z])/.test(latex)) return false;
  const [left, right, extra] = latex.replace(/\\imaginaryI(?![a-zA-Z])/g, "i").replace(/\\exponentialE(?![a-zA-Z])/g, "e").replace(/\\(?:operatorname|mathrm)\{[a-zA-Z]+\}|\\[a-zA-Z]+/g, " ").split("=");
  if (extra !== undefined || /[<>,]/.test(latex)) return false;
  const letters = (text: string) => new Set(text.match(/[a-zA-Z]/g)?.filter((c) => c !== "e"));
  const isNumber = (text: string) => { const found = letters(text); return found.size === 1 && found.has("i"); };
  if (right === undefined) return isNumber(left!);
  if (/^\s*[a-hj-wzA-Z](_\w|_\{\w+\})?\s*$/.test(left!)) return isNumber(right);
  const all = letters(left! + right);
  return all.has("z") && [...all].every((c) => c === "z" || c === "i");
}
