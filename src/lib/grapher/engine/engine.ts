import { fit } from "../analysis/regression";
import { boundBy, div, literal, mapParts, mul, name, num, partsOf, replace, someNode, usesOf, type Node, type NodeOf } from "../language/ast";
import { toLatex } from "../language/latex";
import { CONSTANTS } from "../language/names";
import { fromPlain } from "../language/plain";
import { canBeDefined, headingOf, parse, parseTokens, slopeIn, type Heading, type Vocabulary } from "../language/parse";
import { SyntaxProblem, tokenize, type Token } from "../language/tokens";
import { compile, compileNumber, compileRecursive, type Cell, type Env, type FunctionDef, type Program } from "./compile";
import { TooSlow, withLimit } from "./guard";
import { outlineOf, type Context, type Drawing, type Outline, type RangeMaker } from "./outline";
import type { Plot } from "./plots";
import { study, type StudyKind, type Source } from "./study";
import { MeaningProblem, describeType, type Pt, type Scalar, type Shape, type Type, type Value } from "./values";

export interface Options {
  dimension: 2 | 3;
  degrees: boolean;
  /** Whether √−1 is i, or nothing at all. */
  complex: boolean;
  /** Changes when random numbers are to be drawn again. */
  seed: number;
}
export const DEFAULT_OPTIONS: Options = { dimension: 2, degrees: false, complex: false, seed: 1 };

/** Numbers written beside a line, such as where a curve starts and ends. They may use the same letters as everything else. */
export type Fields = Readonly<Record<string, string>>;
export type LineInput =
  | { id: string; kind: "line"; latex: string; fields?: Fields; /** Belongs to a table, and is never drawn as a curve. */ isColumn?: boolean }
  | { id: string; kind: "data"; name: string; cells: readonly string[] }
  | { id: string; kind: "study"; study: StudyKind; of: string; with: string; option: string; fields: Fields };

export interface Problem {
  message: string;
  /** Where in the text, when that is known. */
  at: number | null;
  /** Still being typed, so there is no need to alarm anyone. */
  isUnfinished: boolean;
  /** Letters that sliders could be made for. */
  missing: string[];
}
export interface Reading {
  label: string;
  value: Value | null;
  type: Type;
  /** Already written out, as the equation of a tangent is. */
  latex: string | null;
}
/** What moving a point changes: its own coordinates, or a slider they depend on. */
export type Mover = { by: "own" } | { by: "name"; n: string; perStep: number } | null;

/** What came of one line. */
export interface Statement {
  id: string;
  /** Goes up whenever what it means, or anything it depends on, changes. */
  version: number;
  problem: Problem | null;
  /** Something to know that isn't wrong. */
  note: string | null;
  node: Node | null;
  defines: { name: string; as: "variable" | "function" | "sequence" } | null;
  type: Type | null;
  value: Value | null;
  /** The number itself where the line only gives a letter a number, which a slider can then change. */
  slider: number | null;
  plots: readonly Plot[];
  readings: readonly Reading[];
  fields: Readonly<Record<string, number>>;
  fieldProblems: Readonly<Record<string, string>>;
  movers: readonly [Mover, Mover] | null;
  /** The letter a parametric or polar curve runs through. */
  letters: readonly string[];
  /** An integral without limits, to be found by the algebra system. */
  asks: Node | null;
  fit: FitSummary | null;
}
export interface FitSummary {
  params: { n: string; value: number }[];
  r2: number;
  /** Pearson’s correlation, for a straight line through data. */
  r: number | null;
  rmse: number;
  residuals: readonly number[];
  isExact: boolean;
}

interface Draft {
  latex: string;
  tokens: Token[];
  heading: Heading;
  problem: Problem | null;
}
interface Built {
  program: Program | null;
  plots: Plot[];
  /** Points and shapes that go with it, found again whenever something moves. */
  marks: Program[];
  fields: Record<string, () => number>;
  fieldProblems: Record<string, string>;
  readings: { label: string; program: Program | null; latex: (() => string) | null }[];
  note: string | null;
  letters: string[];
  fit: (() => FitSummary) | null;
}
interface Line {
  input: LineInput;
  draft: Draft;
  vocabulary: string;
  node: Node | null;
  outline: Outline;
  outlineKey: string;
  names: string[];
  functions: string[];
  shapeKey: string;
  shape: number;
  valueKey: string;
  built: Built | null;
  /** Written with ∞ or a limit, or built on something that is, so that ∞ can be its value. */
  isEndless: boolean;
  out: Statement;
}

const EMPTY: Statement = {
  id: "", version: 0, problem: null, note: null, node: null, defines: null, type: null, value: null, slider: null, plots: [], readings: [], fields: {}, fieldProblems: {}, movers: null, letters: [], asks: null, fit: null,
};
const NO_BUILD: Built = { program: null, plots: [], marks: [], fields: {}, fieldProblems: {}, readings: [], note: null, letters: [], fit: null };
/** How long one line may take before it is stopped. */
const PATIENCE = 400;
/** For all lines together, however many of them are slow. */
const PATIENCE_FOR_ALL = 2500;

