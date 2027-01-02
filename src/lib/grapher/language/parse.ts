import { literal, mentions, mul, name, num, replace, someNode, usesOf, type Node, type RelationSign } from "./ast";
import { INVERSE_OF, LOOSE, functionNamed, isGreek } from "./names";
import { SyntaxProblem, tokenize, type Token } from "./tokens";

/** What the other lines define, since a(x + 1) is a product unless a is a function. */
export interface Vocabulary {
  functions: ReadonlySet<string>;
  /** Letters that stand for a sequence, so that u_{n-1} is a term of it. */
  sequences: ReadonlySet<string>;
}
export const NO_WORDS: Vocabulary = { functions: new Set(), sequences: new Set() };

const RELATIONS = new Set<string>(["=", "<", "<=", ">", ">=", "!="]);
/** How deeply brackets, fractions and powers may be nested. */
const DEPTH_LIMIT = 200;

export function parse(text: string, words: Vocabulary = NO_WORDS): Node {
  return parseTokens(tokenize(text), words, text.length);
}

export function parseTokens(tokens: Token[], words: Vocabulary, length = tokens.at(-1)?.end ?? 0): Node {
  const parser = new Parser(tokens, words, length);
  return parser.whole();
}

/** Lists of the same length in a list are the rows of a matrix. */
function asMatrix(items: Node[]): Node {
  const rows = items.map((item) => (item.t === "list" && !item.items.some((entry) => entry.t === "range" || entry.t === "list") ? item.items : []));
  return rows.every((row) => row.length > 0 && row.length === rows[0]!.length) ? { t: "matrix", rows } : { t: "list", items };
}

class Parser {
  private i = 0;
  private bars = 0;
  private depth = 0;
  /** Set while reading what an integral is of, where d marks its end. */
  private integrals = 0;

  constructor(private readonly tokens: Token[], private readonly words: Vocabulary, private readonly length: number) {}

  // ------------------------------------------------------------ reading

  private get token(): Token | undefined {
    return this.tokens[this.i];
  }
  private isSym(s: string, ahead = 0): boolean {
    const token = this.tokens[this.i + ahead];
    return token?.k === "sym" && token.s === s;
  }
  private isWord(n: string): boolean {
    return this.token?.k === "word" && this.token.n === n;
  }
  private take(s: string): boolean {
    if (!this.isSym(s)) return false;
    this.i += 1;
    return true;
  }
  private need(s: string, message: string): void {
    if (!this.take(s)) throw new SyntaxProblem(message, this.token?.at ?? this.length, this.token === undefined);
  }
  private fail(message: string, token = this.token): never {
    throw new SyntaxProblem(message, token?.at ?? this.length, token === undefined);
  }
  /** Reads with the position put back if nothing comes of it. */
  private attempt<T>(read: () => T | null): T | null {
    const from = this.i;
    const result = read();
    if (result === null) this.i = from;
    return result;
  }
  private deeper<T>(read: () => T): T {
    this.depth += 1;
    if (this.depth > DEPTH_LIMIT) this.fail("This is nested too deeply.");
    try {
      return read();
    } finally {
      this.depth -= 1;
    }
  }

  // --------------------------------------------------------- statements

  whole(): Node {
    if (this.tokens.length === 0) throw new SyntaxProblem("Nothing is written here.", 0, true);
    const items = [this.item()];
    while (this.take(",")) {
      // A comma left at the end, while the next part is still to be typed.
      if (this.token === undefined) this.fail("Something should follow the comma.");
      items.push(this.item());
    }
    if (this.token) this.unexpected();
    return items.length === 1 ? items[0]! : { t: "seq", items };
  }

  private unexpected(): never {
    const { token } = this;
    if (token?.k === "sym") {
      if ([")", "]", "\\}", "}"].includes(token.s)) this.fail("This closing bracket has no partner.");
      if (token.s === ":") this.fail("A colon belongs inside curly brackets, as in {x < 0: −x}.");
      if (token.s === "rbar") this.fail("This | has no partner.");
    }
    if (token?.k === "text") this.fail(`“${token.s}” is text. Use a note for writing in words.`);
    return this.fail("This part can’t be read as mathematics.");
  }

  private item(): Node {
    const left = this.logic();
    if (this.take("->")) {
      const value = this.logic();
      if (left.t !== "name") this.fail("Only a letter can be given a new value, as in a → a + 1.");
      return { t: "assign", n: (left as { n: string }).n, value };
    }
    if (this.take("~")) return { t: "regress", left, right: this.logic() };
    return left;
  }

  private logic(): Node {
    const parts = [this.conjunction()];
    while (this.take("or")) parts.push(this.conjunction());
    return parts.length === 1 ? parts[0]! : { t: "logic", op: "or", args: parts };
  }
  private conjunction(): Node {
    const parts = [this.relation()];
    while (this.take("and")) parts.push(this.relation());
    return parts.length === 1 ? parts[0]! : { t: "logic", op: "and", args: parts };
  }

