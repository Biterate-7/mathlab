import { OperationError, asJson, box, ce, read, stop, type Expr } from "./engine";
import { argsOf, asEquation, headOf, someNode } from "./mathjson";
import { definedParameter } from "./plot";
import type { MathJson } from "./types";

/** An expression understood as something to operate on. */
export interface Subject {
  /** For `f(x) = …` and `y = …`, the right side. For an equation, left minus right. Otherwise, everything. */
  body: Expr;
  /** The body as written, before the engine rearranged it. */
  raw: MathJson;
  kind: "function" | "equation" | "expression";
  /** `f` with its primes, or `y`. */
  name: { letter: string; primes: number } | null;
  variable: string | null;
  sides: [Expr, Expr] | null;
}

/** The parser leaves `e` and `i` as letters when reading an expression as written. */
export function boxRaw(json: MathJson): Expr {
  const named = (node: MathJson): MathJson => {
    if (node === "e") return "ExponentialE";
    if (node === "i") return "ImaginaryUnit";
    return Array.isArray(node) ? node.map((part, i) => (i === 0 ? part : named(part))) : node;
  };
  return box(named(json));
}

function nameOf(left: MathJson): Subject["name"] {
  const [first, second] = argsOf(left);
  const head = headOf(left);
  if (head === "Apply") {
    const [letter, order] = argsOf(first!);
    return typeof letter === "string" ? { letter, primes: typeof order === "number" ? order : 1 } : null;
  }
  if (head === "D") return typeof first === "string" ? { letter: first, primes: argsOf(left).length - 1 } : null;
  if (head === "InvisibleOperator") return typeof first === "string" && second !== undefined ? { letter: first, primes: 0 } : null;
  return head ? { letter: head, primes: 0 } : null;
}

const uses = (json: MathJson, symbol: string) => someNode(json, (node) => node === symbol);

function parse(latex: string): MathJson {
  const parsed = read(latex);
  if (parsed.status === "empty") return stop("incomplete", "There is no expression here yet.");
  if (parsed.status === "issue") throw new OperationError(parsed.issue);
  return asEquation(parsed.json);
}

/** Refuses calls to functions that have no definition here, which the engine would carry along silently. */
function checkCalls(json: MathJson): void {
  someNode(json, (node) => {
    const head = headOf(node);
    const [first, second] = argsOf(node);
    const called =
      head && (/^[a-z](_\w+)?$/.test(head) || /^[A-Z](_\w+)?$/.test(head)) && head !== "D"
        ? head
        : head === "InvisibleOperator" && typeof first === "string" && /^[fgh]$/.test(first) && headOf(second!) === "Delimiter"
          ? first
          : null;
    if (called) stop("undefined-symbol", `${called} isn’t defined in this expression. Use its formula instead.`);
    return false;
  });
}

export function readSubject(latex: string): Subject {
  const json = parse(latex);
  const head = headOf(json);
  if (head === "Equal") {
    const [left, right, extra] = argsOf(json) as [MathJson, MathJson, MathJson?];
    if (extra !== undefined) stop("unsupported", "This has more than one equals sign. Use one equation at a time.");
    const parameter = definedParameter(left);
    if (parameter) {
      checkCalls(right);
      return { kind: "function", body: boxRaw(right), raw: right, name: nameOf(left), variable: parameter, sides: null };
    }
    if (left === "y" && !uses(right, "y")) {
      checkCalls(right);
      const body = boxRaw(right);
      return { kind: "function", body, raw: right, name: { letter: "y", primes: 0 }, variable: soleUnknown(body), sides: null };
    }
    checkCalls(json);
    const sides: [Expr, Expr] = [boxRaw(left), boxRaw(right)];
    const body = ce.function("Subtract", sides);
    return { kind: "equation", body, raw: ["Subtract", left, right], name: null, variable: soleUnknown(body), sides };
  }
  if (head && ["Less", "LessEqual", "Greater", "GreaterEqual", "NotEqual"].includes(head)) {
    stop("unsupported", "MathLab can solve an inequality, but it can’t do this to one yet.");
  }
  checkCalls(json);
  const body = boxRaw(json);
  if (!body.isValid) stop("unsupported", "These parts can’t be combined this way.");
  return { kind: "expression", body, raw: json, name: null, variable: soleUnknown(body), sides: null };
}

function soleUnknown(body: Expr): string | null {
  const { unknowns } = body;
  if (unknowns.length === 1) return unknowns[0]!;
  return unknowns.includes("x") ? "x" : null;
}

/** Settles on the variable to work in. A constant can be treated as a function of anything. */
export function variableOf(subject: Subject, asked: string | null): string {
  if (asked) return asked.trim();
  if (subject.variable) return subject.variable;
  if (subject.body.unknowns.length === 0) return "x";
  return stop("undefined-symbol", `This has several letters (${subject.body.unknowns.join(", ")}). Say which one to use.`);
}

/** `f(x)`, `f'(x)` or `y`, for the left side of an answer. Null for something without a name. */
export function nameLatex(name: Subject["name"], variable: string, extraPrimes = 0): string | null {
  if (!name) return null;
  const primes = name.primes + extraPrimes;
  if (name.letter === "y") {
    if (primes === 0) return "y";
    return primes === 1 ? `\\frac{dy}{d${variable}}` : `\\frac{d^{${primes}}y}{d${variable}^{${primes}}}`;
  }
  const mark = primes <= 3 ? "'".repeat(primes) : `^{(${primes})}`;
  return `${name.letter}${mark}(${variable})`;
}

/** An expression given as a value, such as a limit or a number to substitute. */
export function readValue(latex: string): Expr {
  const text = latex.trim();
  if (/^\+?\\infty$/.test(text)) return box("PositiveInfinity");
  if (/^-\s*\\infty$/.test(text)) return box("NegativeInfinity");
  const written = parse(text);
  // A solution such as x = 2 can stand for its value.
  const [left, right] = argsOf(written);
  const json = headOf(written) === "Equal" && typeof left === "string" && right !== undefined ? right : written;
  checkCalls(json);
  const value = boxRaw(json);
  if (!value.isValid) stop("syntax", "This value can’t be read.");
  return value;
}

export const jsonOf = (expr: Expr): MathJson => asJson(expr.json);
