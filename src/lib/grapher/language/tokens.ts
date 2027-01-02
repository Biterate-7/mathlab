import { withTimesSigns } from "@/lib/math/times-sign";
import { notationForCharacter, notationForCommand } from "@/lib/notation/registry";
import type { Notation } from "@/lib/notation/types";
import { BARE_WORDS, TYPED_GREEK, functionNamed, isGreek } from "./names";

/** Something about the text itself is wrong, with where in it. */
export class SyntaxProblem extends Error {
  constructor(message: string, readonly at: number, readonly isUnfinished = false) {
    super(message);
    this.name = "SyntaxProblem";
  }
}

interface Spot {
  at: number;
  end: number;
}
export type Token = Spot &
  (
    | { k: "num"; v: number }
    | { k: "id"; n: string; sub: Token[] | null; subText: string }
    | { k: "word"; n: string }
    /** A LaTeX command with a layout of its own, such as \frac. */
    | { k: "cmd"; n: string }
    | { k: "sym"; s: string }
    | { k: "env"; n: string; isEnd: boolean }
    | { k: "text"; s: string }
  );

const SYMBOLS: Record<string, string> = {
  cdot: "dot", times: "cross", div: "/", ast: "*", le: "<=", leq: "<=", leqslant: "<=", ge: ">=", geq: ">=", geqslant: ">=", lt: "<", gt: ">", ne: "!=", neq: "!=",
  to: "->", rightarrow: "->", longrightarrow: "->", Rightarrow: "->", colon: ":", ldots: "...", dots: "...", cdots: "...", dotsc: "...", dotsb: "...", sim: "~", land: "and", wedge: "and", lor: "or", vee: "or", pm: "pm",
  lbrace: "\\{", rbrace: "\\}", lbrack: "[", rbrack: "]", lparen: "(", rparen: ")", vert: "|", mid: "|", lvert: "lbar", rvert: "rbar", lVert: "lbar", rVert: "rbar", Vert: "|",
  lfloor: "lfloor", rfloor: "rfloor", lceil: "lceil", rceil: "rceil", prime: "'", doubleprime: "''", degree: "deg", circ: "deg", partial: "d", bmod: "mod", "%": "%", "{": "\\{", "}": "\\}", "|": "|", in: "in",
};
/** What says nothing about the values: spaces, sizes, and the ∴ and ∵ between one line and the next. */
const SPACES = new Set([",", ";", ":", "!", " ", "quad", "qquad", "enspace", "thinspace", "medspace", "thickspace", "displaystyle", "textstyle", "limits", "nolimits", "hspace", "therefore", "because"]);
const SIZES = new Set(["left", "right", "mleft", "mright", "bigl", "bigr", "big", "Big", "Bigl", "Bigr", "middle"]);
const LAYOUT = new Set(["frac", "dfrac", "tfrac", "cfrac", "sqrt", "sum", "prod", "int", "iint", "iiint", "lim", "binom", "dbinom", "overline", "bar", "overrightarrow", "vec", "hat", "placeholder"]);
const UNICODE: Record<string, string> = {
  "≤": "<=", "≥": ">=", "≠": "!=", "→": "->", "·": "dot", "⋅": "dot", "×": "cross", "÷": "/", "−": "-", "–": "-", "…": "...", "∧": "and", "∨": "or", "°": "deg", "±": "pm", "′": "'", "∼": "~",
};
const UNICODE_LETTERS: Record<string, string> = { π: "pi", θ: "theta", α: "alpha", β: "beta", γ: "gamma", δ: "delta", λ: "lambda", μ: "mu", σ: "sigma", φ: "phi", ω: "omega", τ: "tau", ρ: "rho", "∞": "infinity" };
const SUPERSCRIPTS: Record<string, number> = { "²": 2, "³": 3, "⁴": 4 };

const isLetter = (c: string | undefined): c is string => c !== undefined && /[a-zA-Z]/.test(c);
const isDigit = (c: string | undefined): c is string => c !== undefined && c >= "0" && c <= "9";

/** A graph has no use for it, although it can be written. */
const notDrawn = (n: Notation): string => `MathLab can write ${n.char} (${n.name}), but can’t use it in a graph.`;

/** The contents of a pair of braces that opens at `at`, and where it ends. */
function braced(text: string, at: number): { inner: string; end: number } {
  let depth = 0;
  for (let i = at; i < text.length; i += 1) {
    if (text[i] === "\\") i += 1;
    else if (text[i] === "{") depth += 1;
    else if (text[i] === "}" && (depth -= 1) === 0) return { inner: text.slice(at + 1, i), end: i + 1 };
  }
  throw new SyntaxProblem("A brace is never closed.", at, true);
}

