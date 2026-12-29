import { over, plus, ratio, times, toLatex, type Rational } from "@/lib/math/rational";

/** Short pieces of algebra written on a diagram: 3x, −2, x². They are read only to multiply them out and collect them. */
export interface Term {
  by: Rational;
  /** Each letter with its power. */
  letters: ReadonlyMap<string, number>;
}

const RAISED = "⁰¹²³⁴⁵⁶⁷⁸⁹";
const plainPowers = (text: string) => text.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g, (digits) => `^${[...digits].map((d) => RAISED.indexOf(d)).join("")}`);
const raised = (n: number) => (n === 1 ? "" : [...String(n)].map((d) => RAISED[Number(d)]).join(""));

/** Reads 0.25, −3 or 2/5. */
export function numberIn(text: string): Rational | null {
  const [, sign, whole, part = "", bottom] = /^\s*([-−+]?)\s*(\d{1,12})?(?:\.(\d{1,9}))?\s*(?:\/\s*(\d{1,9}))?\s*(?:%)?\s*$/.exec(text) ?? [];
  if (whole === undefined && part === "") return null;
  if (bottom !== undefined && Number(bottom) === 0) return null;
  const top = BigInt(`${whole ?? "0"}${part}`) * (sign === "-" || sign === "−" ? -1n : 1n);
  const value = ratio(top, 10n ** BigInt(part.length) * BigInt(bottom ?? "1"));
  return /%/.test(text) ? over(value, ratio(100n)) : value;
}
/** The same as a decimal, or null. */
export function valueIn(text: string): number | null {
  const value = numberIn(text);
  return value && Number(value.top) / Number(value.bottom);
}

/** Reads a size as somebody would type it: 2.5, 3/4, 2√3, sqrt 2, π/6. */
export function sizeIn(text: string): number | null {
  const plain = signed(text).replace(/\s+/g, "").replace(/−/g, "-");
  const [, sign, by, root, pi, bottom] = /^(-?)(\d*\.?\d*)(?:√\(?(\d*\.?\d+)\)?)?(π?)(?:\/(\d*\.?\d+))?$/.exec(plain) ?? [];
  if (sign === undefined || by === "." || (!by && !root && !pi)) return null;
  const value = (Number(by || 1) * (root ? Math.sqrt(Number(root)) : 1) * (pi ? Math.PI : 1)) / Number(bottom ?? 1);
  return Number.isFinite(value) ? value * (sign ? -1 : 1) : null;
}

export function termIn(text: string): Term | null {
  const plain = plainPowers(text.replace(/\s+/g, "").replace(/−/g, "-"));
  const [, sign, digits = "", letters = ""] = /^([-+]?)(\d*\.?\d*(?:\/\d+)?)((?:[a-zA-Z](?:\^\d+)?)*)$/.exec(plain) ?? [];
  if (sign === undefined || (digits === "" && letters === "")) return null;
  // Three letters in a row are a word, such as “red”, and not a product.
  if (/[a-zA-Z]{3}/.test(letters)) return null;
  const by = digits === "" ? ratio(1n) : numberIn(digits);
  if (!by) return null;
  const powers = new Map<string, number>();
  for (const [, letter, power] of letters.matchAll(/([a-zA-Z])(?:\^(\d+))?/g)) powers.set(letter!, (powers.get(letter!) ?? 0) + Number(power ?? 1));
  return { by: sign === "-" ? { top: -by.top, bottom: by.bottom } : by, letters: powers };
}

/** Splits x + 3 or 2x − 5 into its terms, or gives null if it is anything harder. */
export function termsIn(text: string): Term[] | null {
  const pieces = plainPowers(text.replace(/\s+/g, "").replace(/−/g, "-")).match(/[-+]?[^-+]+/g);
  const terms = pieces?.map(termIn) ?? [];
  return terms.length > 0 && terms.every((term) => term !== null) ? terms : null;
}

export const multiplied = (a: Term, b: Term): Term => {
  const letters = new Map(a.letters);
  for (const [letter, power] of b.letters) letters.set(letter, (letters.get(letter) ?? 0) + power);
  return { by: times(a.by, b.by), letters };
};

const keyOf = ({ letters }: Term) => [...letters].toSorted(([a], [b]) => a.localeCompare(b)).map(([letter, power]) => `${letter}${raised(power)}`).join("");
const degreeOf = ({ letters }: Term) => [...letters.values()].reduce((sum, power) => sum + power, 0);

/** Adds like terms together, the highest power first. */
export function collected(terms: readonly Term[]): Term[] {
  const found = new Map<string, Term>();
  for (const term of terms) {
    const known = found.get(keyOf(term));
    found.set(keyOf(term), known ? { ...known, by: plus(known.by, term.by) } : term);
  }
  return [...found.values()].filter(({ by }) => by.top !== 0n).toSorted((a, b) => degreeOf(b) - degreeOf(a));
}

const plainOf = ({ top, bottom }: Rational) => `${top < 0n ? "−" : ""}${top < 0n ? -top : top}${bottom === 1n ? "" : `/${bottom}`}`;
export function termText(term: Term): string {
  const letters = keyOf(term);
  const { top, bottom } = term.by;
  if (letters && bottom === 1n && (top === 1n || top === -1n)) return `${top < 0n ? "−" : ""}${letters}`;
  return `${plainOf(term.by)}${letters}`;
}
export function sumText(terms: readonly Term[]): string {
  return terms.map(termText).reduce((sum, text) => (sum === "" ? text : text.startsWith("−") ? `${sum} − ${text.slice(1)}` : `${sum} + ${text}`), "") || "0";
}
export function sumLatex(terms: readonly Term[]): string {
  const latex = terms.map((term) => {
    const letters = [...term.letters].toSorted(([a], [b]) => a.localeCompare(b)).map(([letter, power]) => (power === 1 ? letter : `${letter}^{${power}}`)).join("");
    const { top, bottom } = term.by;
    return letters && bottom === 1n && (top === 1n || top === -1n) ? `${top < 0n ? "-" : ""}${letters}` : `${toLatex(term.by)}${letters}`;
  });
  return latex.reduce((sum, text) => (sum === "" ? text : text.startsWith("-") ? `${sum}${text}` : `${sum}+${text}`), "") || "0";
}

const SIGNS: [RegExp, string][] = [
  // 2pi and 2sqrt3 run straight on from their numbers.
  [/\\?(?<![a-z])pi(?![a-z])/gi, "π"], [/\\?(?<![a-z])theta(?![a-z])/gi, "θ"], [/\\?(?<![a-z])alpha(?![a-z])/gi, "α"], [/\\?(?<![a-z])beta(?![a-z])/gi, "β"], [/\\?(?<![a-z])gamma(?![a-z])/gi, "γ"], [/\\?(?<![a-z])phi(?![a-z])/gi, "φ"],
  [/\s*(?<![a-z])deg(?:rees)?\b/g, "°"], [/\*/g, "×"], [/<=/g, "≤"], [/>=/g, "≥"], [/!=/g, "≠"], [/\+-/g, "±"], [/\\?(?<![a-z])sqrt(?![a-z])/gi, "√"], [/(?<![\w])-(?=[\w.])/g, "−"], [/ - /g, " − "],
];
/** Typed text with its signs as they are printed: x^2 becomes x², and pi becomes π. */
export const signed = (text: string): string =>
  SIGNS.reduce((done, [from, to]) => done.replace(from, to), text).replace(/\^\{?(\d+)\}?/g, (_, digits: string) => [...digits].map((d) => RAISED[Number(d)]).join(""));
