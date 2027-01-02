import { NOTATION } from "./registry";
import { AREAS, CATEGORIES, type Notation } from "./types";

const flat = (text: string) => text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’']/g, "").replace(/[–—-]/g, " ");
const TITLES = new Map(CATEGORIES.map(({ id, title }) => [id, flat(`${title} ${AREAS[id] ?? ""}`)]));

interface Indexed {
  notation: Notation;
  name: string;
  also: string[];
  means: string;
  area: string;
}
const INDEX: readonly Indexed[] = NOTATION.map((notation) => ({ notation, name: flat(notation.name), also: notation.also.map(flat), means: flat(notation.means), area: TITLES.get(notation.category)! }));

/** Whether a word of `text` begins with `part`. */
const begins = (text: string, part: string) => text.startsWith(part) || text.includes(` ${part}`);

/** How well an entry fits, where less is better, or null if it doesn't. */
function fit({ notation, name, also, means, area }: Indexed, typed: string, query: string, words: readonly string[]): number | null {
  if (notation.char === typed || also.includes(typed) && typed.length === 1) return 0;
  const command = typed.replace(/^\\/, "");
  if (notation.commands.includes(command)) return 1;
  if (notation.words.includes(command)) return 2;
  // After a backslash, only commands are meant.
  if (typed.startsWith("\\")) return notation.commands.some((c) => c.startsWith(command)) ? 3 : null;
  if (name === query) return 3;
  if (name.startsWith(query)) return 4;
  if (also.includes(query)) return 5;
  if (notation.commands.some((c) => c.toLowerCase() === query) || notation.words.some((w) => w.toLowerCase() === query)) return 6;
  if (begins(name, query)) return 7;
  if (also.some((a) => begins(a, query))) return 8;
  if (query.length > 1 && [...notation.commands, ...notation.words].some((w) => w.toLowerCase().startsWith(query))) return 9;
  const near = [name, ...also];
  if (words.every((word) => near.some((text) => begins(text, word)))) return 10;
  if (words.every((word) => near.some((text) => begins(text, word)) || begins(means, word))) return 11;
  if (words.every((word) => near.some((text) => begins(text, word)) || begins(means, word) || begins(area, word))) return 12;
  return query.length > 3 && near.some((text) => text.includes(query)) ? 13 : null;
}

/** Finds notation by its character, name, meaning, category, other names, or LaTeX command. */
export function searchNotation(text: string): Notation[] {
  const typed = text.trim();
  const query = flat(typed).trim().replace(/\s+/g, " ");
  if (!query) return [];
  const words = query.split(" ").filter((word) => !/^(?:a|an|the|of|for|symbol|sign)$/.test(word) || query.split(" ").length === 1);
  return INDEX.flatMap((entry, order) => {
    const score = fit(entry, typed, query, words);
    return score === null ? [] : [{ notation: entry.notation, score, order }];
  })
    .sort((a, b) => a.score - b.score || a.order - b.order)
    .map(({ notation }) => notation);
}

/** What the letters at the caret could become, and how many of them it would replace. */
export interface Suggested {
  typed: number;
  found: Notation[];
  /** The first is exactly what was typed. */
  isExact: boolean;
}
const MOST = 5;

/** Suggestions for letters typed in a field. `extra` comes before the library where both fit as well, and `isOffered` keeps out what is no use there. */
export function suggestionsFor(letters: string, extra: readonly Notation[] = [], isOffered: (n: Notation) => boolean = () => true): Suggested {
  // dA and dx end an integral.
  if (/^d[a-zA-Z]$/.test(letters)) return { typed: 0, found: [], isExact: false };
  const pool = [...extra, ...NOTATION.filter(isOffered)];
  // “anor” may be a times the start of normalcdf, though that takes three letters to be worth suggesting.
  for (let from = 0; letters.length - from >= (from === 0 ? 2 : 3); from += 1) {
    const typed = letters.slice(from);
    const lower = typed.toLowerCase();
    const score = (n: Notation): number | null => {
      if (n.words.includes(typed)) return 0;
      const starts = n.words.filter((w) => w.toLowerCase().startsWith(lower));
      // Of names that differ only in their capitals, the one that was typed comes first.
      if (starts.length > 0) return 1 + Math.min(...starts.map((w) => w.length)) / 100 + (starts.some((w) => w.startsWith(typed)) ? 0 : 0.5);
      if (typed.length < 3) return null;
      if (n.commands.some((c) => c.toLowerCase().startsWith(lower))) return 3;
      if (from > 0) return null;
      const name = flat(n.name);
      return name.startsWith(lower) ? 4 : n.also.some((a) => flat(a).startsWith(lower)) ? 5 : typed.length > 3 && begins(name, lower) ? 6 : null;
    };
    const found = pool
      .flatMap((n, order) => {
        const s = score(n);
        return s === null ? [] : [{ n, s, order }];
      })
      .sort((a, b) => a.s - b.s || a.order - b.order);
    if (found.length > 0) return { typed: typed.length, found: found.slice(0, MOST).map(({ n }) => n), isExact: found[0]!.s === 0 };
  }
  return { typed: 0, found: [], isExact: false };
}

/** What a LaTeX command being typed could become. Nothing is suggested before its first letter. */
export const commandsFrom = (letters: string): Notation[] =>
  letters === ""
    ? []
    : NOTATION.flatMap((n) => n.commands.filter((c) => c.startsWith(letters)).slice(0, 1).map((c) => ({ n, c })))
        .sort((a, b) => a.c.length - b.c.length)
        .slice(0, MOST)
        .map(({ n }) => n);