/** Splits LaTeX, or the same thing typed plainly, into the pieces a parser works with. */
export function tokenize(written: string): Token[] {
  // One sign stands in for one letter, so that nothing changes its place.
  const text = withTimesSigns(written);
  const out: Token[] = [];
  let i = 0;
  const push = (token: Token) => void out.push(token);
  const skipSpace = () => {
    while (i < text.length && /\s/.test(text[i]!)) i += 1;
  };

  const letters = (from: number): void => {
    let end = from;
    while (isLetter(text[end])) end += 1;
    const run = text.slice(from, end);
    let k = 0;
    while (k < run.length) {
      const rest = run.slice(k);
      let word = "";
      for (let size = rest.length; size >= 2; size -= 1) {
        const candidate = rest.slice(0, size);
        const isLast = size === rest.length;
        // Names such as mean(…) are only read as words when brackets follow, since m, e, a and n are letters too.
        const isCall = isLast && functionNamed(candidate) !== null && /^\s*(\\left|\\mleft|\\bigl?)?\s*\(/.test(text.slice(end));
        if (BARE_WORDS.has(candidate) || TYPED_GREEK.has(candidate) || candidate === "infinity" || candidate === "infty" || isCall) {
          word = candidate;
          break;
        }
      }
      const at = from + k;
      if (word === "") {
        k += 1;
        identifier(run[k - 1]!, at, from + k);
        // A subscript after the last letter has moved past the run.
        if (i > from + k) return;
      } else {
        k += word.length;
        if (TYPED_GREEK.has(word)) {
          identifier(word, at, from + k);
          if (i > from + k) return;
        } else if (word.startsWith("inf")) push({ k: "id", n: "infinity", sub: null, subText: "", at, end: from + k });
        else push({ k: "word", n: word === "for" ? "for" : functionNamed(word)!, at, end: from + k });
      }
    }
    i = end;
  };

  /** A letter with the subscript that follows it, if any. Leaves `i` after both. */
  const identifier = (letter: string, at: number, end: number): void => {
    i = end;
    let j = end;
    while (text[j] === " ") j += 1;
    if (text[j] !== "_") return push({ k: "id", n: letter, sub: null, subText: "", at, end });
    j += 1;
    while (text[j] === " ") j += 1;
    let subText = "";
    if (text[j] === "{") {
      const { inner, end: after } = braced(text, j);
      subText = inner;
      j = after;
    } else if (text[j] === "\\") {
      const command = /^\\[a-zA-Z]+/.exec(text.slice(j))?.[0] ?? "";
      subText = command;
      j += command.length;
    } else if (text[j] !== undefined) {
      subText = text[j]!;
      j += 1;
    }
    if (subText.trim() === "" || subText.includes("\\placeholder")) throw new SyntaxProblem("A subscript is still empty.", at, true);
    i = j;
    const plain = subText.replace(/\\(?:mathrm|text|operatorname)\{([^{}]*)\}/g, "$1").replace(/[\s{}]/g, "");
    push({ k: "id", n: letter, sub: tokenize(subText), subText: plain.replace(/^\\/, ""), at, end: j });
  };

  while (true) {
    skipSpace();
    const at = i;
    const c = text[i];
    if (c === undefined) break;
    if (isDigit(c) || (c === "." && isDigit(text[i + 1]))) {
      let end = i;
      while (isDigit(text[end])) end += 1;
      // The dots of 1...10 belong to the range and not to the number.
      if (text[end] === "." && text[end + 1] !== "." && !isLetter(text[end + 1])) {
        end += 1;
        while (isDigit(text[end])) end += 1;
      }
      push({ k: "num", v: Number(text.slice(at, end)), at, end });
      i = end;
    } else if (isLetter(c)) letters(i);
    else if (c === "\\") command(at);
    else if (UNICODE_LETTERS[c]) identifier(UNICODE_LETTERS[c], at, at + 1);
    else if (UNICODE[c]) {
      push({ k: "sym", s: UNICODE[c], at, end: at + 1 });
      i += 1;
    } else if (SUPERSCRIPTS[c]) {
      push({ k: "sym", s: "^", at, end: at + 1 });
      push({ k: "num", v: SUPERSCRIPTS[c], at, end: at + 1 });
      i += 1;
    } else if (c === "√") {
      push({ k: "word", n: "sqrt", at, end: at + 1 });
      i += 1;
    } else {
      const three = text.slice(i, i + 3);
      const two = text.slice(i, i + 2);
      const s = three === "..." ? "..." : ["<=", ">=", "!=", "->", "=>", "**"].includes(two) ? (two === "=>" ? "->" : two === "**" ? "^" : two) : c;
      if (!/^[+\-*/^=<>()[\]{}|,:!'~.;&%_]/.test(s)) {
        character(c, at);
        continue;
      }
      const length = three === "..." ? 3 : ["<=", ">=", "!=", "->", "=>", "**"].includes(two) ? 2 : 1;
      push({ k: "sym", s, at, end: at + length });
      i += length;
    }
  }
  return out;

  /** A sign that was pasted, which means the same as its command. */
  function character(c: string, at: number): void {
    const sign = String.fromCodePoint(text.codePointAt(at)!);
    const known = notationForCharacter(sign);
    const name = known?.commands[0];
    if (!known || name === undefined) throw new SyntaxProblem(`“${sign || c}” can’t be used here.`, at);
    const end = at + sign.length;
    if (isGreek(name)) return identifier(name, at, end);
    i = end;
    if (SPACES.has(name)) return;
    if (LAYOUT.has(name)) return push({ k: "cmd", n: name, at, end });
    const symbol = SYMBOLS[name];
    if (!symbol) throw new SyntaxProblem(notDrawn(known), at);
    push(symbol === "d" ? { k: "id", n: "d", sub: null, subText: "", at, end } : { k: "sym", s: symbol, at, end });
  }

  function command(at: number): void {
    const found = /^\\([a-zA-Z]+|.)/.exec(text.slice(at));
    if (!found) throw new SyntaxProblem("Something is missing after the backslash.", at, true);
    const n = found[1]!;
    i = at + found[0].length;
    if (n === "\\") return push({ k: "sym", s: "\\\\", at, end: i });
    if (SPACES.has(n)) return;
    if (SIZES.has(n)) {
      skipSpace();
      // The invisible partner of a lone bracket.
      if (text[i] === ".") i += 1;
      else if (text[i] === "|" || text.startsWith("\\vert", i)) {
        const isOpen = n === "left" || n === "mleft" || n.endsWith("l");
        const length = text[i] === "|" ? 1 : 5;
        push({ k: "sym", s: isOpen ? "lbar" : n === "middle" ? "|" : "rbar", at, end: i + length });
        i += length;
      }
      return;
    }
    if (n === "exponentialE") return identifier("e", at, i);
    if (n === "imaginaryI" || n === "imaginaryJ") return push({ k: "id", n: "i", sub: null, subText: "", at, end: i });
    if (n === "differentialD") return push({ k: "id", n: "d", sub: null, subText: "", at, end: i });
    if (n === "infty" || n === "infin") return push({ k: "id", n: "infinity", sub: null, subText: "", at, end: i });
    if (n === "varphi" || n === "vartheta" || n === "varepsilon") return identifier(n.slice(3), at, i);
    if (isGreek(n)) return identifier(n, at, i);
    if (["operatorname", "mathrm", "text", "mathit", "mathbf", "boldsymbol", "mathsf", "textrm", "mathbb"].includes(n)) {
      if (text[i] === "*") i += 1;
      skipSpace();
      if (text[i] !== "{") throw new SyntaxProblem("A name is missing here.", at, true);
      const { inner, end } = braced(text, i);
      i = end;
      // Lines saved before names were tidied may have a style within the name.
      const word = inner.trim().replace(/^\\(?:mathrm|text)\{([^{}]*)\}$/, "$1");
      if (word === "" ) return;
      if (word === "for" || word === "with") return push({ k: "word", n: word, at, end });
      if (word === "and" || word === "or") return push({ k: "sym", s: word, at, end });
      const known = functionNamed(word);
      if (known) return push({ k: "word", n: known, at, end });
      if (word.length === 1 && isLetter(word)) return identifier(word, at, end);
      if (n === "text" || n === "textrm") return push({ k: "text", s: inner, at, end });
      throw new SyntaxProblem(`“${word}” isn’t a function MathLab knows.`, at);
    }
    if (n === "begin" || n === "end") {
      const { inner, end } = braced(text, i);
      i = end;
      // The column layout of an array says nothing about its mathematics.
      if (n === "begin" && inner === "array" && text[i] === "{") i = braced(text, i).end;
      return push({ k: "env", n: inner.replace("*", ""), isEnd: n === "end", at, end: i });
    }
    if (n === "placeholder") throw new SyntaxProblem("Part of this expression is still empty.", at, true);
    if (LAYOUT.has(n)) return push({ k: "cmd", n: n === "dfrac" || n === "tfrac" || n === "cfrac" ? "frac" : n === "dbinom" ? "binom" : n, at, end: i });
    const known = functionNamed(n);
    if (known) return push({ k: "word", n: known, at, end: i });
    const symbol = SYMBOLS[n];
    if (symbol === "d") return push({ k: "id", n: "d", sub: null, subText: "", at, end: i });
    if (symbol) return push({ k: "sym", s: symbol, at, end: i });
    const written = notationForCommand(n);
    throw new SyntaxProblem(written ? notDrawn(written) : `“${found[0]}” isn’t recognised.`, at);
  }
}
