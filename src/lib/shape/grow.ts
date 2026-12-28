import { add, less, significant, times } from "@/lib/math/formula";
import { argsOf, headOf, numberValue } from "@/lib/math/mathjson";
import type { MathJson } from "@/lib/math/types";
import { constantOf, linearOf, opened, outside, restored } from "./read";

/** Digits that a hand could ever make a difference to. */
const DIGITS = 4;

/** A number in front of the rest, taken off it. */
function factored(json: MathJson): [by: number, rest: MathJson] {
  const node = opened(json);
  const args = argsOf(node);
  if (headOf(node) === "Negate") {
    const [by, rest] = factored(args[0]!);
    return [-by, rest];
  }
  if (headOf(node) !== "Multiply" && headOf(node) !== "InvisibleOperator") return [1, node];
  let by = 1;
  const rest: MathJson[] = [];
  for (const arg of args) {
    const value = numberValue(opened(arg));
    if (value !== null) by *= value;
    else {
      const [inner, left] = factored(arg);
      by *= inner;
      rest.push(left);
    }
  }
  return rest.length === 0 ? [1, node] : [by, rest.length === 1 ? rest[0]! : [headOf(node)!, ...rest]];
}

const RELATIONS = ["Less", "LessEqual", "Greater", "GreaterEqual"];

/**
 * f(r·x), written the way a person would: (x/2)² as 0.25x², and (x/2 − 1)² as
 * 0.25(x − 2)². What is stretched over and over stays one short formula, with
 * other numbers in it. `r` is above 0.
 */
export function rescaled(json: MathJson, variable: string, r: number, digits = DIGITS): MathJson {
  const short = (v: number) => significant(v, digits);
  const node = opened(json);
  const line = linearOf(node, variable);
  if (line && line.b !== 0) {
    const from = -line.c / (line.b * r);
    return times(short(line.b * r), less(variable, Math.abs(from) < 1e-9 ? 0 : short(from)));
  }
  if (!Array.isArray(node) || constantOf(node, variable) !== null) return node;
  const head = headOf(node)!;
  // How far a piece reaches: a ≤ x ≤ b.
  if (RELATIONS.includes(head) && argsOf(node).every((arg) => opened(arg) === variable || constantOf(arg, variable) !== null)) {
    return [head, ...argsOf(node).map((arg) => (opened(arg) === variable ? arg : significant(constantOf(arg, variable)! / r, 8)))];
  }
  const args = argsOf(node).map((arg) => rescaled(arg, variable, r, digits));
  const [first, second] = args as [MathJson, MathJson];
  const [by, rest] = first === undefined ? [1, first] : factored(first);
  switch (head) {
    case "Multiply": case "InvisibleOperator": {
      const [whole, left] = factored([head, ...args]);
      return times(short(whole), left);
    }
    case "Negate": return times(short(-by), rest);
    case "Divide": {
      const [under, below] = numberValue(second) === null ? factored(second) : [numberValue(second)!, 1 as MathJson];
      return times(short(by / under), below === 1 ? rest : ["Divide", rest, below]);
    }
    case "Square": return times(short(by * by), ["Square", rest]);
    case "Power": {
      const n = numberValue(opened(second));
      return n !== null && Number.isInteger(n) && by !== 1 ? times(short(by ** n), ["Power", rest, n]) : ["Power", first, second];
    }
    case "Sqrt": return by > 0 ? times(short(Math.sqrt(by)), ["Sqrt", rest]) : ["Sqrt", first];
    case "Add": {
      const parts = args.map(factored);
      const shared = parts[0]![0];
      // Everything has grown by as much, and so has the sum.
      return shared !== 1 && parts.every(([v, left]) => v === shared && numberValue(left) === null) ? times(shared, add(...parts.map((p) => p[1]))) : add(...args);
    }
    default: return [head, ...args];
  }
}

/** up·f(x ÷ across): the same curve, that many times as wide and as tall, about the origin. */
export function enlarged(json: MathJson, variable: string, across: number, up = across, digits = DIGITS): MathJson {
  const node = opened(json);
  if (headOf(node) === "Which") return ["Which", ...argsOf(node).map((arg, i) => (i % 2 === 0 ? rescaled(arg, variable, 1 / across, digits) : enlarged(arg, variable, across, up, digits)))];
  const { a, core, k } = outside(across === 1 ? node : rescaled(node, variable, 1 / across, digits), variable);
  return restored(significant(a * up, digits), core, significant(k * up, digits));
}

/** k·f + by, in every term and every piece, so that a path stays the kind of formula it was. */
export function spread(json: MathJson, k: number, by = 0): MathJson {
  const node = opened(json);
  const fine = (v: number) => (Math.abs(v) < 1e-12 ? 0 : significant(v, 8));
  const value = numberValue(node);
  if (value !== null) return fine(value * k + by);
  const args = argsOf(node);
  switch (headOf(node)) {
    case "Add": {
      const terms = args.map((arg) => spread(arg, k));
      const constant = terms.findIndex((term) => numberValue(term) !== null);
      return add(...(by === 0 ? terms : constant < 0 ? [...terms, fine(by)] : terms.with(constant, fine(numberValue(terms[constant]!)! + by))));
    }
    // Conditions stand between the values, and stay as they are.
    case "Which": return ["Which", ...args.map((arg, i) => (i % 2 === 0 ? arg : spread(arg, k, by)))];
    default: {
      const [own, rest] = factored(node);
      return add(times(significant(own * k, 8), rest), fine(by));
    }
  }
}
