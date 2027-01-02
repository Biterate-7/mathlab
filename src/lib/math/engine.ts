import { CancellationError, ComputeEngine, type Expression } from "@cortex-js/compute-engine";
import { describeParseError, hasEmptySlot, headOf, someNode } from "./mathjson";
import { plainNotation } from "./notation";
import { withTimesSigns } from "./times-sign";
import { issue, type MathIssue, type MathJson, type ParseResult } from "./types";

/**
 * The one Compute Engine instance, and what every use of it shares. The engine
 * is large and can be slow on hostile input, so the app only runs it in a worker.
 */
export const ce = new ComputeEngine();
export type Expr = Expression;
const TIME_LIMIT_MS = 2500;

export type Issue = Extract<ParseResult, { status: "issue" }>;

/** Stops long computations politely. The client ends the worker if this fails. */
export function limited<T>(run: () => T): T | Issue {
  try {
    return ce.withTimeLimit<T | Issue>(TIME_LIMIT_MS, run as never);
  } catch (error) {
    if (!(error instanceof CancellationError)) throw error;
    return issue("too-long", "This takes too long to work out, so it was stopped.");
  }
}

/** Thrown inside an operation that can't go on, and turned into an issue at its edge. */
export class OperationError extends Error {
  constructor(readonly issue: MathIssue) {
    super(issue.message);
    this.name = "OperationError";
  }
}
export const stop = (code: MathIssue["code"], message: string): never => {
  throw new OperationError({ code, message });
};

export const asJson = (value: unknown) => value as MathJson;
export const box = (json: MathJson): Expr => ce.box(json as never);

/** LaTeX the engine reads as it was meant, with \times for an x that was typed for a times sign. */
export const signed = (latex: string, isNumeric = false): string => withTimesSigns(plainNotation(latex), { sign: "\\times ", isNumeric });

/** Reads LaTeX as written, without rearranging it. */
export function read(latex: string): ParseResult {
  if (latex.trim() === "") return { status: "empty" };
  if (hasEmptySlot(latex)) return issue("incomplete", "Part of this expression is still empty.");
  const json = asJson(ce.parse(signed(latex), { form: "raw" }).json);
  const error = describeParseError(json);
  if (error) return { status: "issue", issue: error };
  return { status: "parsed", json };
}

export const isInexact = (json: MathJson): boolean =>
  someNode(json, (node) => {
    if (typeof node === "number") return !Number.isInteger(node);
    return typeof node === "object" && !Array.isArray(node) && typeof node.num === "string" && !/^-?\d+$/.test(node.num);
  });

/** Heads that may appear in an exact value. */
const CLOSED_FORM: ReadonlySet<string> = new Set([
  "Add", "Subtract", "Multiply", "Divide", "Negate", "Power", "Sqrt", "Root", "Rational", "Complex",
  "Ln", "Log", "Lb", "Exp", "Abs",
  "Sin", "Cos", "Tan", "Sec", "Csc", "Cot", "Arcsin", "Arccos", "Arctan",
  "Sinh", "Cosh", "Tanh", "Arsinh", "Arcosh", "Artanh",
]);
const CLOSED_FORM_SYMBOLS: ReadonlySet<string> = new Set(["Pi", "ExponentialE", "ImaginaryUnit", "GoldenRatio"]);

export const isClosedForm = (json: MathJson): boolean =>
  !someNode(json, (node) => {
    if (Array.isArray(node)) return !CLOSED_FORM.has(headOf(node) ?? "");
    return typeof node === "string" && !CLOSED_FORM_SYMBOLS.has(node);
  });

/** Where a factor belongs in a product: 3πx²√y·eˣ·sin x·(x + 1). */
function placeOf(json: MathJson): number {
  const head = headOf(json);
  if (head === null) return typeof json === "string" ? (json === "Pi" ? 1 : json === "ExponentialE" ? 4 : 2) : 0;
  if (head === "Rational") return 0;
  if (head === "Power") return json instanceof Array && json[1] !== "ExponentialE" ? Math.max(2, placeOf(json[1]!)) : 4;
  if (head === "Sqrt" || head === "Root") return someNode(json, (n) => typeof n === "string" && /^[a-z]$/.test(n)) ? 3 : 1;
  if (head === "Add" || head === "Subtract") return 6;
  return head === "Divide" ? 2 : 5;
}

/** The engine sorts products for itself. Returns null when they already read well. */
function reordered(json: MathJson): MathJson | null {
  let changed = false;
  const visit = (node: MathJson): MathJson => {
    if (!Array.isArray(node)) return node;
    const [head, ...args] = node as [MathJson, ...MathJson[]];
    const inner = args.map(visit);
    if (head !== "Multiply") return [head, ...inner];
    const sorted = [...inner].sort((a, b) => placeOf(a) - placeOf(b));
    if (sorted.some((part, i) => part !== inner[i])) changed = true;
    return [head, ...sorted];
  };
  const result = visit(json);
  return changed ? result : null;
}

/** sin(x)² is usually written sin²(x). */
function raiseNames(latex: string): string {
  const call = /\\(sin|cos|tan|sec|csc|cot|sinh|cosh|tanh|ln)\(/g;
  let text = latex;
  for (let match = call.exec(text); match; match = call.exec(text)) {
    const open = match.index + match[0].length - 1;
    let depth = 0;
    let end = open;
    for (; end < text.length; end += 1) {
      if (text[end] === "(") depth += 1;
      if (text[end] === ")" && (depth -= 1) === 0) break;
    }
    const power = /^\^(\d|\{\d+\})/.exec(text.slice(end + 1));
    if (!power) continue;
    text = `${text.slice(0, open)}${power[0]}${text.slice(open, end + 1)}${text.slice(end + 1 + power[0].length)}`;
  }
  return text;
}

const STYLE = { fractionStyle: () => "quotient", multiply: "\\cdot" } as const;

/** LaTeX for people to read: stacked fractions, a dot for products, and a plain e and i. */
export function toLatex(expr: Expr): string {
  const better = reordered(asJson(expr.json));
  const latex = better ? ce.box(better as never, { form: "raw" }).toLatex(STYLE) : expr.toLatex(STYLE);
  return raiseNames(plainLetters(latex));
}

const plainLetters = (latex: string): string =>
  latex
    // Four digits are easier to read unbroken.
    .replace(/(?<![\d,])(\d)\\,(\d{3})(?![\d\\])/g, "$1$2")
    .replace(/\\exponentialE(?![a-zA-Z])/g, "e")
    .replace(/\\imaginaryI(?![a-zA-Z])/g, "i")
    .replace(/\\differentialD(?![a-zA-Z])/g, "d");