  private relation(): Node {
    const args = [this.sum()];
    const signs: RelationSign[] = [];
    while (this.token?.k === "sym" && RELATIONS.has(this.token.s)) {
      signs.push(this.token.s as RelationSign);
      this.i += 1;
      if (this.token === undefined) this.fail("Something should follow the relation sign.");
      args.push(this.sum());
    }
    return signs.length === 0 ? args[0]! : { t: "rel", signs, args };
  }

  // -------------------------------------------------------- expressions

  private sum(): Node {
    return this.deeper(() => {
      let left = this.product();
      while (true) {
        if (this.take("+")) left = { t: "op", op: "+", a: left, b: this.product() };
        else if (this.take("-")) left = { t: "op", op: "-", a: left, b: this.product() };
        else if (this.take("pm")) left = { t: "op", op: "pm", a: left, b: this.product() };
        else return left;
      }
    });
  }

  private product(): Node {
    let left = this.signed();
    while (true) {
      if (this.take("*")) left = { t: "mul", how: "plain", a: left, b: this.signed() };
      else if (this.take("dot")) left = { t: "mul", how: "dot", a: left, b: this.signed() };
      else if (this.take("cross")) left = { t: "mul", how: "cross", a: left, b: this.signed() };
      else if (this.take("/")) left = { t: "op", op: "/", a: left, b: this.signed() };
      else if (this.take("mod")) left = { t: "call", f: "mod", args: [left, this.signed()], prime: 0 };
      else if (this.take("%")) {
        // 20% of something, or a remainder when a number follows straight away.
        left = this.startsOperand() ? { t: "call", f: "mod", args: [left, this.signed()], prime: 0 } : { t: "op", op: "/", a: left, b: num(100) };
      } else if (this.startsOperand()) left = this.beside(left, this.powered());
      else return left;
    }
  }

  /** Two things written side by side. */
  private beside(left: Node, right: Node): Node {
    // 3½ is a mixed number and not 3 × ½.
    if (left.t === "num" && Number.isInteger(left.v) && right.t === "op" && right.op === "/" && right.a.t === "num" && right.b.t === "num" && Number.isInteger(right.a.v) && right.a.v < right.b.v && this.lastWasStacked) {
      return { t: "op", op: "+", a: left, b: right };
    }
    return { t: "mul", how: "plain", a: left, b: right };
  }
  /** Whether the last operand was a fraction written with a line, which is how mixed numbers are written. */
  private lastWasStacked = false;

  private signed(): Node {
    if (this.take("-")) return { t: "neg", a: this.deeper(() => this.signed()) };
    if (this.take("+")) return this.deeper(() => this.signed());
    if (this.take("pm")) return { t: "op", op: "pm", a: num(0), b: this.deeper(() => this.signed()) };
    return this.powered();
  }

  private startsOperand(): boolean {
    const { token } = this;
    if (!token) return false;
    if (token.k === "id") return !(this.integrals > 0 && this.isDifferential());
    if (token.k === "word") return token.n !== "for" && token.n !== "with";
    if (token.k === "num" || token.k === "cmd") return true;
    if (token.k === "env") return !token.isEnd;
    if (token.k !== "sym") return false;
    if (token.s === "|") return this.bars === 0;
    return ["(", "[", "\\{", "{", "lbar", "lfloor", "lceil"].includes(token.s);
  }

  /** `d` and a letter, at the end of an integral. */
  private isDifferential(): boolean {
    const [d, x] = [this.token, this.tokens[this.i + 1]];
    return d?.k === "id" && d.n === "d" && !d.sub && x?.k === "id";
  }

  private powered(): Node {
    const base = this.afterwards(this.primary());
    if (!this.isSym("^")) return base;
    const wasStacked = this.lastWasStacked;
    this.i += 1;
    if (this.take("deg")) return this.afterwards({ t: "mul", how: "plain", a: base, b: { t: "op", op: "/", a: name("pi"), b: num(180) } });
    const exponent = this.exponent();
    this.lastWasStacked = false;
    if (exponent.t === "name" && exponent.n === "degrees") {
      this.lastWasStacked = wasStacked;
      return { t: "mul", how: "plain", a: base, b: { t: "op", op: "/", a: name("pi"), b: num(180) } };
    }
    // Mᵀ is a transpose unless T has been given a value, which only evaluation can tell.
    const whole: Node = { t: "op", op: "^", a: base, b: exponent };
    return this.isSym("^") ? this.fail("Put brackets round a power that is raised to another one.") : this.afterwards(whole);
  }

  private exponent(): Node {
    if (this.take("{")) {
      if (this.take("deg")) {
        this.need("}", "A brace is never closed.");
        return name("degrees");
      }
      if (this.isSym("'") || this.isSym("''")) this.fail("A prime goes straight after the name of a function.");
      const inner = this.deeper(() => this.sum());
      this.need("}", "This power is never closed.");
      return inner;
    }
    if (this.take("-")) return { t: "neg", a: this.exponent() };
    const { token } = this;
    if (token?.k === "num") {
      this.i += 1;
      return num(token.v);
    }
    return this.deeper(() => this.afterwards(this.primary()));
  }

