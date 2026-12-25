import type { Parameter } from "@/lib/notebook/figures";
import { describe } from "./answer";
import { CompileError, compile } from "./compile";
import { OperationError, ce, limited, stop, toLatex, type Expr } from "./engine";
import { formatDecimal } from "./evaluate";
import { argsOf, headOf } from "./mathjson";
import { quadrature, type RealFunction } from "./numeric";
import type { Check } from "./operation-types";
import { definite } from "./operations";
import { fromNumber } from "./rational";
import { jsonOf, readSubject, readValue, type Subject } from "./subject";
import type { MathIssue, MathJson } from "./types";
import { realZeros, type Point } from "./zeros";

/** Areas under curves, and the solids made by turning them. */
export interface RegionInput {
  expression: string;
  from: string;
  to: string;
  parameters: Pick<Parameter, "symbol" | "value">[];
}

/** A function ready to draw: every letter but `variable` has been given its value. */
export interface FunctionValue {
  json: MathJson;
  variable: string;
  /** Letters that stand for a value, in order of appearance. */
  parameters: string[];
  /** The formula as written, without `f(x) =`. */
  latex: string;
}

export interface Measured {
  latex: string;
  value: number;
  exact: boolean;
  /** A rounded value, when `latex` isn't one already. */
  decimal: string | null;
  check: Check;
}

export interface AreaValue extends FunctionValue {
  low: number;
  high: number;
  limits: { from: string; to: string };
  /** ∫ f(x) dx written out. */
  integral: string;
  /** Below the axis counts as negative. */
  signed: Measured;
  /** Everything counts as positive. */
  geometric: Measured;
  /** Where the curve crosses or touches the axis, strictly between the limits. */
  crossings: { value: number; latex: string }[];
  notes: string[];
}

/** Without limits that work, the curve can still be drawn. */
export type AreaResult =
  | { status: "done"; value: AreaValue }
  | { status: "issue"; issue: MathIssue; curve: FunctionValue | null };

const swapLetters = (json: MathJson, values: Map<string, number>): MathJson => {
  if (typeof json === "string") return values.get(json) ?? json;
  return Array.isArray(json) ? json.map((part, i) => (i === 0 ? part : swapLetters(part, values))) : json;
};

/** Reads a function of one letter, giving every other letter a value. Unmentioned ones are 1. */
export function readFunction(latex: string, parameters: RegionInput["parameters"]): { subject: Subject; variable: string; curve: FunctionValue } {
  const subject = readSubject(latex);
  if (subject.kind === "equation") stop("unsupported", "This is an equation. Write a function of one letter, such as $x^2$.");
  const { unknowns } = subject.body;
  const given = new Set(parameters.map((p) => p.symbol));
  const free = unknowns.filter((name) => !given.has(name));
  const variable = subject.kind === "function" && subject.variable ? subject.variable : unknowns.includes("x") ? "x" : (free[0] ?? "x");
  const letters = unknowns.filter((name) => name !== variable);
  const long = letters.find((name) => !/^[a-zA-Z]$/.test(name));
  if (long) stop("undefined-symbol", `${long} has no value here.`);
  const values = new Map(letters.map((name) => [name, parameters.find((p) => p.symbol === name)?.value ?? 1]));
  const raw = swapLetters(subject.raw, values);
  const at = Object.fromEntries([...values].map(([name, value]) => {
    const exact = fromNumber(value);
    return [name, exact ? ce.number([Number(exact.top), Number(exact.bottom)]) : ce.number(value)];
  }));
  const body = letters.length > 0 ? subject.body.subs(at) : subject.body;
  // Refuses anything that can't be drawn, with a reason.
  compile(raw, [variable]);
  return {
    subject: { ...subject, body, raw, variable },
    variable,
    curve: { json: raw, variable, parameters: letters, latex: toLatex(subject.body) },
  };
}

function limitsOf(from: string, to: string): { a: Expr; b: Expr; low: number; high: number } {
  const read = (latex: string, which: string) => {
    if (!latex.trim()) stop("incomplete", `Fill in the ${which} limit.`);
    const value = readValue(latex);
    if (value.unknowns.length > 0) stop("undefined-symbol", `The ${which} limit has to be a number.`);
    const { re, im } = value.N();
    if (!Number.isFinite(re) || Math.abs(im || 0) > 1e-12) stop("unsupported", `The ${which} limit has to be a finite number to be drawn.`);
    return { value, re };
  };
  const [a, b] = [read(from, "lower"), read(to, "upper")];
  return { a: a.value, b: b.value, low: a.re, high: b.re };
}

const MOST_CROSSINGS = 40;