const problemFrom = (error: unknown): Problem => {
  if (error instanceof SyntaxProblem) return { message: error.message, at: error.at, isUnfinished: error.isUnfinished, missing: [] };
  if (error instanceof MeaningProblem) return { message: error.message, at: null, isUnfinished: false, missing: error.missing };
  if (error instanceof RangeError) return { message: "This goes too deep to work out.", at: null, isUnfinished: false, missing: [] };
  return { message: error instanceof Error ? error.message : "This can’t be worked out.", at: null, isUnfinished: false, missing: [] };
};
const plain = (n: string): string => n.replace("_", "");

/**
 * Keeps every line's meaning up to date. Lines may be in any order and refer to
 * each other freely. When something changes, only what depends on it is worked
 * out again. There is one of these in the page and another in the worker.
 */
export class Engine {
  private lines = new Map<string, Line>();
  private order: Line[] = [];
  private options: Options = DEFAULT_OPTIONS;
  private readonly cells = new Map<string, Cell>();
  private readonly owners = new Map<string, Line>();
  private readonly defs = new Map<string, FunctionDef>();
  private readonly units = new Map<string, ReturnType<typeof compileRecursive>>();
  private readonly antiderivatives = new Map<string, Node | null>();
  private counter = 0;
  /** What took too long on the spot. It isn’t tried again until something changes, as a graph asks each time it is drawn. */
  private readonly tooSlow = new Set<string>();
  private words: Vocabulary = { functions: new Set(), sequences: new Set() };
  private readonly env: Env;

  constructor() {
    const read = (n: string): Cell | null => {
      const cell = this.cells.get(n);
      if (cell) return cell;
      if (this.owners.has(n)) throw new MeaningProblem(`${plain(n)} is defined on a line that has a problem.`);
      return null;
    };
    this.env = {
      degrees: false, complex: false, seed: 1, derived: new Map(), cell: read,
      def: (f) => {
        const def = this.defs.get(f);
        if (!def && this.owners.has(f)) throw new MeaningProblem(`${plain(f)} is defined on a line that has a problem.`);
        return def ?? null;
      },
      recursive: (f) => (args) => this.units.get(f)?.call(args) ?? NaN,
    };
  }

  get settings(): Options {
    return this.options;
  }
  get statements(): readonly Statement[] {
    return this.order.map((line) => line.out);
  }
  statement(id: string): Statement | null {
    return this.lines.get(id)?.out ?? null;
  }
  /** What a letter stands for at the moment. */
  valueOf(n: string): (Type & { value: Value }) | null {
    return this.cells.get(n) ?? null;
  }
  ownerOf(n: string): string | null {
    return this.owners.get(n)?.out.id ?? null;
  }
  get names(): { variables: string[]; functions: { name: string; params: string[] }[] } {
    return { variables: [...this.cells.keys()], functions: [...this.defs.values()].map((d) => ({ name: d.name, params: d.params })) };
  }
  /** A name for something new that nothing uses yet. */
  freeName(from: readonly string[]): string {
    const taken = (n: string) => this.owners.has(n) || this.order.some((line) => line.names.includes(n) || line.functions.includes(n));
    const free = from.find((n) => !taken(n));
    if (free) return free;
    for (let k = 1; ; k += 1) for (const n of from) if (!taken(`${n}_${k}`)) return `${n}_${k}`;
  }

  /** What the algebra system found for an integral without limits, or null if there is nothing to be found. */
  learn(key: string, result: string | null): void {
    let node: Node | null = null;
    try {
      node = result === null ? null : parse(result, this.words);
    } catch {
      node = null;
    }
    this.antiderivatives.set(key, node);
    for (const line of this.lines.values()) if (line.out.asks) line.outlineKey = "";
  }

