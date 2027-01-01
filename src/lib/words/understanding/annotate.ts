import { argsOf, headOf } from "@/lib/math/mathjson";
import type { MathJson } from "@/lib/math/types";
import { isRelation, parseWords, variablesIn, type Reading } from "../grammar";
import type { InterpretOptions, Target } from "../interpret";
import { count, numberOf } from "../phrases";
import { isMaths, tokenise, type Token } from "../tokens";
import { isQuiet, matchAt, stem, type Concept } from "./lexicon";

/**
 * The second stage. Marks each part of a sentence with what it is: an idea the
 * lexicon knows, a piece of mathematics, a detail such as "from 0 to 5" or "at
 * x = 2", something pointed at such as "the second one", or a word that isn't
 * understood. Details are found wherever they stand, not only at the end.
 */

export interface Word {
  text: string;
  stem: string;
  at: number;
  end: number;
}
export interface Span {
  from: number;
  /** One past the last word. */
  to: number;
  readings: Reading[];
  text: string;
}
export interface Idea {
  from: number;
  to: number;
  concepts: Concept[];
}
export interface Place {
  symbol: string | null;
  value: Reading[];
}

export interface Annotated {
  text: string;
  words: Word[];
  ideas: Idea[];
  /** Mathematics that isn't part of a detail. */
  spans: Span[];
  /** What is pointed at rather than written out. */
  ref: Target | null;
  /** "Second", in "the second curve". "last" for the latest. */
  nth: number | "last" | null;
  at: Place | null;
  range: { from: MathJson; to: MathJson } | null;
  /** "Up to ten", without a beginning. */
  upTo: MathJson | null;
  startAt: MathJson | null;
  variable: string | null;
  approaches: { variable: string | null; value: MathJson } | null;
  /** "By 3", "3 units", "by a factor of 3". */
  amount: Reading[] | null;
  /** "3 decimal places". */
  places: { n: number; kind: "places" | "figures" } | null;
  /** Lists of numbers, for statistics. */
  lists: Reading[][];
  /** The same lists, with where each number stands. */
  listed?: (Span & { before: string })[][];
  /** Words nothing is known about. */
  unknown: string[];
  /** Something meant as mathematics, by the signs in it, that can't be read as it is written. */
  broken: { text: string; why: "unknown-function" | "unclosed" | "unopened" | "unfinished" | "misplaced"; name?: string } | null;
}

