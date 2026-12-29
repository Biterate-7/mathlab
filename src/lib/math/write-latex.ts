import { argsOf, headOf } from "./mathjson";
import type { MathJson } from "./types";

/**
 * Writes MathJSON as LaTeX exactly as it is structured, adding only the
 * brackets its grouping needs. The engine's own writer rearranges and lives in
 * the worker, so it can't be used for what a person has just written.
 */

/** How tightly each kind of node holds together. A child looser than its place needs is bracketed. */
const RELATION = 1;
const SUM = 2;
const PRODUCT = 3;
const PREFIX = 4;
const POWER = 5;
const ATOM = 6;

export const RELATION_LATEX: Record<string, string> = {
  Equal: "=", NotEqual: "\\ne ", Less: "<", LessEqual: "\\le ", Greater: ">", GreaterEqual: "\\ge ", Approx: "\\approx ",
  Element: "\\in ", NotElement: "\\notin ", Subset: "\\subset ", SubsetEqual: "\\subseteq ", To: "\\to ", Equivalent: "\\equiv ",
};

/** Functions written as a name before their argument. */
export const FUNCTION_LATEX: Record<string, string> = {
  Sin: "\\sin", Cos: "\\cos", Tan: "\\tan", Sec: "\\sec", Csc: "\\csc", Cot: "\\cot",
  Arcsin: "\\arcsin", Arccos: "\\arccos", Arctan: "\\arctan",
  Sinh: "\\sinh", Cosh: "\\cosh", Tanh: "\\tanh",
  Ln: "\\ln", Log: "\\log", Exp: "\\exp", Determinant: "\\det",
};

const SYMBOL_LATEX: Record<string, string> = {
  Pi: "\\pi", PositiveInfinity: "\\infty", NegativeInfinity: "-\\infty", ExponentialE: "e", ImaginaryUnit: "i", EmptySet: "\\emptyset",
  RealNumbers: "\\mathbb{R}", Integers: "\\mathbb{Z}", NaturalNumbers: "\\mathbb{N}", RationalNumbers: "\\mathbb{Q}", ComplexNumbers: "\\mathbb{C}",
};
const GREEK = /^(alpha|beta|gamma|delta|epsilon|varepsilon|zeta|eta|theta|iota|kappa|lambda|mu|nu|xi|rho|sigma|tau|phi|varphi|chi|psi|omega|Gamma|Delta|Theta|Lambda|Xi|Sigma|Phi|Psi|Omega)$/;

/** Thrown for a node there is no way to write, so that nothing wrong is ever shown. */
export class UnwritableError extends Error {
  constructor(readonly head: string) {
    super(`Cannot write ${head}`);
    this.name = "UnwritableError";
  }
}

export const writeLatex = (json: MathJson): string => write(json).replace(/ +/g, " ").trim();