  /** What may follow a value: n!, L[2], P.x. */
  private afterwards(given: Node): Node {
    let node = given;
    while (true) {
      if (this.isSym("!") ) {
        this.i += 1;
        node = { t: "call", f: "factorial", args: [node], prime: 0 };
      } else if (this.isSym("deg")) {
        this.i += 1;
        node = { t: "mul", how: "plain", a: node, b: { t: "op", op: "/", a: name("pi"), b: num(180) } };
      } else if (this.isSym("[") && node.t !== "num" && node.t !== "neg" && !(node.t === "op" && node.op === "^")) {
        this.i += 1;
        const at = this.elements("]");
        if (at.length === 0) this.fail("Say which part of the list is wanted, as in L[2].");
        node = { t: "index", a: node, at: at.length === 1 && at[0]!.t !== "range" ? at[0]! : { t: "list", items: at } };
      } else if (this.isSym(".") && this.tokens[this.i + 1]?.k === "id") {
        const member = this.tokens[this.i + 1] as Extract<Token, { k: "id" }>;
        if (member.n !== "x" && member.n !== "y" && member.n !== "z") this.fail("After a point comes .x, .y or .z.", member);
        this.i += 2;
        node = { t: "member", a: node, m: member.n as "x" | "y" | "z" };
      } else return node;
      this.lastWasStacked = false;
    }
  }

  /** What goes between two brackets, with commas, ranges and conditions. */
  private elements(close: string): Node[] {
    const items: Node[] = [];
    while (!this.take(close)) {
      if (items.length > 0 && !this.take(",")) {
        if (this.isSym("...")) {
          this.i += 1;
          this.take(",");
          const to = this.logic();
          const last = items.pop()!;
          const before = items.length > 0 && items.at(-1)!.t !== "range" ? items.pop()! : null;
          items.push(before ? { t: "range", from: before, next: last, to } : { t: "range", from: last, next: null, to });
          continue;
        }
        if (this.token !== undefined) this.fail("Something in these brackets can’t be read. Commas go between values.");
        this.fail(close === "]" ? "This list is never closed." : "This bracket is never closed.");
      }
      // 1, 2, ..., 10 is written with a comma after the dots as well.
      if (this.isSym("...") && items.length > 0) {
        this.i += 1;
        this.take(",");
        const to = this.logic();
        const last = items.pop()!;
        const before = items.length > 0 && items.at(-1)!.t !== "range" ? items.pop()! : null;
        items.push(before ? { t: "range", from: before, next: last, to } : { t: "range", from: last, next: null, to });
        continue;
      }
      if (this.token === undefined) this.fail(close === "]" ? "This list is never closed." : "This bracket is never closed.");
      items.push(this.logic());
    }
    return items;
  }

  // ----------------------------------------------------------- operands

  private primary(): Node {
    const { token } = this;
    this.lastWasStacked = false;
    if (!token) this.fail("Something is missing at the end.");
    switch (token!.k) {
      case "num":
        this.i += 1;
        return num((token as Extract<Token, { k: "num" }>).v);
      case "id": return this.letter(token as Extract<Token, { k: "id" }>);
      case "word": return this.word(token as Extract<Token, { k: "word" }>);
      case "cmd": return this.deeper(() => this.layout((token as Extract<Token, { k: "cmd" }>).n));
      case "env": return this.deeper(() => this.environment());
      case "text": return this.unexpected();
      case "sym": return this.deeper(() => this.enclosed((token as Extract<Token, { k: "sym" }>).s));
    }
    return this.unexpected();
  }

  private letter(token: Extract<Token, { k: "id" }>): Node {
    this.i += 1;
    const { n, sub, subText } = token;
    if (sub && this.words.sequences.has(n)) {
      return { t: "call", f: n, args: [parseTokens(sub, this.words, token.end)], prime: 0, isTerm: true };
    }
    if (sub && !/^[a-zA-Z0-9]+$/.test(subText)) this.fail("A subscript can hold letters and numbers only, unless it belongs to a sequence such as uₙ = 2uₙ₋₁.", token);
    const full = sub ? `${n}_${subText}` : n;
    if (this.words.functions.has(full)) {
      if (full !== "x" && full !== "y" && full !== "z") return this.ownFunction(full);
      // x(t) is the first part of a path, while the x in x(x + 1) is still a coordinate.
      const part = this.isSym("(") || this.isSym("'") ? this.attempt(() => {
        const found = this.ownFunction(full) as Extract<Node, { t: "call" }>;
        return found.args.length === 1 && !["x", "y", "z"].some((letter) => mentions(found.args[0]!, letter)) ? found : null;
      }) : null;
      return part ?? name(full);
    }
    if (n === "Gamma" && !sub && this.isSym("(")) return this.withArguments("gamma", 0);
    return name(full);
  }

