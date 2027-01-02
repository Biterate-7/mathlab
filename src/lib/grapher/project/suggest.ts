import { notationForWord } from "@/lib/notation/registry";
import type { Notation } from "@/lib/notation/types";
import { nameLatex } from "../language/latex";
import { FUNCTIONS, LOOSE } from "../language/names";

/** Functions with a command of their own, and those that are written in a way of their own. */
const NATIVE = new Set(["sin", "cos", "tan", "sec", "csc", "cot", "arcsin", "arccos", "arctan", "sinh", "cosh", "tanh", "coth", "ln", "log", "exp", "min", "max", "det", "gcd", "arg"]);
const WRITTEN: Record<string, string> = { sqrt: "\\sqrt{#?}", nthroot: "\\sqrt[#?]{#?}", abs: "\\left|#?\\right|", factorial: "#?!", ncr: "\\binom{#?}{#?}" };

/** A function ready to be filled in. */
export function functionLatex(name: string, takes: string): string {
  const written = WRITTEN[name];
  if (written) return written;
  const command = NATIVE.has(name) ? `\\${name}` : `\\operatorname{${name}}`;
  const slots = takes === "" ? [] : takes.split(",").filter((part) => !part.includes("…")).slice(0, 4);
  return `${command}\\left(${slots.map(() => "#?").join(",")}\\right)`;
}

/** Whether a graph can use it, and it is worth suggesting in one. */
export const isGraphed = (n: Notation): boolean => n.does.graphs !== undefined;

/** Something only graphs know, described the way the library describes its notation. */
const own = (id: string, name: string, means: string, insert: string, more: Partial<Notation> = {}): Notation => ({
  id: `graph-${id}`, char: id, name, means, category: "functions", insert, typed: insert, shows: insert, limits: null, commands: [], words: [id], when: "call", also: [], isValue: false, does: { graphs: insert }, ...more,
});
/** The library has these as well, and they mean the same there. */
const isShared = (name: string) => NATIVE.has(name) || name in WRITTEN || notationForWord(name)?.typed === `\\operatorname{${name}}`;
const GRAPH_ONLY: readonly Notation[] = [
  ...FUNCTIONS.filter(({ name }) => !isShared(name)).map(({ name, takes, does }) =>
    // The others are words that letters could make by chance, and wait for a bracket.
    own(name, takes ? `${name}(${takes})` : name, does, functionLatex(name, takes), { typed: `\\operatorname{${name}}`, when: !LOOSE.has(name) && name.length > 3 ? "always" : "call" })),
  own("piecewise", "piecewise", "Different rules on different parts", "\\left\\{#?:#?,#?:#?\\right\\}"),
  own("integral", "integral from a to b", "Area under a curve from a to b", "\\int_{#?}^{#?}#?\\,dx", { when: "always" }),
];

/** What can be typed in a graph besides the library's own notation: every function, and those defined in the graph. */
export const graphNotation = (names: { functions: readonly { name: string; params: readonly string[] }[] }): Notation[] => [
  ...names.functions
    .filter((f) => f.name.length > 1)
    .map((f) => own(f.name.replace("_", ""), `${f.name.replace("_", "")}(${f.params.join(", ")})`, "Defined in this graph", `${nameLatex(f.name)}\\left(${f.params.map(() => "#?").join(",")}\\right)`, { typed: nameLatex(f.name) })),
  ...GRAPH_ONLY,
];