  /** Works something out on the spot, such as f(3), with the letters as they are. Running it has a limit too. */
  calculate(latex: string, params: readonly string[] = []): Program {
    const limited = <T>(run: () => T): T => {
      if (this.tooSlow.has(latex)) throw new TooSlow();
      try {
        return withLimit(PATIENCE, run);
      } catch (error) {
        if (error instanceof TooSlow) this.tooSlow.add(latex);
        throw error;
      }
    };
    const program = limited(() => compile(parse(latex, this.words), this.env, params));
    return { ...program, run: (...values) => limited(() => program.run(...values)) };
  }
  /** The curve on a line, if it has one that can be studied. */
  source(id: string): Source | null {
    const line = this.lines.get(id);
    return line && !line.out.problem && "source" in line.outline ? line.outline.source : null;
  }
  /** A curve differentiated, for finding where it is level and where it bends the other way. */
  derivative(id: string, order: number): Program | null {
    const of = this.source(id);
    if (of?.type !== "explicit") return null;
    try {
      return withLimit(PATIENCE, () => compile({ t: "diff", n: of.letter, order, body: of.body }, this.env, [of.letter]));
    } catch {
      return null;
    }
  }
  /** What a curve divides by, or takes the logarithm of: where any of these is zero it may have an asymptote or a hole. */
  divisors(id: string): Program[] {
    const of = this.source(id);
    if (of?.type !== "explicit") return [];
    const found: Node[] = [];
    const collect = (node: Node, depth: number): void => {
      if (found.length > 12) return;
      if (node.t === "op" && node.op === "/") found.push(node.b);
      if (node.t === "op" && node.op === "^" && (literal(node.b) ?? 1) < 0) found.push(node.a);
      if (node.t === "call" && ["ln", "log"].includes(node.f) && node.args[0]) found.push(node.args[0]);
      const def = node.t === "call" ? this.defs.get(node.f) : null;
      if (def && node.t === "call" && depth < 6 && !def.isRecursive && node.args.length === def.params.length) {
        collect(def.params.reduce((body, p, i) => replace(body, p, node.args[i]!), def.body), depth + 1);
      }
      for (const part of partsOf(node)) collect(part, depth);
    };
    collect(of.body, 0);
    return found.filter((node) => usesOf(node).names.has(of.letter)).flatMap((node) => {
      try {
        const program = compile(node, this.env, [of.letter]);
        return program.kind === "num" && !program.list ? [program] : [];
      } catch {
        return [];
      }
    });
  }
  /** Writes something out in full, with every letter's value and every function's own rule put in, so that it means the same elsewhere. Null if it can't be. */
  writtenOut(node: Node, free: readonly string[]): Node | null {
    class Stuck extends Error {}
    const angle = div(name("pi"), num(180));
    const write = (part: Node, bound: readonly string[], depth: number): Node => {
      if (depth > 400) throw new Stuck();
      if (part.t === "name" && !bound.includes(part.n)) {
        const cell = this.cells.get(part.n);
        if (!cell) {
          if (CONSTANTS.has(part.n) || (part.n === "i" && this.options.complex)) return part;
          throw new Stuck();
        }
        if (cell.kind !== "num" || cell.list || !Number.isFinite(cell.value)) throw new Stuck();
        return num(cell.value as number);
      }
      if (part.t === "call") {
        const def = this.defs.get(part.f);
        if (def) {
          if (def.isRecursive || part.prime !== 0 || part.args.length !== def.params.length) throw new Stuck();
          const args = part.args.map((arg) => write(arg, bound, depth + 1));
          // Its own letters are put out of reach first, so that f(x + 1) can't be taken for one of them.
          const hidden = def.params.map((_, i) => `\u0000${depth}/${i}`);
          const body = write(def.params.reduce((b, p, i) => replace(b, p, name(hidden[i]!)), def.body), [...bound, ...hidden], depth + 1);
          return hidden.reduce((b, h, i) => replace(b, h, args[i]!), body);
        }
        if (this.options.degrees && part.prime === 0 && ["sin", "cos", "tan", "sec", "csc", "cot"].includes(part.f)) return { ...part, args: part.args.map((arg) => mul(write(arg, bound, depth + 1), angle)) };
        if (this.options.degrees && part.f.startsWith("arc")) throw new Stuck();
      }
      const inner = [...bound, ...boundBy(part)];
      return mapParts(part, (p) => write(p, inner, depth + 1));
    };
    try {
      return write(node, free, 0);
    } catch (error) {
      if (error instanceof Stuck) return null;
      throw error;
    }
  }
  /** Plain text such as y=sqrt(x) as LaTeX. Text that can't be read, or is LaTeX already, stays as it is. */
  tidied(given: readonly string[]): string[] {
    const texts = given.map((text) => (text.includes("\\") ? text : fromPlain(text)));
    const words = { functions: new Set(this.words.functions), sequences: new Set(this.words.sequences) };
    for (const { heading } of texts.map(draftOf)) {
      if (heading?.is === "function") words.functions.add(heading.name);
      if (heading?.is === "sequence") words.sequences.add(heading.name);
    }
    return given.map((text, i) => {
      if (text.includes("\\")) return text;
      try {
        return toLatex(parse(texts[i]!, words));
      } catch {
        return text;
      }
    });
  }
  /** Reads mathematics with the words this graph defines. */
  read(latex: string): Node {
    return parse(latex, this.words);
  }

  update(inputs: readonly LineInput[], options: Options = this.options): void {
    const optionsKey = JSON.stringify(options);
    const isNew = optionsKey !== JSON.stringify(this.options);
    this.options = options;
    Object.assign(this.env, { degrees: options.degrees, complex: options.complex, seed: options.seed });

    const before = this.lines;
    this.lines = new Map();
    this.order = inputs.map((input) => {
      const old = before.get(input.id);
      const line = old && old.input.kind === input.kind ? old : this.blank(input);
      line.input = input;
      const latex = latexOf(input);
      if (line.draft.latex !== latex) {
        line.draft = draftOf(latex);
        line.vocabulary = "";
      }
      this.lines.set(input.id, line);
      return line;
    });
    this.tooSlow.clear();
    this.readAll();
    this.outlineAll(isNew);
    // Once this has passed, quick lines still have an answer and the slow ones say they take too long.
    withLimit(PATIENCE_FOR_ALL, () => this.workOutAll(optionsKey));
  }

  private blank(input: LineInput): Line {
    this.counter += 1;
    return {
      input, draft: { latex: "\0", tokens: [], heading: null, problem: null }, vocabulary: "", node: null, outline: { is: "empty" }, outlineKey: "", names: [], functions: [],
      shapeKey: "", shape: 0, valueKey: "", built: null, isEndless: false, out: { ...EMPTY, id: input.id, version: this.counter },
    };
  }

  // ----------------------------------------------------------- reading

