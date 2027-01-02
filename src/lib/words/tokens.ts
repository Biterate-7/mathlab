import { timesSigns, type Piece } from "@/lib/math/times-sign";
import { notationIn } from "@/lib/notation/registry";

/**
 * Turns words and symbols into tokens the grammar understands. People write the
 * same thing in many ways ("x squared", "x²", "X-squared", "3x"), and all of them
 * have to come out alike.
 */
export type Token = { at: number; end: number } & (
  | { kind: "num"; value: number }
  /** `third`, as a power or a place, and `thirds`, only as a fraction. */
  | { kind: "ord"; n: number; isFraction: boolean }
  | { kind: "id"; name: string }
  | { kind: "op"; op: string }
  | { kind: "fn"; head: string }
  | { kind: "pause" }
  | { kind: "word"; word: string }
);

const UNITS = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
const ORDINALS = "first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth".split(" ");
const FRACTIONS: Record<string, number> = { half: 2, halves: 2, quarter: 4, quarters: 4, hundredth: 100, hundredths: 100 };

const numberWord = (word: string): number | null => {
  const unit = UNITS.indexOf(word);
  if (unit >= 0) return unit;
  const ten = TENS.indexOf(word);
  return ten >= 0 ? (ten + 2) * 10 : null;
};

const GREEK = new Set("alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi rho sigma tau phi chi psi omega".split(" "));

/** Phrases that mean one thing. Longer ones are tried first. */
const PHRASES: [string, string][] = Object.entries({
  plus: "plus|added to|add|increased by|more than",
  minus: "minus|take away|subtract|negative|decreased by|reduced by",
  /** The other way round: "3 subtracted from x" is x − 3. */
  minusfrom: "subtracted from|taken away from|taken from|minused from",
  pm: "plus or minus|plus minus|plus/minus",
  times: "times|multiplied by|multiply by|time|lots of|times by|timesed by|multiplied with",
  dot: "dot",
  cross: "cross",
  over: "over|divided by|upon|divide by",
  allover: "all over|everything over|all divided by|the whole thing over|whole over",
  Equal: "is equal to|are equal to|equals to|equal to|equals|equal|is the same as",
  is: "is",
  NotEqual: "is not equal to|not equal to|does not equal|doesn't equal|isn't equal to",
  LessEqual: "is less than or equal to|less than or equal to|is at most",
  GreaterEqual: "is greater than or equal to|greater than or equal to|is at least|is more than or equal to",
  Less: "is less than|less than|is smaller than|is under|is below",
  Greater: "is greater than|greater than|is more than|is bigger than|is larger than|exceeds|is above|bigger than",
  Approx: "is approximately equal to|approximately equal to|is approximately|approximately equals|is roughly",
  Element: "is an element of|is a member of|belongs to|is in|element of",
  Subset: "is a subset of|subset of",
  To: "approaches|tends to|goes to|tends towards",
  union: "union",
  intersection: "intersection|intersect|intersected with",
  squared: "squared|square|to the power of two|to the power 2|to the power of 2",
  cubed: "cubed|cube",
  power: "to the power of|to the power|raised to the power of|raised to the power|raised to the|raised to|to the|the power of",
  allpower: "all to the power of|all raised to the power of|all raised to|all to the|whole to the power of",
  allsquared: "all squared|whole squared|the whole squared|the whole thing squared|everything squared|in brackets squared|in brackets all squared|in parentheses squared|bracket squared",
  allcubed: "all cubed|whole cubed|the whole cubed|the whole thing cubed|everything cubed|in brackets cubed|in brackets all cubed|in parentheses cubed|bracket cubed",
  inbrackets: "in brackets|in a bracket|in parentheses|inside brackets",
  open: "open brackets|open bracket|open parenthesis|open parentheses|open paren|left bracket|left parenthesis|left paren|opening bracket|open the bracket|bracket",
  close: "close brackets|close bracket|closed bracket|closed brackets|close parenthesis|close parentheses|closed parenthesis|closed parentheses|close paren|right bracket|right parenthesis|right paren|closing bracket|close the bracket|end bracket",
  quantity: "the quantity|quantity|all of|the whole of|the whole thing",
  twice: "twice|double|two times as much as|two lots of",
  thrice: "triple|treble|thrice|three lots of",
  doubled: "doubled",
  tripled: "tripled|trebled",
  halved: "halved",
  difference: "difference between|difference of|the difference between|the difference of",
  quotient: "quotient of|the quotient of|ratio of|the ratio of|quotient between",
  reciprocal: "reciprocal of|the reciprocal of|one divided by all of",
  squareof: "square of|the square of|a square of",
  cubeof: "cube of|the cube of|a cube of",
  between: "is between|lies between|is strictly between|lies strictly between|is in between",
  endquantity: "close quantity|end quantity|end root|end fraction",
  openset: "open curly bracket|open curly brackets|open brace|the set containing|the set of",
  closeset: "close curly bracket|close curly brackets|close brace",
  sqrt: "square root of|square root|squared root of|square route of|route|root",
  cbrt: "cube root of|cube root|cubed root of",
  rootof: "root of",
  nthroot: "nth root of",
  logbase: "log to the base of|log to the base|logarithm to the base|log base|logarithm base|logarithm with base|log with base",
  absof: "absolute value of|the modulus of|modulus of|magnitude of|mod of|mod",
  factorial: "factorial",
  prime: "prime|dash|dashed",
  doubleprime: "double prime|double dash",
  inverse: "inverse|to the minus one of",
  integral: "integral|indefinite integral|definite integral|antiderivative",
  derivative: "derivative|first derivative|differential",
  secondderivative: "second derivative",
  thirdderivative: "third derivative",
  partial: "partial derivative",
  limit: "limit",
  sum: "sum|summation",
  prod: "product",
  wrt: "with respect to|with respects to|in respect to",
  det: "determinant",
  matrix: "matrix",
  vector: "vector",
  hat: "hat",
  sub: "subscript|sub",
  choose: "choose",
  composed: "composed with|composition",
  percent: "percent|per cent",
  degrees: "degrees|degree",
  comma: "comma",
  or: "or",
  and: "and",
  if: "if|when|for|where",
  otherwise: "otherwise",
  from: "from",
  to: "to",
  of: "of",
  as: "as",
  by: "by",
  the: "the",
  all: "all",
  interval: "interval|closed interval",
  openinterval: "open interval",
  point: "point|coordinates",
}).flatMap(([op, phrases]) => phrases.split("|").map((p): [string, string] => [p, op]));