  /** A function the student has defined: f(2), f′(x), f⁻¹(x), or f by itself where another function wants it. */
  private ownFunction(f: string): Node {
    let prime = 0;
    while (this.isSym("'") || this.isSym("''")) {
      prime += this.isSym("''") ? 2 : 1;
      this.i += 1;
    }
    if (this.isSym("^") && this.isSym("{", 1)) {
      const found = this.attempt(() => {
        this.i += 2;
        let count = 0;
        while (this.isSym("'") || this.isSym("''")) {
          count += this.isSym("''") ? 2 : 1;
          this.i += 1;
        }
        if (count > 0) return this.take("}") ? count : null;
        // f⁻¹(x) and f⁽³⁾(x)
        if (this.take("-")) {
          const one = this.token;
          this.i += 1;
          return one?.k === "num" && one.v === 1 && this.take("}") && this.isSym("(") ? -1 : null;
        }
        if (this.take("(")) {
          const order = this.token;
          this.i += 1;
          return order?.k === "num" && Number.isInteger(order.v) && this.take(")") && this.take("}") ? order.v : null;
        }
        return null;
      });
      if (found !== null) prime = found;
    }
    if (this.isSym("(")) return this.withArguments(f, prime);
    // Its name alone, as in tangent(f, 2).
    return { t: "call", f, args: [], prime };
  }

  private withArguments(f: string, prime: number): Node {
    this.need("(", "Brackets should follow here.");
    const args = this.deeper(() => this.insideBars(0, () => this.elements(")")));
    return { t: "call", f, args, prime };
  }

  /** Bars inside brackets have nothing to do with bars outside them. */
  private insideBars<T>(bars: number, read: () => T): T {
    const outer = this.bars;
    this.bars = bars;
    const integrals = this.integrals;
    this.integrals = 0;
    try {
      return read();
    } finally {
      this.bars = outer;
      this.integrals = integrals;
    }
  }

  private word(token: Extract<Token, { k: "word" }>): Node {
    this.i += 1;
    let f = token.n;
    if (f === "for" || f === "with") this.fail("“for” belongs inside a list, as in [n² for n = [1...5]].", token);
    let prime = 0;
    while (this.take("'")) prime += 1;
    let base: Node | null = null;
    if (f === "log" && this.isSym("_")) {
      this.i += 1;
      base = this.scripted();
    }
    let power: Node | null = null;
    if (this.isSym("^")) {
      this.i += 1;
      power = this.exponent();
      if (literal(power) === -1 && INVERSE_OF[f]) {
        f = INVERSE_OF[f]!;
        power = null;
      }
    }
    if (f === "log" && base === null && this.isSym("_")) {
      this.i += 1;
      base = this.scripted();
    }
    let args: Node[];
    if (this.isSym("(")) args = (this.withArguments(f, 0) as Extract<Node, { t: "call" }>).args;
    else if (f === "sqrt" || LOOSE.has(f)) args = [this.looseArgument(token)];
    else if (this.token?.k === "env" && !this.token.isEnd) args = [this.primary()];
    else return this.fail(`Put what ${f} is of in brackets, as in ${f}(…).`, token);
    if (args.length === 0 && f !== "random") this.fail(`${f}( ) is still empty.`, token);
    if (base) args.push(base);
    let node: Node = { t: "call", f, args, prime };
    if (power) node = { t: "op", op: "^", a: node, b: power };
    return node;
  }

  /** The 2x of sin 2x: everything written side by side, up to the next sign or function. */
  private looseArgument(token: Token): Node {
    if (this.isSym("-")) {
      this.i += 1;
      return { t: "neg", a: this.looseArgument(token) };
    }
    if (!this.startsOperand()) this.fail(`${(token as { n: string }).n} needs something after it.`);
    let node = this.powered();
    while (this.startsOperand() && this.token?.k !== "word" && !this.isSym("\\{") && !this.isSym("{") && !this.isSym("(")) node = mul(node, this.powered());
    return node;
  }

  /** After _ or in the limits of a sum: one symbol, or a group in braces. */
  private scripted(): Node {
    if (this.take("{")) {
      const inner = this.deeper(() => this.relation());
      this.need("}", "A brace is never closed.");
      return inner;
    }
    const { token } = this;
    if (token?.k === "num") {
      this.oneFigure();
      const { v } = this.token as { v: number };
      this.i += 1;
      return num(v);
    }
    return this.primary();
  }
  /** Without braces, LaTeX takes one figure at a time: \frac12 is ½, and \log_28 is the logarithm of 8 to base 2. */
  private oneFigure(): void {
    const { token } = this;
    if (token?.k !== "num" || token.end - token.at <= 1 || !Number.isInteger(token.v)) return;
    const digits = String(token.v).padStart(token.end - token.at, "0");
    this.tokens.splice(this.i, 1, { ...token, v: Number(digits[0]), end: token.at + 1 }, { ...token, v: Number(digits.slice(1)), at: token.at + 1 });
  }

