import { CompileError, compile } from "@/lib/math/compile";
import { headOf } from "@/lib/math/mathjson";
import type { MathJson } from "@/lib/math/types";
import { isRelation, parseWords, type Reading } from "./grammar";
import type { InterpretOptions, Target } from "./interpret";

/** The pieces instructions are made of: what they are about, and "from 0 to 1" and the like. */

export const strip = (text: string, pattern: RegExp): string => {
  let rest = text;
  for (let match = pattern.exec(rest); match && match[0] !== ""; match = pattern.exec(rest)) rest = rest.slice(match[0].length);
  return rest;
};
export const tail = (text: string) => text.replace(/[\s,.!?;:]+$/, "").replace(/[\s,]+(?:please|for me|now)$/i, "").trim();

/** Ways of asking for something to be worked out. */
export const FIND = "(?:find|calculate|work out|compute|get|determine|give me|show me|take|evaluate|what is|what's|what are)";
/** Ways of asking for something to be made or shown. */
export const MAKE = "(?:(?:make|create|draw|build|show|give|add|insert|construct|produce|generate|plot|sketch|visuali[sz]e|display|let me see|can i (?:have|see|get)|i want|i need|i would like|i'd like)(?: me| us)?(?: to see| to have)?)";

// ------------------------------------------------------------------ parsing

export const read = (text: string, options: InterpretOptions): Reading[] | null => {
  const outcome = parseWords(text, options.preferences);
  return outcome.status === "read" ? outcome.readings : null;
};
/** For places where only one meaning can be used. */
export const one = (text: string, options: InterpretOptions): MathJson | null => read(text, options)?.[0]?.json ?? null;
export const letter = (text: string | undefined, options: InterpretOptions): string | null => {
  const json = text === undefined ? null : one(text, options);
  return typeof json === "string" ? json : null;
};

/** The value of a number, however it is written. */
export function numberOf(json: MathJson | null): number | null {
  if (json === null) return null;
  try {
    const value = compile(json, [])();
    return Number.isFinite(value) ? value : null;
  } catch (error) {
    if (error instanceof CompileError) return null;
    throw error;
  }
}
export const numberIn = (text: string, options: InterpretOptions): number | null => numberOf(one(text, options));

const NUMBERS = "one two three four five six seven eight nine ten".split(" ");
const PLACES = "first second third fourth fifth sixth seventh eighth ninth tenth".split(" ");
export const count = (word: string): number | null => {
  const n = /^\d+/.exec(word) ? parseInt(word, 10) : Math.max(NUMBERS.indexOf(word), PLACES.indexOf(word)) + 1;
  return n > 0 ? n : null;
};

const NOUN = "(?:equation|expression|function|result|answer|derivative|integral|quadratic|polynomial|cubic|brackets?|fraction|line|one|working|sum|product|term|step|formula|curve|matrix|limit)";
const CURRENT = new RegExp(`^(?:this|that|it|the|these)?\\s*(?:(?:current|resulting|new|whole|entire|same|final)\\s+)?${NOUN}?$`, "i");
const LAST = new RegExp(`^(?:the )?(?:last|latest|most recent)(?: ${NOUN})?$`, "i");
const PREVIOUS = new RegExp(`^(?:the )?(?:previous|preceding|earlier|prior)(?: ${NOUN})?$|^(?:the )?${NOUN} (?:above|before)$`, "i");
const NTH = new RegExp(`^(?:the )?(${PLACES.join("|")}|\\d+(?:st|nd|rd|th)) ${NOUN}$`, "i");
const NAMED = new RegExp(`^(?:the )?(?:equation|expression|function|line) (${NUMBERS.join("|")}|\\d+|[a-z]|star)$`, "i");
const ALL = /^(?:both(?: of (?:them|these))?|both equations|these(?: two)?(?: equations)?|the(?: two| simultaneous) equations|them(?: both)?|the system|all of them|(?:these |them )?simultaneously|equations? (?:one|1) and (?:two|2))$/i;

export function targetOf(text: string, options: InterpretOptions): Target | null {
  const rest = tail(text).replace(/\b(?:again|here|there|as well|too)$/i, "").trim();
  if (/^(?:the|its) (?:first )?derivative$/i.test(rest)) return { ref: "current", as: "derivative" };
  if (CURRENT.test(rest)) return { ref: "current" };
  if (LAST.test(rest)) return { ref: "last" };
  if (PREVIOUS.test(rest)) return { ref: "previous" };
  if (ALL.test(rest)) return { ref: "all" };
  const nth = NTH.exec(rest);
  if (nth) return { ref: "nth", n: count(nth[1]!.toLowerCase())! };
  const named = NAMED.exec(rest);
  if (named) return { ref: "named", name: String(count(named[1]!.toLowerCase()) ?? named[1]!.toLowerCase()) };
  const f = /^([fgh])(?: of [a-z])?$/i.exec(rest);
  if (f) return { ref: "named", name: f[1]!.toLowerCase() };
  const readings = read(rest, options);
  return readings && { ref: "math", readings };
}