const FUNCTIONS: [string, string][] = Object.entries({
  Arcsin: "inverse sine|inverse sin|sine inverse|arc sine|arcsine|arcsin|sine to the minus one|sin inverse",
  Arccos: "inverse cosine|inverse cos|cosine inverse|cos inverse|arc cosine|arccosine|arccos|arc cos",
  Arctan: "inverse tangent|inverse tan|tangent inverse|tan inverse|arc tangent|arctangent|arctan|arc tan",
  Sinh: "hyperbolic sine|sinh", Cosh: "hyperbolic cosine|cosh", Tanh: "hyperbolic tangent|tanh",
  Sin: "sine|sin", Cos: "cosine|cos", Tan: "tangent|tan",
  Sec: "secant|sec", Csc: "cosecant|cosec|csc", Cot: "cotangent|cot",
  Ln: "natural logarithm|natural log|ln|l n", Log: "logarithm|log",
  // Written by TYPED, since these are words more often than functions.
  Argument: "argumentof", Real: "realpartof", Imaginary: "imaginarypartof",
}).flatMap(([head, phrases]) => phrases.split("|").map((p): [string, string] => [p, head]));

const CONSTANTS: [string, string][] = [
  ["pi", "Pi"], ["infinity", "PositiveInfinity"], ["positive infinity", "PositiveInfinity"], ["the empty set", "EmptySet"], ["empty set", "EmptySet"],
  ["the real numbers", "RealNumbers"], ["real numbers", "RealNumbers"], ["the reals", "RealNumbers"], ["the integers", "Integers"], ["integers", "Integers"],
  ["the natural numbers", "NaturalNumbers"], ["the rational numbers", "RationalNumbers"], ["the complex numbers", "ComplexNumbers"],
];

