import { notationForCommand, takesLimits } from "@/lib/notation/registry";

/**
 * Tells the letter x from a times sign that was typed as one.
 *
 * "5 x 4" is twenty and "5x" is five of something, and only what stands beside
 * the x can say which is meant. Everything that reads mathematics asks here, so
 * that the same thing is never read two ways: the words (`words/tokens.ts`),
 * the maths engine, the graphs, and the fields mathematics is typed into.
 *
 * An x is only taken for a sign where the letter would make no sense, such as
 * before a number, or where it stands by itself between two values. Anything
 * that could be either stays the letter.
 */
export type Piece = {
  /** Whether there is a space before it. */
  gap: boolean;
} & (
  | { k: "number"; value: number }
  /** An x with no other letter touching it. `isCapital` is one that is hardly ever a sign. */
  | { k: "x"; at: number; isCapital?: boolean }
  /** Another letter, or several. */
  | { k: "letter"; hasX?: boolean }
  /** A name that takes what follows it, such as sin. */
  | { k: "function" }
  | { k: "open" | "close" }
  /** A whole value with a layout of its own, such as a fraction. */
  | { k: "group" }
  /** What belongs to the value before it: a power, an index, a factorial. */
  | { k: "raised" }
  | { k: "minus" }
  | { k: "other" }
);

export interface SignOptions {
  /** For calculations, where no letter has a value and x is less likely to be one. */
  isNumeric?: boolean;
  /** Takes 5 x -4 as five times minus four. It may as well be 5x − 4, so that has to be asked for. */
  isNegative?: boolean;
}
/** A value that could be multiplied. Only a plain number can be the 5 of 5x4, where that of x²5 can't. */
interface Value {
  is: "number" | "bracket" | "x" | "letter";
  isPlain: boolean;
}

/** What is to the left, once the piece has been read. */
function valueAfter(piece: Piece, before: Value | null): Value | null {
  switch (piece.k) {
    // The 1 of x1 is a label.
    case "number": return !piece.gap && (before?.is === "letter" || before?.is === "x") ? { ...before, isPlain: false } : { is: "number", isPlain: true };
    case "x": return { is: "x", isPlain: true };
    case "letter": return { is: "letter", isPlain: true };
    case "close": case "group": return { is: "bracket", isPlain: true };
    case "raised": return before && { ...before, isPlain: false };
    default: return null;
  }
}

/** Whether x stands by itself between two values, with a space on either side. */
function isApart(left: Value, right: Piece, after: Piece | undefined, { isNumeric = false, isNegative = isNumeric }: SignOptions): boolean {
  switch (right.k) {
    case "minus": return isNegative && left.is !== "letter" && left.is !== "x" && after?.k === "number" && !after.gap;
    // Nobody writes a number after a letter it multiplies.
    case "number": return true;
    case "open": case "group": return isNumeric || left.is !== "letter";
    // Of two in a row one is the sign, as x times itself is written x². The second is, if a value follows it.
    case "x": return after?.k !== "number" && after?.k !== "open";
    case "letter": case "function": return isNumeric || (left.is === "x" && right.k === "letter");
    default: return false;
  }
}

/**
 * Where x is a times sign, as the `at` of each. The pieces come in runs, one for
 * each pair of braces and one for what is outside them.
 */
