import { argsOf, headOf, someNode } from "@/lib/math/mathjson";
import type { MathJson } from "@/lib/math/types";
import { RELATION_LATEX, UnwritableError, writeLatex } from "@/lib/math/write-latex";
import { meantBy, repairsIn, tidy, tokenise, type Token } from "./tokens";

/**
 * Reads mathematics in words into MathJSON, the structure the maths engine uses.
 *
 * Words have no brackets, so many phrases can be grouped in more than one way.
 * Wherever that happens the parser makes a choice and notes it. The phrase is
 * then read again with every other choice, and what comes out is the list of
 * different things that could have been meant.
 */

/** What was unclear. Choices are remembered by this, so that one correction helps the next time. */
export type AmbiguityKind =
  | "root" | "function" | "function-power" | "function-fraction" | "denominator" | "denominator-product" | "numerator"
  | "exponent" | "exponent-product" | "exponent-fraction" | "group-power" | "product" | "absolute-value" | "sum" | "comparison"
  /** Whether the x of "5 x -4" is the letter. */
  | "times-sign";

export interface Reading {
  json: MathJson;
  latex: string;
  /** How likely this reading is among those of the same phrase, from 0 to 1. */
  weight: number;
  choices: { kind: AmbiguityKind; pick: number }[];
}

export type ParseOutcome =
  | { status: "read"; readings: Reading[]; /** Words that had to be put right. */ repairs: number }
  /** `unfinished` means that more words could make sense of it. */
  | { status: "failed"; reason: "unfinished" | "unknown" | "empty"; word: string | null };

/** Earlier choices, as the option last picked for each kind and how often. */
export type Preferences = ReadonlyMap<AmbiguityKind, { pick: number; times: number }>;

const MOST_RUNS = 48;
const MOST_READINGS = 4;

class Failure extends Error {
  constructor(readonly at: number, readonly atEnd: boolean) {
    super("not mathematics");
  }
}

const CONVENTION: Partial<Record<AmbiguityKind, number>> = { numerator: 0, denominator: 0, exponent: 0, "exponent-product": 1, "exponent-fraction": 1, function: 0, root: 0, "group-power": 0, product: 1 };
const TRIG = new Set(["Sin", "Cos", "Tan", "Sec", "Csc", "Cot", "Arcsin", "Arccos", "Arctan", "Sinh", "Cosh", "Tanh"]);
const INVERSE: Record<string, string> = { Sin: "Arcsin", Cos: "Arccos", Tan: "Arctan" };
const CONSTANT = new Set(["Pi", "e", "i", "PositiveInfinity"]);
const isNumber = (json: MathJson) => typeof json === "number" || (headOf(json) === "Negate" && typeof argsOf(json)[0] === "number");
const plain = (json: MathJson): MathJson => (headOf(json) === "Delimiter" && argsOf(json).length === 1 ? argsOf(json)[0]! : json);
const bracketed = (json: MathJson): MathJson => (headOf(json) === "Delimiter" ? json : ["Delimiter", json]);

export const variablesIn = (json: MathJson): string[] => {
  const found = new Set<string>();
  someNode(json, (node) => {
    if (typeof node === "string" && !CONSTANT.has(node) && !/^(True|RealNumbers|Integers|NaturalNumbers|EmptySet)$/.test(node)) found.add(node);
    return false;
  });
  return [...found];
};
const soleVariable = (json: MathJson): string => {
  const letters = variablesIn(json);
  return letters.length === 1 ? letters[0]! : letters.includes("x") || letters.length === 0 ? "x" : letters.at(-1)!;
};

class Parser {
  private pos = 0;
  private limit: number;
  readonly taken: { kind: AmbiguityKind; options: number; pick: number }[] = [];
  weight = 1;
  repairs = 0;
  furthest = 0;
  /** Where a "squared" was left for the whole sum before it. */
  private groupPower = -1;
  /** Terms already read in the sum being read, when they could be part of what follows. */
  private before: MathJson[] = [];

  constructor(private readonly tokens: Token[], private readonly decisions: number[], private readonly preferences: Preferences, private readonly isSymbols: boolean) {
    this.limit = tokens.length;
  }

  // ---------------------------------------------------------------- basics

  private peek(k = 0): Token | undefined {
    return this.pos + k < this.limit ? this.tokens[this.pos + k] : undefined;
  }
  private isOp(op: string, k = 0): boolean {
    const token = this.peek(k);
    return token?.kind === "op" && token.op === op;
  }
  private opAt(k = 0): string | null {
    const token = this.peek(k);
    return token?.kind === "op" ? token.op : null;
  }
  private take(op: string): boolean {
    if (!this.isOp(op)) return false;
    this.pos += 1;
    return true;
  }
  private isWord(word: string, k = 0): boolean {
    const token = this.peek(k);
    return token?.kind === "word" && token.word === word;
  }
  private isLetter(name: string, k = 0): boolean {
    const token = this.peek(k);
    return token?.kind === "id" && token.name === name;
  }
  private expect(op: string): void {
    if (!this.take(op)) this.fail();
  }
  private fail(): never {
    this.furthest = Math.max(this.furthest, this.pos);
    throw new Failure(this.pos, this.pos >= this.tokens.length);
  }
  private skipThe(): void {
    while (this.take("the"));
  }
  private skipPause(): boolean {
    let skipped = false;
    while (this.peek()?.kind === "pause") {
      this.pos += 1;
      skipped = true;
    }
    return skipped;
  }

  /** Picks between ways of grouping. The driver tries the ones not picked in later runs. */
  private choose(kind: AmbiguityKind, weights: number[]): number {
    const pick = this.decisions[this.taken.length] ?? 0;
    this.taken.push({ kind, options: weights.length, pick });
    // In symbols, precedence settles it.
    if (this.isSymbols && kind in CONVENTION) {
      this.weight *= CONVENTION[kind] === pick ? 0.98 : 0.02;
      return pick;
    }
    const learnt = this.preferences.get(kind);
    let share = weights[pick]!;
    if (learnt && learnt.pick < weights.length) {
      const pull = learnt.times >= 2 ? 0.75 : 0.5;
      share = learnt.pick === pick ? share + (1 - share) * pull : share * (1 - pull);
    }
    this.weight *= share;
    return pick;
  }

  /** Reads with the end moved nearer, which must be reached exactly. */
  private until<T>(end: number, read: () => T): T {
    const outer = this.limit;
    this.limit = Math.min(outer, end);
    const result = read();
    this.skipPause();
    if (this.pos !== this.limit) this.fail();
    this.limit = outer;
    return result;
  }
  /** Starts a fresh sum, as inside brackets. */
  private apart<T>(read: () => T): T {
    const [before, power] = [this.before, this.groupPower];
    this.before = [];
    const result = read();
    [this.before, this.groupPower] = [before, power];
    return result;
  }
  /** Position of the first token to pass the test outside brackets, or the limit. */
  private find(test: (token: Token, index: number) => boolean, from = this.pos): number {
    let depth = 0;
    for (let i = from; i < this.limit; i += 1) {
      const token = this.tokens[i]!;
      if (depth === 0 && test(token, i)) return i;
      if (token.kind === "op" && token.op === "open") depth += 1;
      if (token.kind === "op" && token.op === "close") depth -= 1;
      if (depth < 0) return i;
    }
    return this.limit;
  }

