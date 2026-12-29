import { argsOf, headOf, numberValue } from "./mathjson";
import type { MathIssue, MathJson } from "./types";

/**
 * Compiles MathJSON into a plain numeric function. No code is generated or
 * eval'd: each node becomes a closure, and anything unknown is an error, never
 * a silent NaN.
 */
export type Scope = Float64Array;
type Compiled = (scope: Scope) => number;

export class CompileError extends Error {
  constructor(readonly issue: MathIssue) {
    super(issue.message);
    this.name = "CompileError";
  }
}

const fail = (code: MathIssue["code"], message: string): never => {
  throw new CompileError({ code, message });
};

const CONSTANTS: Record<string, number> = {
  Pi: Math.PI,
  ExponentialE: Math.E,
  e: Math.E,
  GoldenRatio: (1 + Math.sqrt(5)) / 2,
};

const LANCZOS = [
  676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905,
  -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
];

export function gamma(z: number): number {
  if (Number.isInteger(z)) {
    if (z <= 0) return NaN;
    if (z <= 171) {
      let product = 1;
      for (let i = 2; i < z; i += 1) product *= i;
      return product;
    }
    return Infinity;
  }
  if (z < 0.5) return Math.PI / (Math.sin(Math.PI * z) * gamma(1 - z));
  const x = z - 1;
  let sum = 0.99999999999980993;
  LANCZOS.forEach((c, i) => {
    sum += c / (x + i + 1);
  });
  const t = x + LANCZOS.length - 0.5;
  return Math.sqrt(2 * Math.PI) * t ** (x + 0.5) * Math.exp(-t) * sum;
}

const UNARY: Record<string, (x: number) => number> = {
  Negate: (x) => -x,
  Abs: Math.abs,
  Sqrt: Math.sqrt,
  Exp: Math.exp,
  Ln: (x) => (x > 0 ? Math.log(x) : NaN),
  Lb: (x) => (x > 0 ? Math.log2(x) : NaN),
  Lg: (x) => (x > 0 ? Math.log10(x) : NaN),
  Sin: Math.sin,
  Cos: Math.cos,
  Tan: Math.tan,
  Sec: (x) => 1 / Math.cos(x),
  Csc: (x) => 1 / Math.sin(x),
  Cot: (x) => Math.cos(x) / Math.sin(x),
  Arcsin: Math.asin,
  Arccos: Math.acos,
  Arctan: Math.atan,
  Arccot: (x) => Math.PI / 2 - Math.atan(x),
  Arcsec: (x) => Math.acos(1 / x),
  Arccsc: (x) => Math.asin(1 / x),
  Sinh: Math.sinh,
  Cosh: Math.cosh,
  Tanh: Math.tanh,
  Sech: (x) => 1 / Math.cosh(x),
  Csch: (x) => 1 / Math.sinh(x),
  Coth: (x) => 1 / Math.tanh(x),
  Arsinh: Math.asinh,
  Arcosh: Math.acosh,
  Artanh: Math.atanh,
  Floor: Math.floor,
  Ceil: Math.ceil,
  Round: Math.round,
  Sign: Math.sign,
  Square: (x) => x * x,
  Degrees: (x) => (x * Math.PI) / 180,
  Factorial: (x) => gamma(x + 1),
  Gamma: gamma,
};

const INVERSES: Record<string, string> = {
  Sin: "Arcsin", Cos: "Arccos", Tan: "Arctan", Sec: "Arcsec", Csc: "Arccsc", Cot: "Arccot",
  Sinh: "Arsinh", Cosh: "Arcosh", Tanh: "Artanh", Ln: "Exp",
};

const MAX_TERMS = 2000;

/** The nth root over the reals, where odd roots of negatives exist. */
export function realRoot(x: number, n: number): number {
  if (x < 0 && Number.isInteger(n) && n % 2 !== 0) return -((-x) ** (1 / n));
  return x ** (1 / n);
}

function gcd(a: number, b: number): number {
  return b === 0 ? Math.abs(a) : gcd(b, a % b);
}

/** Reads p/q from an exponent written as a fraction of integers, in lowest terms. */
export function asFraction(json: MathJson): [number, number] | null {
  const head = headOf(json);
  const args = argsOf(json);
  if (head === "Delimiter" && args[0] !== undefined) return asFraction(args[0]);
  if (head === "Negate" && args[0] !== undefined) {
    const inner = asFraction(args[0]);
    return inner && [-inner[0], inner[1]];
  }
  if (head !== "Divide" && head !== "Rational") return null;
  const [p, q] = args.map((a) => (headOf(a) === "Negate" ? -(numberValue(argsOf(a)[0] ?? "") ?? NaN) : numberValue(a)));
  if (p == null || q == null || !Number.isInteger(p) || !Number.isInteger(q) || q === 0) return null;
  const divisor = gcd(p, q) * Math.sign(q);
  return [p / divisor, q / divisor];
}