  private group(what: string): Node {
    if (!this.isSym("{")) {
      this.oneFigure();
      return this.primary();
    }
    this.i += 1;
    if (this.isSym("}")) this.fail(`${what} is still empty.`);
    const inner = this.insideBars(0, () => this.logic());
    this.need("}", `${what} is never closed.`);
    return inner;
  }

  private layout(n: string): Node {
    const start = this.token;
    this.i += 1;
    switch (n) {
      case "frac": {
        const derivative = this.attempt(() => this.derivative());
        if (derivative) return derivative;
        const a = this.group("The top of this fraction");
        const b = this.group("The bottom of this fraction");
        this.lastWasStacked = true;
        return { t: "op", op: "/", a, b };
      }
      case "sqrt": {
        if (this.isSym("[")) {
          this.i += 1;
          const order = this.sum();
          this.need("]", "The order of this root is never closed.");
          return { t: "call", f: "nthroot", args: [this.group("This root"), order], prime: 0 };
        }
        return { t: "call", f: "sqrt", args: [this.group("This root")], prime: 0 };
      }
      case "binom": return { t: "call", f: "ncr", args: [this.group("The top"), this.group("The bottom")], prime: 0 };
      case "overline": case "bar": return { t: "call", f: "conj", args: [this.group("This")], prime: 0 };
      case "vec": case "hat": return this.group("This");
      case "overrightarrow": {
        const inner = this.group("This vector");
        if (inner.t === "mul" && inner.a.t === "name" && inner.b.t === "name") return { t: "call", f: "vector", args: [inner.a, inner.b], prime: 0 };
        return inner;
      }
      case "sum": case "prod": return this.series(n);
      case "int": return this.integral();
      case "iint": return this.integral(2);
      case "iiint": return this.integral(3);
      case "lim": return this.limit();
    }
    return this.fail("This part can’t be read as mathematics.", start);
  }

  private series(op: "sum" | "prod"): Node {
    let from: Node | null = null;
    let to: Node | null = null;
    for (let k = 0; k < 2; k += 1) {
      if (this.take("_")) from = this.scripted();
      else if (this.take("^")) to = this.scripted();
    }
    const what = op === "sum" ? "sum" : "product";
    if (!from || !to) this.fail(`This ${what} needs a start below it and an end above it.`);
    if (from!.t !== "rel" || from!.signs[0] !== "=" || from!.args[0]!.t !== "name") this.fail(`Write where the ${what} starts, as in n = 1.`);
    const { args } = from as Extract<Node, { t: "rel" }>;
    const body = this.term();
    return { t: "series", op, n: (args[0] as { n: string }).n, from: args[1]!, to: to!, body };
  }

  /** What a sum, a limit or d/dx applies to: a product, up to the next + or −. */
  private term(): Node {
    if (this.token === undefined) this.fail("Something is missing at the end.");
    return this.deeper(() => this.product());
  }

  /** Several signs with one pair of limits are one integral inside another, all between the same limits. */
  private integral(signs = 1): Node {
    let from: Node | null = null;
    let to: Node | null = null;
    for (let k = 0; k < 2; k += 1) {
      if (this.take("_")) from = this.scripted();
      else if (this.take("^")) to = this.scripted();
    }
    if (signs > 1 && (from === null || to === null)) this.fail("A graph can only work out a double or triple integral between two limits. Write one below it and one above.");
    if ((from === null) !== (to === null)) this.fail("An integral needs both of its limits, or neither.");
    return this.integralBetween(from, to, signs);
  }

  private integralBetween(from: Node | null, to: Node | null, signs: number): Node {
    this.integrals += 1;
    let body: Node;
    if (signs === 1 && this.isDifferential()) body = num(1);
    else {
      try {
        body = signs > 1 ? this.deeper(() => this.integralBetween(from, to, signs - 1)) : this.sum();
      } finally {
        this.integrals -= 1;
      }
      this.integrals += 1;
    }
    this.integrals -= 1;
    // ∫ (dx)/x, with the d at the top of a fraction, comes out as a product with d in it.
    if (!this.isDifferential()) {
      const inside = this.differentialInside(body);
      if (inside) return { t: "int", n: inside.n, from, to, body: inside.body };
      this.fail("An integral ends with dx, or d and the letter it is over.");
    }
    this.i += 1;
    const over = this.token as Extract<Token, { k: "id" }>;
    this.i += 1;
    return { t: "int", n: over.sub ? `${over.n}_${over.subText}` : over.n, from, to, body };
  }

  private differentialInside(body: Node): { n: string; body: Node } | null {
    if (body.t !== "op" || body.op !== "/" || body.a.t !== "mul") return null;
    const { a } = body;
    if (a.b.t !== "name") return null;
    if (a.a.t === "name" && a.a.n === "d") return { n: a.b.n, body: { ...body, a: num(1) } };
    if (a.a.t === "mul" && a.a.b.t === "name" && a.a.b.n === "d") return { n: a.b.n, body: { ...body, a: a.a.a } };
    return null;
  }