  // ------------------------------------------------------------ statements

  statement(): MathJson {
    this.skipPause();
    let result = this.relation();
    for (;;) {
      const paused = this.skipPause();
      const op = this.opAt();
      if (this.pos >= this.limit) break;
      if (op !== "or" && op !== "and" && !paused) this.fail();
      const head = op === "or" ? "Or" : "And";
      if (op === "or" || op === "and") this.pos += 1;
      let next = this.relation();
      // "x equals minus two or minus three" gives the first part once.
      const last = headOf(result) === "Or" || headOf(result) === "And" ? argsOf(result).at(-1)! : result;
      if (!isRelation(next)) {
        if (!isRelation(last)) this.fail();
        next = [headOf(last)!, argsOf(last)[0]!, next];
      }
      result = headOf(result) === head ? [...(result as MathJson[]), next] : [head, result, next];
    }
    return result;
  }

  private relationOp(): string | null {
    const op = this.opAt();
    if (op === "is") return "Equal";
    return op !== null && op in RELATION_LATEX ? op : null;
  }

  private relation(): MathJson {
    this.skipThe();
    let left = this.side();
    for (;;) {
      if (this.peek()?.kind === "pause" && this.pos + 1 < this.limit) {
        const start = this.pos;
        this.skipPause();
        if (!this.relationOp()) {
          this.pos = start;
          return left;
        }
      }
      if (this.isOp("between")) return this.betweenTwo(left);
      const op = this.relationOp();
      if (!op) return left;
      // "Five less than x" takes five away from x. "Five is less than x" compares them.
      if (op === "Less" && isNumber(left) && this.said() === "less than" && this.reads(() => this.side()) && this.choose("comparison", [0.85, 0.15]) === 0) {
        this.pos += 1;
        const from = this.side();
        left = ["Add", from, ["Negate", left]];
        continue;
      }
      this.pos += 1;
      if (op === "Equal" && (this.isWord("positive") || this.isWord("negative") || (this.isOp("minus") && this.endsAfter(1)))) {
        const isPositive = this.isWord("positive");
        this.pos += 1;
        return [isPositive ? "Greater" : "Less", left, 0];
      }
      if (op === "Element" && (this.isOp("open") || this.isOp("interval") || this.isOp("openinterval"))) {
        left = [op, left, this.range()];
        continue;
      }
      const right = this.side();
      if (this.isOp("if")) return [op, left, this.pieces(right)];
      left = headOf(left) === op ? [...(left as MathJson[]), right] : [op, left, right];
    }
  }

  /** The words the next token came from. */
  private said(): string {
    return (this.source[this.pos] ?? "").toLowerCase();
  }
  /** Whether nothing that could belong to it comes after the token `k` places on. */
  private endsAfter(k: number): boolean {
    const next = this.peek(k);
    return next === undefined || next.kind === "pause" || (next.kind === "op" && ["and", "or", "otherwise", "if"].includes(next.op));
  }
  /** Whether what comes after the next token is a value with a letter in it, and ends the sentence. */
  private reads(attempt: () => MathJson): boolean {
    const [pos, taken, weight, repairs, furthest] = [this.pos, this.taken.length, this.weight, this.repairs, this.furthest];
    let isUsable = false;
    try {
      this.pos += 1;
      const value = attempt();
      isUsable = variablesIn(value).length > 0 && !this.relationOp();
    } catch (error) {
      if (!(error instanceof Failure)) throw error;
    }
    this.taken.length = taken;
    [this.pos, this.weight, this.repairs, this.furthest] = [pos, weight, repairs, furthest];
    return isUsable;
  }
  /** "x is between two and five" */
  private betweenTwo(middle: MathJson): MathJson {
    this.pos += 1;
    const isLink = (t: Token) => t.kind === "op" && (t.op === "and" || t.op === "to");
    const low = this.until(this.find(isLink), () => this.apart(() => this.sum()));
    if (this.pos >= this.limit) this.fail();
    this.pos += 1;
    const high = this.apart(() => this.sum());
    const isInclusive = this.isWord("inclusive");
    if (isInclusive) this.pos += 1;
    return [isInclusive ? "LessEqual" : "Less", low, middle, high];
  }

  /** "x if x is positive, and minus x otherwise" */
  private pieces(first: MathJson): MathJson {
    const parts: MathJson[] = [];
    let value = first;
    for (;;) {
      if (this.take("otherwise")) return ["Which", ...parts, "True", value];
      this.expect("if");
      parts.push(this.relation(), value);
      this.skipPause();
      this.take("and");
      this.skipPause();
      if (this.pos >= this.limit) return ["Which", ...parts];
      if (this.take("otherwise")) return ["Which", ...parts, "True", this.side()];
      value = this.side();
      this.skipPause();
    }
  }

  private side(): MathJson {
    let left = this.apart(() => this.sum());
    for (;;) {
      const op = this.opAt();
      if (op !== "union" && op !== "intersection") return left;
      this.pos += 1;
      const head = op === "union" ? "Union" : "Intersection";
      const right = capital(this.apart(() => this.sum()));
      left = headOf(left) === head ? [...(left as MathJson[]), right] : [head, capital(left), right];
    }
  }

  // ------------------------------------------------------ sums and products

  /** Brackets that were only put in to hold a difference together. */
  private readonly loose = new Set<MathJson>();
  private build(terms: MathJson[]): MathJson {
    if (terms.length > 1) return ["Add", ...terms];
    return this.loose.has(terms[0]!) ? plain(terms[0]!) : terms[0]!;
  }

  private sum(): MathJson {
    const outer = this.before;
    let terms: MathJson[] = [this.groupedProduct() ?? this.term([])];
    for (;;) {
      const start = this.pos;
      const paused = this.skipPause();
      const op = this.opAt();
      const whole = () => this.build(terms);
      if (op === "plus" || op === "minus") {
        this.pos += 1;
        const term = this.term(paused ? [] : terms);
        terms.push(op === "minus" ? ["Negate", term] : term);
      } else if (op === "minusfrom") {
        // "Three subtracted from x"
        this.pos += 1;
        const taken = whole();
        terms = [this.term([]), ["Negate", terms.length > 1 ? bracketed(taken) : taken]];
      } else if (op === "inbrackets") {
        this.pos += 1;
        terms = [bracketed(whole())];
        if (this.startsFactor()) terms = [multiplied([terms[0]!, this.product()])];
      } else if (op === "pm") {
        this.pos += 1;
        terms = [["Measurement", whole(), this.term([])]];
      } else if (op === "allover" || op === "over") {
        this.pos += 1;
        terms = [["Divide", plain(whole()), this.denominator(op === "allover")]];
      } else if (op === "times" && (paused || terms.length === 1)) {
        this.pos += 1;
        terms = [multiplied([whole(), this.product()])];
      } else if (op === "allsquared" || op === "allcubed" || (this.pos === this.groupPower && (op === "squared" || op === "cubed"))) {
        this.pos += 1;
        terms = [["Power", bracketed(whole()), op.endsWith("squared") ? 2 : 3]];
      } else if (op === "allpower") {
        this.pos += 1;
        const base = bracketed(whole());
        terms = [["Power", base, this.exponent(base)]];
      } else {
        this.pos = start;
        this.before = outer;
        return whole();
      }
    }
  }

