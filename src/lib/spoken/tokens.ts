/**
 * Turns a transcript into tokens the grammar understands. Recognisers write
 * the same thing in many ways ("x squared", "x²", "X-squared", "3x"), and all of
 * them have to come out alike.
 */
export type Token = { at: number; end: number; /** Heard as something else and put right. */ repaired?: boolean } & (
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
  plus: "plus|added to|add",
  minus: "minus|take away|subtract|negative",
  pm: "plus or minus|plus minus|plus/minus",
  times: "times|multiplied by|multiply by|time",
  dot: "dot",
  cross: "cross",
  over: "over|divided by|upon",
  allover: "all over|everything over|all divided by|the whole thing over|whole over",
  Equal: "is equal to|are equal to|equals to|equal to|equals|equal|is the same as",
  is: "is",
  NotEqual: "is not equal to|not equal to|does not equal|doesn't equal|isn't equal to",
  LessEqual: "is less than or equal to|less than or equal to|is at most",
  GreaterEqual: "is greater than or equal to|greater than or equal to|is at least|is more than or equal to",
  Less: "is less than|less than|is smaller than",
  Greater: "is greater than|greater than|is more than|is bigger than",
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
  allsquared: "all squared|whole squared|the whole thing squared|everything squared",
  allcubed: "all cubed|whole cubed|the whole thing cubed|everything cubed",
  open: "open brackets|open bracket|open parenthesis|open parentheses|open paren|left bracket|left parenthesis|left paren|opening bracket|open the bracket|bracket",
  close: "close brackets|close bracket|closed bracket|closed brackets|close parenthesis|close parentheses|closed parenthesis|closed parentheses|close paren|right bracket|right parenthesis|right paren|closing bracket|close the bracket|end bracket",
  quantity: "the quantity|quantity",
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
 * Words recognisers write for mathematical ones. They are only believed where
 * the surrounding words leave no other sense, which the grammar decides by
 * asking for `heardAs`.
 */
const HOMOPHONES: Record<string, Pick<Extract<Token, { kind: "num" }>, "kind" | "value"> | { kind: "id"; name: string } | { kind: "fn"; head: string }> = {
  too: { kind: "num", value: 2 }, to: { kind: "num", value: 2 }, for: { kind: "num", value: 4 }, won: { kind: "num", value: 1 }, ate: { kind: "num", value: 8 }, free: { kind: "num", value: 3 },
  ex: { kind: "id", name: "x" }, eggs: { kind: "id", name: "x" }, axe: { kind: "id", name: "x" },
  why: { kind: "id", name: "y" }, wye: { kind: "id", name: "y" }, zed: { kind: "id", name: "z" }, zee: { kind: "id", name: "z" },
  see: { kind: "id", name: "c" }, sea: { kind: "id", name: "c" }, be: { kind: "id", name: "b" }, bee: { kind: "id", name: "b" }, are: { kind: "id", name: "r" },
  tea: { kind: "id", name: "t" }, tee: { kind: "id", name: "t" }, pie: { kind: "id", name: "Pi" }, em: { kind: "id", name: "m" }, en: { kind: "id", name: "n" }, and: { kind: "id", name: "n" },
  data: { kind: "id", name: "theta" }, feta: { kind: "id", name: "theta" }, theatre: { kind: "id", name: "theta" }, theater: { kind: "id", name: "theta" }, fee: { kind: "id", name: "phi" },
  sign: { kind: "fn", head: "Sin" }, signed: { kind: "fn", head: "Sin" }, cosign: { kind: "fn", head: "Cos" }, ten: { kind: "fn", head: "Tan" },
};
export function heardAs(token: Token | undefined): Token | null {
  if (!token) return null;
  const word = token.kind === "word" ? token.word : token.kind === "op" && ["to", "and"].includes(token.op) ? token.op : token.kind === "op" && token.op === "if" ? "for" : null;
  const meant = word === null ? undefined : HOMOPHONES[word];
  return meant ? { ...meant, at: token.at, end: token.end, repaired: true } : null;
}

/** Put right before anything else, since no other sense is possible in a notebook. */
const REPAIRS: [RegExp, string][] = [
  [/\bfact(?:o|a|er|or|ory)?[ -]?(?:a[ -])?(?:rhys|rise|rize|eyes|ize|ise|wreath|ries|reis|rice|res|reese|rays)\b/gi, "factorise"],
  [/\bfactories\b/gi, "factorise"],
  [/\bdifferent(?:ly)?[ -](?:she|c|chi|she's)[ -]?(?:ate|8|eight)\b/gi, "differentiate"],
  [/\bdifferenciate\b/gi, "differentiate"],
  [/\b(?:in to|into|inter)[ -]?grate\b/gi, "integrate"], [/\bintergra(l|te)\b/gi, "integra$1"],
  [/\bco[ -]?(?:sign|sine)\b|\bcoast[ -]sign\b/gi, "cosine"], [/\barc[ -]sign\b/gi, "arc sine"],
  [/\bthe some (from|of)\b/gi, "the sum $1"], [/\bsquare route\b/gi, "square root"],
  [/\bsimplif(?:i|ied) (this|that|it|the)\b/gi, "simplify $1"], [/\bbrack it\b/gi, "bracket"], [/\bequal[ -]zero\b/gi, "equal zero"],
];

const SYMBOLS: [RegExp, string][] = [
  [/²/g, " squared "], [/³/g, " cubed "], [/⁴/g, " to the 4 "], [/[−–—]/g, "-"], [/×|·|⋅|\*/g, " times "], [/÷/g, " divided by "], [/√/g, " square root of "],
  [/π/g, " pi "], [/θ/g, " theta "], [/∞/g, " infinity "], [/≤|<=/g, " less than or equal to "], [/≥|>=/g, " greater than or equal to "], [/≠|!=/g, " not equal to "],
  [/≈/g, " approximately equal to "], [/±|\+\/-/g, " plus or minus "], [/∫/g, " integral of "], [/½/g, " 1/2 "], [/¼/g, " 1/4 "], [/¾/g, " 3/4 "], [/[’‘`]/g, "'"],
];

/** The transcript with mishearings and symbols put into plain words. Positions in tokens refer to this. */
export function tidy(transcript: string): string {
  let text = transcript;
  for (const [pattern, meant] of REPAIRS) text = text.replace(pattern, meant);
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
export const repairsIn = (transcript: string): number => REPAIRS.reduce((n, [pattern]) => n + (transcript.match(pattern)?.length ?? 0), 0);

const PUNCTUATION: Record<string, string> = {
  "+": "plus", "-": "minus", "/": "over", "^": "power", "=": "Equal", "<": "Less", ">": "Greater", "(": "open", ")": "close", "[": "open", "]": "close",
  "{": "openset", "}": "closeset", "|": "bar", "!": "factorial", "%": "percent", "°": "degrees", "'": "prime", _: "sub",
};
const LEXEME = /\d+(?:\.\d+)?|\.\d+|[a-z]+(?:'[a-z]+)?|[^\sa-z\d]/gi;
/** Short words that are letters side by side and not English. */
const LETTERS = /^(?:d[a-z]|d[a-z]d[a-z]|ax|[a-z]d[a-z]|x[yz]|yz|xyz|[abc][bcxy]|abc|ac|mx|nx|kx|nk|rt|pq|rs|mn|mc|mg|gh|ut|vt|ir)$/;
const NOT_LETTERS = new Set(["do", "by", "add", "id", "ad", "dr"]);

export function tokenise(text: string): Token[] {
  const lexemes = [...text.matchAll(LEXEME)].map((m) => ({ raw: m[0], word: m[0].toLowerCase(), at: m.index, end: m.index + m[0].length }));
  const tokens: Token[] = [];
  let i = 0;

  /** Reads "two hundred and five point three" from words. */
  const spokenNumber = (): Token | null => {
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
    const spoken = spokenNumber();
    if (spoken) { tokens.push(spoken); continue; }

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

/** Recognisers capitalise at random, so a capital counts only where one is usual. */
const isFormal = (before: Token | undefined): boolean =>
  before?.kind === "op" && ["union", "intersection", "matrix", "det", "Subset", "Element"].includes(before.op);