function symbol(name: string): string {
  const known = SYMBOL_LATEX[name];
  if (known) return known;
  const [base, index] = name.split("_") as [string, string?];
  const letter = GREEK.test(base) ? `\\${base}` : base;
  if (!/^\\?[a-zA-Z]+'*$/.test(letter)) throw new UnwritableError(name);
  const written = letter.length > 1 && !letter.startsWith("\\") ? `\\mathrm{${letter}}` : letter;
  return index === undefined ? written : `${written}_{${index}}`.replace(/_\{(\w)\}$/, "_$1");
}

const group = (text: string) => (/^[\da-zA-Z]$/.test(text) ? text : `{${text}}`);
const isTall = (text: string) => /\\(frac|sum|int|lim|prod|begin|binom)/.test(text);
const bracket = (text: string, open = "(", close = ")") => (isTall(text) ? `\\left${open}${text}\\right${close}` : `${open}${text}${close}`);

/** Keeps a command such as \pi apart from a letter after it. */
const join = (left: string, right: string) => (/\\[a-zA-Z]+$/.test(left) && /^[a-zA-Z]/.test(right) ? `${left} ${right}` : left + right);

function strength(json: MathJson): number {
  if (typeof json === "number") return json < 0 ? SUM : ATOM;
  const head = headOf(json);
  if (head === null) return ATOM;
  if (head in RELATION_LATEX || head === "Or" || head === "And") return RELATION;
  switch (head) {
    case "Add": case "Subtract": case "Negate": case "PlusMinus": case "Measurement": return SUM;
    case "Multiply": case "InvisibleOperator": case "Cross": case "Ring": case "Union": case "Intersection": return PRODUCT;
    case "Integrate": case "Sum": case "Product": case "Limit": case "D": return PREFIX;
    case "Power": return POWER;
    default: return head in FUNCTION_LATEX ? PREFIX : ATOM;
  }
}

const within = (json: MathJson, place: number): string => {
  const text = write(json);
  return strength(json) < place ? bracket(text) : text;
};
/** Inside a fraction or a root, the notation itself does the grouping. */
const inside = (json: MathJson): string => write(headOf(json) === "Delimiter" && argsOf(json).length === 1 ? argsOf(json)[0]! : json);

function sum(terms: MathJson[]): string {
  return terms.reduce<string>((text, term, i) => {
    const negated = headOf(term) === "Negate" ? argsOf(term)[0]! : typeof term === "number" && term < 0 ? -term : null;
    if (negated !== null) return `${text}-${within(negated, PRODUCT)}`;
    if (i === 0) return within(term, SUM);
    return `${text}+${within(term, headOf(term) === "Add" ? PRODUCT : SUM)}`;
  }, "");
}

function product(factors: MathJson[], dotted: boolean): string {
  return factors.reduce<string>((text, factor, i) => {
    const written = i > 0 && headOf(factor) === "Negate" ? bracket(write(factor)) : within(factor, PRODUCT);
    if (i === 0) return written;
    // Two numbers side by side would read as one.
    if (dotted || /^\d/.test(written)) return `${text}\\cdot ${written}`;
    // \sin x followed by more would take it into the sine.
    return join(headOf(factors[i - 1]!) !== null && strength(factors[i - 1]!) === PREFIX ? bracket(text) : text, written);
  }, "");
}

function call(name: string, argument: MathJson, power = ""): string {
  const inner = headOf(argument) === "Delimiter" ? argsOf(argument)[0]! : argument;
  const text = write(inner);
  // sin x and sin 2x are usual, and anything longer is clearer in brackets.
  const isShort = /^(\d*(\\?[a-zA-Z]+)?|\d*\\frac\{[^{}]*\}\{[^{}]*\})$/.test(text);
  return isShort ? join(`${name}${power}`, ` ${text}`).replace(/ +/g, " ") : `${name}${power}${bracket(text)}`;
}

const rows = (json: MathJson) => argsOf(json).map((row) => argsOf(row).map(write).join("&")).join("\\\\");

function limits(range: MathJson | undefined): { variable: string; from: string | null; to: string | null } {
  if (typeof range === "string") return { variable: symbol(range), from: null, to: null };
  const [variable, from, to] = argsOf(range ?? "");
  if (typeof variable !== "string") throw new UnwritableError("range");
  return { variable: symbol(variable), from: from === undefined ? null : write(from), to: to === undefined ? null : write(to) };
}

function derivative(json: MathJson): string {
  let order = 0;
  let body = json;
  const variable = argsOf(json)[1];
  while (headOf(body) === "D" && argsOf(body)[1] === variable) {
    order += Math.max(1, argsOf(body).length - 1);
    body = argsOf(body)[0]!;
  }
  if (typeof variable !== "string") throw new UnwritableError("D");
  const x = symbol(variable);
  const raised = order === 1 ? "" : `^${group(String(order))}`;
  if (typeof body === "string" && body !== variable) return `\\frac{d${raised}${join("", symbol(body))}}{d${x}${raised}}`;
  const inner = headOf(body) === "Delimiter" ? argsOf(body)[0]! : body;
  return `\\frac{d${raised}}{d${x}${raised}}${bracket(write(inner))}`;
}

function write(json: MathJson): string {
  if (typeof json === "number") return String(json);
  if (typeof json === "string") return symbol(json);
  if (!Array.isArray(json)) {
    if (typeof json.num === "string") return json.num;
    throw new UnwritableError("object");
  }
  const head = headOf(json);
  const args = argsOf(json);
  const [a, b, c] = args as [MathJson, MathJson, MathJson];
  if (head === null) throw new UnwritableError("list");

  if (head in RELATION_LATEX) return args.map((arg, i) => (i === 0 && headOf(arg)! in RELATION_LATEX ? write(arg) : within(arg, SUM))).reduce((left, right) => join(left + RELATION_LATEX[head]!, right));
  if (head in FUNCTION_LATEX) {
    if (head === "Log" && b !== undefined) return call(`\\log_${group(write(b))}`, a);
    return call(FUNCTION_LATEX[head]!, a);
  }
  switch (head) {
    case "Or": case "And": return args.map(write).join(`\\quad\\text{${head.toLowerCase()}}\\quad `);
    case "Sequence": return args.map(write).join(",");
    case "Add": return sum(args);
    case "Subtract": return sum([a, ["Negate", b]]);
    case "Negate": return `-${within(a, PRODUCT)}`;
    case "PlusMinus": case "Measurement": return b === undefined ? `\\pm ${within(a, PRODUCT)}` : `${within(a, SUM)}\\pm ${within(b, PRODUCT)}`;
    case "Multiply": return product(args, true);
    case "InvisibleOperator": {
      // f(x): the brackets belong to the notation.
      if (args.length === 2 && headOf(b) === "Delimiter" && (typeof a === "string" || headOf(a) === "Power" || headOf(a) === "Delimiter")) return within(a, POWER) + write(b);
      return product(args, false);
    }
    case "Cross": return `${within(a, PRODUCT)}\\times ${within(b, POWER)}`;
    case "Ring": return `${within(a, POWER)}\\circ ${within(b, POWER)}`;
    case "Union": return args.map((x) => within(x, POWER)).join("\\cup ");
    case "Intersection": return args.map((x) => within(x, POWER)).join("\\cap ");
    case "Divide": return `\\frac{${inside(a)}}{${inside(b)}}`;
    case "Power": {
      const name = FUNCTION_LATEX[headOf(a) ?? ""];
      if (name && typeof b === "number" && b > 0 && headOf(a) !== "Log") return call(name, argsOf(a)[0]!, `^${group(String(b))}`);
      return `${within(a, ATOM)}^${group(inside(b))}`;
    }
    case "Sqrt": return `\\sqrt{${inside(a)}}`;
    case "Root": return b === 2 ? `\\sqrt{${inside(a)}}` : `\\sqrt[${write(b)}]{${inside(a)}}`;
    case "Abs": { const text = inside(a); return isTall(text) ? `\\left|${text}\\right|` : `|${text}|`; }
    // Without brackets, Re z wouldn't be read back.
    case "Argument": return `\\arg${bracket(inside(a))}`;
    case "Real": return `\\operatorname{Re}${bracket(inside(a))}`;
    case "Imaginary": return `\\operatorname{Im}${bracket(inside(a))}`;
    case "Factorial": return `${within(a, ATOM)}!`;
    case "Degrees": return `${within(a, ATOM)}^\\circ`;
    case "Percent": return `${within(a, ATOM)}\\%`;
    case "Subscript": return `${within(a, ATOM)}_${group(inside(b))}`;
    case "OverVector": return `\\vec{${write(a)}}`;
    case "OverHat": return `\\hat{${write(a)}}`;
    case "Binomial": case "Choose": return `\\binom{${write(a)}}{${write(b)}}`;
    /** Written with no brackets even where the grouping would call for them. */
    case "Bare": return write(a);
    // Several answers side by side, x = 1, x = 2, are a list with no brackets.
    case "Delimiter": return b === "','" ? argsOf(a).map(write).join(",\\quad ") : bracket(write(a));
    case "Lb": return call("\\log_2", a);
    case "Apply": {
      const [f, order] = argsOf(a);
      if (headOf(a) === "Derivative" && f !== undefined) return `${write(f)}${typeof order === "number" && order > 3 ? `^{(${order})}` : "'".repeat(Number(order ?? 1))}${bracket(inside(b))}`;
      if (headOf(a) === "InverseFunction" && f !== undefined) return `${typeof f === "string" && FUNCTION_LATEX[f] ? FUNCTION_LATEX[f] : write(f)}^{-1}${bracket(inside(b))}`;
      throw new UnwritableError("Apply");
    }
    case "D": return derivative(json);
    case "PartialDerivative": {
      const inner = headOf(a) === "Delimiter" ? argsOf(a)[0]! : a;
      return typeof inner === "string" ? `\\frac{\\partial ${write(inner)}}{\\partial ${write(b)}}` : `\\frac{\\partial}{\\partial ${write(b)}}${bracket(write(inner))}`;
    }
    case "Integrate": {
      const { variable, from, to } = limits(b);
      const range = from === null || to === null ? "" : `_${group(from)}^${group(to)}`;
      const body = within(a, PRODUCT);
      return `${join(`\\int${range}`, range === "" ? ` ${body}` : body)}\\,d${variable}`;
    }
    case "Sum": case "Product": {
      const { variable, from, to } = limits(b);
      const range = from === null ? "" : `_{${variable}=${from}}${to === null ? "" : `^${group(to)}`}`;
      return join(`\\${head === "Sum" ? "sum" : "prod"}${range}`, range === "" ? ` ${within(a, PRODUCT)}` : within(a, PRODUCT));
    }
    case "Limit": {
      const [body, variable] = argsOf(a);
      if (body === undefined || typeof variable !== "string") throw new UnwritableError("Limit");
      return `\\lim_{${symbol(variable)}\\to ${write(b)}${c === undefined ? "" : c === 1 ? "^{+}" : "^{-}"}}${within(body, PRODUCT)}`;
    }
    case "Matrix": return `\\begin{pmatrix}${rows(a)}\\end{pmatrix}`;
    case "Which": {
      const lines: string[] = [];
      for (let i = 0; i < args.length; i += 2) lines.push(`${write(args[i + 1]!)}&${args[i] === "True" ? "\\text{otherwise}" : write(args[i]!)}`);
      return `\\begin{cases}${lines.join("\\\\")}\\end{cases}`;
    }
    case "Set": return `\\{${args.map(write).join(",")}\\}`;
    case "Interval": {
      const end = (x: MathJson) => write(headOf(x) === "Open" ? argsOf(x)[0]! : x);
      return `${headOf(a) === "Open" ? "(" : "["}${end(a)},${end(b)}${headOf(b) === "Open" ? ")" : "]"}`;
    }
    default: throw new UnwritableError(head);
  }
}