  private term(before: MathJson[]): MathJson {
    this.before = before;
    if (this.take("minus")) return ["Negate", this.product()];
    if (this.take("pm")) return ["PlusMinus", this.product()];
    this.take("plus");
    return this.product();
  }

  /**
   * "x plus two multiplied by x plus three" is nearly always two brackets, and
   * "three times x plus two" could be either.
   */
  private groupedProduct(): MathJson | null {
    const start = this.pos;
    const isEnd = (t: Token, i: number) =>
      t.kind === "pause" ? !this.operatorFollows(i) : t.kind === "op" && (t.op in RELATION_LATEX || ["is", "or", "and", "if", "otherwise", "union", "intersection", "allover", "allsquared", "allcubed", "allpower", "wrt", "from", "to", "comma"].includes(t.op));
    const end = this.find(isEnd);
    const cuts: number[] = [];
    for (let i = this.find((t) => t.kind === "op" && t.op === "times"); i < end; i = this.find((t) => t.kind === "op" && t.op === "times", i + 1)) cuts.push(i);
    if (cuts.length === 0) return null;
    const pieces = [start, ...cuts.map((c) => c + 1)].map((from, k) => ({ from, to: cuts[k] ?? end }));
    const isAdditive = ({ from, to }: { from: number; to: number }) => this.find((t, i) => i > from && i < to && t.kind === "op" && (t.op === "plus" || t.op === "minus") && !this.isSign(i), from) < to;
    const additive = pieces.map(isAdditive);
    // A prefix such as "root" or "the integral of" takes in what follows by rules of its own.
    const reaches = (t: Token) => t.kind === "fn" || (t.kind === "op" && ["over", "sqrt", "cbrt", "integral", "derivative", "limit", "sum", "prod", "of", "power", "absof", "logbase"].includes(t.op));
    if (!additive.includes(true) || (cuts.length > 1 && additive.includes(false)) || this.find(reaches) < end) return null;
    const isPaused = cuts.some((c) => this.tokens[c - 1]?.kind === "pause" || this.tokens[c + 1]?.kind === "pause");
    const every = !additive.includes(false);
    // With signs and not words between them, they go by the usual rules: 5 × 2x + 3 is 10x + 3.
    const isWritten = (i: number) => i < end && /^[-+]$/.test(this.source[i] ?? "");
    const isSaid = this.find((t, i) => i > start && i < end && t.kind === "op" && (t.op === "plus" || t.op === "minus") && !this.isSign(i) && !isWritten(i)) < end;
    const isMarked = this.find((t) => t.kind === "op" && t.op === "inbrackets") < end;
    if (!isSaid && !isPaused && !isMarked) return null;
    if (this.choose("product", isMarked ? [0.98, 0.02] : isPaused ? [0.92, 0.08] : every ? [0.65, 0.35] : [0.45, 0.55]) !== 0) return null;
    const factors = pieces.map(({ from, to }, k) => {
      this.pos = from;
      return this.until(to, () => {
        this.skipPause();
        const part = this.apart(() => this.sum());
        return additive[k] ? bracketed(part) : part;
      });
    });
    return multiplied(factors);
  }
  /** Whether a minus is a sign and not a subtraction. */
  private isSign(i: number): boolean {
    const previous = this.tokens[i - 1];
    return !previous || (previous.kind === "op" && !["squared", "cubed", "close", "factorial", "prime", "percent", "degrees"].includes(previous.op));
  }
  private operatorFollows(i: number): boolean {
    const next = this.tokens[i + 1];
    return next?.kind === "op" && ["plus", "minus", "times", "over", "allover", "pm"].includes(next.op);
  }

  private product(): MathJson {
    const { before } = this;
    /** What is between one times sign and the next: 5 × 2x is 5 and 2x, rather than 5, 2 and x. */
    let groups: MathJson[][] = [[this.factor()]];
    let hasDot = false;
    const whole = () => multiplied(groups.map((group) => multiplied(group)), hasDot);
    const become = (json: MathJson) => (groups = [[json]]);
    for (;;) {
      const op = this.opAt();
      if (op === "times" || op === "dot") {
        this.pos += 1;
        this.before = [];
        // "x multiplied by itself"
        if (this.isWord("itself")) {
          this.pos += 1;
          const all = whole();
          become(["Power", typeof all === "object" ? bracketed(all) : all, 2]);
          continue;
        }
        const next = this.factor();
        hasDot ||= op === "dot";
        groups.push([next]);
      } else if (op === "cross") {
        this.pos += 1;
        become(["Cross", whole(), this.factor()]);
      } else if (op === "choose") {
        this.pos += 1;
        become(["Binomial", whole(), this.factor()]);
      } else if (op === "composed") {
        this.pos += 1;
        become(["Ring", whole(), this.factor()]);
      } else if (op === "over") {
        // "x plus two over three" may have all of "x plus two" on top.
        const canReachBack = before.length > 0 && !before.some((t) => someNode(t, (n) => headOf(n) === "Divide" || headOf(n) === "Integrate" || headOf(n) === "Limit"));
        if (canReachBack && this.choose("numerator", [0.5, 0.5]) === 1) return whole();
        this.pos += 1;
        become(["Divide", plain(whole()), this.denominator()]);
      } else if (this.startsFactor()) {
        this.before = [];
        groups.at(-1)!.push(this.factor());
      } else {
        return whole();
      }
    }
  }

  /** Whether the next token can stand beside the last factor with nothing between them. */
  private startsFactor(k = 0): boolean {
    const token = this.peek(k);
    if (!token) return false;
    if (token.kind === "id" || token.kind === "fn") return true;
    return token.kind === "op" && ["open", "sqrt", "cbrt", "logbase", "quantity", "squareof", "cubeof", "absof", "integral", "sum", "bar"].includes(token.op) && !(token.op === "bar" && this.bars > 0);
  }

  /** Whether "plus …" follows directly, with nothing after it that plainly starts something new. */
  private canExtend(): boolean {
    const op = this.opAt();
    if (op !== "plus" && op !== "minus") return false;
    const first = this.peek(1);
    if (first?.kind !== "num" && first?.kind !== "id") return false;
    const end = this.find((t, i) => i > this.pos && (t.kind === "pause" || (t.kind === "op" && (t.op in RELATION_LATEX || ["plus", "minus", "pm", "is", "or", "and", "wrt", "if", "to", "from", "allover", "allsquared", "allpower"].includes(t.op)))));
    for (let i = this.pos + 1; i < end; i += 1) {
      const token = this.tokens[i]!;
      if (token.kind === "fn" || (token.kind === "op" && ["over", "of", "sub", "sqrt", "cbrt", "integral", "derivative", "sum", "limit", "logbase", "absof"].includes(token.op))) return false;
    }
    return true;
  }

