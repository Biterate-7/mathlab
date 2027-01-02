import { fromPlain } from "@/lib/notation/plain";
import { headOf } from "@/lib/math/mathjson";
import { parseWords, type Preferences, type Reading } from "./grammar";

/** Mathematics that the grammar of words has no place for: what is written with symbols, and the integrals over areas, curves and surfaces. */

/** The sign for each, and what it is over when nobody says. */
const KINDS: Record<string, { sign: string; closed?: string; letters: number; over: string }> = {
  double: { sign: "\\iint", closed: "\\oiint", letters: 2, over: "A" },
  triple: { sign: "\\iiint", closed: "\\oiiint", letters: 3, over: "V" },
  volume: { sign: "\\iiint", closed: "\\oiiint", letters: 3, over: "V" },
  surface: { sign: "\\iint", closed: "\\oiint", letters: 0, over: "S" },
  line: { sign: "\\int", closed: "\\oint", letters: 0, over: "s" },
  path: { sign: "\\int", closed: "\\oint", letters: 0, over: "s" },
  contour: { sign: "\\oint", letters: 0, over: "z" },
  loop: { sign: "\\oint", letters: 0, over: "s" },
};
const INTEGRAL = /^(?:(?:the|a) )?(closed )?(double|triple|volume|surface|line|path|contour|loop) integral\b(.*)$/i;
const REGION = /\s(?:over|around|round|along|through|across|on)(?: the| a)?(?: (?:region|area|curve|surface|contour|path|volume|solid|loop|domain|set))? ([a-z])(?![a-z\d(])/i;
const BOUNDS = /\s(?:from|between) (\S.*?) (?:to|and) (\S.*?)(?=\s+of\b|$)/i;
const ENDS = /((?:\s*\bd[a-z]\b)+)\s*$/i;

/** “The double integral of xy over D”, which has nowhere to go in a grammar of single integrals. */
function integralNamed(text: string, preferences?: Preferences): Reading[] | null {
  const [, closed, name, said] = INTEGRAL.exec(text) ?? [];
  if (!name || said === undefined) return null;
  const { sign, closed: ring, letters, over } = KINDS[name.toLowerCase()]!;
  let rest = said;
  const cut = (pattern: RegExp): RegExpExecArray | null => {
    const found = pattern.exec(rest);
    if (found) rest = rest.slice(0, found.index) + rest.slice(found.index + found[0].length);
    return found;
  };
  const ends = cut(ENDS)?.[1]?.match(/d[a-z]/gi) ?? null;
  const region = cut(REGION)?.[1];
  const bounds = region ? null : cut(BOUNDS);
  const read = (words: string) => {
    const outcome = parseWords(words, preferences);
    return outcome.status === "read" ? outcome.readings : [];
  };
  const [from, to] = bounds ? [read(bounds[1]!)[0]?.latex, read(bounds[2]!)[0]?.latex] : [];
  if (bounds && (from === undefined || to === undefined)) return null;
  const limits = region ? `_{${region}}` : bounds ? `_{${from}}^{${to}}` : "";
  const readings = read(rest.replace(/^\s*of\b/i, "")).map((reading): Reading => {
    const body = ["Add", "Subtract", "Negate"].includes(headOf(reading.json) ?? "") ? `\\left(${reading.latex}\\right)` : reading.latex;
    const found = [...new Set(reading.latex.replace(/\\[a-zA-Z]+/g, " ").match(/[a-z]/g))].filter((c) => !/[defghi]/.test(c)).sort();
    const variables = ends?.map((d) => d.slice(1)) ?? (!region && found.length === letters ? found : [name === "contour" && !found.includes("z") ? "s" : over]);
    return { ...reading, json: "", latex: `${closed && ring ? ring : sign}${limits} ${body}${variables.map((v) => `\\,d${v}`).join("")}` };
  });
  return readings.length > 0 ? readings : null;
}

/** What `text` says in notation of its own, or null if it is for the grammar to read. */
export const namedNotation = (text: string, preferences?: Preferences): Reading[] | null => integralNamed(text.trim(), preferences);

/** Something written with symbols that the grammar made nothing of, such as ∬ f(x, y) dx dy. */
export function symbolsIn(text: string): Reading[] | null {
  const latex = fromPlain(text);
  return latex === null ? null : [{ json: "", latex, weight: 1, choices: [] }];
}