/** Zeros strictly inside a range. A repeating pattern is continued across it. */
function crossingsIn(body: Expr, variable: string, low: number, high: number): Point[] {
  const { points, period, everywhere } = realZeros(body, variable);
  if (everywhere) return [];
  const inside = (v: number) => v > low + 1e-9 * (1 + Math.abs(low)) && v < high - 1e-9 * (1 + Math.abs(high));
  if (!period) return points.filter((p) => inside(p.value));
  if ((high - low) / period.value > MOST_CROSSINGS) stop("unsupported", "The curve crosses the axis too many times in this range.");
  return points
    .flatMap((p) => {
      const first = Math.ceil((low - p.value) / period.value - 1e-9);
      const last = Math.floor((high - p.value) / period.value + 1e-9);
      return Array.from({ length: Math.max(0, last - first + 1) }, (_, i): Point => {
        const turns = first + i;
        const expr = ce.function("Add", [p.expr, ce.function("Multiply", [ce.number(turns), period.expr])]).simplify();
        const value = p.value + turns * period.value;
        return { value, expr, exact: p.exact, latex: p.exact ? toLatex(expr) : (formatDecimal(String(value), 7)?.latex ?? "") };
      });
    })
    .filter((p) => inside(p.value))
    .sort((a, b) => a.value - b.value);
}

const measuredFrom = (value: ReturnType<typeof definite>): Measured => {
  const number = readValue(value.operand!).N().re;
  return { latex: value.operand!, value: number, exact: value.exact, decimal: value.decimal, check: value.check };
};

/** Adds up pieces that are each known, keeping the total exact if they all are. */
function total(pieces: { measured: Measured; sign: 1 | -1 }[]): Measured {
  const sum = pieces.reduce((all, { measured, sign }) => all + sign * measured.value, 0);
  const check = pieces.find((p) => p.measured.check.status === "computed")?.measured.check ?? pieces[0]!.measured.check;
  if (pieces.every((p) => p.measured.exact)) {
    const parts = pieces.map(({ measured, sign }) => (sign === 1 ? readValue(measured.latex) : ce.function("Negate", [readValue(measured.latex)])));
    const d = describe(ce.function("Add", parts));
    if (d.exact) return { latex: d.latex, value: sum, exact: true, decimal: d.decimal, check };
  }
  return rounded(sum, check);
}
const rounded = (value: number, check: Check): Measured => {
  const text = formatDecimal(String(value), 7)!;
  return { latex: text.latex, value, exact: false, decimal: null, check };
};
const NOTHING: Measured = { latex: "0", value: 0, exact: true, decimal: null, check: { status: "verified", how: "The limits are the same." } };

/** Runs a measurement, keeping hold of the curve when only the limits or the area fail. */
function attempt<T>(input: RegionInput, measure: (read: ReturnType<typeof readFunction>) => T): { status: "done"; value: T } | { status: "issue"; issue: MathIssue; curve: FunctionValue | null } {
  ce.angularUnit = "rad";
  let curve: FunctionValue | null = null;
  try {
    const outcome = limited(() => {
      if (!input.expression.trim()) stop("incomplete", "Write a function, such as $x^2$.");
      const read = readFunction(input.expression, input.parameters);
      ({ curve } = read);
      return { value: measure(read) };
    });
    return "status" in outcome ? { ...outcome, curve } : { status: "done", value: outcome.value };
  } catch (error) {
    if (error instanceof OperationError || error instanceof CompileError) return { status: "issue", issue: error.issue, curve };
    throw error;
  }
}

/** The region between the curve and the axis, split wherever the curve crosses. */
function regionOf({ subject, variable }: ReturnType<typeof readFunction>, a: Expr, b: Expr, low: number, high: number) {
  const f: RealFunction = compile(subject.raw, [variable]);
  const written = headOf(jsonOf(subject.body)) === "Add" ? `\\left(${toLatex(subject.body)}\\right)` : toLatex(subject.body);
  const signed = definite(subject, variable, written, a, b);
  const crossings = crossingsIn(subject.body, variable, Math.min(low, high), Math.max(low, high));
  const ends = low <= high ? [a, ...crossings.map((c) => c.expr), b] : [b, ...crossings.map((c) => c.expr), a];
  const values = [Math.min(low, high), ...crossings.map((c) => c.value), Math.max(low, high)];
  const spans = ends.slice(1).map((end, i) => {
    const middle = (values[i]! + values[i + 1]!) / 2;
    return { start: ends[i]!, end, from: values[i]!, to: values[i + 1]!, sign: (f(middle) < 0 ? -1 : 1) as 1 | -1 };
  });
  return { f, written, signed, crossings, spans };
}