  /** Reads on from a first term to the end of the sum it is in. */
  private restOfSum(first: MathJson): MathJson {
    const terms = [first];
    for (;;) {
      const op = this.opAt();
      if (op !== "plus" && op !== "minus") return this.build(terms);
      this.pos += 1;
      this.before = [];
      const term = this.product();
      terms.push(op === "minus" ? ["Negate", term] : term);
    }
  }

  /** `isWhole` after "all over", which is used when more than one thing is involved. */
  private denominator(isWhole = false): MathJson {
    this.skipThe();
    const start = this.peek();
    let below = this.factor();
    if (start?.kind === "op" && (start.op === "open" || start.op === "quantity")) return plain(below);
    if (this.startsFactor() && !(this.peek()?.kind === "fn")) {
      if (!isNumber(below) || isWhole || this.choose("denominator-product", [0.5, 0.5]) === 0) {
        const factors = [below];
        while (this.startsFactor()) factors.push(this.factor());
        below = multiplied(factors);
      }
    }
    if (this.canExtend() && this.choose("denominator", isWhole ? [0.3, 0.7] : [0.5, 0.5]) === 1) return this.restOfSum(below);
    return below;
  }

  // --------------------------------------------------------------- factors

  private factor(): MathJson {
    if (this.take("minus")) return ["Negate", this.factor()];
    const { before } = this;
    const start = this.pos;
    let base = this.primary();
    for (;;) {
      const op = this.opAt();
      if (op === "squared" || op === "cubed") {
        const single = this.pos === start + 1 && isNumber(base) && before.some((t) => variablesIn(t).length > 0);
        if (single && this.choose("group-power", [0.45, 0.55]) === 1) {
          this.groupPower = this.pos;
          return base;
        }
        this.pos += 1;
        base = ["Power", base, op === "squared" ? 2 : 3];
      } else if (op === "power") {
        this.pos += 1;
        base = ["Power", base, this.exponent(base)];
      } else if (op === "factorial") {
        this.pos += 1;
        base = ["Factorial", base];
      } else if (op === "percent") {
        this.pos += 1;
        // "Ten percent of fifty"
        base = this.take("of") ? ["InvisibleOperator", ["Divide", base, 100], this.asFactor()] : ["Percent", base];
      } else if (op === "doubled" || op === "tripled") {
        this.pos += 1;
        base = multiplied([op === "doubled" ? 2 : 3, base]);
      } else if (op === "halved") {
        this.pos += 1;
        base = ["Divide", base, 2];
      } else if (op === "degrees") {
        this.pos += 1;
        base = ["Degrees", base];
      } else if (op === "sub") {
        this.pos += 1;
        base = this.subscripted(base);
      } else if (op === "inverse") {
        this.pos += 1;
        base = ["Power", base, ["Negate", 1]];
      } else if (op === "hat") {
        this.pos += 1;
        base = ["OverHat", base];
      } else {
        return base;
      }
    }
  }

  /** Something to multiply by, in brackets if it needs them. */
  private asFactor(): MathJson {
    const value = this.apart(() => this.factor());
    return typeof value === "number" || headOf(value) === "Add" ? bracketed(value) : value;
  }

  private subscripted(base: MathJson): MathJson {
    const index = this.apart(() => this.primary());
    const whole = typeof index === "string" && this.canExtend() && this.choose("exponent", [0.35, 0.65]) === 1 ? this.restOfSum(index) : index;
    return typeof base === "string" && (typeof whole === "number" || typeof whole === "string") ? `${base}_${whole}` : ["Subscript", base, plain(whole)];
  }

  private exponent(base: MathJson): MathJson {
    const token = this.peek();
    const isNatural = base === "e" || base === "ExponentialE";
    if (token?.kind === "ord") {
      this.pos += 1;
      if (this.isWord("power")) this.pos += 1;
      return token.n;
    }
    this.skipThe();
    const isGrouped = this.isOp("open") || this.isOp("quantity");
    const isNegative = this.take("minus");
    const signed = (json: MathJson): MathJson => (isNegative ? ["Negate", json] : json);
    let raised = this.apart(() => this.factor());
    if (this.isWord("power")) this.pos += 1;
    if (isGrouped) return signed(plain(raised));
    if (this.startsFactor() && this.peek()?.kind === "id") {
      if (!isNumber(raised) || this.choose("exponent-product", isNatural ? [0.95, 0.05] : [0.5, 0.5]) === 0) {
        const factors = [raised];
        while (this.peek()?.kind === "id") factors.push(this.factor());
        raised = multiplied(factors);
      }
    }
    if (this.isOp("over") && this.peek(1)?.kind !== "op" && this.choose("exponent-fraction", raised === 1 ? [0.95, 0.05] : [0.5, 0.5]) === 0) {
      this.pos += 1;
      raised = ["Divide", raised, this.factor()];
    }
    const canGrow = !isNumber(raised) || typeof base === "number";
    if (canGrow && this.canExtend() && this.choose("exponent", [0.5, 0.5]) === 1) return this.restOfSum(signed(raised));
    return signed(raised);
  }

  // -------------------------------------------------------------- the rest

  private bars = 0;

  private primary(): MathJson {
    this.skipThe();
    const token = this.peek();
    if (!token) return this.fail();
    switch (token.kind) {
      case "num": return this.number(token.value);
      case "id": return this.letter(token.name);
      case "fn": return this.named(token.head);
      case "ord": {
        if (token.isFraction) {
          this.pos += 1;
          this.take("of");
          return ["Divide", 1, token.n];
        }
        if (this.isOp("rootof", 1) || this.isOp("sqrt", 1)) {
          this.pos += 2;
          return ["Root", this.scoped("root", true), token.n];
        }
        if (this.isOp("derivative", 1)) {
          this.pos += 2;
          return this.derivative(token.n);
        }
        return this.fail();
      }
      case "op": return this.operator(token.op);
      case "word": {
        if (token.word === "nth" && this.isOp("rootof", 1)) {
          this.pos += 2;
          return ["Root", this.scoped("root", true), "n"];
        }
        return this.miswritten();
      }
      default: return this.fail();
    }
  }

  /** A word that is not mathematical but is often written for one that is. */
  private miswritten(): MathJson {
    const meant = meantBy(this.peek());
    if (!meant) return this.fail();
    this.repairs += 1;
    this.weight *= 0.9;
    return meant.kind === "fn" ? this.named(meant.head) : this.letter(meant.name);
  }