type Entry = { words: string[]; make: (at: number, end: number) => Token };
const TABLE = new Map<string, Entry[]>();
const add = (phrase: string, make: Entry["make"]) => {
  const words = phrase.split(" ");
  const list = TABLE.get(words[0]!) ?? [];
  list.push({ words, make });
  list.sort((a, b) => b.words.length - a.words.length);
  TABLE.set(words[0]!, list);
};
for (const [phrase, op] of PHRASES) add(phrase, (at, end) => ({ kind: "op", op, at, end }));
for (const [phrase, head] of FUNCTIONS) add(phrase, (at, end) => ({ kind: "fn", head, at, end }));
for (const [phrase, name] of CONSTANTS) add(phrase, (at, end) => ({ kind: "id", name, at, end }));

/**
 * Ordinary words often written for mathematical ones that sound the same. They
 * are only believed where the surrounding words leave no other sense, which the
 * grammar decides by asking for `meantBy`.
 */
const LOOKALIKES: Record<string, { kind: "id"; name: string } | { kind: "fn"; head: string }> = {
  ex: { kind: "id", name: "x" }, zed: { kind: "id", name: "z" }, zee: { kind: "id", name: "z" }, pie: { kind: "id", name: "Pi" }, sign: { kind: "fn", head: "Sin" }, cosign: { kind: "fn", head: "Cos" },
};
export const meantBy = (token: Token | undefined) => (token?.kind === "word" ? (LOOKALIKES[token.word] ?? null) : null);

/** Misspellings put right before anything else, since no other sense is possible in a notebook. */
const REPAIRS: [RegExp, string][] = [
  [/\bdifferenciate\b/gi, "differentiate"], [/\bintergra(l|te)\b/gi, "integra$1"], [/\bco[ -]?sine\b/gi, "cosine"], [/\bsquare route\b/gi, "square root"],
  [/\b(\d*[a-z])(squared|cubed)\b/gi, "$1 $2"], [/\bsq(?:au?|a?u)re?(d?)\b(?<!square|squared)/gi, "square$1"], [/\b(?:sqa?u?r+e?d|squard|squaered|sqaurred|squred|squear?ed)\b/gi, "squared"], [/\b(?:cubbed|cudbed|cube?dd|qubed)\b/gi, "cubed"],
  [/\b(?:devided|divded|dividied|divied|devided) by\b/gi, "divided by"], [/\b(?:mul?tip?l?ied|mutliplied|multipled|multiplyed) by\b/gi, "multiplied by"], [/\bminuss?\b(?<!minus)/gi, "minus"], [/\bplu?ss\b/gi, "plus"], [/\bequls\b|\beqauls\b|\bequels\b/gi, "equals"],
];

