import { argsOf, headOf, numberValue } from "./mathjson";
import type { MathJson } from "./types";

/**
 * Builds formulas from numbers and writes them as LaTeX that reads back as the
 * same thing. Hands change numbers many times a second, so this has to be quick
 * and to run beside the drawing, which rules out the engine's own writer.
 *
 * Every formula made by hand goes through here, and the curve on screen is
 * always compiled from the same MathJSON the LaTeX is written from. That is
 * what keeps an equation from ever saying one thing while the graph shows another.
 */

// ------------------------------------------------------------------ building

/** A number small enough beside `scale` to be nothing but rounding. */
const isNothing = (v: number, scale: number) => Math.abs(v) <= scale * 1e-12;

/** Rounds to so many significant figures. */
export function significant(v: number, figures: number): number {
  return v === 0 || !Number.isFinite(v) ? v : Number(v.toPrecision(figures));
}

export function add(...terms: MathJson[]): MathJson {
  const kept = terms.flatMap((t) => (headOf(t) === "Add" ? argsOf(t) : [t])).filter((t) => t !== 0);
  return kept.length === 0 ? 0 : kept.length === 1 ? kept[0]! : ["Add", ...kept];
}
export function times(by: number, json: MathJson): MathJson {
  if (by === 0) return 0;
  if (by === 1) return json;
  if (typeof json === "number") return by * json;
  return by === -1 ? ["Negate", json] : ["Multiply", by, json];
}
export const power = (base: MathJson, n: number): MathJson => (n === 0 ? 1 : n === 1 ? base : ["Power", base, n]);
/** x − h, or just x. */
export const less = (variable: MathJson, h: number): MathJson => (h === 0 ? variable : h < 0 ? ["Add", variable, -h] : ["Subtract", variable, h]);

/** c₀ + c₁x + c₂x² + …, highest power first. */
export function polynomial(coefficients: number[], variable: MathJson = "x"): MathJson {
  const scale = Math.max(...coefficients.map(Math.abs), 0);
  return add(...coefficients.map((c, n) => (isNothing(c, scale) ? 0 : n === 0 ? c : times(c, power(variable, n)))).reverse());
}

/** Coefficients with only as many digits as matter: beyond them no point within `reach` of zero would move by as much as `slack`. */
export function trimmed(coefficients: readonly number[], reach: number, slack: number): number[] {
  return coefficients.map((c, n) => {
    const least = slack / Math.max(reach, 1e-9) ** n;
    return Math.abs(c) < least * 0.5 ? 0 : significant(c, Math.max(1, Math.min(13, Math.ceil(Math.log10(Math.abs(c) / least)) + 1)));
  });
}

/** low ≤ x ≤ high, leaving out an end that goes on for ever. */
export function between(low: number, variable: string, high: number, includesHigh = true): MathJson {
  if (low === -Infinity && high === Infinity) return "True";
  if (low === -Infinity) return [includesHigh ? "LessEqual" : "Less", variable, high];
  if (high === Infinity) return ["GreaterEqual", variable, low];
  return includesHigh ? ["LessEqual", low, variable, high] : ["And", ["LessEqual", low, variable], ["Less", variable, high]];
}

// ------------------------------------------------------------------- writing

/** Thrown for anything there is no way to write, so that nothing wrong is ever shown. */
export class UnwritableError extends Error {
  constructor(readonly head: string) {
    super(`Cannot write ${head}`);
    this.name = "UnwritableError";
  }
}

const RELATION = 1;
const SUM = 2;
const PRODUCT = 3;
const POWER = 4;
const ATOM = 5;

const RELATION_LATEX: Record<string, string> = { Equal: "=", NotEqual: "\\ne ", Less: "<", LessEqual: "\\le ", Greater: ">", GreaterEqual: "\\ge " };
const NAMES: Record<string, string> = {
  Sin: "\\sin", Cos: "\\cos", Tan: "\\tan", Sec: "\\sec", Csc: "\\csc", Cot: "\\cot",
  Arcsin: "\\arcsin", Arccos: "\\arccos", Arctan: "\\arctan", Sinh: "\\sinh", Cosh: "\\cosh", Tanh: "\\tanh",
  Ln: "\\ln", Exp: "\\exp", Lb: "\\log_{2}", Lg: "\\log_{10}", Min: "\\min", Max: "\\max",
};
const SYMBOLS: Record<string, string> = { Pi: "\\pi", ExponentialE: "e" };
const GREEK = /^(alpha|beta|gamma|delta|epsilon|theta|lambda|mu|rho|sigma|tau|phi|omega)$/;

/** Without powers of ten, which the parser would read as a product with e. */
function digits(v: number): string {
  if (!Number.isFinite(v)) throw new UnwritableError(String(v));
  const text = String(v);
  if (!text.includes("e")) return text;
  return Math.abs(v) >= 1 ? BigInt(v).toString() : v.toFixed(20).replace(/0+$/, "").replace(/\.$/, "");
}

export const latexOf = (json: MathJson): string => write(json).text;

interface Written {
  text: string;
  /** How tightly it holds together. A part looser than its place needs is bracketed. */
  strength: number;
}

const wrap = (text: string, open = "(", close = ")") => `\\left${open}${text}\\right${close}`;
const within = (json: MathJson, place: number): string => {
  const { text, strength } = write(json);
  return strength < place ? wrap(text) : text;
};
/** Fractions, roots and brackets do their own grouping. */
const bare = (json: MathJson): string => (headOf(json) === "Delimiter" && argsOf(json).length === 1 && headOf(argsOf(json)[0]!) !== "Sequence" ? bare(argsOf(json)[0]!) : write(json).text);
/** Keeps a command such as \pi apart from a letter after it. */
const join = (left: string, right: string) => (/\\[a-zA-Z]+$/.test(left) && /^[a-zA-Z]/.test(right) ? `${left} ${right}` : left + right);