  private number(value: number): MathJson {
    this.pos += 1;
    const next = this.peek();
    if (next?.kind === "ord" && next.n > 2) {
      this.pos += 1;
      this.take("of");
      return ["Divide", value, next.n];
    }
    if (next?.kind === "ord" && next.isFraction) {
      this.pos += 1;
      this.take("of");
      return ["Divide", value, next.n];
    }
    // "three and a half"
    const [one, part] = [this.peek(1), this.peek(2)];
    if (this.isOp("and") && one?.kind === "num" && part?.kind === "ord" && part.isFraction && (part.n === 2 || part.n === 4) && one.value < part.n) {
      this.pos += 3;
      return value + one.value / part.n;
    }
    return value;
  }

  private letter(name: string): MathJson {
    if (name === "d") {
      const derivative = this.leibniz();
      if (derivative) return derivative;
    }
    this.pos += 1;
    let f: MathJson = name;
    let primes = 0;
    while (this.isOp("prime") || this.isOp("doubleprime")) primes += this.take("prime") ? 1 : (this.pos += 1, 2);
    if (this.isOp("sub") || (this.peek()?.kind === "num" && this.tokens[this.pos]!.at === this.tokens[this.pos - 1]!.end)) {
      this.take("sub");
      f = this.subscripted(name);
    }
    const isInverse = this.isOp("inverse") && (this.isOp("of", 1) || this.isOp("open", 1));
    if (isInverse) this.pos += 1;
    const head = (argument: MathJson): MathJson => {
      if (primes > 0) return ["Apply", ["Derivative", f, primes], plain(argument)];
      return ["InvisibleOperator", isInverse ? ["Power", f, ["Negate", 1]] : f, bracketed(argument)];
    };
    if (this.take("of")) return head(this.scoped("function", true));
    if ((primes > 0 || isInverse) && this.isOp("open")) return head(this.bracket());
    if (primes > 0) return ["Apply", ["Derivative", f, primes], soleVariable(0)];
    return f;
  }

  /** "d by dx of …", "dy by dx" and "d squared y by dx squared". */
  private leibniz(): MathJson | null {
    const start = this.pos;
    this.pos += 1;
    const order = this.take("squared") ? 2 : this.take("cubed") ? 3 : 1;
    const top = this.peek()?.kind === "id" && !this.isLetter("d") ? (this.tokens[this.pos++] as { name: string }).name : null;
    const isDivided = this.take("by") || this.take("over");
    if (this.isLetter("d") && this.peek(1)?.kind === "id" && (isDivided || top !== null)) {
      const variable = (this.peek(1) as { name: string }).name;
      this.pos += 2;
      if (order > 1) this.take(order === 2 ? "squared" : "cubed");
      if (top !== null) return repeated(top, variable, order);
      this.take("of");
      return repeated(bracketed(this.wide()), variable, order);
    }
    this.pos = start;
    return null;
  }

  /** The argument of something that takes in all that follows it, up to an equals sign. */
  private wide(): MathJson {
    const end = this.find((t, i) => (t.kind === "pause" && !this.operatorFollows(i)) || (t.kind === "op" && (t.op in RELATION_LATEX || ["is", "or", "and", "wrt", "if", "from"].includes(t.op))));
    return this.apart(() => this.until(end, () => this.sum()));
  }

  /**
   * What "root" or "sine" applies to: the next few words, or everything up to
   * the end of the sum. From "square root of x plus three", nobody can tell.
   */
  private scoped(kind: "root" | "function" | "absolute-value", hasOf: boolean, isTrig = false): MathJson {
    this.skipThe();
    const start = this.peek();
    if (this.isOp("open") || this.isOp("quantity")) return kind === "root" || kind === "absolute-value" ? plain(this.primary()) : this.primary();
    const isNegative = this.take("minus");
    const factors: MathJson[] = [];
    const isNested = start?.kind === "op" || start?.kind === "fn" || this.isOp("of", 1);
    if (isNested) {
      factors.push(this.apart(() => this.factor()));
    } else {
      let raised = false;
      do {
        const token = this.peek();
        const letter = this.apart(() => this.primary());
        if (isTrig && token?.kind === "id" && (this.isOp("squared") || this.isOp("cubed"))) {
          // sin(x²) or (sin x)²
          if (this.choose("function-power", [0.55, 0.45]) === 1) {
            factors.push(letter);
            raised = true;
            break;
          }
        }
        let factor = letter;
        while (this.isOp("squared") || this.isOp("cubed") || this.isOp("power")) {
          const op = this.opAt();
          this.pos += 1;
          factor = ["Power", factor, op === "power" ? this.exponent(factor) : op === "squared" ? 2 : 3];
        }
        factors.push(factor);
        if (kind === "root" && isNumber(factor) && this.peek()?.kind === "id" && this.choose("root", hasOf ? [0.85, 0.15] : [0.5, 0.5]) === 1) break;
      } while (this.peek()?.kind === "id" && !this.isOp("of", 1) && !this.isLetter("d") && !raised);
      if (raised) return factors.length === 1 && !isNegative ? factors[0]! : signedProduct(factors, isNegative);
    }
    const tight = signedProduct(factors, isNegative);
    if (this.isOp("over") && this.peek(1)?.kind === "num" && !isNested) {
      const isAngle = factors.some((f) => typeof f === "string" && f.length > 1);
      const take = kind === "function" ? (isAngle ? 0.9 : hasOf ? 0.5 : 0.15) : 0.5;
      if (this.choose("function-fraction", [1 - take, take]) === 1) {
        this.pos += 1;
        return ["Divide", tight, this.factor()];
      }
      return tight;
    }
    if (!this.canExtend()) return tight;
    // The root of x² alone would hardly be written, but the root of x² + y² often is.
    const isEvenPower = kind === "root" && headOf(tight) === "Power" && argsOf(tight)[1] === 2;
    const wide = isEvenPower ? 0.93 : kind === "absolute-value" ? 0.7 : hasOf ? 0.5 : 0.08;
    return this.choose(kind, [1 - wide, wide]) === 1 ? this.restOfSum(tight) : tight;
  }

  private named(first: string): MathJson {
    this.pos += 1;
    let head = first;
    if (this.isOp("inverse") && INVERSE[head]) {
      this.pos += 1;
      head = INVERSE[head]!;
    }
    let power: MathJson | null = null;
    if (this.isOp("squared") || this.isOp("cubed")) {
      power = this.isOp("squared") ? 2 : 3;
      this.pos += 1;
    } else if (this.isOp("power")) {
      this.pos += 1;
      power = this.exponent("Sin");
      if (JSON.stringify(power) === '["Negate",1]' && INVERSE[head]) {
        head = INVERSE[head]!;
        power = null;
      }
    }
    if (head === "Log" && this.isWord("base")) {
      this.pos += 1;
      return this.logarithm();
    }
    const hasOf = this.take("of");
    const body = this.scoped("function", hasOf, TRIG.has(head) && power === null);
    const last = this.taken.at(-1);
    const applied: MathJson = [head, plain(body)];
    // The choice above left the power for the whole function.
    if (last?.kind === "function-power" && last.pick === 1 && (this.isOp("squared") || this.isOp("cubed"))) {
      const n = this.isOp("squared") ? 2 : 3;
      this.pos += 1;
      return ["Power", applied, n];
    }
    return power === null ? applied : ["Power", applied, power];
  }

