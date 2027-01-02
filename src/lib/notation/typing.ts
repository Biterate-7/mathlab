import { notationForWord } from "./registry";
import type { Notation, WordRule } from "./types";

/**
 * Decides what letters typed in a field of mathematics stand for.
 *
 * Nothing changes while a word is being typed, since the letters of integral begin
 * with int. Once a space, a sign or a bracket shows that it is complete, it becomes
 * its symbol if it is the name of one, and otherwise stays the letters it was.
 */

/** What was typed after a word. */
export type Ending = "space" | "open" | "script" | "sign" | "end";
/** Where a word stands. */
export interface Place {
  /** What comes before it. */
  before: "nothing" | "number" | "value" | "sign";
  /** A space was typed between that and the word. */
  isSpaced: boolean;
  ending: Ending;
}
/** What a completed word becomes. */
export interface Completed {
  latex: string;
  /** What it ends with, if that isn't a plain letter. */
  last: Notation | null;
}
export type Vocabulary = ReadonlyMap<string, Notation>;
const NONE: Vocabulary = new Map();

const ALLOWED: Record<WordRule, (place: Place) => boolean> = {
  always: () => true,
  between: ({ before, isSpaced, ending }) => ending === "space" && isSpaced && (before === "value" || before === "number"),
  first: ({ before, ending }) => (ending === "space" || ending === "open") && (before === "nothing" || before === "sign"),
  call: ({ ending }) => ending === "open",
  number: ({ before }) => before === "number",
};

/** Ordinary words that a letter beside the name of a symbol would make by chance. */
const ENGLISH = new Set(
  ("that what chat khat axis taxi maxi exit using sing sins sink sinks sine since singe cost costs cosy cots scot sect secs sects tang tank tans tanh logs blog slog clog flog logo login pie pies pig pin pins pip pipe pit pits spin spit epic " +
    "mud mug mum emu menu nub nun nut gnu meta metal beta betas feta etas chin chip chit itch taut staut staunch phase exit lambs expo apex delta deltas omegas alphas iotas crowbar rebar tsar bard bars robot dots hats hate vecs").split(" "),
);
const ACCENT = /^(.+?)(bar|hat|vec|ddot|dot|tilde)$/;
/** Names that may have a letter straight beside them, as in xsinx and dtheta. */
const stands = (n: Notation | null): n is Notation => n !== null && n.when === "always" && n.isValue === (n.category === "greek") && ["greek", "trigonometry", "functions"].includes(n.category) && !n.typed.includes("#");

/** Reads letters as names with single letters between them. Never two letters together, which would be a word of some other kind. */
function apart(word: string, isSure: boolean): (string | Notation)[] | null {
  const best: ((string | Notation)[] | null)[] = [[]];
  const cost = (parts: (string | Notation)[]) => parts.length + parts.filter((part) => typeof part === "string").length;
  for (let end = 1; end <= word.length; end += 1) {
    let found: (string | Notation)[] | null = null;
    const offer = (parts: (string | Notation)[]) => {
      if (!found || cost(parts) < cost(found)) found = parts;
    };
    for (let start = Math.max(0, end - 8); start < end; start += 1) {
      const before = best[start];
      if (!before) continue;
      const text = word.slice(start, end);
      if (text.length === 1) {
        if (typeof before.at(-1) !== "string") offer([...before, text]);
      } else {
        const known = notationForWord(text);
        if (stands(known)) offer([...before, known]);
      }
    }
    best[end] = found;
  }
  const parts = best[word.length] ?? null;
  const names = parts?.filter((part) => typeof part !== "string") ?? [];
  // A name of two letters turns up in too many words to be looked for in a long one.
  return parts && names.length > 0 && (isSure || word.length === 3 || names.some((n) => n.words.some((w) => w.length > 2 && word.includes(w)))) ? parts : null;
}

/** What `word` becomes at `place`, or null if it stays as it was typed. `extra` holds names that only mean something here, such as a graph's own functions. */
export function completed(word: string, place: Place, extra: Vocabulary = NONE): Completed | null {
  const own = extra.get(word);
  const shared = notationForWord(word);
  // A graph's function wins over a symbol of the same name when it is used as one.
  for (const known of place.ending === "open" ? [own, shared] : [shared, own]) if (known && ALLOWED[known.when](place)) return { latex: known.typed, last: known };
  if (own || shared || word.length < 3) return null;
  const isSure = place.before === "number" && !place.isSpaced;
  if (ENGLISH.has(word) && !isSure) return null;
  const [, under, accent] = ACCENT.exec(word) ?? [];
  if (under && accent) {
    const letter = under.length === 1 ? under : notationForWord(under);
    if (typeof letter === "string" || letter?.category === "greek") return { latex: `\\${accent}{${typeof letter === "string" ? letter : letter.typed}}`, last: null };
  }
  const parts = apart(word, isSure);
  if (!parts) return null;
  const last = parts.at(-1)!;
  return { latex: parts.map((part) => (typeof part === "string" ? part : `${part.typed} `)).join("").trim(), last: typeof last === "string" ? null : last };
}

/** LaTeX with the names typed in it written as what they stand for, for a calculation that is still being typed. */
export const withNames = (latex: string): string =>
  latex.replace(/\\(?:begin|end|operatorname\*?|text|mathrm|mathbf|mathbb|mathcal|placeholder)\s*\{[^{}]*\}|\\[a-zA-Z]+|(\d?)([a-zA-Z]{2,})/g, (all, digit: string | undefined, word: string | undefined) => {
    const named = word && completed(word, { before: digit ? "number" : "nothing", isSpaced: false, ending: "end" });
    return named && !named.latex.includes("#") ? `${digit}${named.latex} ` : all;
  });