  private limit(): Node {
    this.need("_", "Write what the letter approaches below the limit, as in x → 0.");
    this.need("{", "Write what the letter approaches below the limit, as in x → 0.");
    const { token } = this;
    if (token?.k !== "id") this.fail("A limit needs a letter, as in x → 0.");
    this.i += 1;
    this.need("->", "Write what the letter approaches, as in x → 0.");
    // 0⁺ and 0⁻ say from which side.
    const to = this.sided();
    this.need("}", "The part below the limit is never closed.");
    return { t: "lim", n: (token as { n: string }).n, to: to.at, side: to.side, body: this.term() };
  }

  private sided(): { at: Node; side: -1 | 0 | 1 } {
    const end = this.tokens.findIndex((token, i) => i >= this.i && token.k === "sym" && token.s === "}" && this.closes(i));
    const last = (k: number) => this.tokens[end - k];
    const isSign = (token: Token | undefined, s: string) => token?.k === "sym" && token.s === s;
    for (const [sign, side] of [["+", 1], ["-", -1]] as const) {
      // 0^+ or 0^{+}
      const plain = isSign(last(1), sign) && isSign(last(2), "^");
      const wrapped = isSign(last(1), "}") && isSign(last(2), sign) && isSign(last(3), "{") && isSign(last(4), "^");
      if (!plain && !wrapped) continue;
      this.tokens.splice(end - (plain ? 2 : 4), plain ? 2 : 4);
      return { at: this.sum(), side };
    }
    return { at: this.sum(), side: 0 };
  }
  /** Whether the brace at `at` closes the group being read. */
  private closes(at: number): boolean {
    let depth = 0;
    for (let k = this.i; k < at; k += 1) {
      const token = this.tokens[k]!;
      if (token.k !== "sym") continue;
      if (token.s === "{") depth += 1;
      else if (token.s === "}") depth -= 1;
    }
    return depth === 0;
  }

  /** After \frac: d/dx, d²/dx² or d(…)/dx. */
  private derivative(): Node | null {
    if (!this.take("{")) return null;
    const isD = () => this.token?.k === "id" && this.token.n === "d" && !this.token.sub;
    if (!isD()) return null;
    this.i += 1;
    const order = this.order();
    let body: Node | null = null;
    if (!this.isSym("}")) {
      // Only what the lower part turns out to say decides whether this is a derivative.
      try {
        body = this.logic();
      } catch {
        return null;
      }
    }
    if (!this.take("}") || !this.take("{") || !isD()) return null;
    this.i += 1;
    const letter = this.token;
    if (letter?.k !== "id") return null;
    this.i += 1;
    const below = this.order();
    if (!this.take("}")) return null;
    if (below !== order) this.fail("The two orders of this derivative should be the same.");
    if (order < 1 || order > 10) this.fail("Derivatives go from the first to the tenth.");
    const n = letter.sub ? `${letter.n}_${letter.subText}` : letter.n;
    return { t: "diff", n, order, body: body ?? this.term() };
  }
  private order(): number {
    if (!this.take("^")) return 1;
    const power = literal(this.exponent());
    return power !== null && Number.isInteger(power) ? power : 0;
  }

  // ----------------------------------------------------------- brackets

  private enclosed(s: string): Node {
    const start = this.token;
    this.i += 1;
    switch (s) {
      case "(": {
        const items = this.insideBars(0, () => this.elements(")"));
        if (items.length === 0) this.fail("These brackets are empty.", start);
        if (items.length === 1) return items[0]!.t === "range" ? this.fail("Dots belong in a list, as in [1...10].", start) : items[0]!;
        if (items.length > 3) this.fail("A point has two coordinates, or three in space.", start);
        return { t: "tuple", items };
      }
      case "[": return this.list();
      case "|": case "lbar": {
        this.bars += 1;
        const inner = this.logic();
        this.bars -= 1;
        if (!this.take(s === "|" ? "|" : "rbar") && !this.take(s === "|" ? "rbar" : "|")) this.fail("This | has no partner.", this.token ?? undefined);
        return { t: "call", f: "abs", args: [inner], prime: 0 };
      }
      case "lfloor": case "lceil": {
        const inner = this.sum();
        this.need(s === "lfloor" ? "rfloor" : "rceil", "This bracket is never closed.");
        return { t: "call", f: s === "lfloor" ? "floor" : "ceil", args: [inner], prime: 0 };
      }
      case "\\{": return this.rules("\\}");
      case "{": {
        // Plainly typed, {x > 0} is a condition. In LaTeX, {2x} is just a group.
        const plain = this.attempt(() => {
          const inner = this.sum();
          return this.take("}") ? inner : null;
        });
        return plain ?? this.rules("}");
      }
    }
    this.i -= 1;
    if (s === ")" || s === "]" || s === "\\}" || s === "}" || s === "rbar") return this.fail("A value is missing before this bracket.");
    return this.fail("A value is missing beside this sign.");
  }

