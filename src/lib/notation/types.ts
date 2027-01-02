/**
 * What MathLab knows about a piece of notation. Typing, suggestions, the symbol
 * picker, search, typesetting and the messages of the maths engine and the
 * graphs all read it from here, so that a symbol is only ever described once.
 */
export interface Notation {
  id: string;
  /** The character itself, or for a structure the closest thing to it in plain text. */
  char: string;
  name: string;
  means: string;
  category: CategoryId;
  /** What picking it puts in. `#?` is a slot to fill, `#0` one that takes in what is selected, and `#@` also what is before the caret. */
  insert: string;
  /** What a completed word becomes, where that differs: sin gives \sin, and picking it gives brackets to fill too. */
  typed: string;
  /** How it is drawn for someone choosing it. */
  shows: string;
  /** The same with its limits, for when an index or a power is typed straight after it. */
  limits: string | null;
  /** LaTeX commands that stand for it, without the backslash. The first is the one written down. */
  commands: readonly string[];
  /** Words that turn into it once they are complete. */
  words: readonly string[];
  /** When a word counts as complete. */
  when: WordRule;
  /** Other names people look for it by. */
  also: readonly string[];
  /** Whether it can stand at the end of an expression, as π can and ∫ can't. */
  isValue: boolean;
  /** What MathLab does with it besides writing it down. Each is an expression that shows it, which the tests try. */
  does: Abilities;
}

export interface Abilities {
  /** A calculation gives this a value. */
  calculates?: string;
  /** A graph draws this, or uses it. */
  graphs?: string;
  /** Its structure is understood, although no value comes out of it. */
  reads?: string;
}

/**
 * - `always`: at any space, sign or bracket after it.
 * - `between`: also an ordinary English word, so only with a space on each side and something before it.
 * - `first`: an ordinary word that comes before what it applies to, such as not.
 * - `call`: the name of a function, so only when a bracket opens after it.
 * - `number`: a unit, so only straight after a number.
 */
export type WordRule = "always" | "between" | "first" | "call" | "number";

export const CATEGORIES = [
  { id: "basic", title: "Basic operations" },
  { id: "algebra", title: "Algebra" },
  { id: "roots", title: "Fractions and roots" },
  { id: "functions", title: "Functions and logarithms" },
  { id: "integrals", title: "Integrals" },
  { id: "derivatives", title: "Derivatives" },
  { id: "limits", title: "Limits and series" },
  { id: "greek", title: "Greek letters" },
  { id: "geometry", title: "Geometry" },
  { id: "trigonometry", title: "Trigonometry" },
  { id: "sets", title: "Set theory" },
  { id: "logic", title: "Logic" },
  { id: "statistics", title: "Probability and statistics" },
  { id: "matrices", title: "Matrices and vectors" },
  { id: "linear", title: "Linear algebra" },
  { id: "numbers", title: "Number theory and complex numbers" },
  { id: "arrows", title: "Arrows and relations" },
  { id: "brackets", title: "Brackets" },
  { id: "accents", title: "Accents and letter styles" },
  { id: "abstract", title: "Abstract algebra, analysis and topology" },
  { id: "physics", title: "Mathematical physics" },
  { id: "advanced", title: "Advanced symbols" },
] as const;
export type CategoryId = (typeof CATEGORIES)[number]["id"];
/** Names for whole areas, which cover several categories when searched for. */
export const AREAS: Partial<Record<CategoryId, string>> = {
  integrals: "calculus", derivatives: "calculus", limits: "calculus series sequences analysis", sets: "sets", logic: "proof discrete mathematics", statistics: "statistics probability",
  matrices: "linear algebra vector matrix", linear: "matrix", numbers: "complex analysis number theory discrete mathematics", abstract: "group theory topology analysis", physics: "quantum mechanics tensor", accents: "decoration font", arrows: "relation mapping",
};

// --------------------------------------------------------- writing entries

/** What an entry in the library may say besides its character, names and meaning. Lists are written as text with spaces, or with commas where a name has spaces. */
export interface More {
  id?: string;
  insert?: string;
  typed?: string;
  shows?: string;
  limits?: string;
  words?: string;
  when?: WordRule;
  also?: string;
  isValue?: boolean;
  does?: Abilities;
}
export type Entry = Omit<Notation, "category">;

const list = (text: string | undefined, by: string) => (text ?? "").split(by).map((part) => part.trim()).filter(Boolean);
/** What fills the slots of a template when it is only being shown. */
const STANDINS = ["a", "b", "c", "d", "e", "f", "g", "h", "k"];
export function filled(template: string): string {
  let n = 0;
  // A letter straight after a command would become part of its name.
  return template.replace(/(\\[a-zA-Z]+)?#[?@0]/g, (_, command: string | undefined) => `${command ? `${command} ` : ""}${STANDINS[n++ % STANDINS.length]!}`);
}

/** A symbol written with a LaTeX command of its own. */
export function sign(char: string, commands: string, name: string, means: string, more: More = {}): Entry {
  const named = list(commands, " ");
  const insert = more.insert ?? `\\${named[0]}`;
  return {
    id: more.id ?? named[0] ?? name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    char, name, means, insert,
    typed: more.typed ?? insert,
    shows: more.shows ?? filled(insert),
    limits: more.limits ?? null,
    commands: named,
    words: list(more.words, " "),
    when: more.when ?? "always",
    also: list(more.also, ","),
    isValue: more.isValue ?? false,
    does: more.does ?? {},
  };
}

/** Something built from several parts, with slots to fill. Its words are its names on the keyboard. */
export const structure = (id: string, char: string, name: string, means: string, insert: string, more: More & { commands?: string } = {}): Entry =>
  sign(char, more.commands ?? "", name, means, { ...more, id, insert });

export const inCategory = (category: CategoryId, entries: readonly Entry[]): Notation[] => entries.map((entry) => ({ ...entry, category }));