  private readAll(): void {
    const functions = new Set<string>();
    const sequences = new Set<string>();
    for (const { draft: { heading } } of this.order) {
      if (heading?.is === "function") functions.add(heading.name);
      if (heading?.is === "sequence") sequences.add(heading.name);
    }
    this.words = { functions, sequences };
    const key = `:${[...functions].sort().join()}|${[...sequences].sort().join()}`;
    for (const line of this.order) {
      if (line.vocabulary === key) continue;
      line.vocabulary = key;
      line.outlineKey = "";
      line.node = null;
      const { draft, input } = line;
      draft.problem = null;
      if (draft.tokens.length === 0 && !draft.latex.trim()) continue;
      if (input.kind !== "line") continue;
      try {
        line.node = slopeIn(draft.latex, this.words) ?? (draft.tokens.length === 0 && draft.latex.trim() ? parse(draft.latex, this.words) : parseTokens(draft.tokens, this.words, draft.latex.length));
      } catch (error) {
        draft.problem = problemFrom(error);
      }
    }
  }

  // -------------------------------------------------------- understanding

  private outlineAll(isNew: boolean): void {
    // Which letters are in use matters for a few of them, such as r, which is a radius until something else uses it.
    const wanted = new Set<string>();
    const given = new Set<string>();
    let hasPolar = false;
    const defined = new Set<string>();
    const params = new Set<string>();
    const components = new Map<string, Line>();
    for (const line of this.order) {
      const { node, draft: { heading }, input } = line;
      if (input.kind === "data") defined.add(input.name);
      if (!node) continue;
      const isNamed = heading?.is === "variable" && node.t === "rel" && node.signs.length === 1;
      const body = isNamed ? (node as NodeOf<"rel">).args[1]! : node;
      const uses = usesOf(body);
      if (isNamed && heading.name === "r" && uses.names.has("theta")) hasPolar = true;
      if (isNamed && !uses.names.has("theta") && !uses.names.has("x") && !uses.names.has("y")) given.add(heading.name);
      // r ≤ 2 is about the radius itself, while x² + y² = r² needs a value for r.
      const isPolar = !isNamed && !heading && (node.t === "rel" || node.t === "logic") && !uses.names.has("x") && !uses.names.has("y");
      if (!isPolar) for (const n of uses.names) if (!(heading?.is === "function" && heading.params.includes(n))) wanted.add(n);
      if (heading?.is === "function" && heading.params.length === 1 && /^[xyz]$/.test(heading.name) && !/^[xyz]$/.test(heading.params[0]!)) components.set(`${heading.params[0]}/${heading.name}`, line);
      if (isNamed && heading.name !== "r" && heading.name !== "theta" && this.isDefinition(heading.name, body)) defined.add(heading.name);
      if (heading?.is === "function" || heading?.is === "sequence") defined.add(heading.name);
      if (heading?.is === "term" && !this.words.sequences.has(heading.name)) defined.add(`${heading.name}_${heading.index}`);
      if (node.t === "regress") for (const n of uses.names) params.add(n);
    }
    const isBare = (n: string) => this.order.some((l) => l.node && l.draft.heading?.is === "variable" && l.draft.heading.name === n && l.node.t === "rel" && l.node.signs.length === 1 && /^(tuple|list|matrix)$/.test(l.node.args[1]!.t));
    if (given.has("r") && (wanted.has("r") || isBare("r"))) defined.add("r");
    if (given.has("theta") && ((wanted.has("theta") && !hasPolar) || isBare("theta"))) defined.add("theta");
    // Letters that are found by fitting count as defined for everyone else.
    const fitted = new Set([...params].filter((n) => !defined.has(n) && !CONSTANTS.has(n) && canBeDefined(n)));

    const bases = new Map<string, Map<string, Node>>();
    for (const line of this.order) {
      const { node, draft: { heading } } = line;
      if (!node || node.t !== "rel" || node.args.length !== 2) continue;
      const isBase = heading?.is === "base" && this.words.functions.has(heading.name);
      if (!isBase && !(heading?.is === "term" && this.words.sequences.has(heading.name))) continue;
      const at = heading!.is === "term" ? [heading!.index] : node.args[0]!.t === "call" ? node.args[0]!.args.map((arg) => literal(arg)) : [];
      if (at.some((v) => v === null)) continue;
      const of = bases.get(heading!.name) ?? new Map<string, Node>();
      bases.set(heading!.name, of.set(at.join(), node.args[1]!));
    }
    const basesKey = [...bases].map(([f, of]) => `${f}:${[...of.keys()].join(";")}`).join("|");
    const key = `${[...defined].sort().join()}/${[...fitted].sort().join()}/${hasPolar}/${this.options.dimension}/${[...components.keys()].sort().join()}/${basesKey}`;

    const context: Context = {
      dimension: this.options.dimension, degrees: this.options.degrees, isDefined: (n) => defined.has(n), isFitted: (n) => fitted.has(n), components: (letter, axis) => components.has(`${letter}/${axis}`),
      bases: (f) => bases.get(f) ?? new Map(), sequences: this.words.sequences,
      antiderivative: (node) => this.antiderivatives.get(JSON.stringify(node)),
    };
    let last = new Map<string, Line>();
    for (const line of this.order) {
      const { heading } = line.draft;
      if (heading?.is === "function" && components.get(`${heading.params[0]}/${heading.name}`)) last = last.set(heading.params[0]!, line);
    }
    for (const line of this.order) {
      const ownKey = `${key}/${[...last].some(([, l]) => l === line)}/${bases.size > 0 ? JSON.stringify([...(bases.get((line.draft.heading as { name?: string } | null)?.name ?? "") ?? [])]) : ""}`;
      if (!isNew && line.outlineKey === ownKey && line.input.kind === "line") continue;
      line.outlineKey = ownKey;
      line.shapeKey = "";
      this.outline(line, context, [...last].some(([, l]) => l === line));
    }

    this.owners.clear();
    const twice = new Set<string>();
    for (const line of this.order) {
      for (const n of namesFrom(line.outline)) {
        if (this.owners.has(n)) twice.add(n);
        else this.owners.set(n, line);
      }
    }
    const used = new Set(twice.size > 0 ? this.order.flatMap((line) => [...line.names, ...line.functions, ...this.usesInFields(line)]) : []);
    for (const line of this.order) {
      const clash = namesFrom(line.outline).find((n) => twice.has(n));
      if (clash && line.outline.is !== "fit") {
        // While nothing asks what f is, two curves that are both called f can each be drawn.
        line.outline = (used.has(clash) ? null : unnamed(line.outline)) ?? { is: "wrong", problem: { message: `${plain(clash)} is defined more than once. Keep one of the definitions, or use another letter.`, at: null, isUnfinished: false, missing: [] } };
        line.outlineKey = "";
      }
    }
  }

