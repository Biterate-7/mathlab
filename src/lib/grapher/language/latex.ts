import { literal, type Node, type RelationSign } from "./ast";
import { INVERSE_OF, isGreek } from "./names";

/** Writes a tree back out as LaTeX that both people and the parser can read. */
const SIGNS: Record<RelationSign, string> = { "=": "=", "<": "<", "<=": "\\le ", ">": ">", ">=": "\\ge ", "!=": "\\ne " };
const NATIVE = new Set(["sin", "cos", "tan", "sec", "csc", "cot", "arcsin", "arccos", "arctan", "sinh", "cosh", "tanh", "coth", "ln", "log", "exp", "min", "max", "det", "gcd", "arg"]);

export function nameLatex(n: string): string {
  if (n === "infinity") return "\\infty ";
  const [base, sub] = n.split("_") as [string, string | undefined];
  const letter = isGreek(base) ? `\\${base} ` : base;
  return sub === undefined ? letter : `${letter.trim()}_{${isGreek(sub) ? `\\${sub}` : sub}}`;
}

/** Up to 15 figures, and as a power of ten where that is shorter. */
export function numberLatex(v: number): string {
  if (Number.isNaN(v)) return "\\text{undefined}";
  if (!Number.isFinite(v)) return v > 0 ? "\\infty " : "-\\infty ";
  const text = String(v);
  const power = /^(-?[\d.]+)e([+-]\d+)$/.exec(text);
  return power ? `${power[1]}\\cdot 10^{${Number(power[2])}}` : text;
}

const enum Level { Sum = 1, Product = 2, Sign = 3, Power = 4, Atom = 5 }

function levelOf(node: Node): Level {
  switch (node.t) {
    case "op": return node.op === "/" ? Level.Atom : node.op === "^" ? Level.Power : Level.Sum;
    case "mul": case "series": case "diff": case "lim": case "int": return Level.Product;
    case "neg": return Level.Sum;
    case "num": return node.v < 0 ? Level.Sum : /e/.test(String(node.v)) ? Level.Product : Level.Atom;
    case "rel": case "logic": case "seq": case "assign": case "regress": return 0 as Level;
    default: return Level.Atom;
  }
}
/** Brackets that grow only round something tall or that has brackets of its own, as growing ones stand a little apart from what is before them. */
const wrapped = (latex: string) => (/\\(frac|sum|prod|int|begin|left|sqrt|binom|lim|overline)|[\^(]/.test(latex) ? `\\left(${latex}\\right)` : `(${latex})`);
const at = (node: Node, level: Level): string => (levelOf(node) < level ? wrapped(toLatex(node)) : toLatex(node));

/** Whether two factors would run together without a sign between them. */
const needsDot = (a: string, b: string): boolean => /[\d.}]\s*$/.test(a) && /^[\d.]/.test(b) ? true : /^\\?[\d]/.test(b);