  private list(): Node {
    return this.insideBars(0, () => {
      if (this.take("]")) return { t: "list", items: [] };
      const first = this.logic();
      if (this.isWord("for")) {
        this.i += 1;
        const over: { n: string; list: Node }[] = [];
        do {
          const { token } = this;
          if (token?.k !== "id") this.fail("After “for” comes a letter and a list, as in n = [1...5].");
          this.i += 1;
          this.need("=", "After “for” comes a letter and a list, as in n = [1...5].");
          const id = token as Extract<Token, { k: "id" }>;
          over.push({ n: id.sub ? `${id.n}_${id.subText}` : id.n, list: this.sum() });
        } while (this.take(","));
        this.need("]", "This list is never closed.");
        return { t: "for", body: first, over };
      }
      // Hand the first one back to the reader of elements, which knows about ranges.
      const items = [first];
      if (this.take("]")) return asMatrix(items);
      if (this.take("...")) {
        this.take(",");
        items[0] = { t: "range", from: first, next: null, to: this.logic() };
        if (this.take("]")) return { t: "list", items };
      }
      this.need(",", "This list is never closed.");
      const rest = this.elementsAfter(items);
      return asMatrix(rest);
    });
  }
  private elementsAfter(before: Node[]): Node[] {
    if (this.isSym("...")) {
      this.i += 1;
      this.take(",");
      const last = before.pop()!;
      before.push({ t: "range", from: last, next: null, to: this.logic() });
      if (this.take("]")) return before;
      this.need(",", "This list is never closed.");
    }
    const more = this.elements("]");
    // 1, 3...15 was split between the two.
    const [head, ...tail] = more;
    const last = before.at(-1);
    if (head?.t === "range" && head.next === null && last && last.t !== "range") return [...before.slice(0, -1), { ...head, from: last, next: head.from }, ...tail];
    return [...before, ...more];
  }

  /** {x < 0: −x, x ≥ 0: x}, {x > 0}, or {x > 0: 1, 2} with a value for everywhere else. */
  private rules(close: string): Node {
    return this.insideBars(0, () => {
      const rules: { when: Node; then: Node | null }[] = [];
      let otherwise: Node | null = null;
      if (this.isSym(close)) this.fail("These curly brackets are empty.");
      while (true) {
        const when = this.logic();
        if (when.t === "rel" || when.t === "logic") {
          const then = this.take(":") ? this.action() : null;
          rules.push({ when, then });
        } else {
          if (rules.length === 0) this.fail("Curly brackets hold conditions, as in {x < 0: −x, x ≥ 0: x}.");
          otherwise = this.take("->") && when.t === "name" ? { t: "assign", n: when.n, value: this.sum() } : when;
          this.need(close, "The value for everywhere else comes last.");
          break;
        }
        if (this.take(close)) break;
        this.need(",", "These curly brackets are never closed.");
        // A comma left at the end.
        if (this.take(close)) break;
      }
      return { t: "cases", rules, otherwise };
    });
  }
  private action(): Node {
    const value = this.sum();
    if (!this.take("->")) return value;
    if (value.t !== "name") this.fail("Only a letter can be given a new value, as in a → a + 1.");
    return { t: "assign", n: (value as { n: string }).n, value: this.sum() };
  }

  private environment(): Node {
    const token = this.token as Extract<Token, { k: "env" }>;
    this.i += 1;
    const isEnd = () => this.token?.k === "env" && this.token.isEnd;
    if (token.n === "cases" || token.n === "dcases" || token.n === "rcases") {
      const rules: { when: Node; then: Node | null }[] = [];
      let otherwise: Node | null = null;
      while (!isEnd()) {
        if (this.token === undefined) this.fail("These cases are never closed.");
        const value = this.sum();
        this.take(",");
        this.need("&", "Each case needs a value and then a condition.");
        this.take(",");
        const said = this.token;
        if (said?.k === "text" && /otherwise|else/i.test(said.s)) {
          this.i += 1;
          otherwise = value;
        } else {
          if (said?.k === "text" && /^\s*(if|for|when)?\s*$/i.test(said.s)) this.i += 1;
          rules.push({ when: this.logic(), then: value });
        }
        if (!this.take("\\\\")) break;
      }
      if (!isEnd()) this.fail("These cases are never closed.");
      this.i += 1;
      return { t: "cases", rules, otherwise };
    }
    if (["pmatrix", "bmatrix", "matrix", "Bmatrix", "vmatrix", "array", "smallmatrix"].includes(token.n)) {
      const rows: Node[][] = [[]];
      while (!isEnd()) {
        if (this.token === undefined) this.fail("This matrix is never closed.");
        if (this.take("\\\\")) {
          if (isEnd()) break;
          rows.push([]);
          continue;
        }
        if (this.take("&")) continue;
        rows.at(-1)!.push(this.insideBars(0, () => this.sum()));
      }
      this.i += 1;
      if (rows.some((row) => row.length !== rows[0]!.length || row.length === 0)) this.fail("Every row of a matrix needs the same number of entries.", token);
      const matrix: Node = { t: "matrix", rows };
      return token.n === "vmatrix" ? { t: "call", f: "det", args: [matrix], prime: 0 } : matrix;
    }
    return this.fail("This layout can’t be read as mathematics.", token);
  }
}