/** What something is, said before giving it: "the function x squared", "the curve y equals x". */
const KIND_OF = /^(?:the )?(?:functions?|curves?|lines?|graphs?|expressions?|equations?|parabolas?|formulas?|quadratics?|matrix|matrices)(?: of)? (?=\S)/i;
/** Like `targetOf`, but it may say what kind of thing it is first. */
export const aboutOf = (text: string, options: InterpretOptions): Target | null => targetOf(text, options) ?? targetOf(tail(text).replace(KIND_OF, ""), options);

const PAIR = /^(?:(?:these|those|both(?: of (?:these|them|those))?|them(?: both)?|they(?: both)?)(?: two)?|(?:the|these) (?:last )?two|the(?= (?:functions|graphs|curves|lines)$))(?: (?:functions|expressions|graphs|curves|lines|equations|matrices|answers|results))?$/i;
/** Several things, as in "x squared and x cubed" or "this with x". `links` are the words that can join them, likeliest first. */
export function targetsOf(text: string, options: InterpretOptions, links: string[] = ["and"]): Target[] | null {
  const rest = tail(text).replace(/^(?:both|all of) (?=\S+ \S)/i, "");
  if (PAIR.test(rest)) return [{ ref: "all" }];
  const whole = aboutOf(rest, options);
  // "One hundred and five" is a single number, but "y equals x and y equals two" is two lines.
  if (whole && !(whole.ref === "math" && headOf(whole.readings[0]!.json) === "And")) return [whole];
  for (const link of links) {
    const parts = rest.replace(KIND_OF, "").split(new RegExp(`\\s*,\\s*(?:and\\s+)?|\\s+(?:${link})\\s+`, "i"));
    const found = parts.length > 1 ? parts.map((part) => aboutOf(part, options)) : [];
    if (found.length > 1 && found.every((target) => target !== null && target.ref !== "all")) return found as Target[];
  }
  return whole && [whole];
}

/** Takes "for x from 0 to 5" off the end, where both ends are numbers. */
export function rangeIn(text: string, options: InterpretOptions): { rest: string; variable: string | null; range: [number, number] | null } {
  for (const { index } of text.matchAll(/\b(?:from|between|for|over)\b/gi)) {
    const m = /^(?:for (?:(?:the )?values of )?([a-z])(?: values)? )?(?:from|between|for|over) (?:the (?:interval|range) )?(?:([a-z]) (?:equals|is|=) ?)?(.+?) (?:up to|to|and) (?:[a-z] (?:equals|is|=) ?)?(.+)$/i.exec(tail(text.slice(index)));
    if (!m) continue;
    const [low, high] = [numberIn(m[3]!, options), numberIn(m[4]!, options)];
    if (low !== null && high !== null) return { rest: tail(text.slice(0, index)), variable: letter(m[1] ?? m[2], options), range: [low, high] };
  }
  return { rest: text, variable: null, range: null };
}

/** Takes "with respect to x", "from 0 to 1" and "at x equals 2" off the end of an instruction. */
export function modifiers(text: string, options: InterpretOptions) {
  let rest = text;
  let variable: string | null = null;
  let range: [MathJson, MathJson] | null = null;
  let at: { symbol: string | null; value: Reading[] } | null = null;
  const cut = (pattern: RegExp, take: (match: RegExpExecArray) => boolean) => {
    const match = pattern.exec(rest);
    if (match && take(match)) rest = `${rest.slice(0, match.index)}`.trim();
  };
  for (let i = 0; i < 2; i += 1) {
    cut(/[\s,]*\bwith respects? to (\S+)$/i, (m) => (variable = letter(m[1], options)) !== null);
    cut(/[\s,]*\b(?:from|between) (.+?) (?:to|and) (.+)$/i, (m) => {
      const [low, high] = [one(m[1]!, options), one(m[2]!, options)];
      if (low === null || high === null) return false;
      range = [low, high];
      return true;
    });
    cut(/[\s,]*\b(?:at|when|where|for) ([a-z]+) (?:equals|is|=|is equal to) (.+)$/i, (m) => {
      const [symbol, value] = [letter(m[1], options), read(m[2]!, options)];
      if (symbol === null || !value || isRelation(value[0]!.json)) return false;
      at = { symbol, value };
      return true;
    });
    cut(/[\s,]*\bat (.+)$/i, (m) => {
      const value = read(m[1]!, options);
      if (!value || isRelation(value[0]!.json)) return false;
      at = { symbol: null, value };
      return true;
    });
  }
  return { rest, variable, range, at } as { rest: string; variable: string | null; range: [MathJson, MathJson] | null; at: { symbol: string | null; value: Reading[] } | null };
}