export function timesSigns(runs: readonly (readonly Piece[])[], options: SignOptions = {}): Set<number> {
  const apart = new Set<number>();
  /** Those without a space on one side or on both, which are believed only if nothing speaks against it. */
  const tight = new Set<number>();
  const labels: number[] = [];
  let hasLetter = false;
  for (const run of runs) {
    let left: Value | null = null;
    for (const [i, piece] of run.entries()) {
      if (piece.k === "x") {
        const [right, after] = [run[i + 1], run[i + 2]];
        const isSpaced = piece.gap && right?.gap === true;
        // A phone makes capitals of its own, but X is also a matrix or a random variable.
        const isAllowed = !piece.isCapital || (isSpaced && left?.is === "number" && right.k === "number");
        if (left && right && isAllowed) {
          // In 2x3y the 3 is more likely a label.
          const runsOn = !right.gap && after !== undefined && !after.gap && (after.k === "letter" || after.k === "function");
          const isJoined = right.k === "number" && !runsOn && (left.is === "bracket" || (left.is === "number" && left.isPlain));
          if (isSpaced ? isApart(left, right, after, options) : isJoined) {
            (isSpaced ? apart : tight).add(piece.at);
            if (!right.gap && right.k === "number") labels.push(right.value);
            left = null;
            continue;
          }
        }
        hasLetter = true;
      }
      if (piece.k === "letter" && piece.hasX) hasLetter = true;
      left = valueAfter(piece, left);
    }
  }
  // 3x1 + 2x2 counts its letters, and 2x3 + x has an x in it that is certainly one.
  const isCounted = labels.length > 1 && labels.every((n, i) => n === i + 1);
  return hasLetter || isCounted ? apart : new Set([...apart, ...tight]);
}

// ---------------------------------------------------------- written down