  /** Whether `a = …` gives a letter a value, rather than being an equation in x and y that happens to start with one. */
  private isDefinition(n: string, body: Node): boolean {
    if (!canBeDefined(n) || (n === "z" && this.options.dimension === 3)) return false;
    const { names } = usesOf(body);
    return !names.has("x") && !names.has("y") && !(this.options.dimension === 3 && names.has("z")) && !names.has(n);
  }

  private outline(line: Line, context: Context, isLast: boolean): void {
    const { input, draft, node } = line;
    line.names = [];
    line.functions = [];
    if (input.kind === "study") {
      line.outline = { is: "study" };
      return;
    }
    if (input.kind === "data") {
      line.outline = { is: "data", name: input.name };
    } else if (draft.problem) {
      line.outline = { is: "wrong", problem: draft.problem };
    } else if (!node) {
      line.outline = { is: "empty" };
    } else {
      try {
        line.outline = outlineOf(node, draft.heading, context, { isColumn: input.isColumn ?? false, isLast });
      } catch (error) {
        line.outline = { is: "wrong", problem: problemFrom(error) };
      }
    }
    const { outline } = line;
    const uses = { names: new Set<string>(), functions: new Set<string>() };
    for (const [body, bound] of bodiesOf(outline)) usesOf(body, uses, bound);
    line.names = [...uses.names];
    line.functions = [...uses.functions].filter((f) => this.words.functions.has(f) || this.words.sequences.has(f));
  }

  // --------------------------------------------------------- working out

  private workOutAll(optionsKey: string): void {
    const state = new Map<Line, "open" | "done">();
    const path: Line[] = [];
    for (const n of [...this.cells.keys()]) if (!this.owners.has(n)) this.cells.delete(n);
    for (const n of [...this.defs.keys()]) if (!this.owners.has(n)) {
      this.defs.delete(n);
      this.units.delete(n);
      this.env.derived.clear();
    }

    const visit = (line: Line): void => {
      const seen = state.get(line);
      if (seen === "done") return;
      if (seen === "open") {
        const circle = path.slice(path.indexOf(line));
        const names = circle.flatMap((l) => namesFrom(l.outline)).map(plain);
        const message = names.length > 1 ? `${names.join(" and ")} are defined through each other, so neither has a value.` : `${names[0] ?? "This"} is defined through itself.`;
        for (const l of circle) l.outline = { is: "wrong", problem: { message, at: null, isUnfinished: false, missing: [] } };
        return;
      }
      state.set(line, "open");
      path.push(line);
      const own = new Set(namesFrom(line.outline));
      const needs: Line[] = [];
      const fieldUses = this.usesInFields(line);
      for (const n of [...line.names, ...line.functions, ...fieldUses]) {
        const owner = this.owners.get(n);
        if (!owner || (owner === line && own.has(n) && line.outline.is === "function")) continue;
        if (!needs.includes(owner)) needs.push(owner);
      }
      if (line.input.kind === "study") for (const id of [line.input.of, line.input.with]) {
        const target = this.lines.get(id);
        if (target) needs.push(target);
      }
      for (const need of needs) if (need !== line) visit(need);
        else if (line.outline.is !== "function") line.outline = { is: "wrong", problem: { message: `${plain([...own][0] ?? "This")} is defined through itself.`, at: null, isUnfinished: false, missing: [] } };
      path.pop();
      state.set(line, "done");
      this.workOut(line, needs, optionsKey);
    };
    for (const line of this.order) visit(line);
  }

  private usesInFields(line: Line): string[] {
    const { input } = line;
    const typed = input.kind === "data" ? input.cells : Object.values(input.fields ?? {});
    const uses = { names: new Set<string>(), functions: new Set<string>() };
    for (const latex of typed) {
      try {
        if (latex.trim() && !isPlainNumber(latex)) usesOf(parse(latex, this.words), uses);
      } catch { /* Said beside the field itself. */ }
    }
    return [...uses.names, ...uses.functions];
  }

