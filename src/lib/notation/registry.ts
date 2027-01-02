import { algebra, basic, functions, roots } from "./library/basics";
import { derivatives, integrals, limits } from "./library/calculus";
import { linear, matrices, statistics } from "./library/collections";
import { abstract, accents, advanced, physics } from "./library/further";
import { greek } from "./library/letters";
import { logic, sets } from "./library/reasoning";
import { arrows, brackets, numbers } from "./library/relations";
import { geometry, trigonometry } from "./library/shapes";
import { CATEGORIES, inCategory, type CategoryId, type Entry, type Notation } from "./types";

const LIBRARY: Record<CategoryId, readonly Entry[]> = {
  basic, algebra, roots, functions, integrals, derivatives, limits, greek, geometry, trigonometry, sets, logic,
  statistics, matrices, linear, numbers, arrows, brackets, accents, abstract, physics, advanced,
};

/** Everything MathLab can write, in the order it is shown. */
export const NOTATION: readonly Notation[] = CATEGORIES.flatMap(({ id }) => inCategory(id, LIBRARY[id]));

/** What is used most, for someone who hasn't used much yet. */
const FREQUENT = "fraction power square-root times pi infty int definite-integral sum-limits lim derivative partial-derivative ne le ge approx pm theta Delta rightarrow in matrix-2".split(" ");

const byId = new Map(NOTATION.map((n) => [n.id, n]));
/** The first to claim a command or a word keeps it. */
function indexed(keys: (n: Notation) => readonly string[]): ReadonlyMap<string, Notation> {
  const index = new Map<string, Notation>();
  for (const notation of NOTATION) for (const key of keys(notation)) if (!index.has(key)) index.set(key, notation);
  return index;
}
const byCommand = indexed((n) => n.commands);
const byWord = indexed((n) => n.words);
const byCharacter = indexed((n) => [n.char]);

export const notation = (id: string): Notation | null => byId.get(id) ?? null;
/** What a LaTeX command stands for. `name` has no backslash. */
export const notationForCommand = (name: string): Notation | null => byCommand.get(name) ?? null;
/** What a character that was pasted stands for. */
export const notationForCharacter = (char: string): Notation | null => byCharacter.get(char) ?? null;
/** What a word turns into once it is complete. */
export const notationForWord = (word: string): Notation | null => byWord.get(word) ?? null;

export const FREQUENTLY_USED: readonly Notation[] = FREQUENT.flatMap((id) => byId.get(id) ?? []);
export const notationIn = (category: CategoryId): readonly Notation[] => NOTATION.filter((n) => n.category === category);

/** Operators whose index and power are the limits they run between. */
const LIMITED = new Set(NOTATION.filter((n) => n.limits !== null).flatMap((n) => n.commands));
export const takesLimits = (command: string): boolean => LIMITED.has(command) || command === "lim";

/** How far MathLab can go with something, in the words people are shown. */
export type Support = "calculated" | "graphed" | "understood" | "written";
/** The same, as a sentence. */
export const SUPPORT: Record<Support, string> = {
  calculated: "Works in calculations",
  graphed: "Works in graphs",
  understood: "Understood, with no value to work out",
  written: "For writing only",
};
export const supportText = (n: Notation): string => (n.does.calculates !== undefined && n.does.graphs !== undefined ? "Works in calculations and graphs" : SUPPORT[supportFor(n)]);
/** How it can be typed, as a person would be told. */
export function typedAs({ words, when, commands }: Notation): string[] {
  const [[word], [command]] = [words, commands];
  return [...(word ? [when === "call" ? `${word}(` : word] : []), ...(command ? [`\\${command}`] : [])];
}
export function supportFor({ does }: Notation): Support {
  if (does.calculates !== undefined) return "calculated";
  if (does.graphs !== undefined) return "graphed";
  return does.reads !== undefined ? "understood" : "written";
}
