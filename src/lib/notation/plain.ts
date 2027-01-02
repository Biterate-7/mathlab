import { notationForCharacter, notationForCommand, notationForWord } from "./registry";
import { suggestionsFor } from "./search";
import type { Notation } from "./types";
import { completed, type Place } from "./typing";

/**
 * Reads mathematics that was typed or pasted as plain text, with symbols such as
 * ∬ and ∈ in it or with their names, and writes it as LaTeX.
 */

/** What two or three keys stand for. */
const KEYS: Record<string, string> = { "<=": "\\le", ">=": "\\ge", "!=": "\\ne", "<=>": "\\Leftrightarrow", "=>": "\\Rightarrow", "->": "\\to", "+-": "\\pm", "...": "\\ldots" };
/** Characters that mean the same as others. */
const SAME: Record<string, string> = { "−": "-", "–": "-", "⋅": "·", "∗": "*", "‖": "∥", "’": "'", "′": "'", "ϵ": "ε", "µ": "μ", "∆": "Δ", "Ω": "Ω", "…": "..." };
const RAISED = /^[²³¹⁰⁴-⁹⁺⁻⁽⁾ⁿⁱᵀᵃ-ᵛ]+/u;
const LOWERED = /^[₀-₎ₐ-ₜᵢ-ᵥⱼ]+/u;
const PARTS = /\\[a-zA-Z]+|\\.|<=>|<=|>=|!=|=>|->|\+-|\.\.\.|\d+(?:\.\d+)?|[a-zA-Z]+|[²³¹⁰⁴-⁹⁺⁻⁽⁾ⁿⁱᵀᵃ-ᵛ]+|[₀-₎ₐ-ₜᵢ-ᵥⱼ]+|\s+|[^]/gu;

/** Names that are ordinary words too. In a sentence they are only that. */
const ENGLISH = new Set(
  ("times divide percent floor ceil ceiling squared cubed compose choose cases aligned star square max min partial grad sum angle degree degrees perpendicular parallel triangle owns subset superset union intersect intersection " +
    "implies therefore because bot models exists prob matrix norm transpose dim arg hat tilde bar overline underline diamond ket dagger ell infinity infinite supremum exp mod not and or in is to product piecewise binomial lim limit").split(" "),
);

/** Letters side by side that are multiplied, and differentials. A longer run is a word, or the name of something. */
const isLetters = (run: string): boolean => run.length === 1 || /^(?:d[a-zA-Z]|[xyz]{2,3}|[abcxyz]{2})$/.test(run);

/**
 * The LaTeX for `text`, or null if it has ordinary words in it, if something in it
 * is unknown, or if there is nothing in it that plain text couldn't say.
 */