function symbol(name: string): Written {
  const [base, index] = name.split("_") as [string, string?];
  const letter = SYMBOLS[name] ?? (GREEK.test(base) ? `\\${base}` : /^[a-zA-Z]$/.test(base) ? base : null);
  if (letter === null || (index !== undefined && !/^\w+$/.test(index))) throw new UnwritableError(name);
  return { text: index === undefined ? letter : `${letter}_{${index}}`, strength: ATOM };
}

function sum(terms: string[]): Written {
  return { text: terms.reduce((text, term) => (term.startsWith("-") ? text + term : `${text}+${term}`)), strength: SUM };
}

function multiplied(factors: MathJson[]): Written {
  // −1 × x² is −x².
  const [first, ...rest] = factors;
  if (first === -1 && rest.length > 0) return { text: `-${multiplied(rest).text}`, strength: SUM };
  const text = factors.reduce<string>((soFar, factor, i) => {
    let next = i === 0 && write(factor).text.startsWith("-") && write(factor).strength >= SUM && headOf(factor) !== "Add" && headOf(factor) !== "Subtract" ? write(factor).text : within(factor, PRODUCT);
    if (i > 0 && next.startsWith("-")) next = wrap(next);
    if (i === 0) return next;
    // Two numbers side by side would read as one.
    return /^[\d.]/.test(next) ? `${soFar}\\cdot ${next}` : join(soFar, next);
  }, "");
  return { text, strength: text.startsWith("-") ? SUM : PRODUCT };
}

function write(json: MathJson): Written {
  const value = numberValue(json);
  if (value !== null) return { text: digits(value), strength: value < 0 ? SUM : ATOM };
  if (typeof json === "string") return symbol(json);
  const head = headOf(json);
  const args = argsOf(json);
  if (head === null) throw new UnwritableError("object");
  const [a, b] = args as [MathJson, MathJson];

  if (head in RELATION_LATEX) return { text: args.map((arg) => within(arg, SUM)).reduce((left, right) => join(left + RELATION_LATEX[head]!, right)), strength: RELATION };
  if (head in NAMES) return { text: `${NAMES[head]}${wrap(args.map(bare).join(","))}`, strength: PRODUCT };
  switch (head) {
    case "Add": return sum(args.map((term) => within(term, SUM)));
    case "Subtract": return { text: args.slice(1).reduce<string>((text, term) => { const t = write(term); return `${text}-${t.strength <= SUM ? wrap(t.text) : t.text}`; }, within(a, SUM)), strength: SUM };
    case "Negate": { const t = write(a); return { text: `-${t.strength <= SUM ? wrap(t.text) : t.text}`, strength: SUM }; }
    case "Multiply": case "InvisibleOperator": return multiplied(args);
    case "Divide": case "Rational": return { text: `\\frac{${bare(a)}}{${bare(b)}}`, strength: PRODUCT };
    case "Power": return { text: `${within(a, ATOM)}^{${bare(b)}}`, strength: POWER };
    case "Sqrt": return { text: `\\sqrt{${bare(a)}}`, strength: ATOM };
    case "Root": return { text: `\\sqrt[${bare(b)}]{${bare(a)}}`, strength: ATOM };
    case "Abs": return { text: wrap(bare(a), "|", "|"), strength: ATOM };
    case "Floor": return { text: wrap(bare(a), "\\lfloor ", "\\rfloor "), strength: ATOM };
    case "Ceil": return { text: wrap(bare(a), "\\lceil ", "\\rceil "), strength: ATOM };
    case "Log": return { text: `\\log${b === undefined ? "" : `_{${bare(b)}}`}${wrap(bare(a))}`, strength: PRODUCT };
    case "Factorial": return { text: `${within(a, ATOM)}!`, strength: POWER };
    case "Delimiter": return { text: wrap(headOf(a) === "Sequence" ? argsOf(a).map(bare).join(",") : bare(a)), strength: ATOM };
    case "Tuple": case "Pair": case "Triple": return { text: wrap(args.map(bare).join(",\\ ")), strength: ATOM };
    /** A path with the range of its parameter after it. */
    case "Path": return { text: `${write(a).text},\\ ${write(b).text}`, strength: RELATION };
    case "And": return { text: chain(args) ?? fail("And"), strength: RELATION };
    case "Which": {
      const rows: string[] = [];
      for (let i = 0; i + 1 < args.length; i += 2) rows.push(`${bare(args[i + 1]!)} & ${args[i] === "True" ? "\\text{otherwise}" : write(args[i]!).text}`);
      return { text: `\\begin{cases}${rows.join("\\\\ ")}\\end{cases}`, strength: ATOM };
    }
    default: return fail(head);
  }
}

const fail = (head: string): never => {
  throw new UnwritableError(head);
};

/** 0 ≤ x and x < 2 are written as one: 0 ≤ x < 2. */
function chain(parts: MathJson[]): string | null {
  let text = write(parts[0]!).text;
  for (let i = 1; i < parts.length; i += 1) {
    const [shared, ...rest] = argsOf(parts[i]!);
    if (JSON.stringify(argsOf(parts[i - 1]!).at(-1)) !== JSON.stringify(shared) || rest.length !== 1) return null;
    text += RELATION_LATEX[headOf(parts[i]!) ?? ""] + within(rest[0]!, SUM);
  }
  return text;
}

/** Whether something can be written at all. */
export function canWrite(json: MathJson): boolean {
  try {
    write(json);
    return true;
  } catch (error) {
    if (error instanceof UnwritableError) return false;
    throw error;
  }
}