  private workOut(line: Line, needs: readonly Line[], optionsKey: string): void {
    const { outline, input } = line;
    const fields = input.kind === "data" ? "" : JSON.stringify(input.fields ?? {});
    const about = outline.is === "wrong" ? JSON.stringify(outline.problem) : input.kind === "study" ? `${input.study}/${input.of}/${input.with}/${input.option}` : line.draft.latex;
    const shapeKey = [optionsKey, line.outlineKey, about, fields, ...needs.map((need) => (isFunctionLike(need) ? `f${need.shape}` : `${need.shape && need.out.type ? describeType(need.out.type) : ""}${need.out.problem ? "!" : ""}${need.outline.is}${input.kind === "study" ? need.shape : ""}`))].join("\n");
    const isSameShape = shapeKey === line.shapeKey;
    const valueKey = `${shapeKey}\n${needs.map((need) => need.out.version).join()}`;
    if (isSameShape && valueKey === line.valueKey) return;
    line.shapeKey = shapeKey;
    line.valueKey = valueKey;
    line.isEndless = (line.node !== null && someNode(line.node, (part) => part.t === "lim" || (part.t === "name" && part.n === "infinity"))) || needs.some((need) => need.isEndless);
    this.counter += 1;
    const version = this.counter;
    const base: Statement = { ...EMPTY, id: line.out.id, version, node: line.node, defines: definesOf(outline) };

    if (!isSameShape) {
      line.shape = version;
      line.built = null;
      if (isFunctionLike(line)) this.env.derived.clear();
    }
    try {
      if (outline.is === "wrong") throw outline.problem;
      withLimit(PATIENCE, () => {
        if (!line.built) line.built = this.build(line);
        const { built } = line;
        if (outline.is === "function" && this.units.has(outline.def.name)) this.units.get(outline.def.name)!.forget();
        const out: Statement = { ...base, plots: built.plots, note: built.note, letters: built.letters, asks: outline.is === "asks" ? outline.node : null };
        const numbers: Record<string, number> = {};
        for (const [key, run] of Object.entries(built.fields)) numbers[key] = run();
        out.fields = numbers;
        out.fieldProblems = built.fieldProblems;
        if (built.fit) this.runFit(line, built.fit, out);
        if (built.program) this.runValue(line, built.program, out);
        for (const mark of built.marks) out.plots = [...out.plots, ...plotsOf(mark, mark.run())];
        out.readings = built.readings.map(({ label, program, latex }) => {
          program?.restart();
          return { label, value: program ? program.run() : null, type: program ?? { kind: "num", list: false }, latex: latex ? latex() : null };
        });
        line.out = out;
      });
    } catch (error) {
      const problem = this.withAllMissing(isProblem(error) ? error : problemFrom(error), line);
      line.out = { ...base, problem };
      for (const n of namesFrom(outline)) {
        this.cells.delete(n);
        if (this.defs.delete(n)) this.units.delete(n);
      }
    }
  }

  /** One letter without a value is noticed first, but all of them are worth a slider. */
  private withAllMissing(problem: Problem, line: Line): Problem {
    if (problem.missing.length === 0) return problem;
    const isLikely = (n: string) => !this.owners.has(n) && !CONSTANTS.has(n) && canBeDefined(n) && !["i", "t", "theta", "r", "u", "v", "z"].includes(n) && !n.startsWith("#");
    const missing = [...new Set([...problem.missing, ...line.names.filter(isLikely)])].filter((n) => canBeDefined(n) && !(n === "z" && this.options.dimension === 3));
    if (missing.length === 0) return { ...problem, missing };
    const shown = missing.map(plain);
    const last = shown.at(-1)!;
    return { ...problem, missing, message: shown.length === 1 ? `${last} has no value yet.` : `${shown.slice(0, -1).join(", ")} and ${last} have no values yet.` };
  }

  private runValue(line: Line, program: Program, out: Statement): void {
    program.restart();
    const value = program.run();
    const { outline } = line;
    out.type = { kind: program.kind, list: program.list };
    out.value = value;
    const own = outline.is === "value" || outline.is === "data" ? outline.name : null;
    if (own !== null) {
      const cell = this.cells.get(own);
      if (cell && cell.kind === program.kind && cell.list === program.list) cell.value = value;
      else this.cells.set(own, { kind: program.kind, list: program.list, value });
    }
    if (outline.is === "value" && outline.name && !program.list && program.kind === "num") out.slider = literal(outline.body);
    if (outline.is === "data" || (line.input.kind === "line" && line.input.isColumn)) return;
    out.plots = [...out.plots, ...plotsOf(program, value)];
    if (outline.is !== "value") return;
    if (program.kind === "num" && !program.list && Math.abs(value as number) === Infinity && !line.isEndless) out.note = "This comes to more than can be worked out here.";
    if (program.kind === "point" && !program.list) out.movers = this.moversOf(outline.body);
  }