/** Assigns every variable, including summation indices, a slot in the scope. */
class Slots {
  private readonly slots = new Map<string, number>();
  size = 0;

  constructor(names: string[]) {
    for (const name of names) this.add(name);
  }
  private add(name: string): number {
    const slot = this.size;
    this.slots.set(name, slot);
    this.size += 1;
    return slot;
  }
  get(name: string): number | undefined {
    return this.slots.get(name);
  }
  within<T>(name: string, run: (slot: number) => T): T {
    const outer = this.slots.get(name);
    const slot = this.add(name);
    try {
      return run(slot);
    } finally {
      if (outer === undefined) this.slots.delete(name);
      else this.slots.set(name, outer);
    }
  }
}

export function compile(json: MathJson, variables: string[]): (...values: number[]) => number {
  const slots = new Slots(variables);
  const run = compileNode(json, slots);
  const scope = new Float64Array(slots.size);
  return (...values) => {
    for (let i = 0; i < variables.length; i += 1) scope[i] = values[i] ?? NaN;
    return run(scope);
  };
}

export const displaySymbol = (name: string): string => name.replace(/_(.+)$/, "₍$1₎");

function compileNode(json: MathJson, slots: Slots): Compiled {
  const literal = numberValue(json);
  if (literal !== null) return () => literal;

  if (typeof json === "string") {
    const slot = slots.get(json);
    if (slot !== undefined) return (scope) => scope[slot]!;
    const constant = CONSTANTS[json];
    if (constant !== undefined) return () => constant;
    if (json === "i" || json === "ImaginaryUnit") {
      return fail("unsupported", "Complex numbers are graphed on their own, as in 3 + 4i or |z| = 2.");
    }
    return fail("undefined-symbol", `${displaySymbol(json)} has no value here. Graphs can use x and y.`);
  }

  const head = headOf(json);
  const args = argsOf(json);
  if (head === null) return fail("unsupported", "This expression can’t be graphed.");
  const compiled = () => args.map((arg) => compileNode(arg, slots));
  const one = (): Compiled => {
    if (args.length !== 1) fail("syntax", "A function here needs exactly one input.");
    return compileNode(args[0]!, slots);
  };

  const unary = UNARY[head];
  if (unary) {
    const x = one();
    return (s) => unary(x(s));
  }

  switch (head) {
    case "Delimiter":
      if (args.length === 0) return fail("incomplete", "A pair of brackets is empty.");
      if (headOf(args[0]!) === "Sequence") {
        // A comma left at the end, as people write in a list of cases.
        if (argsOf(args[0]!).length === 1) return compileNode(argsOf(args[0]!)[0]!, slots);
        return fail("unsupported", "Lists can’t be graphed. Write a point on its own line, such as (1, 2).");
      }
      return compileNode(args[0]!, slots);
    case "Add": {
      const terms = compiled();
      return (s) => {
        let sum = 0;
        for (const term of terms) sum += term(s);
        return sum;
      };
    }
    case "Subtract": {
      const [a, ...rest] = compiled();
      return (s) => rest.reduce((total, b) => total - b(s), a!(s));
    }
    case "InvisibleOperator":
      return compileJuxtaposition(args, slots);
    case "Multiply":
      return product(compiled());
    case "Divide":
    case "Rational": {
      const [a, b] = compiled();
      return (s) => a!(s) / b!(s);
    }
    case "Power":
      return compilePower(args, slots);
    case "Root": {
      const [x, n] = compiled();
      return (s) => realRoot(x!(s), n!(s));
    }
    case "Log": {
      const [x, base] = compiled();
      if (!base) return (s) => UNARY.Lg!(x!(s));
      return (s) => UNARY.Ln!(x!(s)) / UNARY.Ln!(base(s));
    }
    case "Min":
    case "Max": {
      const values = compiled();
      const choose = head === "Min" ? Math.min : Math.max;
      return (s) => choose(...values.map((v) => v(s)));
    }
    case "Mod": {
      const [a, b] = compiled();
      return (s) => {
        const m = b!(s);
        return a!(s) - m * Math.floor(a!(s) / m);
      };
    }
    case "Apply": {
      const inverse = headOf(args[0]!) === "InverseFunction" ? INVERSES[String(argsOf(args[0]!)[0])] : undefined;
      if (inverse && args[1] !== undefined) return compileNode([inverse, args[1]], slots);
      break;
    }
    case "Sum":
    case "Product":
      return compileSeries(head, args, slots);
    case "Which":
      return compileCases(args, slots);
  }
  if (/^[A-Z][A-Za-z]+$/.test(head)) {
    return fail("unsupported", "This uses an operation that can’t be graphed yet.");
  }
  return fail("undefined-symbol", `${displaySymbol(head)} isn’t defined as a function.`);
}

