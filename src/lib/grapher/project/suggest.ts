import { nameLatex } from "../language/latex";
import { FUNCTIONS } from "../language/names";

/** Something that could complete what is being typed. */
export interface Suggestion {
  name: string;
  takes: string;
  does: string;
  /** What to put in the place of the letters typed so far. `#?` is a slot to fill. */
  insert: string;
}
const NATIVE = new Set(["sin", "cos", "tan", "sec", "csc", "cot", "arcsin", "arccos", "arctan", "sinh", "cosh", "tanh", "coth", "ln", "log", "exp", "min", "max", "det", "gcd", "arg"]);
const WRITTEN: Record<string, string> = { sqrt: "\\sqrt{#?}", nthroot: "\\sqrt[#?]{#?}", abs: "\\left|#?\\right|", factorial: "#?!", ncr: "\\binom{#?}{#?}" };
const own: [string, string, string, string][] = [
  ["sum", "n = a to b", "Adds up a term for every whole number from a to b", "\\sum_{n=#?}^{#?}#?"],
  ["prod", "n = a to b", "Multiplies a term for every whole number from a to b", "\\prod_{n=#?}^{#?}#?"],
  ["integral", "a to b", "Area under a curve from a to b", "\\int_{#?}^{#?}#?\\,dx"],
  ["derivative", "of f", "Gradient with respect to x", "\\frac{d}{dx}#?"],
  ["limit", "x → a", "What an expression comes near to", "\\lim_{x\\to #?}#?"],
  ["matrix", "2 by 2", "A matrix", "\\begin{pmatrix}#? & #?\\\\ #? & #?\\end{pmatrix}"],
  ["piecewise", "cases", "Different rules on different parts", "\\left\\{#?:#?,#?:#?\\right\\}"],
  ["infinity", "", "Without end", "\\infty "], ["theta", "", "The Greek letter θ", "\\theta "], ["pi", "", "3.14159…", "\\pi "],
];
const ALL: Suggestion[] = [
  ...own.map(([name, takes, does, insert]) => ({ name, takes, does, insert })),
  ...FUNCTIONS.map(({ name, takes, does }) => ({ name, takes, does, insert: functionLatex(name, takes) })),
];

/** A function ready to be filled in. */
export function functionLatex(name: string, takes: string): string {
  const written = WRITTEN[name];
  if (written) return written;
  const command = NATIVE.has(name) ? `\\${name}` : `\\operatorname{${name}}`;
  const slots = takes === "" ? [] : takes.split(",").filter((part) => !part.includes("…")).slice(0, 4);
  return `${command}\\left(${slots.map(() => "#?").join(",")}\\right)`;
}

/** The letters just before the caret that could be the start of a name. */
export function wordBefore(latex: string): string {
  return /(?:^|[^\\a-zA-Z])([a-zA-Z]{2,})$/.exec(latex)?.[1] ?? "";
}

const MOST = 6;
/** The best completions of what has been typed, with how many letters each would replace. */
export function suggest(latex: string, names: { functions: readonly { name: string; params: readonly string[] }[] }): { typed: number; found: Suggestion[] } {
  const word = wordBefore(latex);
  const mine: Suggestion[] = names.functions.filter((f) => f.name.length > 1).map((f) => ({ name: f.name.replace("_", ""), takes: f.params.join(", "), does: "Defined in this graph", insert: `${nameLatex(f.name)}\\left(${f.params.map(() => "#?").join(",")}\\right)` }));
  const pool = [...mine, ...ALL];
  // “anor” may be a times the start of normalcdf, though that takes three letters to be worth suggesting.
  for (let from = 0; word.length - from >= (from === 0 ? 2 : 3); from += 1) {
    const typed = word.slice(from).toLowerCase();
    const starts = pool.filter((s) => s.name.toLowerCase().startsWith(typed));
    const holds = typed.length >= 3 ? pool.filter((s) => !starts.includes(s) && s.name.toLowerCase().includes(typed)) : [];
    const found = [...starts.sort((a, b) => a.name.length - b.name.length), ...holds].slice(0, MOST);
    if (found.length > 0) return { typed: typed.length, found };
  }
  return { typed: 0, found: [] };
}