const LEXEME = /\d+(?:\.\d+)?|\.\d+|[a-z]+(?:'[a-z]+)?|[^\sa-z\d]/gi;
/**
 * Ideas whose words are mathematics too. They only count where they aren't part
 * of something that reads as mathematics, except to begin a sentence.
 */
const EITHER: ReadonlySet<Concept> = new Set<Concept>(["total", "add", "zero", "equal", "dot", "modulus", "root", "count", "point", "exactly", "choose", "real", "imaginary", "argument", "data", "original", "angle", "twice", "atleast", "atmost", "morethan", "lessthan", "matrix", "vector", "range", "spread", "unit", "under", "dice", "subject", "divide", "compare", "expand", "enclosed", "exact", "where", "limit", "evaluate"]);
/** Ideas that are taken of a list of numbers. */
const LISTED: ReadonlySet<Concept> = new Set<Concept>(["mean", "median", "mode", "variance", "deviation", "total", "spread", "positive", "negative", "range", "maximum", "minimum", "quartile", "iqr", "summary"]);
/** Ideas that "from 0 up to 3" and "as x goes to 0" hold and don't mean. */
const PART_OF: ReadonlySet<Concept> = new Set<Concept>(["extend", "atmost", "begin", "increase", "equal", "exactly", "find", "zoom", "zoomin", "where", "evaluate", "up"]);
/** Words that begin a maths phrase when "of" and something to take it of follow. */
const NUMERIC = new Set(["sum", "product", "difference", "quotient", "reciprocal"]);

const isTuple = (json: MathJson): boolean => headOf(json) === "Matrix" || (headOf(json) === "Delimiter" && headOf(argsOf(json)[0] ?? 0) === "Sequence");
/** A number, however it is written. A point is several. */
const isValue = (json: MathJson): boolean => !isRelation(json) && !isTuple(json) && variablesIn(json).length === 0;

export function annotate(text: string, options: InterpretOptions): Annotated {
  const words: Word[] = [...text.matchAll(LEXEME)].map((m) => ({ text: m[0].toLowerCase(), stem: stem(m[0]), at: m.index, end: m.index + m[0].length }));
  const stems = words.map((w) => w.stem);
  const tokens = tokenise(text);
  const tokenAt = words.map((w) => tokens.findIndex((t) => t.at <= w.at && t.end >= w.end));
  const token = (i: number): Token | undefined => tokens[tokenAt[i] ?? -1];
  const used = new Array<boolean>(words.length).fill(false);
  const claim = (from: number, to: number) => used.fill(true, from, to);
  const parse = (from: number, to: number): Reading[] | null => {
    const slice = text.slice(words[from]!.at, words[to - 1]!.end);
    const outcome = parseWords(slice, options.preferences);
    return outcome.status === "read" ? outcome.readings : null;
  };

  // ---------------------------------------------------------------- ideas

  const ideas: Idea[] = [];
  const strong = new Array<boolean>(words.length).fill(false);
  const later: Idea[] = [];
  for (let i = 0; i < words.length; ) {
    const match = /^[a-z]/.test(words[i]!.text) ? matchAt(stems, i) : null;
    // A letter on its own is mathematics, though "x axis" isn't.
    if (!match || (match.length === 1 && words[i]!.text.length === 1)) { i += 1; continue; }
    const idea = { from: i, to: i + match.length, concepts: match.concepts };
    const isWritten = Array.from({ length: match.length }, (_, k) => token(i + k)).every((t) => t !== undefined && t.kind !== "word");
    // "Dot" may be a times sign, but "dot product" never is.
    const isEither = isWritten && match.concepts.every((c) => EITHER.has(c)) && !(match.length > 1 && match.concepts.includes("dot"));
    const isSum = match.length <= 2 && NUMERIC.has(words[i]!.text) && token(i)?.kind === "op";
    if ((isEither && (i > 0 || token(i)!.kind === "num")) || isSum) later.push(idea);
    else {
      ideas.push(idea);
      strong.fill(true, idea.from, idea.to);
    }
    i = idea.to;
  }

  // ---------------------------------------------------------- mathematics

  const drop = (isPart: (idea: Idea) => boolean) => { for (let i = ideas.length - 1; i >= 0; i -= 1) if (isPart(ideas[i]!)) ideas.splice(i, 1); };
  const known = new Map<string, Span | null>();
  /** The longest piece of mathematics that starts at a word and passes a test. */
  const mathsAt = (from: number, test: (json: MathJson) => boolean = () => true, key = "any"): Span | null => {
    const name = `${from}:${key}`;
    const seen = known.get(name);
    if (seen !== undefined) return seen;
    let found: Span | null = null;
    const first = from < words.length ? token(from) : undefined;
    const isStart = first !== undefined && !used[from] && !strong[from] && (isMaths(first) || first.kind === "ord" || (first.kind === "op" && first.op === "the") || (first.kind === "word" && first.word === "ex"));
    if (isStart) {
      let end = from;
      while (end < words.length && !used[end] && !strong[end] && end - from < 40) {
        const t = token(end);
        if (!t || (t.kind === "word" && !["base", "itself", "inclusive", "nth", "power", "positive", "ex"].includes(t.word))) break;
        end += 1;
      }
      for (; end > from; end -= 1) {
        const last = token(end - 1)!;
        // A phrase isn't cut in the middle of a token.
        if (end < words.length && tokenAt[end] === tokenAt[end - 1] && tokenAt[end] !== -1) continue;
        if (last.kind === "pause" || (last.kind === "op" && ["the", "of", "and", "or", "is", "to", "from", "as", "by", "if"].includes(last.op))) continue;
        const readings = parse(from, end);
        if (readings && test(readings[0]!.json)) { found = { from, to: end, readings, text: text.slice(words[from]!.at, words[end - 1]!.end) }; break; }
      }
    }
    known.set(name, found);
    return found;
  };
  const forget = () => known.clear();
  const valueAt = (i: number) => mathsAt(i, isValue, "value");
  const is = (i: number, ...options: string[]) => i >= 0 && i < words.length && options.includes(words[i]!.text);
  /** Passes over small words, returning where the next one that matters is. */
  const past = (i: number, ...small: string[]) => { while (is(i, ...small)) i += 1; return i; };
  const isLetter = (i: number) => i < words.length && /^[a-z]$/.test(words[i]!.text) && token(i)?.kind === "id";
  const EQUALS = ["equals", "is", "=", "equal", "to", "being", "be", "as", "of"];

  const result: Annotated = { text, words, ideas, spans: [], ref: null, nth: null, at: null, range: null, upTo: null, startAt: null, variable: null, approaches: null, amount: null, places: null, lists: [], unknown: [], broken: null };

  // --------------------------------------------------------------- details

  // "With respect to t"
  for (let i = 0; i + 3 < words.length; i += 1) {
    if (is(i, "with", "in") && is(i + 1, "respect", "respects") && is(i + 2, "to") && isLetter(i + 3)) {
      result.variable = words[i + 3]!.text;
      claim(i, i + 4);
    }
  }
  // "Dy by dx", which also says the letter.
  for (let i = 0; i < words.length; i += 1) {
    const m = /^d([a-z])?$/.exec(words[i]!.text);
    if (!m) continue;
    let k = i + 1;
    if (is(k, "by", "over", "/")) k += 1;
    const below = /^d([a-z])$/.exec(words[k]?.text ?? "");
    if (below && k > i) {
      if (below[1] !== "x") result.variable ??= below[1]!;
      if (!strong[i]) { ideas.push({ from: i, to: k + 1, concepts: ["derivative"] }); strong.fill(true, i, k + 1); }
    }
  }
  // "2 decimal places", "to 3 sf"
  for (const idea of ideas) {
    const kind = idea.concepts.includes("places") ? "places" : idea.concepts.includes("figures") ? "figures" : idea.concepts.includes("digits") ? "places" : null;
    if (!kind) continue;
    const before = idea.from > 0 && !strong[idea.from - 1] ? valueAt(idea.from - 1) : null;
    const n = before && before.to === idea.from ? numberOf(before.readings[0]!.json) : null;
    if (n !== null && Number.isInteger(n) && n >= 0) {
      result.places = { n, kind };
      claim(before!.from, before!.to);
    }
  }
  // "As x approaches 3", "as x gets very large"
  for (let i = 0; i + 2 < words.length; i += 1) {
    if (!isLetter(i + 1) || !(is(i, "as", "when", "if", "let", "while", "where", "once", "with") || ideas.some((idea) => idea.to === i + 1 && idea.concepts.includes("limit")))) continue;
    const rest = text.slice(words[i + 2]!.at);
    const m = /^(?:approaches|approach|(?:is|gets) (?:really |very |quite )?(?:near|close)(?: to)?|tends? (?:to|towards)|goes (?:off )?(?:to|towards)|heads? (?:off )?(?:to|towards)|gets? (?:really |very |quite |arbitrarily )?(?:close|closer|near|nearer|closer and closer)(?: to)?|moves? towards|(?:shrinks?|drops?|falls?|decreases?|rises?|climbs?|increases|grows?)(?: down| up)? (?:to|towards)|nears?|->|→|- ?>|becomes?(?: very| really)?(?= (?:large|big|huge|small))|gets?(?: very| really| infinitely)?(?= (?:large|big|huge|bigger|larger))|increases(?= without| forever|$)|grows(?= without| forever| large|$))\s*/i.exec(rest)
      ?? (ideas.some((idea) => idea.to === i + 1 && idea.concepts.includes("limit")) ? /^to\s+/i.exec(rest) : null);
    if (!m) continue;
    const next = words.findIndex((w) => w.at >= words[i + 2]!.at + m[0].length);
    const isLarge = next < 0 || /^(?:large|big|huge|bigger|larger|without|forever)/i.test(words[next]!.text);
    const value = isLarge ? null : valueAt(next);
    if (!isLarge && !value) continue;
    const to = isLarge ? words.length : value!.to;
    result.approaches = { variable: words[i + 1]!.text, value: isLarge ? "PositiveInfinity" : value!.readings[0]!.json };
    claim(i, to);
    break;
  }
  // "Near x = 0", "close to 0"
  for (let i = 0; i + 1 < words.length && !result.approaches; i += 1) {
    if (used[i] || !(is(i, "near", "around") || (is(i, "close", "closer") && is(i + 1, "to")))) continue;
    const from = past(i + 1, "to");
    const named = isLetter(from) && is(from + 1, "=", "is", "equals");
    const value = valueAt(named ? from + 2 : from);
    if (!value || value.to < words.length || ideas.some((idea) => idea.concepts.some((c) => c.startsWith("zoom") || c === "view"))) continue;
    result.approaches = { variable: named ? words[from]!.text : null, value: value.readings[0]!.json };
    claim(i, value.to);
  }
  /** "The mean of 4 and 6" lists its numbers, where "the integral of x² between 4 and 6" gives an interval. */
  const isMeasured = (i: number) => ideas.some((idea) => idea.to <= i && idea.concepts.some((c) => LISTED.has(c)));
  // "From 0 to 5", "between -1 and 1", "0 to 5", "on [0, 5]"
  const rangeFrom = (i: number, isLed: boolean): boolean => {
    let k = past(i, "the", "interval", "range", "limits", "values", "bounds", "integration", "integral", "x", "t", "to", "of", "domain", "from", "between", ...(isLed ? EQUALS : []));
    if (k > i && !isLed) return false;
    const isSquare = is(k, "[", "(") && isLed && !is(i - 1, "between", "of", "from", "with", "for", "using") && !(is(k, "(") && /\)\s*(?:,|and|to)\s*\(/.test(text.slice(words[k]!.at)));
    if (isSquare) k += 1;
    const low = valueAt(k);
    if (!low) return false;
    let m = low.to;
    // "From 0 up to 5"
    const start = m;
    m = past(m, "up", "all", "the", "way");
    if (is(m, "and") && is(i - 1, "of", "for", "using", "with") && isMeasured(i - 1)) return false;
    if (!is(m, "to", "and", "until", "till", "through", "-", ",") || (is(m, ",") && !isSquare) || (is(m, "and") && !isLed)) { if (m !== start || !is(m, "to")) return false; }
    m = past(m + 1, "x", "t", ...EQUALS);
    const high = valueAt(m);
    if (!high) return false;
    result.range = { from: low.readings[0]!.json, to: high.readings[0]!.json };
    claim(i, isSquare && is(high.to, "]", ")") ? high.to + 1 : high.to);
    return true;
  };
  for (let i = 0; i < words.length && !result.range; i += 1) {
    if (used[i] || strong[i] && !is(i, "between", "over", "limits")) continue;
    if (is(i, "from", "between", "over", "on", "in", "for", "limits", "using", "with", "of", "interval") && !(is(i, "over") && token(i)?.kind === "op" && i > 0 && token(i - 1) && isMaths(token(i - 1)!) && !is(i + 1, "the") && !is(i + 1, "["))) {
      const led = is(i, "for") && isLetter(i + 1) ? i + 2 : i + 1;
      if (rangeFrom(led, true)) claim(i, led);
    } else if (token(i)?.kind === "num" && is(i + 1, "to") && !is(i + 2, "the") && token(i + 2)?.kind === "num" && (i === 0 || !is(i - 1, "equal", "add", "change", "power"))) rangeFrom(i, false);
  }
  // In "between 0 and 3" the "between" is only part of that.
  if (result.range) drop((idea) => idea.concepts.includes("enclosed") && used[idea.from]!);
  // "Goes to" and "up to" are only part of saying where, too.
  drop((idea) => idea.concepts.every((c) => PART_OF.has(c) || (result.approaches !== null && ["substitute", "smaller", "bigger", "decrease", "limit"].includes(c))) && used.slice(idea.from, idea.to).every(Boolean));
  // "Up to ten", "starting at 2"
  for (const [i] of words.entries()) {
    if (used[i]) continue;
    const m = /^(?:(up to|as far as|until|till|to|go(?:es)? to|end(?:s|ing)? (?:at|on)|stop(?:s|ping)? (?:at|on)|finish(?:es|ing)? (?:at|on)|reach(?:es|ing)?)|(start(?:s|ing)? (?:at|from|with|on)|begin(?:s|ning)? (?:at|from|with|on)|from)) /i.exec(text.slice(words[i]!.at));
    if (!m) continue;
    const next = past(words.findIndex((w) => w.at >= words[i]!.at + m[0].length), "x", ...EQUALS);
    const value = valueAt(next);
    if (!value || (words[value.to] && isStuck(value.to))) continue;
    // The number is left where it is, since it may be something else's: "change the 3 to 5".
    if (m[1]) result.upTo = value.readings[0]!.json;
    else result.startAt = value.readings[0]!.json;
  }
  function isStuck(i: number): boolean {
    return ideas.some((idea) => idea.from === i && idea.concepts.some((c) => ["places", "figures", "digits"].includes(c)));
  }
  // "At x = 2", "when x is 2", "where x equals 2", "at the point (2, 4)", "at 2"
  for (let i = 0; i < words.length && !result.at; i += 1) {
    // "End at 10" and "go up to 10" say how far, not where.
    if (is(i, "at", "on", "with") && /^(?:end|stop|finish|start|begin)/.test(words[i - 1]?.text ?? "")) continue;
    if (used[i] || !is(i, "say", "at", "when", "where", "if", "for", "as", "with", "to", "through", "with", "on", "given", "use", "using", "set", "setting", "say", "suppose", "try", "trying", "taking", "having", "make", "making")) continue;
    let k = past(i + 1, "the", "a", "point", "points", "value", "where", "when", "that", "which", "at", "with", "coordinates", "coordinate", "position", "on", "curve", "of", "its");
    if (k < words.length && is(k, "origin")) {
      result.at = { symbol: null, value: [{ json: 0, latex: "0", weight: 1, choices: [] }] };
      claim(i, k + 1);
      break;
    }
    if (isLetter(k) && (is(k + 1, "equals", "is", "=", "equal", "being", "of", "be", "as") || (is(k + 1, "to") && is(i, "set", "setting")))) {
      const symbol = words[k]!.text;
      const value = valueAt(past(k + 1, ...EQUALS));
      if (value) {
        result.at = { symbol, value: value.readings };
        claim(i, value.to);
        break;
      }
    }
    if (isLetter(k) && valueAt(k + 1) && !valueAt(k)) k += 1;
    if (!is(i, "at", "through") && !(is(i, "on", "to", "with", "where") && k > i + 1 && is(k, "("))) continue;
    const point = mathsAt(k, (json) => along(json) !== null, "point");
    const value = point ?? valueAt(k);
    // "Through 1, 2, 3 and 4" begins a list.
    if (!value || (!point && is(value.to, ",") && valueAt(value.to + 1))) continue;
    result.at = { symbol: null, value: value.readings.map((r) => alongOf(r)) };
    claim(i, value.to);
  }
  // "The limit at x = 0"
  if (result.at && !result.approaches && [...ideas, ...later].some((idea) => idea.concepts.includes("limit"))) {
    result.approaches = { variable: result.at.symbol, value: result.at.value[0]!.json };
    result.at = null;
  }
  // "By 3", "3 units", "by a factor of 3", "scale factor 3"
  for (let i = 0; i < words.length && !result.amount; i += 1) {
    if (used[i]) continue;
    const isLed = is(i, "by", "factor") || (is(i, "times") && token(i)?.kind === "op");
    const k = isLed ? past(i + 1, "a", "scale", "factor", "of", "the", "by") : i;
    const value = valueAt(k);
    if (!value || used[value.from]) continue;
    const isMeasured = is(value.to, "unit", "units", "places", "times", "spaces", "squares", "to") && !is(value.to, "to");
    if (!isLed && !isMeasured) continue;
    if (isLed && is(i, "times") && i > 0) continue;
    result.amount = value.readings;
    claim(isLed ? i : value.from, isMeasured ? value.to + 1 : value.to);
  }
  forget();

  // ------------------------------------------------------ things pointed at

  const pointed = (pattern: RegExp, make: (m: RegExpExecArray) => Target | null): boolean => {
    if (result.ref) return false;
    for (const m of text.matchAll(new RegExp(pattern.source, "gi"))) {
      const from = words.findIndex((w) => w.at >= m.index);
      const to = words.findLastIndex((w) => w.end <= m.index + m[0].length) + 1;
      if (from < 0 || used.slice(from, to).includes(true)) continue;
      const target = make(m as RegExpExecArray);
      if (!target) continue;
      result.ref = target;
      claim(from, to);
      return true;
    }
    return false;
  };
  const NOUN = "(?:equation|expression|function|result|answer|line|one|curve|graph|plot|formula|quadratic|polynomial|matrix|vector|term|table)";
  const PLACE = "(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|1st|2nd|3rd|4th|5th)";
  const nth = new RegExp(`\\b(?:the )?(?:${PLACE}|(last|latest|newest|most recent|final)) ${NOUN}\\b`, "i").exec(text);
  if (nth) result.nth = nth[1] ? count(nth[1].toLowerCase()) : "last";
  pointed(/\b(?:the )?original(?: (?:expression|function|equation|one|version|curve|graph))?(?= and\b)/, () => null);
  pointed(new RegExp(`\\b(?:the )?${PLACE} ${NOUN}\\b`), (m) => ({ ref: "nth", n: count(m[1]!.toLowerCase())!, ...(/(?:curve|graph|plot|function|line|one)$/i.test(m[0]) ? { of: "curve" as const } : {}) }));
  pointed(new RegExp(`\\b(?:the )?(?:last|latest|most recent) ${NOUN}\\b`), () => ({ ref: "last" }));
  pointed(new RegExp(`\\b(?:the )?(?:previous|preceding|earlier|prior) ${NOUN}\\b|\\b(?:the )?${NOUN} (?:above|before)\\b(?! (?:the|this|that|x|y|\\d))`), () => ({ ref: "previous" }));
  pointed(new RegExp(`\\b(?:equation|expression|line|function) (one|two|three|four|five|six|seven|eight|nine|ten|\\d+|[f-hA-Z])\\b(?! (?:of|is|equals|=|\\())`), (m) => (/^(?:x|y|[a-eijk-z])$/.test(m[1]!) ? null : { ref: "named", name: String(count(m[1]!.toLowerCase()) ?? m[1]!.toLowerCase()) }));
  // "How does the first compare with the second", "where does one cross the other"
  if (pointed(/\b(?:the first|one)\b(?=.*\bthe (?:second|other)\b)/, () => ({ ref: "all" }))) {
    const other = words.findIndex((w, i) => i > 0 && is(i, "second", "other") && is(i - 1, "the"));
    claim(other - 1, other + 1);
  }
  pointed(new RegExp(`\\b(?:both(?: of (?:them|these|those))?|(?:these|those|the)(?: last)? two|them both|each other|the pair)(?: (?:of )?(?:functions|expressions|equations|graphs|curves|lines|answers|results|of them))?\\b|\\bthese (?:functions|curves|graphs|equations|lines|expressions)\\b|\\bthe (?:functions|curves|graphs|two lines)\\b`), () => ({ ref: "all" }));

  // --------------------------------------------------- the mathematics left

  for (let i = 0; i < words.length; ) {
    if (used[i] || strong[i]) { i += 1; continue; }
    const t = token(i);
    // "A" and "I" are words more often than letters, and a lone one is never the subject.
    const isArticle = (is(i, "a", "i") && (token(i + 1)?.kind !== "op" || strong[i + 1]) && !is(i + 1, "cross", "dot") || (is(i, "one") && is(i - 1, "which", "this", "that", "the", "each", "another", "other", "any", "every", "either", "what", "new", "no"))) && !(i + 1 >= words.length && spansOf().length === 0);
    const span = !t || isArticle || (t.kind === "op" && ["the", "of", "and", "or", "is", "to", "from", "as", "by", "if", "Equal", "comma", "all", "close", "To"].includes(t.op)) ? null : mathsAt(i);
    if (!span) { i += 1; continue; }
    // "y = x and y = 2x" is two things.
    const [best] = span.readings;
    if (headOf(best!.json) === "And" && (argsOf(best!.json).every(isRelation) || argsOf(best!.json).every((x) => numberOf(x) !== null))) {
      const cut = words.findIndex((w, k) => k > i && k < span.to && (w.text === "and" || w.text === ","));
      const first = cut > 0 ? parse(i, cut) : null;
      if (first) {
        result.spans.push({ from: i, to: cut, readings: first, text: text.slice(words[i]!.at, words[cut - 1]!.end) });
        claim(i, cut + 1);
        i = cut + 1;
        forget();
        continue;
      }
    }
    result.spans.push(span);
    claim(span.from, span.to);
    i = span.to;
  }
  function spansOf() { return result.spans; }

  // Numbers listed one after another.
  const numbers = result.spans.filter((s) => numberOf(s.readings[0]!.json) !== null);
  if (numbers.length > 0) {
    let list: Span[] = [];
    const lists: Span[][] = [list];
    for (const span of numbers) {
      const last = list.at(-1);
      const between = last ? text.slice(words[last.to - 1]!.end, words[span.from]!.at).trim() : "";
      if (last && !/^(?:,|;|&|and|, ?and|)$/i.test(between)) lists.push((list = []));
      list.push(span);
    }
    result.lists = lists.map((each) => each.map((s) => s.readings[0]!));
    result.listed = lists.map((each) => each.map((s) => ({ ...s, before: text.slice(0, words[s.from]!.at) })));
  }

  // "When this is zero" asks where it vanishes. The nought isn't something to work on.
  result.spans = result.spans.filter((span) => {
    const before = words[span.from - 1]?.text ?? "";
    if (span.readings[0]!.json !== 0 || !/^(?:is|equal|equals|to|makes?|gives?|gets?|becomes?|be|=|gradient|slope|derivative|rate|hits?|reach(?:es)?|it|this|that|function|expression|curve|zero|being)$/.test(before)) return true;
    ideas.push({ from: span.from, to: span.to, concepts: ["zero"] });
    strong.fill(true, span.from, span.to);
    return false;
  });

  // Words that could have been mathematics but weren't.
  for (const idea of later) if (!used.slice(idea.from, idea.to).includes(true)) { ideas.push(idea); strong.fill(true, idea.from, idea.to); }
  ideas.sort((a, b) => a.from - b.from);
  for (const [i, word] of words.entries()) {
    if (used[i] || strong[i] || !/^[a-z]/.test(word.text) || isQuiet(word.text) || (word.text.length === 1)) continue;
    const t = token(i);
    if (t && t.kind === "op" && ["the", "of", "and", "or", "is", "to", "from", "as", "by", "if", "all", "Equal", "sub", "over"].includes(t.op)) continue;
    result.unknown.push(word.text);
  }
  result.broken = brokenIn();
  return result;

  /** Looks for signs that belong to no mathematics that was read, as in "x^^2" and "y = sin(". */
  function brokenIn(): Annotated["broken"] {
    const isSign = (i: number) => i >= 0 && i < words.length && !used[i] && !strong[i] && /^[-+*/^=<>()[\]{}]$/.test(words[i]!.text);
    const isApart = (i: number) => i === 0 || words[i]!.at > words[i - 1]!.end;
    const left = words.flatMap((_, i) => (isSign(i) ? [i] : []));
    // A dash between words is punctuation, and so are brackets round a remark.
    const open: number[] = [];
    const remarks = new Set<number>();
    for (const i of left) {
      if (words[i]!.text === "(") open.push(i);
      else if (words[i]!.text === ")") {
        const from = open.pop();
        if (from !== undefined && isApart(from)) remarks.add(from).add(i);
      }
    }
    const stray = left.find((i) => !remarks.has(i) && (words[i]!.text !== "-" || isSign(i - 1) || isSign(i + 1) || i === words.length - 1));
    if (stray === undefined) return null;

    const spanAt = (i: number) => result.spans.find((s) => s.from <= i && i < s.to);
    const isPart = (i: number): boolean => {
      if (i < 0 || i >= words.length || strong[i]) return false;
      if (isSign(i) || spanAt(i)) return true;
      const t = token(i);
      return !used[i] && ((t !== undefined && t.kind !== "pause" && isMaths(t)) || (words[i + 1]?.text === "(" && !isApart(i + 1)));
    };
    let [from, to] = [stray, stray + 1];
    while (isPart(from - 1)) from = spanAt(from - 1)?.from ?? from - 1;
    while (isPart(to)) to = spanAt(to)?.to ?? to + 1;
    const written = text.slice(words[from]!.at, words[to - 1]!.end);
    const name = words.slice(from, to).find((w, k) => {
      const t = token(from + k);
      return result.unknown.includes(w.text) && !(t && isMaths(t)) && words[from + k + 1]?.text === "(";
    });
    if (name) return { text: written, why: "unknown-function", name: name.text };
    const depth = [...written].reduce((d, c) => (d < 0 ? d : c === "(" ? d + 1 : c === ")" ? d - 1 : d), 0);
    return { text: written, why: depth > 0 ? "unclosed" : depth < 0 ? "unopened" : /[-+*/^=<>]$/.test(written) ? "unfinished" : "misplaced" };
  }
}
/** How far along a point such as (1, 1) is. */
export const along = (json: MathJson): MathJson | null => {
  const inner: MathJson = headOf(json) === "Delimiter" ? argsOf(json)[0]! : json;
  return headOf(inner) === "Sequence" && argsOf(inner).length === 2 ? argsOf(inner)[0]! : null;
};
const alongOf = (reading: Reading): Reading => {
  const x = along(reading.json);
  const latex = /^(?:\\left)?\((.+?),/.exec(reading.latex)?.[1];
  return x !== null && latex ? { ...reading, json: x, latex } : reading;
};