export function toLatex(node: Node): string {
  switch (node.t) {
    case "num": return numberLatex(node.v);
    case "name": return nameLatex(node.n);
    case "neg": return `-${at(node.a, Level.Product)}`;
    case "op":
      if (node.op === "/") return `\\frac{${toLatex(node.a)}}{${toLatex(node.b)}}`;
      if (node.op === "^") return `${node.a.t === "op" && node.a.op === "/" ? wrapped(toLatex(node.a)) : node.a.t === "call" && node.a.f !== "abs" && node.a.args.length > 0 ? wrapped(toLatex(node.a)) : at(node.a, Level.Atom)}^{${toLatex(node.b)}}`;
      if (node.op === "pm") return literal(node.a) === 0 ? `\\pm ${at(node.b, Level.Product)}` : `${at(node.a, Level.Sum)}\\pm ${at(node.b, Level.Product)}`;
      // Adding a negative number is written as taking it away.
      if (node.op === "+" && node.b.t === "num" && node.b.v < 0) return `${at(node.a, Level.Sum)}-${numberLatex(-node.b.v)}`;
      return `${at(node.a, Level.Sum)}${node.op}${at(node.b, Level.Product)}`;
    case "mul": {
      const [a, b] = [at(node.a, Level.Product), at(node.b, node.b.t === "mul" ? Level.Atom : Level.Product)];
      if (node.how === "cross") return `${a}\\times ${b}`;
      return node.how === "dot" || needsDot(a, b) ? `${a}\\cdot ${b}` : `${a}${b}`;
    }
    case "call": return node.isTerm ? `${nameLatex(node.f).trim()}_{${node.args.map(toLatex).join(",")}}` : callLatex(node.f, node.args.map(toLatex), node.prime);
    case "tuple": return wrapped(node.items.map(toLatex).join(","));
    case "list": return `\\left[${node.items.map(toLatex).join(",")}\\right]`;
    case "range": return `${toLatex(node.from)}${node.next ? `,${toLatex(node.next)}` : ""}...${toLatex(node.to)}`;
    case "index": return `${at(node.a, Level.Atom)}\\left[${node.at.t === "list" ? node.at.items.map(toLatex).join(",") : toLatex(node.at)}\\right]`;
    case "for": return `\\left[${toLatex(node.body)}\\operatorname{for}${node.over.map((o) => `${nameLatex(o.n)}=${toLatex(o.list)}`).join(",")}\\right]`;
    case "cases": {
      const rules = node.rules.map((r) => (r.then ? `${toLatex(r.when)}:${toLatex(r.then)}` : toLatex(r.when)));
      return `\\left\\{${[...rules, ...(node.otherwise ? [toLatex(node.otherwise)] : [])].join(",")}\\right\\}`;
    }
    case "rel": return node.args.map((arg, i) => `${i > 0 ? SIGNS[node.signs[i - 1]!] : ""}${toLatex(arg)}`).join("");
    case "logic": return node.args.map(toLatex).join(node.op === "and" ? "\\land " : "\\lor ");
    case "series": return `\\${node.op === "sum" ? "sum" : "prod"}_{${nameLatex(node.n)}=${toLatex(node.from)}}^{${toLatex(node.to)}}${at(node.body, Level.Product)}`;
    case "int": return `\\int${node.from && node.to ? `_{${toLatex(node.from)}}^{${toLatex(node.to)}}` : ""}${at(node.body, Level.Product)}\\,d${nameLatex(node.n)}`;
    case "diff": {
      const order = node.order > 1 ? `^{${node.order}}` : "";
      return `\\frac{d${order}}{d${nameLatex(node.n).trim()}${order}}${wrapped(toLatex(node.body))}`;
    }
    case "lim": return `\\lim_{${nameLatex(node.n)}\\to ${toLatex(node.to)}${node.side === 0 ? "" : node.side > 0 ? "^{+}" : "^{-}"}}${at(node.body, Level.Product)}`;
    case "matrix": return `\\begin{pmatrix}${node.rows.map((row) => row.map(toLatex).join("&")).join("\\\\")}\\end{pmatrix}`;
    case "member": return `${at(node.a, Level.Atom)}.${node.m}`;
    case "assign": return `${nameLatex(node.n)}\\to ${toLatex(node.value)}`;
    case "regress": return `${toLatex(node.left)}\\sim ${toLatex(node.right)}`;
    case "seq": return node.items.map(toLatex).join(",");
  }
}

function callLatex(f: string, args: string[], prime: number): string {
  const inside = args.join(",");
  if (prime === 0) {
    if (f === "abs" && args.length === 1) return `\\left|${inside}\\right|`;
    if (f === "sqrt") return `\\sqrt{${inside}}`;
    if (f === "nthroot" && args.length === 2) return `\\sqrt[${args[1]}]{${args[0]}}`;
    if (f === "factorial") return `${/^(\d+|[a-zA-Z])$/.test(inside) ? inside : wrapped(inside)}!`;
    if (f === "floor" || f === "ceil") return `\\left\\l${f}${inside}\\right\\r${f}`;
    if (f === "log" && args.length === 2) return `\\log_{${args[1]}}${wrapped(args[0]!)}`;
    if (f === "ncr" && args.length === 2) return `\\binom{${args[0]}}{${args[1]}}`;
    if (f === "conj") return `\\overline{${inside}}`;
  }
  const isOwn = /^([a-zA-Z]|[a-zA-Z]+_[a-zA-Z0-9]+)$/.test(f) || isGreek(f);
  const head = isOwn ? nameLatex(f).trim() : NATIVE.has(f) ? `\\${f}` : `\\operatorname{${f}}`;
  const mark = prime === -1 ? "^{-1}" : "'".repeat(prime);
  return args.length === 0 ? `${head}${mark}` : `${head}${mark}${wrapped(inside)}`;
}
export { INVERSE_OF };