/** Different rules for different values. Where none of them applies there is no value, so nothing is drawn there. */
function compileCases(args: MathJson[], slots: Slots): Compiled {
  if (args.length === 0 || args.length % 2 !== 0) return fail("incomplete", "Each case needs a value and a condition.");
  const cases: { holds: Condition; value: Compiled }[] = [];
  for (let i = 0; i < args.length; i += 2) cases.push({ holds: compileCondition(args[i]!, slots), value: compileNode(args[i + 1]!, slots) });
  return (s) => {
    for (const { holds, value } of cases) if (holds(s)) return value(s);
    return NaN;
  };
}

type Condition = (scope: Scope) => boolean;
const COMPARISONS: Record<string, (a: number, b: number) => boolean> = {
  Less: (a, b) => a < b,
  LessEqual: (a, b) => a <= b,
  Greater: (a, b) => a > b,
  GreaterEqual: (a, b) => a >= b,
  Equal: (a, b) => a === b,
  NotEqual: (a, b) => a !== b,
};

function compileCondition(json: MathJson, slots: Slots): Condition {
  // “Otherwise”, however it is written.
  if (json === "True" || (typeof json === "string" && /^'?\s*(otherwise|else)\s*'?$/i.test(json))) return () => true;
  const head = headOf(json) ?? "";
  const args = argsOf(json);
  if (head === "Delimiter" && args[0] !== undefined) return compileCondition(args[0], slots);
  if (head === "Sequence" && args.length === 1) return compileCondition(args[0]!, slots);
  if (head === "And" || head === "Or") {
    const parts = args.map((arg) => compileCondition(arg, slots));
    return head === "And" ? (s) => parts.every((part) => part(s)) : (s) => parts.some((part) => part(s));
  }
  const compare = COMPARISONS[head];
  if (!compare || args.length < 2) return fail("syntax", "A case needs a condition such as 0 ≤ x < 2.");
  // 0 ≤ x ≤ 2 compares each neighbouring pair.
  const values = args.map((arg) => compileNode(arg, slots));
  return (s) => {
    for (let i = 1; i < values.length; i += 1) if (!compare(values[i - 1]!(s), values[i]!(s))) return false;
    return true;
  };
}

const product = (factors: Compiled[]): Compiled => (s) => {
  let total = 1;
  for (const factor of factors) total *= factor(s);
  return total;
};

function compileJuxtaposition(args: MathJson[], slots: Slots): Compiled {
  // 3½ is a mixed number, not 3 × ½.
  const [first, second] = args;
  if (args.length === 2 && typeof first === "number" && Number.isInteger(first) && headOf(second!) === "Divide") {
    const fraction = asFraction(second!);
    if (fraction) return () => first + fraction[0] / fraction[1];
  }
  // A letter that isn't a variable, directly before brackets, is a function call.
  args.forEach((arg, i) => {
    const next = args[i + 1];
    if (typeof arg === "string" && next !== undefined && headOf(next) === "Delimiter") {
      if (slots.get(arg) === undefined && CONSTANTS[arg] === undefined) {
        fail("undefined-symbol", `${displaySymbol(arg)} isn’t defined as a function.`);
      }
    }
  });
  return product(args.map((arg) => compileNode(arg, slots)));
}

function compilePower(args: MathJson[], slots: Slots): Compiled {
  const [baseJson, exponentJson] = args as [MathJson, MathJson];
  const base = compileNode(baseJson, slots);
  const fraction = asFraction(exponentJson);
  if (fraction) {
    const [p, q] = fraction;
    return (s) => realRoot(base(s), q) ** p;
  }
  const exponent = compileNode(exponentJson, slots);
  return (s) => base(s) ** exponent(s);
}

function compileSeries(head: "Sum" | "Product", args: MathJson[], slots: Slots): Compiled {
  const [body, limits] = args;
  const [index, lower, upper] = limits === undefined ? [] : argsOf(limits);
  if (body === undefined || typeof index !== "string" || lower === undefined || upper === undefined) {
    return fail("incomplete", "A sum or product needs an index with a start and an end.");
  }
  if (upper === "PositiveInfinity" || lower === "NegativeInfinity") {
    return fail("unsupported", "Infinite sums can’t be graphed. Use a finite upper limit.");
  }
  const from = compileNode(lower, slots);
  const to = compileNode(upper, slots);
  return slots.within(index, (slot) => {
    const term = compileNode(body, slots);
    const isSum = head === "Sum";
    return (s) => {
      const start = Math.ceil(from(s));
      const end = Math.floor(to(s));
      if (!(end - start < MAX_TERMS)) return NaN;
      let total = isSum ? 0 : 1;
      for (let k = start; k <= end; k += 1) {
        s[slot] = k;
        if (isSum) total += term(s);
        else total *= term(s);
      }
      return total;
    };
  });
}