/** How functions, powers and matrices are typed on a computer. */
const TYPED: [RegExp, string][] = [
  // Only in an equation, such as arg(z) = π/4. "Find arg z" asks for it to be worked out.
  [/\barg(?=\s?(?:\(|z\b)[^=]*=)/gi, " argumentof "], [/\bre(?=\s?(?:\(|z\b)[^=]*=)/gi, " realpartof "], [/\bim(?=\s?(?:\(|z\b)[^=]*=)/gi, " imaginarypartof "],
  [/\*\*/g, "^"], [/\bsqrt\b/gi, " square root of "], [/\bcbrt\b/gi, " cube root of "], [/\babs ?\(([^()|]*)\)/gi, " |$1| "], [/\babs(?= ?\()/gi, " absolute value of "], [/\bexp ?\(/gi, " e^("],
  [/\ba(sin|cos|tan)(?= ?\()/gi, "arc$1"], [/\blog(?:_\{?|)(\d+)\}? ?(?=\(|[a-z]\b)/gi, " log base $1 of "], [/\b(sin|cos|tan|sec|cot|ln|log)(x|theta)\b/gi, "$1 $2"], [/\bint (?=.*\bd ?[a-z]\b)/gi, " integral of "],
  [/\[\s*\[([^[\]]+)\]\s*[,;]\s*\[([^[\]]+)\]\s*(?:[,;]\s*\[([^[\]]+)\]\s*)?\]/g, " matrix $1; $2; $3 "], [/\[\s*([^[\];]+(?:;[^[\];]+)+)\]/g, " matrix $1 "], [/(\bmatrix [^;]+;[^;]+); (?=\s|$)/g, "$1 "],
  [/<\s*([^<>=,]+(?:,[^<>=,]+)+)>/g, "($1)"],
];
/** Every Greek letter, by its name. */
const GREEK_LETTERS = notationIn("greek").flatMap(({ char, commands }): [RegExp, string][] => {
  const name = commands[0]?.replace(/^var/, "") ?? "";
  return GREEK.has(name.toLowerCase()) ? [[new RegExp(char, "g"), name === name.toLowerCase() ? ` ${name} ` : ` capital ${name.toLowerCase()} `]] : [];
});
const SYMBOLS: [RegExp, string][] = [
  ...GREEK_LETTERS, [/∪/g, " union "], [/∩/g, " intersection "], [/∈/g, " is an element of "], [/⊂/g, " subset of "], [/→/g, " approaches "], [/∅/g, " the empty set "], [/ℝ/g, " the real numbers "], [/ℤ/g, " the integers "],
  [/²/g, " squared "], [/³/g, " cubed "], [/⁴/g, " to the 4 "], [/[−–—]/g, "-"], [/×|·|⋅|\*/g, " times "], [/÷/g, " divided by "], [/√/g, " square root of "],
  [/π/g, " pi "], [/θ/g, " theta "], [/∞/g, " infinity "], [/≤|<=/g, " less than or equal to "], [/≥|>=/g, " greater than or equal to "], [/≠|!=/g, " not equal to "],
  [/≈/g, " approximately equal to "], [/±|\+\/-/g, " plus or minus "], [/∫/g, " integral of "], [/½/g, " 1/2 "], [/¼/g, " 1/4 "], [/¾/g, " 3/4 "], [/[’‘`]/g, "'"],
];

const NAMED = /^(?:arc|a)?(?:sin|cos|tan|sec|csc|cosec|cot)h?$|^(?:ln|log|exp|sqrt|cbrt|abs|lim|det|int|pi|d[xyt]|dy|nth|mod)$/i;
/** Two letters that are usually a word, and are only letters where a word couldn't stand. */
const SHORT_WORD = /^(?:a[nmst]|as|at|be|by|do|go|he|i[fnst]|it|me|my|no|o[nrf]|so|to|up|us|we)$/;
const UNIT = /^(?:cm|mm|km|kg|mg|ml|hz|ms|kn|ft|lb|oz)$/i;
/** "V =" or "PV =", where nothing before it belongs to the mathematics. "KE" is a name rather than K times E. */
const FORMULA = /(?<![A-Za-z\d'’(^])(?<!\bcapital )(?<!(?:^|[^A-Za-z])[A-Za-z] )(?<![\d)+\-*/^=] ?)((?:[A-Za-z](?:\^?\d|[²³])?|(?!KE|PE|EP|EK)[A-Z]{2}) ?= ?)(?=[^=])([^=:?!,;]*)/g;

/** Whether two letters or more in a formula are a word: "at" is one in "2x at 3", and isn't in "u + at". */
function isWordAmong(parts: string[], i: number, before: string): boolean {
  const part = parts[i]!;
  if (SHORT_WORD.test(part)) {
    const next = parts.slice(i + 1).find((p) => p.trim() !== "") ?? "";
    const isTouching = /\d/.test(before) && parts[i - 1] === before;
    return !(/[=+\-*/(^]/.test(before) || isTouching || (/\d/.test(before) && /^[+\-*/^)²³]/.test(next)));
  }
  return part.length > 4 || (part.length > 2 && /[aeiou]/.test(part)) || (UNIT.test(part) && /\d/.test(before)) || numberWord(part.toLowerCase()) !== null;
}

/** "F = ma" and "v = u + at": in a formula, letters side by side are multiplied, and a capital is another letter. */
function lettersApart(written: string): string {
  return written.replace(FORMULA, (formula, left: string, right: string) => {
    const parts = right.match(/[A-Za-z]+|\d+(?:\.\d+)?|\s+|./g) ?? [];
    let [made, end, before] = ["", 0, "="];
    for (const [i, part] of parts.entries()) {
      const isLetters = /^[A-Za-z]/.test(part);
      const isSplit = isLetters && part.length > 1 && !NAMED.test(part) && !GREEK.has(part.toLowerCase());
      if (part.trim() !== "" && (isLetters ? isSplit && isWordAmong(parts, i, before) : !/^(?:[\d.]+|[+\-*/^()²³√½¼])$/.test(part))) break;
      made += isSplit ? [...part].join(" ") : part;
      if (part.trim() === "") continue;
      before = part;
      end = made.length;
    }
    made = made.slice(0, end);
    if (!/[A-Za-z]/.test(made)) return formula;
    const rest = right.slice(lengthOf(right, made));
    const start = left.replace(/^([A-Z])([A-Z])/, "$1 $2");
    // A phone makes the first letter of anything a capital, and x, y and z are never meant as one.
    const letters = `${start} ${made}`.match(/(?<![A-Za-z])[A-Za-z](?![A-Za-z])/g) ?? [];
    const isCased = letters.some((c) => /[A-W]/.test(c)) && (letters.length > 2 || letters.slice(1).some((c) => /[A-Z]/.test(c)));
    const cased = (text: string) => (isCased ? text.replace(/(?<![A-Za-z])[A-Z](?![A-Za-z])/g, (c) => ` capital ${c} `) : text);
    return `${cased(start)}${cased(made)}${rest === "" || rest.startsWith(" ") ? "" : " "}${rest}`;
  });
}
/** How much of a text is used up by another that only has more spaces in it. */
function lengthOf(text: string, spaced: string): number {
  const wanted = spaced.replace(/\s/g, "").length;
  let at = 0;
  for (let seen = 0; seen < wanted; at += 1) if (!/\s/.test(text[at]!)) seen += 1;
  return at;
}

/** The words with misspellings put right and symbols turned into plain words. Positions in tokens refer to this. */
export function tidy(written: string): string {
  let text = lettersApart(written);
  for (const [pattern, meant] of REPAIRS) text = text.replace(pattern, meant);
  for (const [pattern, words] of TYPED) text = text.replace(pattern, words);
  for (const [pattern, words] of SYMBOLS) text = text.replace(pattern, words);
  return text
    .replace(/(\d),(?=\d{3}\b)/g, "$1")
    // "x-squared" and "twenty-one" are joined words, "x-3" is a subtraction.
    .replace(/([a-z\d])-(?=[a-z]{2,})/gi, "$1 ")
    .replace(/([a-z]{2,})-(?=[a-z\d])/gi, "$1 ")
    .replace(/\s+/g, " ")
    .trim();
}
/** How many words had to be guessed at. */
export const repairsIn = (written: string): number => REPAIRS.reduce((n, [pattern]) => n + (written.match(pattern)?.length ?? 0), 0);

const PUNCTUATION: Record<string, string> = {
  "+": "plus", "-": "minus", "/": "over", "^": "power", "=": "Equal", "<": "Less", ">": "Greater", "(": "open", ")": "close", "[": "open", "]": "close",
  "{": "openset", "}": "closeset", "|": "bar", "!": "factorial", "%": "percent", "°": "degrees", "'": "prime", _: "sub",
};
const LEXEME = /\d+(?:\.\d+)?|\.\d+|[a-z]+(?:'[a-z]+)?|[^\sa-z\d]/gi;
/** Short words that are letters side by side and not English. */
const LETTERS = /^(?:d[a-z]|d[a-z]d[a-z]|ax|[a-z]d[a-z]|x[yz]|yz|xyz|[abc][bcxy]|abc|ac|mx|nx|kx|nk|rt|pq|rs|mn|mc|mg|gh|ut|vt|ir)$/;
const NOT_LETTERS = new Set(["do", "by", "add", "id", "ad", "dr"]);

/** `isNegative` takes the x of "5 x -4" for a times sign, which it may be. */
export const tokenise = (text: string, isNegative = false): Token[] => withTimes(tokensIn(text), text, isNegative);

function tokensIn(text: string): Token[] {
  const lexemes = [...text.matchAll(LEXEME)].map((m) => ({ raw: m[0], word: m[0].toLowerCase(), at: m.index, end: m.index + m[0].length }));
  const tokens: Token[] = [];
  let i = 0;

  /** Reads "two hundred and five point three" from words. */
  const numberInWords = (): Token | null => {
    const from = i;
    let total = 0;
    let part: number | null = null;
    let tens = false;
    for (; i < lexemes.length; i += 1) {
      const { word } = lexemes[i]!;
      const value = numberWord(word);
      if (value !== null) {
        if (part === null) part = value;
        else if (tens && value > 0 && value < 10) part += value;
        else if (part % 100 === 0 && part > 0 && value < 100) part += value;
        else break;
        tens = value >= 20;
      } else if (word === "hundred" && part !== null && part < 100) {
        part *= 100;
        tens = false;
      } else if ((word === "thousand" || word === "million") && part !== null) {
        total += part * (word === "thousand" ? 1e3 : 1e6);
        part = 0;
        tens = false;
      } else if (word === "and" && part !== null && part >= 100 && numberWord(lexemes[i + 1]?.word ?? "") !== null) {
        continue;
      } else break;
    }
    if (part === null) return null;
    let value = total + part;
    if (lexemes[i]?.word === "point" && (numberWord(lexemes[i + 1]?.word ?? "") !== null || /^\d+$/.test(lexemes[i + 1]?.word ?? ""))) {
      let digits = "";
      for (i += 1; i < lexemes.length; i += 1) {
        const digit = numberWord(lexemes[i]!.word);
        if (digit !== null && digit < 10) digits += digit;
        else if (/^\d+$/.test(lexemes[i]!.word)) digits += lexemes[i]!.word;
        else break;
      }
      value = Number(`${value}.${digits}`);
    }
    return { kind: "num", value, at: lexemes[from]!.at, end: lexemes[i - 1]!.end };
  };

  while (i < lexemes.length) {
    const { raw, word, at, end } = lexemes[i]!;
    const next = lexemes[i + 1];
    if (/^[\d.]*\d$/.test(word)) {
      i += 1;
      const suffix = next && next.at === end && /^(st|nd|rd|th)$/.test(next.word);
      if (suffix) i += 1;
      let value = Number(word);
      // "3 point 5"
      if (!suffix && next?.word === "point" && /^\d+$/.test(lexemes[i + 1]?.word ?? "")) {
        value = Number(`${word}.${lexemes[i + 1]!.word}`);
        i += 2;
      }
      tokens.push(suffix ? { kind: "ord", n: value, isFraction: false, at, end: next.end } : { kind: "num", value, at, end: lexemes[i - 1]!.end });
      continue;
    }
    if (raw === "," || raw === ";" || raw === ":" || raw === "." || raw === "?" || (raw === "…")) {
      if (tokens.at(-1)?.kind !== "pause") tokens.push({ kind: "pause", at, end });
      i += 1;
      continue;
    }
    if (!/[a-z]/.test(word)) {
      const op = PUNCTUATION[raw];
      // At the end of a sentence it is only emphasis.
      if (raw === "!" && !next && !/[a-z\d)]!$/i.test(text.slice(0, end))) { i += 1; continue; }
      tokens.push(op ? { kind: "op", op, at, end } : { kind: "word", word, at, end });
      i += 1;
      continue;
    }
    const number = numberInWords();
    if (number) { tokens.push(number); continue; }

    if ((word === "capital" || word === "big" || word === "uppercase") && next && /^[a-z]$/.test(next.word)) {
      tokens.push({ kind: "id", name: next.word.toUpperCase(), at, end: next.end });
      i += 2;
      continue;
    }
    if (word === "capital" && next && GREEK.has(next.word)) {
      tokens.push({ kind: "id", name: next.word.replace(/^./, (c) => c.toUpperCase()), at, end: next.end });
      i += 2;
      continue;
    }
    // "a half" and "a third" are fractions, any other "a" may be the letter.
    if ((word === "a" || word === "an") && next && (next.word in FRACTIONS || ORDINALS.slice(2).includes(next.word))) {
      tokens.push({ kind: "num", value: 1, at, end });
      i += 1;
      continue;
    }
    const entry = TABLE.get(word)?.find(({ words }) => words.every((w, k) => lexemes[i + k]?.word === w));
    if (entry) {
      i += entry.words.length;
      tokens.push(entry.make(at, lexemes[i - 1]!.end));
      continue;
    }
    i += 1;
    const ordinal = ORDINALS.indexOf(word);
    const plural = ORDINALS.indexOf(word.replace(/s$/, ""));
    if (ordinal >= 0) tokens.push({ kind: "ord", n: ordinal + 1, isFraction: false, at, end });
    else if (word in FRACTIONS) tokens.push({ kind: "ord", n: FRACTIONS[word]!, isFraction: true, at, end });
    else if (plural >= 2) tokens.push({ kind: "ord", n: plural + 1, isFraction: true, at, end });
    else if (word === "nth") tokens.push({ kind: "word", word, at, end });
    else if (word === "nought" || word === "naught") tokens.push({ kind: "num", value: 0, at, end });
    else if (GREEK.has(word)) tokens.push({ kind: "id", name: word, at, end });
    else if (/^[a-z]$/.test(word)) tokens.push({ kind: "id", name: raw !== word && /[A-Z]/.test(raw) && isFormal(tokens.at(-1)) ? raw : word, at, end });
    else if (LETTERS.test(word) && !NOT_LETTERS.has(word)) for (const [k, c] of [...word].entries()) tokens.push({ kind: "id", name: c, at: at + k, end: at + k + 1 });
    else tokens.push({ kind: "word", word, at, end });
  }
  return tokens;
}

// ---------------------------------------------------------- multiplication

const isOp = (token: Token | undefined, ...ops: string[]): boolean => token?.kind === "op" && ops.includes(token.op);
/** What can come after a value and still be part of it. */
const RAISED = ["squared", "cubed", "allsquared", "allcubed", "factorial", "percent", "degrees", "prime", "doubleprime", "inverse", "doubled", "tripled", "halved", "inbrackets", "endquantity", "bar"];
const endsValue = (token: Token | undefined): boolean => token?.kind === "num" || token?.kind === "id" || (token?.kind === "ord" && token.isFraction) || isOp(token, "close", ...RAISED);
const STARTS = [
  "open", "minus", "sqrt", "cbrt", "nthroot", "rootof", "logbase", "absof", "bar", "quantity", "twice", "thrice", "squareof", "cubeof", "reciprocal", "difference", "quotient",
  "integral", "derivative", "secondderivative", "thirdderivative", "limit", "sum", "prod", "det", "matrix", "vector",
];
const startsValue = (token: Token | undefined): boolean => token?.kind === "num" || token?.kind === "id" || token?.kind === "fn" || isOp(token, ...STARTS);

/** What is done to something to make something else of it: "divide 12 into 3", "turn x² into x³", "put 2 into x²". */
const MADE_INTO = /^(?:divid\w*|split\w*|chang\w*|turn\w*|convert\w*|transform\w*|substitut\w*|sub|put\w*|plug\w*|insert\w*|feed|fed|enter\w*|go|goes|going|went|broken?|break\w*|cut\w*|partition\w*|separat\w*|group\w*|shar(?:e|es|ed|ing)|swap\w*|switch\w*|replac\w*|mak(?:e|es|ing)|made|rewrit\w*|rewrote|express\w*|recast|decompos\w*|resolv\w*|factor\w*|rearrang\w*|combin\w*|collect\w*|translat\w*|fit|fits|fold\w*|morph\w*|reduc\w*|slic\w*|chop\w*|zoom\w*|stick|pop|throw|arrang\w*|sort\w*)$/;
/** Words that may follow a product. Any other names what there are so many of: "12 into 3 groups". */
const FOLLOWS = new Set(["into", "then", "please", "gives", "give", "giving", "makes", "itself", "inclusive", "with", "using", "positive", "power"]);

/**
 * "Into" as it is said in sums: "5 into 4" is twenty. It is an ordinary word
 * too, so it only counts between two values, where nothing in the sentence is
 * being made into anything.
 */
function isTimes(tokens: Token[], i: number): boolean {
  if (!endsValue(tokens[i - 1])) return false;
  for (let k = i - 1; k >= 0 && tokens[k]!.kind !== "pause"; k -= 1) {
    const before = tokens[k]!;
    if (before.kind === "word" && MADE_INTO.test(before.word)) return false;
  }
  let next = i + 1;
  while (isOp(tokens[next], "the")) next += 1;
  const [first, after] = [tokens[next], tokens[next + 1]];
  // It may be about to be finished.
  if (first === undefined) return next === i + 1;
  if (first.kind === "word") return first.word === "itself" && next === i + 1;
  // "Into a 5" and "into a fraction", where "into a" alone is the letter.
  if (first.kind === "id" && first.name === "a" && after && (after.kind === "word" || after.kind === "num" || after.kind === "ord")) return false;
  if (first.kind === "num" && after?.kind === "word" && !FOLLOWS.has(after.word)) return false;
  return startsValue(first);
}

/** The tokens as `times-sign.ts` looks at them, to tell where x is a letter. */
function piecesOf(tokens: Token[]): Piece[] {
  const pieces: Piece[] = [];
  for (const [i, token] of tokens.entries()) {
    const [before, after] = [tokens[i - 1], tokens[i + 1]];
    const gap = before !== undefined && token.at > before.end;
    // What a number is for a power, or a subscript, belongs to what it is on.
    if ((token.kind === "num" || token.kind === "id") && isOp(before, "power", "sub")) pieces.push({ k: "raised", gap });
    else if (token.kind === "num") {
      // "Differentiate 3 x 2 times"
      const isCount = isOp(after, "times") && !startsValue(tokens[i + 2]);
      pieces.push(isCount ? { k: "other", gap } : { k: "number", value: token.value, gap });
    } else if (token.kind === "id") pieces.push(token.name === "x" ? { k: "x", at: i, gap } : { k: "letter", gap });
    else if (token.kind === "fn" || isOp(token, "sqrt", "cbrt", "logbase")) pieces.push({ k: "function", gap });
    else if (token.kind === "ord" && token.isFraction) pieces.push({ k: "group", gap });
    else pieces.push({ k: isOp(token, "open", "close") ? ((token as { op: "open" | "close" }).op) : isOp(token, ...RAISED, "power", "sub") ? "raised" : isOp(token, "minus") ? "minus" : "other", gap });
  }
  return pieces;
}

/** Makes one thing of every way to write a times sign: "into", and an x that isn't the letter. */
function withTimes(tokens: Token[], text: string, isNegative: boolean): Token[] {
  const times = ({ at, end }: Token): Token => ({ kind: "op", op: "times", at, end });
  const said = tokens.map((token, i) => (token.kind === "word" && token.word === "into" && isTimes(tokens, i) ? times(token) : token));
  if (!/x/i.test(text)) return said;
  // The entries of a matrix stand side by side without being multiplied.
  const entries = said.findIndex((token, i) => isOp(token, "matrix") && said[i + 1]?.kind !== "id");
  const signs = timesSigns([piecesOf(entries < 0 ? said : said.slice(0, entries))], { isNegative });
  // "A 2 x 2 matrix"
  const isSize = (i: number) => i === entries - 2 && said[i]?.kind === "id" && (said[i] as { name: string }).name === "x" && said[i - 1]?.kind === "num" && said[i + 1]?.kind === "num";
  return said.map((token, i) => (signs.has(i) || isSize(i) ? times(token) : token));
}

/** Words that belong to the sentence rather than to the mathematics beside them. */
const SENTENCE = new Set(["the", "of", "and", "or", "is", "to", "if", "as", "by", "all", "from", "point", "wrt", "comma", "otherwise"]);
export const isMaths = (token: Token): boolean => token.kind === "num" || token.kind === "id" || token.kind === "fn" || (token.kind === "op" && !SENTENCE.has(token.op));

/** Sentences start with a capital too, so one counts only where it is usual in mathematics. */
const isFormal = (before: Token | undefined): boolean =>
  before?.kind === "op" && ["union", "intersection", "matrix", "det", "Subset", "Element"].includes(before.op);