export function fromPlain(text: string): string | null {
  const parts = text.trim().match(PARTS) ?? [];
  const out: string[] = [];
  let isChanged = false;
  let before: Place["before"] = "nothing";
  const put = (latex: string, kind: Place["before"]) => {
    out.push(latex);
    before = kind;
  };
  for (const [i, part] of parts.entries()) {
    const [last, next] = [parts[i - 1], parts[i + 1]];
    if (/^\s/.test(part)) {
      // Only between the parts of a command and what follows does a space matter.
      if (/\\[a-zA-Z]+$/.test(out.at(-1) ?? "")) out.push(" ");
    } else if (/^\d/.test(part)) put(part, "number");
    else if (/^[a-zA-Z]/.test(part)) {
      const place: Place = { before, isSpaced: last !== undefined && /^\s/.test(last), ending: next === undefined ? "end" : /^\s/.test(next) ? "space" : next === "(" ? "open" : next === "_" || next === "^" ? "script" : "sign" };
      const named = completed(part, place);
      if (named) {
        // By itself, “p implies q” is a sentence, and “r = 5 cm” a measurement.
        if (!ENGLISH.has(part) && named.last?.when !== "number") isChanged = true;
        const command = named.last?.commands[0];
        if (place.ending === "script" && named.last?.limits && command) {
          put(`\\${command}`, "sign");
          continue;
        }
        // A slot is for a field, and here whatever follows in brackets fills it.
        const [latex, slots] = [named.latex.replace(/\{#[?0]\}/g, ""), named.latex.match(/#[?0]/g)?.length ?? 0];
        const isAround = latex.includes("#");
        if (slots > 1 || /_$/.test(latex) || named.latex.includes("#@") || (isAround && next !== "(")) return null;
        put(isAround ? `${latex.replace(/#[?0]/, SLOT)}${SLOT}` : latex, (named.last?.isValue ?? true) ? "value" : "sign");
      } else if (isLetters(part)) put(/^d[a-zA-Z]$/.test(part) && out.some((latex) => /int$/.test(latex)) ? `\\,${part}` : part, "value");
      else return null;
    } else if (part in KEYS) {
      isChanged = true;
      put(KEYS[part]!, "sign");
    } else if (RAISED.test(part) || LOWERED.test(part)) {
      const plain = part.normalize("NFKD").replaceAll("−", "-");
      out.push(`${RAISED.test(part) ? "^" : "_"}{${plain}}`);
      before = "value";
    } else if (/^\\/.test(part)) {
      if (/^\\[a-zA-Z]/.test(part) && !notationForCommand(part.slice(1)) && !/^\\(?:left|right|begin|end|text|operatorname|limits|quad|middle)$/.test(part)) return null;
      put(part, notationForCommand(part.slice(1))?.isValue === false ? "sign" : "value");
    } else if (/^[!-~]$/.test(part) || part in SAME) {
      const c = SAME[part] ?? part;
      if (c === "...") put("\\ldots", "sign");
      else if (notationForCharacter(c) && c > "~") put(`${notationForCharacter(c)!.typed}`, "sign");
      else if (/[#$@`"%&]/.test(c)) return null;
      else put(c === "*" ? "\\cdot" : c, /[)\]}!'|]/.test(c) ? "value" : "sign");
    } else {
      const known = notationForCharacter(part);
      if (!known || (known.typed.includes("#") && known.commands.length === 0)) return null;
      isChanged = true;
      put(known.typed.includes("#") ? `\\${known.commands[0]}` : known.typed, known.isValue ? "value" : "sign");
    }
  }
  const latex = joined(out);
  // The bar of a conditional probability is notation as well.
  return isChanged || /(?<![a-zA-Z])P\([^()|]+\|[^()|]+\)/.test(latex) ? grouped(latex) : null;
}

/** Commands keep a space before a letter, which would otherwise become part of their name. */
const joined = (parts: readonly string[]): string => parts.reduce((text, part) => (/\\[a-zA-Z]+$/.test(text) && /^[a-zA-Z]/.test(part) ? `${text} ${part}` : text + part), "").replace(/(\\[a-zA-Z]+)\s+(?![a-zA-Z\s])/g, "$1").trim();

/** Stands for what goes between the bars of |x| until the brackets after it, in abs(x), are known. It ends the sign as well. */
const SLOT = "\uE000";
const filled = (latex: string): string => {
  const end = latex.lastIndexOf(`${SLOT}(`);
  const slot = latex.lastIndexOf(SLOT, end - 1);
  const close = end < 0 ? -1 : closing(latex, end + 1);
  if (close < 0) return latex.replaceAll(SLOT, "");
  return filled(latex.slice(0, slot) + latex.slice(end + 2, close) + latex.slice(slot + 1, end) + latex.slice(close + 1));
};

/** In x^(n+1), √(x+1) and ∑_(i=1) the brackets only say how far it goes. */
function grouped(latex: string): string {
  let text = filled(latex);
  for (let from = 0; ; ) {
    const found = /(?:[_^]|\\sqrt)\s*(?=\()/g;
    found.lastIndex = from;
    const match = found.exec(text);
    if (!match) break;
    const open = match.index + match[0].length;
    const close = closing(text, open);
    if (close < 0) break;
    text = `${text.slice(0, open)}{${text.slice(open + 1, close)}}${text.slice(close + 1)}`;
    from = match.index + 1;
  }
  // A limit or a power of several figures, a root with no brackets, and ∂f/∂x.
  return text
    .replace(/(\\partial(?:\^\{?\w+\}?)?\s*[a-zA-Z]?)\/((?:\\partial\s*[a-zA-Z](?:\^\{?\w+\}?)?)+)/g, "\\frac{$1}{$2}")
    .replace(/([_^])(\d{2,}|-\w)/g, "$1{$2}").replace(/\\sqrt\s*(\d+(?:\.\d+)?|[a-zA-Z](?![a-zA-Z]))/g, "\\sqrt{$1}");
}
function closing(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === "(") depth += 1;
    else if (text[i] === ")" && (depth -= 1) === 0) return i;
  }
  return -1;
}

const isNotation = (text: string): boolean => (text.match(/[a-zA-Z]+/g) ?? []).every((run) => isLetters(run) || notationForWord(run) !== null);
/** The name of a symbol that ends `text`, where everything before it is notation too, and where it begins. */
function nameAtEnd(text: string): { word: string; at: number } | null {
  const [word] = /[a-zA-Z]{2,}$/.exec(text) ?? [];
  if (!word) return null;
  const at = text.length - word.length;
  return isNotation(text.slice(0, at)) && !/\\$/.test(text.slice(0, at)) ? { word, at } : null;
}
/** Whether it can be written in plain text, as one character. */
export const isOneSign = (n: Notation): boolean => [...n.char].length === 1 && !n.typed.includes("#");

/** The symbol that a name at the end of a line of plain text becomes once it is complete, such as ∬ for iint. */
export function symbolAtEnd(text: string): { char: string; at: number } | null {
  const name = nameAtEnd(text);
  const known = name && !ENGLISH.has(name.word) ? notationForWord(name.word) : null;
  return name && known?.when === "always" && isOneSign(known) ? { char: known.char, at: name.at } : null;
}
/** Symbols whose names begin with the letters at the end of a line of plain text. */
export function symbolsFrom(text: string): { at: number; found: Notation[] } | null {
  const name = nameAtEnd(text);
  if (!name || ENGLISH.has(name.word)) return null;
  const { found, typed } = suggestionsFor(name.word, [], (n) => isOneSign(n) && n.when === "always" && !n.words.every((word) => ENGLISH.has(word)));
  return typed === name.word.length && found.length > 0 ? { at: name.at, found: found.slice(0, 3) } : null;
}