// ---------------------------------------------------------------- headers

/** What a line gives a name to, judged from its start alone, before anything can be parsed in full. */
export type Heading =
  | { is: "function"; name: string; params: string[] }
  /** f(0) = 1: one value of a function that is defined elsewhere. */
  | { is: "base"; name: string }
  | { is: "sequence"; name: string; letter: string; shift: number }
  | { is: "term"; name: string; index: number }
  | { is: "variable"; name: string }
  | null;

const SLOPE = /^\s*(?:([a-zA-Z])(?:'+|\^\{?(?:\\prime\s*)+\}?)\s*(?:\\left)?\(\s*([a-z])\s*(?:\\right)?\)|\\[dt]?frac\{(?:d|\\mathrm\{d\})\s*[a-zA-Z]\}\{(?:d|\\mathrm\{d\})\s*([a-z])\})\s*=(?!=)/;
/**
 * f'(x) = 2x and dy/dx = 2x say what a slope is, and are drawn as the curve
 * y = 2x. Null for anything else, such as f'(x) = 0 where f is known, which is
 * an equation to be solved.
 */
export function slopeIn(latex: string, words: Vocabulary): Node | null {
  const m = SLOPE.exec(latex);
  if (!m) return null;
  const letter = (m[2] ?? m[3])!;
  const body = parse(" ".repeat(m[0].length) + latex.slice(m[0].length), words);
  const { names } = usesOf(body);
  if ((letter !== "y" && names.has("y")) || (m[1] !== undefined && words.functions.has(m[1]) && !names.has(letter))) return null;
  return { t: "rel", signs: ["="], args: [name("y"), replace(body, letter, name("x"))] };
}

const nameOf = (token: Extract<Token, { k: "id" }>) => (token.sub ? `${token.n}_${token.subText}` : token.n);

export function headingOf(tokens: Token[]): Heading {
  const [first, second] = tokens;
  if (first?.k !== "id" || !second) return null;
  const isSym = (token: Token | undefined, s: string) => token?.k === "sym" && token.s === s;
  if (isSym(second, "=")) {
    const { sub } = first;
    if (sub && tokens.slice(2).length > 0) {
      const letter = sub.find((t) => t.k === "id");
      const only = sub.length === 1 ? sub[0]! : null;
      if (letter?.k === "id" && !letter.sub && sub.every((t) => t === letter || t.k === "num" || isSym(t, "+") || isSym(t, "-"))) {
        const shift = only ? 0 : shiftOf(sub);
        // aₙ = 5 is a constant whose name happens to have an n in it, while uₙ = 2uₙ₋₁ or uₙ = 3n + 1 is a sequence.
        const isUsed = tokens.slice(2).some((t) => t.k === "id" && ((t.n === letter.n && !t.sub) || (t.n === first.n && t.sub?.some((s) => s.k === "id" && s.n === letter.n))));
        if (shift !== null && isUsed && /^[a-z]$/.test(letter.n)) return { is: "sequence", name: first.n, letter: letter.n, shift };
      }
      if (only?.k === "num" && Number.isInteger(only.v)) return { is: "term", name: first.n, index: only.v };
    }
    return { is: "variable", name: nameOf(first) };
  }
  if (!isSym(second, "(")) return null;
  const params: string[] = [];
  let numbers = 0;
  let k = 2;
  while (k < tokens.length) {
    const token = tokens[k]!;
    if (token.k === "id") params.push(nameOf(token));
    else if (token.k === "num" || (isSym(token, "-") && tokens[k + 1]?.k === "num")) {
      if (token.k !== "num") k += 1;
      numbers += 1;
    } else return null;
    const after = tokens[k + 1];
    k += 2;
    if (isSym(after, ")")) break;
    if (!isSym(after, ",")) return null;
  }
  if (!isSym(tokens[k], "=") || params.length + numbers === 0) return null;
  const own = nameOf(first);
  if (numbers > 0) return { is: "base", name: own };
  return new Set(params).size === params.length ? { is: "function", name: own, params } : null;
}

function shiftOf(sub: Token[]): number | null {
  const [letter, sign, by] = sub;
  if (sub.length !== 3 || letter?.k !== "id" || sign?.k !== "sym" || by?.k !== "num" || !Number.isInteger(by.v)) return null;
  return sign.s === "+" ? by.v : -by.v;
}

/** Whether a letter could be the name of something a student defines. */
export const canBeDefined = (letter: string): boolean => !["x", "y", "e", "pi", "infinity"].includes(letter) && (isGreek(letter) || /^[a-zA-Z](_[a-zA-Z0-9]+)?$/.test(letter) || /^[a-zA-Z]+_[a-zA-Z0-9]+$/.test(letter));

/** Whether anything in it is a random number, which has to be drawn again now and then. */
export const isRandom = (node: Node): boolean => someNode(node, (n) => n.t === "call" && (n.f === "random" || n.f === "shuffle"));
export { functionNamed };