  private logarithm(): MathJson {
    const base = this.apart(() => this.primary());
    const hasOf = this.take("of");
    return ["Log", plain(this.scoped("function", hasOf)), base];
  }

  /** Brackets, with a pair or list of values if commas separate them. */
  private bracket(): MathJson {
    // "X bracket x plus one" says where they open, and leaves the end to be understood.
    const isCasual = this.said() === "bracket";
    this.expect("open");
    const parts = [this.apart(() => this.relation())];
    while (this.peek()?.kind === "pause" || this.isOp("comma")) {
      this.pos += 1;
      if (this.isOp("close")) break;
      parts.push(this.apart(() => this.relation()));
    }
    if (isCasual && this.pos >= this.tokens.length) this.weight *= 0.9;
    else this.expect("close");
    return ["Delimiter", parts.length === 1 ? parts[0]! : ["Sequence", ...parts]];
  }

  private range(): MathJson {
    if (this.isOp("open")) {
      const [from, to] = [this.pos, 0];
      const pair = plain(this.bracket());
      if (headOf(pair) !== "Sequence" || argsOf(pair).length !== 2) this.fail();
      const isSquare = (i: number) => /[[\]]/.test(this.source[i] ?? "");
      const [low, high] = argsOf(pair) as [MathJson, MathJson];
      return ["Interval", isSquare(from + to) ? low : ["Open", low], isSquare(this.pos - 1) ? high : ["Open", high]];
    }
    const isOpen = this.isOp("openinterval");
    this.pos += 1;
    this.take("from");
    const low = this.apart(() => this.sum());
    this.skipPause();
    if (!this.take("to") && !this.take("comma") && !this.take("and")) this.fail();
    const high = this.apart(() => this.sum());
    return ["Interval", isOpen ? ["Open", low] : low, isOpen ? ["Open", high] : high];
  }
  /** What was written for each token, for telling [ from (. */
  source: string[] = [];

  private bounds(): [MathJson, MathJson] | null {
    if (!this.take("from") && !(this.isWord("between") && (this.pos += 1))) return null;
    const isLink = (t: Token) => t.kind === "op" && (t.op === "to" || t.op === "and" || t.op === "To");
    const from = this.until(this.find(isLink), () => this.apart(() => this.sum()));
    if (this.pos >= this.limit) this.fail();
    this.pos += 1;
    const end = this.find((t) => (t.kind === "op" && (t.op === "of" || t.op === "wrt" || t.op in RELATION_LATEX || t.op === "is")) || t.kind === "pause");
    // A bound is a single value: "to two of x", "to infinity".
    return [from, this.until(end, () => this.apart(() => this.sum()))];
  }

  private operator(op: string): MathJson {
    switch (op) {
      case "open": return this.bracket();
      case "quantity": {
        this.pos += 1;
        let additive = false;
        const end = this.find((t, i) => {
          if (t.kind === "pause") return true;
          if (t.kind !== "op") return false;
          if ((t.op === "plus" || t.op === "minus") && i > this.pos) additive = true;
          const closes = additive && ["squared", "cubed", "power", "over", "times"].includes(t.op) && this.tokens[i - 1]?.kind !== "op";
          return t.op === "endquantity" || t.op in RELATION_LATEX || closes || t.op.startsWith("all");
        });
        const inner = this.apart(() => this.until(end, () => this.sum()));
        this.take("endquantity");
        return ["Delimiter", inner];
      }
      case "sqrt": this.pos += 1; return ["Sqrt", this.scoped("root", this.tokens[this.pos - 1]!.end - this.tokens[this.pos - 1]!.at > 6)];
      case "cbrt": this.pos += 1; return ["Root", this.scoped("root", true), 3];
      case "nthroot": this.pos += 1; return ["Root", this.scoped("root", true), "n"];
      case "logbase": this.pos += 1; return this.logarithm();
      case "absof": this.pos += 1; return ["Abs", this.scoped("absolute-value", true)];
      case "bar": {
        this.pos += 1;
        this.bars += 1;
        const inner = this.apart(() => this.sum());
        this.bars -= 1;
        this.expect("bar");
        return ["Abs", inner];
      }
      case "integral": return this.integral();
      case "derivative": this.pos += 1; return this.derivative(1);
      case "secondderivative": this.pos += 1; return this.derivative(2);
      case "thirdderivative": this.pos += 1; return this.derivative(3);
      case "partial": this.pos += 1; return this.derivative(1, true);
      case "limit": return this.limitOf();
      case "sum": case "prod": return this.series(op === "sum" ? "Sum" : "Product");
      case "det": this.pos += 1; this.take("of"); this.take("matrix"); return ["Determinant", capital(this.factor())];
      case "vector": this.pos += 1; return ["OverVector", this.primary()];
      case "matrix": return this.matrix(null);
      case "openset": return this.set();
      case "twice": case "thrice": {
        this.pos += 1;
        this.take("of");
        const n = op === "twice" ? 2 : 3;
        const value = this.factor();
        const factors = [value];
        while (this.startsFactor() && this.peek()?.kind === "id") factors.push(this.factor());
        return multiplied([n, ...factors]);
      }
      // "Square x plus one" and "the square of x plus one"
      case "squared": case "cubed": case "squareof": case "cubeof": {
        this.pos += 1;
        const n = op.startsWith("square") ? 2 : 3;
        const isLoose = op.endsWith("of");
        const value = isLoose ? this.scoped("function", true) : this.factor();
        return ["Power", isLoose || headOf(value) === "Add" ? grouped(value) : value, n];
      }
      case "difference": case "quotient": {
        const from = this.pos;
        this.pos += 1;
        const isLink = (t: Token, i: number) => i > from && t.kind === "op" && (t.op === "and" || (op === "quotient" && t.op === "to"));
        const first = this.apart(() => this.until(this.find(isLink), () => this.sum()));
        if (this.pos >= this.limit) this.fail();
        this.pos += 1;
        const second = this.apart(() => this.product());
        const all = this.canExtend() && this.choose("sum", [0.5, 0.5]) === 1 ? this.restOfSum(second) : second;
        if (op === "quotient") return ["Divide", plain(first), plain(all)];
        const difference: MathJson = ["Delimiter", ["Add", first, ["Negate", headOf(all) === "Add" ? bracketed(all) : all]]];
        this.loose.add(difference);
        return difference;
      }
      case "reciprocal": this.pos += 1; return ["Divide", 1, plain(this.scoped("function", true))];
      case "interval": case "openinterval": return this.range();
      case "point": {
        this.pos += 1;
        if (this.isOp("open")) return this.bracket();
        const parts = [this.apart(() => this.sum())];
        while (this.peek()?.kind === "pause" || this.isOp("comma")) {
          this.pos += 1;
          parts.push(this.apart(() => this.sum()));
        }
        return parts.length > 1 ? ["Delimiter", ["Sequence", ...parts]] : this.fail();
      }
      default: return this.miswritten();
    }
  }