const FUNCTION = /^(?:a|ar|arc)?(?:sin|cos|tan|sec|csc|cosec|cot)h?$|^(?:ln|log|lg|exp|sqrt|cbrt|abs|lim|sum|prod|int|iint|oint|max|min|det|gcd|lcm|mod|arg|operatorname|text|textrm|mathrm|mathsf|mathbb)$/;
const WORD = /^(?:for|and|or|with|if|otherwise)$/;
const GREEK = /^(?:alpha|beta|gamma|delta|epsilon|zeta|eta|theta|iota|kappa|lambda|mu|nu|xi|pi|rho|sigma|tau|phi|chi|psi|omega|varphi|vartheta|varepsilon|infty|exponentialE|imaginaryI|imaginaryJ|differentialD|partial)$/i;
/** Commands whose braces hold a name and not mathematics. */
const NAMING = /^(?:operatorname|text|textrm|mathrm|mathsf|mathbb|begin|end|color|textcolor|class|placeholder)$/;
const SIZE = /^(?:left|right|mleft|mright|middle|[bB]ig+[lr]?)$/;
const DERIVATIVE = /^\\[dtc]?frac\s*\{?\s*(?:\\mathrm\{d\}|\\differentialD|\\partial|d)(?![a-zA-Z]{2})/;

/** Splits LaTeX, or mathematics typed plainly, into pieces. It never fails: what it doesn't know is no value. */
function piecesIn(text: string): Piece[][] {
  const runs: Piece[][] = [];
  const isPlain = !text.includes("\\");
  let i = 0;

  const space = () => { while (i < text.length && /\s/.test(text[i]!)) i += 1; };
  /** What a command or a power applies to: a pair of braces, a command, or one character. */
  const argument = (): void => {
    space();
    const c = text[i];
    if (c === undefined) return;
    if (c === "{") {
      i += 1;
      read(true);
    } else if (c === "\\") {
      i += /^\\(?:[a-zA-Z]+|[^]?)/.exec(text.slice(i))![0].length;
      while (text[i] === "{") argument();
    } else {
      const digits = isPlain ? /^-?\d+/.exec(text.slice(i)) : null;
      i += digits ? digits[0].length : 1;
    }
  };

  /** Reads up to the end, or to the brace that closes this run. */
  function read(isBraced: boolean): void {
    const run: Piece[] = [];
    runs.push(run);
    let gap = false;
    const push = (piece: Piece) => {
      run.push(piece);
      gap = false;
    };
    while (i < text.length) {
      const at = i;
      const c = text[i]!;
      if (/\s/.test(c) || c === "~") {
        gap = true;
        i += 1;
      } else if (c === "}" && isBraced) {
        i += 1;
        return;
      } else if (c === "{") {
        i += 1;
        const before = gap;
        read(true);
        push({ k: "group", gap: before });
      } else if (c === "^" || c === "_") {
        i += 1;
        argument();
        push({ k: "raised", gap: false });
      } else if (/[\d.]/.test(c)) {
        const digits = /^(?:\d+(?:\.\d+)?|\.\d+)/.exec(text.slice(i))?.[0];
        i += digits?.length ?? 1;
        push(digits ? { k: "number", value: Number(digits), gap } : { k: "other", gap });
      } else if (/[a-zA-Z]/.test(c)) {
        const letters = /^[a-zA-Z]+/.exec(text.slice(i))![0];
        i += letters.length;
        if (letters === "x" || letters === "X") push({ k: "x", at, isCapital: letters === "X", gap });
        else push({ k: FUNCTION.test(letters) ? "function" : WORD.test(letters) ? "other" : "letter", hasX: /x/.test(letters), gap } as Piece);
      } else if (c === "\\") command();
      else {
        i += 1;
        const k = /[([]/.test(c) ? "open" : /[)\]]/.test(c) ? "close" : /[½¼¾]/.test(c) ? "group" : /[²³⁴!%°'′’]/.test(c) ? "raised" : /[α-ωΑ-Ω∞]/.test(c) ? "letter" : /[-−–]/.test(c) ? "minus" : c === "√" ? "function" : "other";
        push({ k, gap });
      }
    }

    function command(): void {
      const start = i;
      const name = /^\\([a-zA-Z]+|[^]?)/.exec(text.slice(i))![1]!;
      i += name.length + 1;
      if (/^(?:\s|quad|qquad)$/.test(name)) {
        gap = true;
        return;
      }
      if (/^[,;:!]$/.test(name) || SIZE.test(name)) return;
      // The space after a command only ends its name.
      if (/^[a-zA-Z]/.test(name)) space();
      const spaced = gap;
      if (NAMING.test(name)) {
        const braces = /^\{[^{}]*\}/.exec(text.slice(i));
        i += braces?.[0].length ?? 0;
        return push({ k: name === "begin" || name === "end" || name === "placeholder" ? "other" : "function", gap: spaced });
      }
      if ((FUNCTION.test(name) && name !== "sqrt") || takesLimits(name)) return push({ k: "function", gap: spaced });
      if (GREEK.test(name)) return push({ k: "letter", gap: spaced });
      if (/^(?:degree|circ|prime|doubleprime|%)$/.test(name)) return push({ k: "raised", gap: spaced });
      if (/^(?:lbrace|lbrack|lparen|lvert|lfloor|lceil|langle|\{)$/.test(name)) return push({ k: "open", gap: spaced });
      if (/^(?:rbrace|rbrack|rparen|rvert|rfloor|rceil|rangle|\})$/.test(name)) return push({ k: "close", gap: spaced });
      if (/^[dtc]?frac$|^[dt]?binom$/.test(name)) {
        const isDerivative = DERIVATIVE.test(text.slice(start));
        argument();
        argument();
        return push({ k: isDerivative ? "function" : "group", gap: spaced });
      }
      if (name === "sqrt" && text[i] === "[") while (i < text.length && text[i - 1] !== "]") i += 1;
      if (name === "sqrt" || text[i] === "{") {
        argument();
        return push({ k: "group", gap: spaced });
      }
      push({ k: notationForCommand(name)?.isValue ? "letter" : "other", gap: spaced });
    }
  }
  while (i < text.length) read(false);
  return runs;
}

/** Nothing without a space or a number straight after an x can have a sign in it. */
const MAY_HAVE_SIGN = /[xX](?:\s|~|\\ |\\q?quad|\d)/;

/** Where x is a times sign in LaTeX, or in mathematics typed plainly. */
export const signsIn = (text: string, options: SignOptions = {}): Set<number> => (MAY_HAVE_SIGN.test(text) ? timesSigns(piecesIn(text), options) : new Set());

/** The text with × for every x that is a times sign. Nothing else in it moves, unless a longer `sign` is asked for. */
export function withTimesSigns(text: string, { sign = "×", ...options }: SignOptions & { sign?: string } = {}): string {
  const signs = signsIn(text, options);
  return signs.size === 0 ? text : [...text.matchAll(/[^]/g)].map(({ 0: c, index }) => (signs.has(index) ? sign : c)).join("");
}