export function exploreArea(input: RegionInput): AreaResult {
  return attempt(input, (read): AreaValue => {
    const { a, b, low, high } = limitsOf(input.from, input.to);
    const { subject, variable, curve } = read;
    const { f, written, signed: found, crossings, spans } = regionOf(read, a, b, low, high);
    const signed = low === high ? NOTHING : measuredFrom(found);
    let geometric = signed;
    if (low !== high) {
      if (spans.every((s) => s.sign === spans[0]!.sign)) {
        geometric = (low < high ? 1 : -1) * spans[0]!.sign === 1 ? signed : total([{ measured: signed, sign: -1 }]);
      } else {
        geometric = total(spans.map((s) => ({ measured: measuredFrom(definite(subject, variable, written, s.start, s.end)), sign: s.sign })));
      }
      const measured = spans.reduce<number | null>((sum, s) => {
        const part = quadrature(f, s.from, s.to);
        return sum === null || part === null ? null : sum + Math.abs(part);
      }, 0);
      if (measured === null || Math.abs(measured - geometric.value) > 1e-6 * (1 + measured)) {
        geometric = measured === null ? geometric : rounded(measured, { status: "computed", how: "Found by numerical integration of each part." });
      }
    }
    return {
      ...curve, low, high,
      limits: { from: toLatex(a), to: toLatex(b) },
      integral: `\\int_{${toLatex(a)}}^{${toLatex(b)}}${written}\\,d${variable}`,
      signed, geometric,
      crossings: crossings.map(({ value, latex }) => ({ value, latex })),
      notes: found.notes,
    };
  });
}

// -------------------------------------------------------------- revolution

export interface RevolutionInput extends RegionInput {
  axis: "x" | "y";
}
export interface RevolutionValue extends FunctionValue {
  low: number;
  high: number;
  limits: { from: string; to: string };
  volume: Measured;
  /** The integral that gives the volume. */
  integral: string;
  /** Area of the flat region that is turned. */
  region: Measured;
  method: string;
}
export type RevolutionResult = { status: "done"; value: RevolutionValue } | { status: "issue"; issue: MathIssue; curve: FunctionValue | null };

export function exploreRevolution(input: RevolutionInput): RevolutionResult {
  const area = exploreArea(input);
  if (area.status === "issue") return area;
  return attempt(input, ({ subject, variable, curve }): RevolutionValue => {
    const ends = limitsOf(input.from, input.to);
    const forward = ends.low <= ends.high;
    const [a, b] = forward ? [ends.a, ends.b] : [ends.b, ends.a];
    const [low, high] = [Math.min(ends.low, ends.high), Math.max(ends.low, ends.high)];
    if (low === high) stop("undefined-value", "The limits are the same, so there is nothing to turn.");
    const limits = { from: toLatex(a), to: toLatex(b) };
    const name = toLatex(subject.body);
    const read = (json: MathJson, body: Expr): Subject => ({ ...subject, raw: json, body });

    if (input.axis === "x") {
      const squared = read(["Multiply", "Pi", ["Power", subject.raw, 2]], ce.function("Multiply", [ce.symbol("Pi"), ce.function("Power", [subject.body, ce.number(2)])]));
      const integrand = `\\pi\\left(${name}\\right)^{2}`;
      const volume = measuredFrom(definite(squared, variable, integrand, a, b));
      return {
        ...curve, low, high, limits, volume, region: area.value.geometric,
        integral: `\\int_{${limits.from}}^{${limits.to}}${integrand}\\,d${variable}`,
        method: "Each slice across the axis is a disc whose radius is the height of the curve. Adding up the discs gives the volume.",
      };
    }
    if (low < 0 && high > 0) stop("unsupported", "The region lies on both sides of the y-axis, so turning it about that axis would make it overlap itself. Choose limits on one side.");
    const { spans } = regionOf({ subject, variable, curve }, a, b, low, high);
    const side: 1 | -1 = low >= 0 ? 1 : -1;
    const shell = read(["Multiply", 2, "Pi", variable, ["Delimiter", subject.raw]], ce.function("Multiply", [ce.number(2), ce.symbol("Pi"), ce.symbol(variable), subject.body]));
    const height = spans.length > 1 || spans[0]!.sign < 0 ? `\\left|${name}\\right|` : `\\left(${name}\\right)`;
    const integrand = `2\\pi ${side === 1 ? variable : `\\left|${variable}\\right|`}${height}`;
    const pieces = spans.map((s) => ({ measured: measuredFrom(definite(shell, variable, integrand, s.start, s.end)), sign: (s.sign * side) as 1 | -1 }));
    return {
      ...curve, low, high, limits, region: area.value.geometric,
      volume: pieces.length === 1 && pieces[0]!.sign === 1 ? pieces[0]!.measured : total(pieces),
      integral: `\\int_{${limits.from}}^{${limits.to}}${integrand}\\,d${variable}`,
      method: "Each upright strip sweeps out a thin cylindrical shell. Adding up the shells gives the volume.",
    };
  });
}

/** Letters of a formula in x and y that need values, for a surface. */
export const letterSymbols = (json: MathJson): string[] => {
  const found = new Set<string>();
  const visit = (node: MathJson, isHead: boolean): void => {
    if (typeof node === "string") {
      if (!isHead && /^[a-zA-Z]$/.test(node) && node !== "e" && node !== "i") found.add(node);
    } else if (Array.isArray(node)) {
      visit(node[0]!, true);
      argsOf(node).forEach((arg) => visit(arg, false));
    }
  };
  visit(json, false);
  return [...found];
};