  /** How dragging a point would change each of its coordinates. */
  private moversOf(body: Node): readonly [Mover, Mover] | null {
    if (body.t !== "tuple" || body.items.length !== 2) return null;
    const used = new Set<string>();
    const one = (node: Node): Mover => {
      if (literal(node) !== null) return { by: "own" };
      const sliders = [...usesOf(node).names].filter((n) => {
        const owner = this.owners.get(n);
        return owner !== undefined && owner.out.slider !== null;
      });
      const [n] = sliders;
      if (!n || sliders.length > 1 || used.has(n)) return null;
      const cell = this.cells.get(n)!;
      const now = cell.value as number;
      try {
        const run = compileNumber(node, this.env, []);
        const step = Math.max(1e-3, Math.abs(now) * 1e-3);
        const [low, middle, high] = [now - step, now, now + step].map((v) => { cell.value = v; return run(); }) as [number, number, number];
        const [left, right] = [(middle - low) / step, (high - middle) / step];
        // Only a coordinate that keeps pace with its slider can be dragged. a² would jump about.
        if (!(Math.abs(left - right) <= 1e-6 * Math.max(1, Math.abs(left))) || !(Math.abs(left) > 1e-9)) return null;
        used.add(n);
        return { by: "name", n, perStep: Number(((left + right) / 2).toPrecision(9)) };
      } catch {
        return null;
      } finally {
        cell.value = now;
      }
    };
    const movers = [one(body.items[0]!), one(body.items[1]!)] as const;
    return movers[0] || movers[1] ? movers : null;
  }

  private runFit(line: Line, run: () => FitSummary, out: Statement): void {
    const result = run();
    out.fit = result;
    for (const { n, value } of result.params) {
      const cell = this.cells.get(n);
      if (cell && cell.kind === "num" && !cell.list) cell.value = value;
      else this.cells.set(n, { kind: "num", list: false, value });
    }
  }

  // ---------------------------------------------------------- compiling

  private build(line: Line): Built {
    const { outline, input } = line;
    const built: Built = { ...NO_BUILD, plots: [], fields: {}, fieldProblems: {}, readings: [], letters: [] };
    if (input.kind !== "data") this.buildFields(input.fields ?? {}, built);
    const range: RangeMaker = (from, to, low, high) => {
      const [a, b] = [built.fields[from], built.fields[to]];
      return () => [a ? orElse(a(), low) : low(), b ? orElse(b(), high) : high()];
    };
    const drawn = ({ plots, letters = [], note = null, program = null }: Drawing): Built => ({ ...built, plots, letters, note, program });
    switch (outline.is) {
      case "empty": case "asks": case "wrong": return built;
      case "base": return { ...built, program: compile(outline.body, this.env) };
      case "data": return { ...built, program: this.dataProgram(input as LineInput & { kind: "data" }) };
      case "value": {
        const drawing = outline.draw?.(this.env, range);
        if (drawing && drawing.plots.length > 0) return drawn(drawing);
        return { ...built, program: compile(outline.body, this.env, [], line.out.id) };
      }
      case "study": {
        const { study: kind, of, with: other, option } = input as LineInput & { kind: "study" };
        const made = study(kind, { of: this.sourceOf(of), with: this.sourceOf(other), option, nodes: this.fieldNodes(input as LineInput & { kind: "study" }), env: this.env, dimension: this.options.dimension, surfaces: { of: this.lines.get(of)?.out.plots ?? [], with: this.lines.get(other)?.out.plots ?? [] } });
        return { ...built, ...made };
      }
      case "fit": return this.buildFit(outline, built);
      case "function": {
        this.defs.set(outline.def.name, outline.def);
        const { def } = outline;
        if (def.isRecursive || def.sequence || def.base.size > 0) this.units.set(def.name, compileRecursive(def, this.env));
        else this.units.delete(def.name);
        try {
          return drawn(outline.draw(this.env, range));
        } catch (error) {
          // A function of points or lists can’t be drawn as a curve, and doesn't have to be.
          if (error instanceof MeaningProblem && error.missing.length === 0 && !def.isRecursive) return { ...built, note: `Not drawn as a curve. ${error.message}` };
          throw error;
        }
      }
      case "draw": return drawn(outline.draw(this.env, range));
    }
  }

  private buildFields(fields: Fields, built: Built): void {
    for (const [key, latex] of Object.entries(fields)) {
      if (!latex.trim()) continue;
      if (isPlainNumber(latex)) {
        const v = Number(latex);
        built.fields[key] = () => v;
        continue;
      }
      try {
        built.fields[key] = compileNumber(parse(latex, this.words), this.env, []) as () => number;
      } catch (error) {
        built.fieldProblems[key] = problemFrom(error).message;
      }
    }
  }
  private fieldNodes(input: LineInput & { kind: "study" }): Record<string, Node> {
    const nodes: Record<string, Node> = {};
    for (const [key, latex] of Object.entries(input.fields)) {
      if (!latex.trim()) continue;
      try {
        nodes[key] = parse(latex, this.words);
      } catch (error) {
        throw new MeaningProblem(problemFrom(error).message);
      }
    }
    return nodes;
  }

  /** The curve on another line, for finding its tangents and areas. */
  private sourceOf(id: string): Source | null {
    const line = this.lines.get(id);
    if (!line) return null;
    if (line.out.problem) throw new MeaningProblem("The curve this is about has a problem of its own.");
    return "source" in line.outline ? line.outline.source : null;
  }

  private dataProgram(input: LineInput & { kind: "data" }): Program {
    const cells = input.cells.map((cell) => {
      const text = cell.trim();
      if (!text) return NaN;
      if (isPlainNumber(text)) return Number(text);
      try {
        return compileNumber(parse(text, this.words), this.env, []) as () => number;
      } catch {
        return NaN;
      }
    });
    // Empty rows at the end aren't data that is missing. They are just rows.
    let length = cells.length;
    while (length > 0 && Number.isNaN(cells[length - 1])) length -= 1;
    const used = cells.slice(0, length);
    return { kind: "num", list: true, fixed: false, params: [], restart: () => {}, run: () => used.map((cell) => (typeof cell === "number" ? cell : cell())) };
  }