  private set(): MathJson {
    this.expect("openset");
    const parts: MathJson[] = [];
    for (;;) {
      parts.push(this.apart(() => this.sum()));
      this.skipPause();
      if (this.take("closeset") || this.pos >= this.limit) return ["Set", ...parts];
      this.take("comma");
      this.take("and");
      this.skipPause();
    }
  }

  private derivative(order: number, isPartial = false): MathJson {
    this.expect("of");
    const body = this.wide();
    this.skipPause();
    const variable = this.withRespectTo() ?? soleVariable(body);
    if (isPartial) return ["PartialDerivative", bracketed(body), variable];
    return repeated(typeof body === "string" && body !== variable ? body : bracketed(body), variable, order);
  }
  private withRespectTo(): string | null {
    if (!this.take("wrt")) return null;
    const variable = this.primary();
    return typeof variable === "string" ? variable : this.fail();
  }

  private integral(): MathJson {
    this.pos += 1;
    let range = this.bounds();
    this.take("of");
    const isD = (t: Token, i: number) => t.kind === "id" && t.name === "d" && this.tokens[i + 1]?.kind === "id" && i > this.pos;
    const marker = this.find(isD);
    const next = this.find((t, i) => (t.kind === "pause" && !this.operatorFollows(i)) || (t.kind === "op" && (t.op in RELATION_LATEX || ["is", "or", "and", "from", "wrt"].includes(t.op))) || (t.kind === "word" && t.word === "between"));
    let variable: string | null = null;
    let body: MathJson;
    if (marker < next) {
      body = this.apart(() => this.until(marker, () => this.sum()));
      this.pos += 1;
      const letter = this.primary();
      variable = typeof letter === "string" ? letter : this.fail();
    } else {
      body = this.apart(() => this.until(next, () => this.sum()));
      this.skipPause();
      variable = this.withRespectTo();
    }
    range ??= this.bounds();
    variable ??= this.withRespectTo() ?? soleVariable(body);
    return ["Integrate", body, range ? ["Tuple", variable, ...range] : variable];
  }

  private limitOf(): MathJson {
    this.pos += 1;
    let body: MathJson | null = null;
    if (this.take("of")) body = this.apart(() => this.until(this.find((t) => t.kind === "op" && t.op === "as"), () => this.sum()));
    this.expect("as");
    const variable = this.primary();
    if (typeof variable !== "string") this.fail();
    this.expect("To");
    const isEnd = (t: Token) => t.kind === "pause" || (t.kind === "op" && ["of", "from", "is"].includes(t.op)) || (t.kind === "op" && t.op in RELATION_LATEX);
    const target = this.apart(() => this.until(this.find(isEnd), () => this.sum()));
    let side: 1 | -1 | null = null;
    if (this.take("from")) {
      this.skipThe();
      const word = this.peek();
      if (word?.kind !== "word" || !["left", "right", "above", "below"].includes(word.word)) this.fail();
      this.pos += 1;
      side = word.word === "right" || word.word === "above" ? 1 : -1;
    }
    if (body === null) {
      this.skipPause();
      this.take("of");
      body = this.wide();
    }
    return ["Limit", ["Function", body, variable], target, ...(side === null ? [] : [side])];
  }

  private series(head: "Sum" | "Product"): MathJson {
    this.pos += 1;
    /** `letter` is what is counted when the words don't say, as in "the sum of k squared from 1 to 10". */
    const range = (letter: string | null = null): MathJson => {
      const next = this.tokens[this.pos + 1];
      const isNamed = this.peek()?.kind === "id" && next?.kind === "op" && (next.op === "is" || next.op in RELATION_LATEX);
      const variable = letter !== null && !isNamed ? letter : this.primary();
      if (letter === null || isNamed) {
        if (typeof variable !== "string" || !this.relationOp()) this.fail();
        this.pos += 1;
      }
      const isTo = (t: Token) => t.kind === "op" && t.op === "to";
      const from = this.apart(() => this.until(this.find(isTo), () => this.sum()));
      this.expect("to");
      const to = this.apart(() => this.until(this.find((t) => t.kind === "pause" || (t.kind === "op" && (t.op === "of" || t.op in RELATION_LATEX))), () => this.sum()));
      return ["Tuple", variable, from, to];
    };
    if (this.take("from")) {
      const index = range();
      this.skipPause();
      this.take("of");
      const body = this.apart(() => this.product());
      return [head, this.canExtend() && this.choose("sum", [0.5, 0.5]) === 1 ? bracketed(this.restOfSum(body)) : body, index];
    }
    this.expect("of");
    // "the sum of x and y"
    const link = this.find((t) => t.kind === "op" && (t.op === "and" || t.op === "from"));
    const first = this.apart(() => this.until(link, () => this.sum()));
    if (this.take("from")) {
      const letters = variablesIn(first);
      return [head, headOf(first) === "Add" ? bracketed(first) : first, range(letters.length === 1 ? letters[0] : null)];
    }
    this.expect("and");
    if (head === "Sum") {
      // "The sum of x and y squared" may square the whole sum.
      const isRaised = this.peek(1)?.kind === "op" && ["squared", "cubed"].includes((this.peek(1) as { op: string }).op) && (this.peek()?.kind === "id" || this.peek()?.kind === "num") && this.endsAfter(2);
      if (isRaised && this.choose("group-power", [0.5, 0.5]) === 1) {
        const last = this.primary();
        return ["Power", bracketed(["Add", first, last]), this.opAtThenPass() === "squared" ? 2 : 3];
      }
      return ["Add", first, this.apart(() => this.product())];
    }
    const second = this.apart(() => this.product());
    // "The product of x plus one and x minus two" is two brackets, since the first is one.
    const isSum = this.canExtend() && this.choose("sum", headOf(first) === "Add" ? [0.08, 0.92] : [0.55, 0.45]) === 1;
    return multiplied([first, isSum ? this.restOfSum(second) : second].map((x) => (headOf(x) === "Add" ? bracketed(x) : x)));
  }

  private opAtThenPass(): string | null {
    const op = this.opAt();
    this.pos += 1;
    return op;
  }

  /** "two by two matrix one two three four", or rows separated by "and" or pauses. */
  matrix(size: [number, number] | null): MathJson {
    this.expect("matrix");
    while (this.isWord("with") || this.isWord("entries") || this.isWord("rows")) this.pos += 1;
    this.skipPause();
    if (size === null && this.peek()?.kind === "id" && this.peek(1)?.kind !== "id" && this.peek(1)?.kind !== "num") return capital(this.primary());
    const rows: MathJson[][] = [[]];
    while (this.pos < this.limit) {
      const token = this.peek()!;
      if (token.kind === "pause" || this.isOp("comma") || this.isOp("and")) {
        const isRow = this.isOp("and") || token.kind === "pause";
        this.pos += 1;
        if (isRow && size === null && rows.at(-1)!.length > 1) rows.push([]);
        continue;
      }
      if (token.kind === "op" && !["minus", "open"].includes(token.op)) break;
      const isNegative = this.take("minus");
      const entry = this.apart(() => this.primary());
      rows.at(-1)!.push(isNegative ? ["Negate", entry] : entry);
    }
    const all = rows.flat();
    const [m, n] = size ?? (rows.length > 1 ? [rows.length, rows[0]!.length] : [Math.sqrt(all.length), Math.sqrt(all.length)]);
    if (!Number.isInteger(m) || m * n !== all.length || all.length === 0 || (rows.length > 1 && rows.some((r) => r.length !== n))) this.fail();
    return ["Matrix", ["List", ...Array.from({ length: m }, (_, i): MathJson => ["List", ...all.slice(i * n, (i + 1) * n)])]];
  }
}