  private buildFit(outline: Extract<Outline, { is: "fit" }>, built: Built): Built {
    const { left, right, params } = outline;
    const observed = compile(left, this.env);
    const model = compile(right, this.env, params);
    if (observed.kind !== "num" || !observed.list) throw new MeaningProblem("The left of ~ has to be a list of data, such as a column of a table.");
    if (model.kind !== "num") throw new MeaningProblem(`A model has to give numbers, not ${describeType(model)}.`);
    const run = model.run as unknown as (...values: number[]) => number | readonly number[];
    built.fit = () => {
      const data = observed.run() as readonly number[];
      const at = (values: readonly number[]): readonly number[] => {
        const result = run(...values);
        return typeof result === "number" ? data.map(() => result) : result;
      };
      const found = fit(at, data, params.length);
      if (!found) throw new MeaningProblem(data.length < params.length ? `At least ${params.length} rows are needed to find ${params.length} values.` : "No values of these letters come close to the data.");
      return { ...found, params: params.map((n, i) => ({ n, value: found.values[i]! })) };
    };
    // The curve through the data, where the model has one column in it.
    const columns = [...usesOf(right).names].filter((n) => !params.includes(n) && this.cells.get(n)?.list);
    if (columns.length === 1 && left.t === "name") {
      const curve = replace(right, columns[0]!, name("x"));
      built.plots = [{ p: "explicit", axis: "y", f: compile(curve, { ...this.env, cell: (n) => (params.includes(n) ? this.paramCell(n) : this.env.cell(n)) }, ["x"]), range: null }];
    }
    return built;
  }
  private paramCell(n: string): Cell {
    let cell = this.cells.get(n);
    if (!cell || cell.kind !== "num" || cell.list) this.cells.set(n, (cell = { kind: "num", list: false, value: NaN }));
    return cell;
  }
}

// -------------------------------------------------------------- helpers

/** What a value looks like, if it looks like anything. */
function plotsOf({ kind, list }: Type, value: Value): Plot[] {
  const many = (list ? value : [value]) as readonly Scalar[];
  if (kind === "point" || kind === "point3") return [{ p: "points", at: many as readonly Pt[] }];
  if (kind === "complex") return [{ p: "points", at: (many as readonly { re: number; im: number }[]).map((z) => [z.re, z.im]) }];
  return kind === "shape" ? [{ p: "shapes", shapes: many as readonly Shape[] }] : [];
}

export const isPlainNumber = (text: string): boolean => /^\s*[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?\s*$/i.test(text);
const orElse = (v: number, other: () => number): number => (Number.isNaN(v) ? other() : v);
const isProblem = (error: unknown): error is Problem => typeof error === "object" && error !== null && "isUnfinished" in error && !(error instanceof Error);
const isFunctionLike = (line: Line): boolean => line.outline.is === "function";
const latexOf = (input: LineInput): string => (input.kind === "line" ? input.latex : input.kind === "data" ? `${input.name}\n${input.cells.join("\n")}` : "");

function draftOf(latex: string): Draft {
  try {
    const tokens = tokenize(latex);
    return { latex, tokens, heading: headingOf(tokens), problem: null };
  } catch (error) {
    return { latex, tokens: [], heading: null, problem: problemFrom(error) };
  }
}

/** The same curve or point without its name, or null for what is nothing without one. */
function unnamed(outline: Outline): Outline | null {
  if (outline.is === "value") return outline.body.t === "tuple" ? { ...outline, name: null } : null;
  if (outline.is !== "function" || outline.def.isRecursive || outline.def.base.size > 0 || /^[xyz]$/.test(outline.def.name)) return null;
  const { def, draw, source } = outline;
  return { is: "draw", bodies: [def.body], letters: def.params, source, draw: (env, range) => ({ note: `Another line is called ${plain(def.name)} as well, so the name can’t be used in other lines.`, ...draw(env, range) }) };
}
/** The names a line gives a meaning to. */
function namesFrom(outline: Outline): string[] {
  switch (outline.is) {
    case "value": case "data": return outline.name === null ? [] : [outline.name];
    case "function": return [outline.def.name];
    case "fit": return outline.params;
    default: return [];
  }
}
function definesOf(outline: Outline): Statement["defines"] {
  if ((outline.is === "value" || outline.is === "data") && outline.name !== null) return { name: outline.name, as: "variable" };
  if (outline.is === "function") return { name: outline.def.name, as: outline.def.sequence ? "sequence" : "function" };
  return null;
}
/** What an outline refers to, with the letters it has for itself. */
function bodiesOf(outline: Outline): [Node, readonly string[]][] {
  switch (outline.is) {
    case "value": return [[outline.body, []]];
    case "base": return [[outline.body, []]];
    case "function": return [[outline.def.body, outline.def.params], ...outline.also.map((body): [Node, string[]] => [body, []]), ...[...outline.def.base.values()].map((body): [Node, string[]] => [body, []])];
    case "draw": return outline.bodies.map((body): [Node, readonly string[]] => [body, outline.letters]);
    case "fit": return [[outline.left, []], [outline.right, outline.params]];
    default: return [];
  }
}