/** What is raised to a power, in brackets unless it is a single thing. */
const grouped = (json: MathJson): MathJson => (typeof json === "string" || (typeof json === "number" && json >= 0) ? json : bracketed(json));

/** Sets and matrices are named by capitals, which people often leave out in words. */
const capital = (json: MathJson): MathJson => (typeof json === "string" && /^[a-z]$/.test(json) ? json.toUpperCase() : json);

export const isRelation = (json: MathJson): boolean => (headOf(json) ?? "") in RELATION_LATEX;

const signedProduct = (factors: MathJson[], isNegative: boolean): MathJson => (isNegative ? ["Negate", multiplied(factors)] : multiplied(factors));

const isLetter = (json: MathJson): boolean => typeof json === "string" && !CONSTANT.has(json);

/** Factors side by side, or with a dot where a number would run into what is before it. */
function multiplied(factors: MathJson[], isDotted = false): MathJson {
  if (factors.length === 1) return factors[0]!;
  const [first, second] = factors as [MathJson, MathJson];
  if (factors.length === 2 && !isDotted) {
    // x × x is x², and x × 5 is 5x.
    if (isLetter(first) && first === second) return ["Power", first, 2];
    if (typeof second === "number" && (isLetter(first) || (headOf(first) === "Power" && isLetter(argsOf(first)[0]!)))) return multiplied([second, first]);
  }
  const parts = factors.map((f) => (headOf(f) === "Add" || headOf(f) === "Measurement" ? bracketed(f) : f));
  const flat = parts.flatMap((f) => (headOf(f) === "InvisibleOperator" && !(argsOf(f).length === 2 && headOf(argsOf(f)[1]!) === "Delimiter" && typeof argsOf(f)[0] === "string") ? argsOf(f) : [f]));
  const needsDot = isDotted || parts.slice(1).some((f, i) => (typeof f === "string" && f === parts[i]) || typeof f === "number" || (Array.isArray(f) && typeof f[1] === "number" && ["InvisibleOperator", "Power"].includes(headOf(f)!)));
  return needsDot ? ["Multiply", ...parts] : ["InvisibleOperator", ...flat];
}

const repeated = (body: MathJson, variable: string, order: number): MathJson => {
  let result = body;
  for (let i = 0; i < order; i += 1) result = ["D", result, variable];
  return result;
};

/** "two by two matrix …" has its size in front, which no other phrase does. */
function sizeInFront(tokens: Token[]): { size: [number, number]; at: number } | null {
  const [m, by, n, matrix] = tokens;
  if (m?.kind !== "num" || n?.kind !== "num" || by?.kind !== "op" || (by.op !== "by" && (by.op !== "times" || tokens[4]?.kind === "id")) || matrix?.kind !== "op" || matrix.op !== "matrix") return null;
  return { size: [m.value, n.value], at: 3 };
}

/** Only symbols and letters, as in "1/x + 2". Words follow no such rules. */
const isSymbolic = (text: string): boolean => /[-+*/^=<>()]/.test(text) && !/[a-z]{3,}/i.test(text.replace(/\b(times|into|sin|cos|tan|sec|csc|cot|log|ln|exp|pi|theta|alpha|beta|sqrt)\b/gi, " "));

export function parseWords(written: string, preferences: Preferences = new Map()): ParseOutcome {
  const text = tidy(written);
  const tokens = tokenise(text);
  while (tokens.at(-1)?.kind === "pause") tokens.pop();
  while (tokens[0]?.kind === "pause") tokens.shift();
  if (tokens.length === 0) return { status: "failed", reason: "empty", word: null };
  const source = tokens.map((t) => text.slice(t.at, t.end));
  const isSymbols = isSymbolic(written);

  const found = new Map<string, Reading>();
  let failure: Failure | null = null;
  let repairs = 0;
  const signed = tokenise(text, true).slice(0, tokens.length);
  const isUnsure = signed.some((t, i) => t.kind !== tokens[i]!.kind);
  const queue: { decisions: number[]; isTimes: boolean }[] = [{ decisions: [], isTimes: false }, ...(isUnsure ? [{ decisions: [], isTimes: true }] : [])];
  for (let run = 0; run < MOST_RUNS && queue.length > 0; run += 1) {
    const { decisions, isTimes } = queue.shift()!;
    const read = isTimes ? signed : tokens;
    const sized = sizeInFront(read);
    const parser = new Parser(sized ? read.slice(sized.at) : read, decisions, preferences, isSymbols);
    parser.source = source;
    const sign = { kind: "times-sign", pick: isTimes ? 1 : 0 } as const;
    if (isUnsure && preferences.has("times-sign")) parser.weight = preferences.get("times-sign")!.pick === sign.pick ? 3 : 1;
    try {
      const json = sized ? parser.matrix(sized.size) : parser.statement();
      const latex = writeLatex(json);
      const known = found.get(latex);
      const choices = [...(isUnsure ? [sign] : []), ...parser.taken.map(({ kind, pick }) => ({ kind, pick }))];
      if (known) known.weight += parser.weight;
      else found.set(latex, { json, latex, weight: parser.weight, choices });
      repairs = Math.max(repairs, parser.repairs);
    } catch (error) {
      if (!(error instanceof Failure) && !(error instanceof UnwritableError)) throw error;
      if (error instanceof Failure && (!failure || error.at > failure.at)) failure = error;
    }
    parser.taken.slice(decisions.length).forEach(({ options }, k) => {
      const prefix = parser.taken.slice(0, decisions.length + k).map((t) => t.pick);
      for (let other = 1; other < options; other += 1) queue.push({ decisions: [...prefix, other], isTimes });
    });
  }
  if (found.size === 0) {
    const at = failure?.at ?? 0;
    return { status: "failed", reason: failure?.atEnd ? "unfinished" : "unknown", word: source[at] ?? null };
  }
  const total = [...found.values()].reduce((sum, r) => sum + r.weight, 0);
  const readings = [...found.values()]
    .map((r) => ({ ...r, weight: r.weight / total }))
    .sort((a, b) => b.weight - a.weight)
    .filter((r) => r.weight > 0.03)
    .slice(0, MOST_READINGS);
  return { status: "read", readings, repairs: repairs + repairsIn(written) };
}

/** Above this share one reading is taken as meant, and the others are only offered. */
export const CLEAR = 0.8;
export const isAmbiguous = (readings: Reading[]): boolean => readings.length > 1 && readings[0]!.weight < CLEAR;
