import { call, div, literal, mul, name, neg, num, replace, sub, add, type Node, type NodeOf, type RelationSign } from "../language/ast";
import { CONSTANTS } from "../language/names";
import { BUILTINS, realRoot, vectorProduct, type Setting } from "./builtins";
import { as, constant, lift, lift1, lift2, membersOf, nothing, settled, typeOf, type Code, type Frame, type NumberRun } from "./code";
import { tick } from "./guard";
import { integrate, inverseAt, limitOf, slope } from "./numerics";
import { transformed } from "./shapes";
import { NoRule, derivative, simplify, type Definitions } from "./symbolic";
import {
  MeaningProblem, cAdd, cDiv, cMul, cPow, cSub, cx, describeType, matrixPower, matrixProduct, over, raised, transposed,
  type Change, type Complex, type Kind, type Matrix, type Pt, type Scalar, type Shape, type Type, type Value,
} from "./values";

/** A letter's present value. The cell stays the same while its value changes, so nothing has to be compiled again. */
export interface Cell extends Type {
  value: Value;
}
export interface FunctionDef {
  name: string;
  params: string[];
  body: Node;
  /** Values given one by one, as f(0) = 1, by their inputs. */
  base: ReadonlyMap<string, Node>;
  isRecursive: boolean;
  /** Defined for whole numbers from `start` on. */
  sequence: { start: number } | null;
}
/** What an expression can refer to. */
export interface Env {
  degrees: boolean;
  complex: boolean;
  seed: number;
  cell(n: string): Cell | null;
  def(f: string): FunctionDef | null;
  /** Runs a function that calls itself, remembering its values. */
  recursive(f: string): (args: number[]) => number;
  /** Bodies already differentiated. Emptied whenever any function changes. */
  derived: Map<string, Node>;
}

type Scope = ReadonlyMap<string, Type & { slot: number }>;

/** The most parts one line may grow to once the functions in it are written out. */
const MOST_PARTS = 60_000;
const MOST_MEMBERS = 100_000;

export interface Program extends Type {
  /** The letters it is a function of, in order. */
  params: readonly string[];
  /** Fixed programs give the same value whatever the letters are. */
  fixed: boolean;
  /** Which of the parameters were really used. */
  run(...values: Value[]): Value;
  /** Makes random numbers start from the beginning again. */
  restart(): void;
}

/** Turns an expression into something that can be worked out over and over. Throws a `MeaningProblem` if it makes no sense. */
export function compile(node: Node, env: Env, params: readonly (string | [string, Kind])[] = [], site = ""): Program {
  const compiler = new Compiler(env, site);
  const scope = new Map<string, Type & { slot: number }>();
  const names: string[] = [];
  for (const param of params) {
    const [n, kind] = typeof param === "string" ? [param, "num" as Kind] : param;
    names.push(n);
    scope.set(n, { slot: compiler.slot(), kind, list: false });
  }
  const code = compiler.code(node, scope);
  const frame: Frame = new Array<unknown>(compiler.size).fill(NaN);
  const { run } = code;
  const count = names.length;
  return {
    ...typeOf(code), params: names, fixed: code.fixed,
    run: count === 1 ? (x) => { frame[0] = x; return run(frame); }
      : count === 2 ? (x, y) => { frame[0] = x; frame[1] = y; return run(frame); }
      : (...values) => { for (let i = 0; i < count; i += 1) frame[i] = values[i]; return run(frame); },
    restart: () => compiler.restart(),
  };
}

/** The same, for what has to be a plain number. */
export function compileNumber(node: Node, env: Env, params: readonly string[], what = "This"): (...values: number[]) => number {
  const program = compile(node, env, params);
  if (program.kind === "complex" && !program.list) {
    const run = program.run as (...values: number[]) => Complex;
    return (...values) => { const z = run(...values); return Math.abs(z.im) <= 1e-9 * Math.max(1, Math.abs(z.re)) ? z.re : NaN; };
  }
  if (program.kind !== "num" || program.list) throw new MeaningProblem(`${what} has to be a number, not ${describeType(program)}.`);
  return program.run as (...values: number[]) => number;
}

/** A function that calls itself. Each value is worked out once, from the smallest up where that can be told. */
export function compileRecursive(def: FunctionDef, env: Env): { call(args: number[]): number; forget(): void } {
  const known = new Map<string, number>();
  let program: Program | null = null;
  let bases: Map<string, () => number> | null = null;
  let depth = 0;
  const prepare = () => {
    if (program && bases) return;
    bases = new Map([...def.base].map(([key, node]) => [key, compileNumber(node, env, [], `${def.name}(${key})`) as () => number]));
    const compiler = new Compiler(env, def.name);
    const scope = new Map(def.params.map((p) => [p, { slot: compiler.slot(), kind: "num" as Kind, list: false }]));
    const code = compiler.code(def.body, scope);
    if (code.kind !== "num" || code.list) throw new MeaningProblem(`${def.name} calls itself, so it has to give a number.`);
    program = {
      kind: "num", list: false, fixed: false, params: def.params, restart: () => {},
      // Each call has letters of its own, since the ones before it are still waiting.
      run: (...values) => {
        const frame: Frame = new Array<unknown>(compiler.size);
        for (let i = 0; i < values.length; i += 1) frame[i] = values[i];
        return code.run(frame);
      },
    };
  };
  const one = (args: number[]): number => {
    const key = args.join();
    const seen = known.get(key);
    if (seen !== undefined) return seen;
    const base = bases!.get(key);
    if (base) {
      const value = base();
      known.set(key, value);
      return value;
    }
    if (def.sequence && (!Number.isInteger(args[0]!) || args[0]! < def.sequence.start)) return NaN;
    if (depth > 900) throw new MeaningProblem(`${def.name} calls itself without end. Give it a first value, such as ${def.name}(0) = 1.`);
    depth += 1;
    tick(10);
    try {
      const value = program!.run(...args) as number;
      if (known.size < 200_000) known.set(key, value);
      return value;
    } finally {
      depth -= 1;
    }
  };
  return {
    call(args) {
      prepare();
      const [n] = args as [number];
      if (args.length === 1 && Number.isInteger(n) && def.base.size > 0 && depth === 0) {
        // Upwards from the first value given, so that a long way up doesn't mean a deep pile of calls.
        const start = Math.min(...[...def.base.keys()].map(Number));
        if (n - start > 50 && n - start <= 1_000_000) for (let k = start; k < n; k += 1) one([k]);
      }
      return one(args);
    },
    forget: () => known.clear(),
  };
}

const COMPARE: Record<RelationSign, (a: number, b: number) => boolean> = {
  "<": (a, b) => a < b, "<=": (a, b) => a <= b, ">": (a, b) => a > b, ">=": (a, b) => a >= b,
  // Steps of 0.1 don't add up to 1 exactly.
  "=": (a, b) => a === b || Math.abs(a - b) <= 1e-12 * Math.max(Math.abs(a), Math.abs(b)),
  "!=": (a, b) => !(a === b || Math.abs(a - b) <= 1e-12 * Math.max(Math.abs(a), Math.abs(b))),
};

/** A function's body differentiated, kept for the next time it is asked for. */
export function derivedBody(def: FunctionDef, order: number, env: Env, known: Definitions): Node {
  const key = `${def.name}/${order}`;
  const before = env.derived.get(key);
  if (before) return before;
  const lower = order === 1 ? def.body : derivedBody(def, order - 1, env, known);
  const result = simplify(derivative(lower, def.params[0]!, known, env.degrees));
  env.derived.set(key, result);
  return result;
}
export const definitionsIn = (env: Pick<Env, "def">): Definitions => ({
  body: (f) => {
    const def = env.def(f);
    return def && { params: def.params, body: def.body, isRecursive: def.isRecursive || def.sequence !== null || def.base.size > 0 };
  },
});

class Compiler {
  size = 0;
  private parts = 0;
  private readonly streams: (() => void)[] = [];
  private readonly setting: Setting;
  private readonly known: Definitions;
  private calls: string[] = [];

  constructor(private readonly env: Env, site: string) {
    this.setting = {
      degrees: env.degrees, complex: env.complex,
      random: () => {
        // The same line gives the same numbers in the page and in the worker.
        const start = hash(`${env.seed}/${site}/${this.streams.length}`);
        let state = start;
        this.streams.push(() => void (state = start));
        return () => {
          state = (state + 0x6d2b79f5) | 0;
          let t = Math.imul(state ^ (state >>> 15), 1 | state);
          t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
          return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
      },
    };
    this.known = definitionsIn(env);
  }

  restart(): void {
    for (const again of this.streams) again();
  }
  slot(): number {
    this.size += 1;
    return this.size - 1;
  }
  private bound(scope: Scope, n: string, type: Type): { scope: Scope; slot: number } {
    const slot = this.slot();
    return { slot, scope: new Map(scope).set(n, { ...type, slot }) };
  }

  code(node: Node, scope: Scope): Code {
    this.parts += 1;
    if (this.parts > MOST_PARTS) throw new MeaningProblem("This grows too large once the functions in it are written out.");
    switch (node.t) {
      case "num": return constant("num", node.v);
      case "name": return this.letter(node.n, scope);
      case "neg": return this.negative(this.code(node.a, scope));
      case "op": return this.operation(node, scope);
      case "mul": return this.product(node, scope);
      case "call": return this.call(node, scope);
      case "tuple": {
        const items = node.items.map((item) => this.code(item, scope));
        if (items.some((item) => item.kind !== "num")) throw new MeaningProblem(`The coordinates of a point have to be numbers, not ${describeType(items.find((item) => item.kind !== "num")!)}.`);
        return lift(items, items.length === 2 ? "point" : "point3", ((...values: number[]) => values) as never);
      }
      case "list": return this.list(node, scope);
      case "range": throw new MeaningProblem("Dots belong in a list, as in [1...10].");
      case "index": return this.member(node, scope);
      case "for": return this.built(node, scope);
      case "cases": return this.cases(node, scope);
      case "rel": return this.relation(node, scope);
      case "logic": {
        const parts = node.args.map((arg) => this.condition(arg, scope));
        return lift(parts, "bool", (node.op === "and" ? (...v: boolean[]) => v.every(Boolean) : (...v: boolean[]) => v.some(Boolean)) as never);
      }
      case "series": return this.series(node, scope);
      case "int": return this.integral(node, scope);
      case "diff": return this.differential(node, scope);
      case "lim": return this.limit(node, scope);
      case "matrix": return this.matrix(node, scope);
      case "member": {
        const a = this.code(node.a, scope);
        const at = { x: 0, y: 1, z: 2 }[node.m];
        if (a.kind === "complex" && at < 2) return lift([a], "num", ((z: Complex) => (at === 0 ? z.re : z.im)) as never);
        if (a.kind !== "point3" && !(a.kind === "point" && at < 2)) throw new MeaningProblem(`Only a point has a .${node.m}, and this is ${describeType(a)}.`);
        return lift([a], "num", ((p: Pt) => p[at]) as never);
      }
      case "assign": {
        const value = this.code(node.value, scope);
        const cell = this.env.cell(node.n);
        if (!cell) throw new MeaningProblem(`${node.n} has no value to change yet.`, [node.n]);
        return { kind: "action", list: false, fixed: false, run: (s) => [{ n: node.n, value: value.run(s), type: { kind: value.kind, list: value.list } }] };
      }
      case "seq": {
        const items = node.items.map((item) => this.code(item, scope));
        if (items.some((item) => item.kind !== "action")) throw new MeaningProblem("Only actions such as a → a + 1 can be listed with commas between them.");
        return { kind: "action", list: false, fixed: false, run: (s) => items.flatMap((item) => item.run(s) as Change[]) };
      }
      case "regress": throw new MeaningProblem("A line of best fit stands on a line of its own.");
    }
  }

  private letter(n: string, scope: Scope): Code {
    const local = scope.get(n);
    if (local) {
      const { slot, kind, list } = local;
      return { kind, list, fixed: false, run: (s) => s[slot] as Value };
    }
    const cell = this.env.cell(n);
    if (cell) return { kind: cell.kind, list: cell.list, fixed: false, run: () => cell.value };
    const value = CONSTANTS.get(n);
    if (value !== undefined) return constant("num", value);
    // #i is i even where a student has given that letter another meaning.
    if (n === "i" || n === "#i") return constant("complex", cx(0, 1));
    throw new MeaningProblem(`${n.replace("_", "")} has no value yet.`, n.startsWith("#") ? [] : [n]);
  }

  // -------------------------------------------------------- arithmetic

  private negative(a: Code): Code {
    switch (a.kind) {
      case "num": return lift1(a, (x) => -x);
      case "complex": return lift([a], "complex", ((z: Complex) => cx(-z.re, -z.im)) as never);
      case "point": case "point3": return lift([a], a.kind, ((p: Pt) => p.map((v) => -v)) as never);
      case "matrix": return lift([a], "matrix", ((m: Matrix) => m.map((row) => row.map((v) => -v))) as never);
      default: throw new MeaningProblem(`There is no negative of ${describeType(a)}.`);
    }
  }

  private operation(node: NodeOf<"op">, scope: Scope): Code {
    if (node.op === "^") return this.power(node, scope);
    const [a, b] = [this.code(node.a, scope), this.code(node.b, scope)];
    if (node.op === "pm") {
      if (a.kind !== "num" || b.kind !== "num" || a.list || b.list) throw new MeaningProblem("± works between two numbers.");
      const [x, y] = [a.run as NumberRun, b.run as NumberRun];
      return settled({ kind: "num", list: true, fixed: a.fixed && b.fixed, run: (s) => [x(s) + y(s), x(s) - y(s)] });
    }
    if (node.op === "/") {
      if (a.kind === "num" && b.kind === "num") return lift2(a, b, over);
      if (isComplexPair(a, b)) return lift([as(a, "complex", "÷"), as(b, "complex", "÷")], "complex", cDiv as never);
      if (b.kind === "num" && (a.kind === "point" || a.kind === "point3")) return lift([a, b], a.kind, ((p: Pt, k: number) => p.map((v) => over(v, k))) as never);
      if (b.kind === "num" && a.kind === "matrix") return lift([a, b], "matrix", ((m: Matrix, k: number) => m.map((row) => row.map((v) => over(v, k)))) as never);
      throw new MeaningProblem(b.kind === "matrix" ? "Matrices can’t be divided. Multiply by the inverse instead, as in A⁻¹B." : `${sentence(describeType(a))} can’t be divided by ${describeType(b)}.`);
    }
    const isSum = node.op === "+";
    if (a.kind === "num" && b.kind === "num") return isSum ? lift2(a, b, (x, y) => x + y) : lift2(a, b, (x, y) => x - y);
    if (isComplexPair(a, b)) return lift([as(a, "complex", "+"), as(b, "complex", "+")], "complex", (isSum ? cAdd : cSub) as never);
    if (a.kind === b.kind && (a.kind === "point" || a.kind === "point3")) return lift([a, b], a.kind, (isSum ? (p: Pt, q: Pt) => p.map((v, i) => v + q[i]!) : (p: Pt, q: Pt) => p.map((v, i) => v - q[i]!)) as never);
    if (a.kind === "matrix" && b.kind === "matrix") {
      return lift([a, b], "matrix", ((p: Matrix, q: Matrix) => {
        if (p.length !== q.length || p[0]!.length !== q[0]!.length) throw new MeaningProblem("Only matrices of the same size can be added or subtracted.");
        return p.map((row, i) => row.map((v, j) => (isSum ? v + q[i]![j]! : v - q[i]![j]!)));
      }) as never);
    }
    throw new MeaningProblem(isSum ? `${sentence(describeType(a))} can’t be added to ${describeType(b)}.` : `${sentence(describeType(b))} can’t be subtracted from ${describeType(a)}.`);
  }

  private product(node: NodeOf<"mul">, scope: Scope): Code {
    const [a, b] = [this.code(node.a, scope), this.code(node.b, scope)];
    if (a.kind === "num" && b.kind === "num") return lift2(a, b, (x, y) => x * y);
    if (isComplexPair(a, b)) return lift([as(a, "complex", "×"), as(b, "complex", "×")], "complex", cMul as never);
    // A condition beside something keeps it only where the condition holds.
    for (const [value, rule, isFirst] of [[a, node.b, true], [b, node.a, false]] as const) {
      if (rule.t === "cases" && rule.rules.every((r) => r.then === null) && value.kind !== "num") {
        const holds = isFirst ? b : a;
        const none = nothing(value.kind);
        return lift([value, holds], value.kind, ((v: Scalar, k: number) => (k === 1 ? v : none)) as never);
      }
    }
    for (const [k, other] of [[a, b], [b, a]] as const) {
      if (k.kind !== "num") continue;
      if (other.kind === "point" || other.kind === "point3") return lift([k, other], other.kind, ((by: number, p: Pt) => p.map((v) => by * v)) as never);
      if (other.kind === "matrix") return lift([k, other], "matrix", ((by: number, m: Matrix) => m.map((row) => row.map((v) => by * v))) as never);
    }
    if ((a.kind === "point" || a.kind === "point3") && a.kind === b.kind) {
      if (node.how === "dot") return lift([a, b], "num", ((p: Pt, q: Pt) => p.reduce((sum, v, i) => sum + v * q[i]!, 0)) as never);
      if (node.how === "cross") return a.kind === "point" ? lift([a, b], "num", ((p: Pt, q: Pt) => p[0]! * q[1]! - p[1]! * q[0]!) as never) : lift([a, b], "point3", vectorProduct as never);
      throw new MeaningProblem("Write a dot between two vectors for the scalar product, or a cross for the vector product.");
    }
    if (a.kind === "matrix" && b.kind === "matrix") return lift([a, b], "matrix", matrixProduct as never);
    if (a.kind === "matrix" && (b.kind === "point" || b.kind === "point3" || b.kind === "shape")) {
      return lift([a, b], b.kind, ((m: Matrix, it: Pt | Shape) => {
        const act = (p: Pt): Pt => {
          if (m.length !== p.length || m[0]!.length !== p.length) throw new MeaningProblem(`A matrix that moves points with ${p.length} coordinates has to be ${p.length} × ${p.length}.`);
          return m.map((row) => row.reduce((sum, v, k) => sum + v * p[k]!, 0));
        };
        return "s" in it ? transformed(it, act) : act(it);
      }) as never);
    }
    throw new MeaningProblem(`${sentence(describeType(a))} can’t be multiplied by ${describeType(b)}.`);
  }

  private power(node: NodeOf<"op">, scope: Scope): Code {
    const base = this.code(node.a, scope);
    if (base.kind === "matrix" && node.b.t === "name" && node.b.n === "T") return lift([base], "matrix", transposed as never);
    const exponent = this.code(node.b, scope);
    if (base.kind === "num" && exponent.kind === "num") {
      const whole = literal(node.b);
      if (whole === 2) return lift1(base, (x) => x * x);
      if (whole !== null && Number.isInteger(whole)) return lift1(base, whole > 0 ? (x) => x ** whole : (x) => raised(x, whole));
      if (this.env.complex) return lift([as(base, "complex", "^"), as(exponent, "complex", "^")], "complex", cPow as never);
      const fraction = fractionOf(node.b);
      if (fraction) return lift1(base, (x) => raised(realRoot(x, fraction[1]), fraction[0]));
      return lift2(base, exponent, raised);
    }
    if (isComplexPair(base, exponent)) return lift([as(base, "complex", "^"), as(exponent, "complex", "^")], "complex", cPow as never);
    if (base.kind === "matrix" && exponent.kind === "num") return lift([base, exponent], "matrix", matrixPower as never);
    throw new MeaningProblem(`${sentence(describeType(base))} can’t be raised to ${describeType(exponent)}.`);
  }

  // --------------------------------------------------------- functions

  private call(node: NodeOf<"call">, scope: Scope): Code {
    const def = this.env.def(node.f);
    if (def) return this.ownCall(node, def, scope);
    const written = this.written(node);
    if (written) return this.code(written, scope);
    const builtin = BUILTINS[node.f];
    if (!builtin) throw new MeaningProblem(`${node.f} isn’t defined.`);
    if (node.prime !== 0) {
      if (node.args.length !== 1) throw new MeaningProblem(`${node.f}′ needs one value in its brackets.`);
      const { scope: inner, slot, run } = this.withValue(scope, "#t", node.args[0]!);
      return this.given([{ slot, run }], this.code({ t: "diff", n: "#t", order: node.prime, body: { ...node, args: [name("#t")], prime: 0 } }, inner));
    }
    const args = node.args.map((arg) => this.code(arg, scope));
    return builtin(args, this.setting, node.f);
  }

  /** The scope with one more letter in it, and what gives the letter its value. */
  private withValue(scope: Scope, n: string, value: Node): { scope: Scope; slot: number; run: Code["run"] } {
    const code = this.code(value, scope);
    return { ...this.bound(scope, n, typeOf(code)), run: code.run };
  }

  /** Runs what is compiled inside with some letters given values first. */
  private given(values: { slot: number; run: Code["run"] }[], code: Code): Code {
    const { run } = code;
    if (values.length === 1) {
      const { slot, run: value } = values[0]!;
      return { ...code, run: (s) => { s[slot] = value(s); return run(s); } };
    }
    return { ...code, run: (s) => { for (const v of values) s[v.slot] = v.run(s); return run(s); } };
  }

  private ownCall(node: NodeOf<"call">, def: FunctionDef, scope: Scope): Code {
    const { f, prime } = node;
    if (node.args.length === 0) throw new MeaningProblem(`${f} needs a value in brackets, as in ${f}(${def.params.join(", ")}).`);
    // A point can stand for the two inputs of f(x, y).
    if (node.args.length !== def.params.length) throw new MeaningProblem(`${f} takes ${def.params.length === 1 ? "1 value" : `${def.params.length} values`}, not ${node.args.length}.`);
    const args = node.args.map((arg) => this.code(arg, scope));
    if (def.isRecursive || def.sequence || def.base.size > 0) {
      for (const arg of args) if (arg.kind !== "num") throw new MeaningProblem(`${f} works on numbers, not on ${describeType(arg)}.`);
      const run = this.env.recursive(f);
      if (prime > 0) return lift(args, "num", ((x: number) => slope((t) => run([t]), x, prime)) as never);
      // Its value may change with the letters it uses, so it is never settled.
      const code = lift(args.map((a) => ({ ...a, fixed: false })), "num", ((...values: number[]) => run(values)) as never);
      return code;
    }
    if (this.calls.length > 60) throw new MeaningProblem(`${f} is defined through itself.`);
    if (prime !== 0 && def.params.length !== 1) throw new MeaningProblem(prime < 0 ? "Only a function of one letter has an inverse here." : "Use d/dx to differentiate a function of several letters.");
    const inner = new Map(def.params.map((p, i) => [p, { ...typeOf(args[i]!), slot: this.slot() }]));
    const slots = def.params.map((p, i) => ({ slot: inner.get(p)!.slot, run: args[i]!.run }));
    this.calls.push(f);
    try {
      if (prime < 0) {
        const body = this.code(def.body, new Map([[def.params[0]!, { kind: "num", list: false, slot: slots[0]!.slot }]]));
        if (body.kind !== "num" || body.list || args[0]!.kind !== "num") throw new MeaningProblem("Only a function that gives numbers has an inverse here.");
        const { slot } = slots[0]!;
        const run = body.run as NumberRun;
        const x = args[0]!;
        if (x.list) throw new MeaningProblem("An inverse function takes one number at a time.");
        return { kind: "num", list: false, fixed: false, run: (s) => { const value = x.run(s) as number; return inverseAt((t) => { s[slot] = t; return run(s); }, value); } };
      }
      if (prime > 0) {
        let body: Node | null = null;
        try {
          body = derivedBody(def, prime, this.env, this.known);
        } catch (error) {
          if (!(error instanceof NoRule)) throw error;
        }
        if (!body) return this.numericSlope(def.body, def.params[0]!, prime, args[0]!, new Map());
        return this.given(slots, this.code(body, inner));
      }
      return this.given(slots, this.code(def.body, inner));
    } finally {
      this.calls.pop();
    }
  }

  /** Differentiates by looking at nearby values. */
  private numericSlope(body: Node, n: string, order: number, at: Code, scope: Scope): Code {
    if (at.kind !== "num" || at.list) throw new MeaningProblem("This can only be differentiated at one number at a time.");
    const { scope: inner, slot } = this.bound(scope, n, { kind: "num", list: false });
    const code = this.code(body, inner);
    if (code.kind !== "num" || code.list) throw new MeaningProblem(`There is no derivative of ${describeType(code)} here.`);
    const [run, x] = [code.run as NumberRun, at.run as NumberRun];
    return { kind: "num", list: false, fixed: false, run: (s) => { const value = x(s); return slope((t) => { s[slot] = t; return run(s); }, value, order); } };
  }

  /** Functions that are short for something longer. */
  private written(node: NodeOf<"call">): Node | null {
    const { f, args } = node;
    if (f !== "tangent" && f !== "normal" && f !== "riemann" && f !== "trapezium") return null;
    const [given, a, b, n] = args;
    const wanted = f === "tangent" || f === "normal" ? 2 : 4;
    if (args.length !== wanted) throw new MeaningProblem(wanted === 2 ? `${f} needs a function and where, as in ${f}(f, 2).` : `${f} needs a function, two ends and how many strips, as in ${f}(f, 0, 3, 10).`);
    const at = (x: Node): Node => (given!.t === "call" && given!.args.length === 0 ? { ...given!, args: [x] } : replace(given!, "x", x));
    const gradient: Node = given!.t === "call" && given!.args.length === 0 ? { ...given!, args: [a!], prime: given!.prime + 1 } : { t: "diff", n: "#u", order: 1, body: at(name("#u")) };
    const slopeAt = gradient.t === "diff" ? this.valueAt(gradient, a!) : gradient;
    if (f === "tangent" || f === "normal") {
      const start: Node = { t: "tuple", items: [a!, at(a!)] };
      const way: Node = { t: "tuple", items: f === "tangent" ? [num(1), slopeAt] : [neg(slopeAt), num(1)] };
      return call("line", start, add(start, way));
    }
    const h = div(sub(b!, a!), n!);
    if (f === "riemann") return mul(h, { t: "series", op: "sum", n: "#k", from: num(1), to: n!, body: at(add(a!, mul(sub(name("#k"), num(0.5)), h))) });
    return mul(div(h, num(2)), { t: "series", op: "sum", n: "#k", from: num(1), to: n!, body: add(at(add(a!, mul(sub(name("#k"), num(1)), h))), at(add(a!, mul(name("#k"), h)))) });
  }
  /** A derivative with a value put in for its letter afterwards. */
  private valueAt(node: NodeOf<"diff">, at: Node): Node {
    try {
      return replace(simplify(derivative(node.body, node.n, this.known, this.env.degrees)), node.n, at);
    } catch (error) {
      if (!(error instanceof NoRule)) throw error;
      // The limit of the difference quotient, by its definition.
      const h = name("#h");
      const f = (x: Node) => replace(node.body, node.n, x);
      return { t: "lim", n: "#h", to: num(0), side: 0, body: div(sub(f(add(at, h)), f(sub(at, h))), mul(num(2), h)) };
    }
  }

  // ------------------------------------------------------------- lists

  private list(node: NodeOf<"list">, scope: Scope): Code {
    if (node.items.length === 0) return constant("num", [], true);
    const parts = node.items.map((item) => (item.t === "range" ? this.range(item, scope) : this.code(item, scope)));
    const kind = parts.some((p) => p.kind === "complex") ? "complex" : parts[0]!.kind;
    const all = parts.map((part, i) => {
      if (part.list && node.items[i]!.t !== "range") throw new MeaningProblem("A list can’t hold another list. Use join to put lists together.");
      if (part.kind !== kind && !(kind === "complex" && part.kind === "num")) throw new MeaningProblem(`A list holds things of one kind, and this one has both ${describeType({ kind, list: false })} and ${describeType(part)}.`);
      return as(part, kind, "A list");
    });
    if (all.every((p) => !p.list)) return settled({ kind, list: true, fixed: all.every((p) => p.fixed), run: (s) => all.map((p) => p.run(s) as Scalar) });
    return settled({ kind, list: true, fixed: all.every((p) => p.fixed), run: (s) => all.flatMap((p) => { const members = membersOf(p, s); tick(members.length); return members; }) });
  }

  private range(node: NodeOf<"range">, scope: Scope): Code {
    const [from, next, to] = [node.from, node.next, node.to].map((part) => part && this.code(part, scope));
    for (const end of [from, next, to]) if (end && (end.kind !== "num" || end.list)) throw new MeaningProblem("A list such as [1...10] runs between two numbers.");
    return settled({
      kind: "num", list: true, fixed: [from, next, to].every((end) => !end || end.fixed),
      run: (s) => {
        const [a, b] = [from!.run(s) as number, to!.run(s) as number];
        const step = next ? (next.run(s) as number) - a : a <= b ? 1 : -1;
        const count = Math.floor((b - a) / step + 1e-9) + 1;
        if (step === 0 || !Number.isFinite(count)) throw new MeaningProblem("These numbers don’t make a list with an end.");
        if (count > MOST_MEMBERS) throw new MeaningProblem("This list would have more than 100 000 members.");
        tick(Math.max(0, count));
        // Reached by multiplying, so that small errors don't pile up.
        return Array.from({ length: Math.max(0, count) }, (_, k) => cleaned(a + k * step, step));
      },
    });
  }

  private member(node: NodeOf<"index">, scope: Scope): Code {
    const a = this.code(node.a, scope);
    if (!a.list) throw new MeaningProblem(`Only a list has members to pick out, and this is ${describeType(a)}.`);
    const at = this.code(node.at, scope);
    const none = nothing(a.kind);
    const pick = (list: Scalar[], k: number): Scalar => list[Math.floor(k) - 1] ?? none;
    const fixed = a.fixed && at.fixed;
    if (at.kind === "bool" && at.list) {
      return settled({ kind: a.kind, list: true, fixed, run: (s) => { const keep = at.run(s) as boolean[]; return (a.run(s) as Scalar[]).filter((_, i) => keep[i]); } });
    }
    if (at.kind !== "num") throw new MeaningProblem("Say which member with a number, as in L[2], or a condition, as in L[L > 2].");
    if (at.list) return settled({ kind: a.kind, list: true, fixed, run: (s) => { const list = a.run(s) as Scalar[]; return (at.run(s) as number[]).filter((k) => k >= 1 && k <= list.length).map((k) => pick(list, k)); } });
    return settled({ kind: a.kind, list: false, fixed, run: (s) => pick(a.run(s) as Scalar[], at.run(s) as number) });
  }

  private built(node: NodeOf<"for">, scope: Scope): Code {
    let inner = scope;
    const loops = node.over.map(({ n, list }) => {
      const code = this.code(list, scope);
      if (!code.list) throw new MeaningProblem(`${n} has to run through a list, as in ${n} = [1...5].`);
      const next = this.bound(inner, n, { kind: code.kind, list: false });
      inner = next.scope;
      return { run: code.run as (s: Frame) => Scalar[], slot: next.slot };
    });
    const body = this.code(node.body, inner);
    if (body.list) throw new MeaningProblem("A list can’t hold another list.");
    return {
      kind: body.kind, list: true, fixed: false,
      run: (s) => {
        const lists = loops.map((loop) => loop.run(s));
        const total = lists.reduce((product, list) => product * list.length, 1);
        if (total > MOST_MEMBERS) throw new MeaningProblem("This list would have more than 100 000 members.");
        const out: Scalar[] = [];
        const step = (k: number) => {
          if (k === loops.length) {
            tick();
            out.push(body.run(s) as Scalar);
            return;
          }
          for (const value of lists[k]!) {
            s[loops[k]!.slot] = value;
            step(k + 1);
          }
        };
        step(0);
        return out;
      },
    };
  }

  // -------------------------------------------------------- conditions

  private condition(node: Node, scope: Scope): Code {
    const code = this.code(node, scope);
    if (code.kind !== "bool") throw new MeaningProblem("A condition compares two things, as in x > 0.");
    return code;
  }

  private relation(node: NodeOf<"rel">, scope: Scope): Code {
    const args = node.args.map((arg) => this.code(arg, scope));
    if (args.some((arg) => arg.kind === "complex")) {
      if (node.signs.some((sign) => sign !== "=" && sign !== "!=")) throw new MeaningProblem("Complex numbers have no order, so neither can be greater. Compare |z| instead.");
    } else for (const arg of args) if (arg.kind !== "num") throw new MeaningProblem(`${sentence(describeType(arg))} can’t be compared here. Compare numbers, such as coordinates.`);
    if (args.some((arg) => arg.kind === "complex")) {
      return lift(args.map((arg) => as(arg, "complex", "=")), "bool", ((...z: Complex[]) => node.signs.every((sign, i) => (Math.hypot(z[i]!.re - z[i + 1]!.re, z[i]!.im - z[i + 1]!.im) < 1e-12) === (sign === "="))) as never);
    }
    const tests = node.signs.map((sign) => COMPARE[sign]);
    if (args.length === 2) return lift(args, "bool", tests[0] as never);
    return lift(args, "bool", ((...v: number[]) => tests.every((test, i) => test(v[i]!, v[i + 1]!))) as never);
  }

  private cases(node: NodeOf<"cases">, scope: Scope): Code {
    const rules = node.rules.map((rule) => ({ when: this.condition(rule.when, scope), then: rule.then ? this.code(rule.then, scope) : constant("num", 1) }));
    const otherwise = node.otherwise && this.code(node.otherwise, scope);
    const values = [...rules.map((r) => r.then), ...(otherwise ? [otherwise] : [])];
    const kind = values.some((v) => v.kind === "complex") ? "complex" : values[0]!.kind;
    if (kind === "action") {
      const last = otherwise;
      return { kind, list: false, fixed: false, run: (s) => { for (const r of rules) if (r.when.run(s)) return r.then.run(s); return last ? last.run(s) : []; } };
    }
    const same = values.map((v) => {
      if (v.kind !== kind && !(kind === "complex" && v.kind === "num")) throw new MeaningProblem(`The cases have to give the same kind of thing, not ${describeType({ kind, list: false })} in one and ${describeType(v)} in another.`);
      return as(v, kind, "A case");
    });
    const none = nothing(kind);
    const [whens, thens, last] = [rules.map((r) => r.when), same.slice(0, rules.length), otherwise ? same.at(-1)! : null];
    if ([...whens, ...same].some((c) => c.list)) {
      const count = whens.length;
      return lift([...whens, ...thens, ...(last ? [last] : [])], kind, ((...v: Scalar[]) => {
        for (let i = 0; i < count; i += 1) if (v[i]) return v[count + i]!;
        return last ? v[2 * count]! : none;
      }) as never);
    }
    const fixed = [...whens, ...same].every((c) => c.fixed);
    if (whens.length === 1) {
      const [when, then, other] = [whens[0]!.run, thens[0]!.run, last?.run ?? (() => none)];
      return settled({ kind, list: false, fixed, run: (s) => (when(s) ? then(s) : other(s)) });
    }
    return settled({ kind, list: false, fixed, run: (s) => { for (let i = 0; i < whens.length; i += 1) if (whens[i]!.run(s)) return thens[i]!.run(s); return last ? last.run(s) : none; } });
  }

  // ---------------------------------------------------------- calculus

  private series(node: NodeOf<"series">, scope: Scope): Code {
    const [from, to] = [this.code(node.from, scope), this.code(node.to, scope)];
    const what = node.op === "sum" ? "sum" : "product";
    for (const end of [from, to]) if (end.kind !== "num" || end.list) throw new MeaningProblem(`A ${what} runs between two numbers.`);
    const { scope: inner, slot } = this.bound(scope, node.n, { kind: "num", list: false });
    const body = this.code(node.body, inner);
    if (body.list) throw new MeaningProblem(`Each term of a ${what} has to be a single value. Use total(L) to add up a list.`);
    const [low, high] = [from.run as NumberRun, to.run as NumberRun];
    const isSum = node.op === "sum";
    if (body.kind === "num") {
      const term = body.run as NumberRun;
      const at = (s: Frame, k: number) => { s[slot] = k; return term(s); };
      return {
        kind: "num", list: false, fixed: false,
        run: (s) => {
          const [a, b] = [Math.round(low(s)), high(s)];
          if (b === Infinity) return isSum ? endless((k) => at(s, k), a) : Math.exp(endless((k) => Math.log(at(s, k)), a));
          const end = Math.floor(b + 1e-9);
          if (Number.isNaN(a) || Number.isNaN(end)) return NaN;
          let total = isSum ? 0 : 1;
          let lost = 0;
          for (let k = a; k <= end; k += 1) {
            tick();
            const v = at(s, k);
            if (!isSum) total *= v;
            else {
              const y = v - lost;
              const t = total + y;
              lost = Number.isFinite(t) ? t - total - y : 0;
              total = t;
            }
          }
          return total;
        },
      };
    }
    const join = this.joiner(body.kind, isSum);
    return {
      kind: body.kind, list: false, fixed: false,
      run: (s) => {
        const [a, b] = [Math.round(low(s)), Math.floor(high(s) + 1e-9)];
        let total: Scalar | null = null;
        for (let k = a; k <= b && Number.isFinite(b); k += 1) {
          tick();
          s[slot] = k;
          const v = body.run(s) as Scalar;
          total = total === null ? v : join(total, v);
        }
        return total ?? nothing(body.kind);
      },
    };
  }
  private joiner(kind: Kind, isSum: boolean): (a: Scalar, b: Scalar) => Scalar {
    if (kind === "complex") return (isSum ? cAdd : cMul) as never;
    if (isSum && (kind === "point" || kind === "point3")) return ((p: Pt, q: Pt) => p.map((v, i) => v + q[i]!)) as never;
    if (kind === "matrix" && !isSum) return matrixProduct as never;
    if (kind === "matrix") return ((p: Matrix, q: Matrix) => p.map((row, i) => row.map((v, j) => v + q[i]![j]!))) as never;
    throw new MeaningProblem(`${sentence(describeType({ kind, list: false }))} can’t be ${isSum ? "added up" : "multiplied together"}.`);
  }

  private integral(node: NodeOf<"int">, scope: Scope): Code {
    if (!node.from || !node.to) throw new MeaningProblem("This integral has no limits. Give it some, such as 0 and x, to graph it.");
    const [from, to] = [this.code(node.from, scope), this.code(node.to, scope)];
    if (from.kind !== "num" || to.kind !== "num") throw new MeaningProblem("The limits of an integral have to be numbers.");
    const { scope: inner, slot } = this.bound(scope, node.n, { kind: "num", list: false });
    const body = this.code(node.body, inner);
    if (body.kind !== "num" || body.list) throw new MeaningProblem(`There is no integral of ${describeType(body)} here.`);
    const f = body.run as NumberRun;
    const area = (s: Frame, a: number, b: number) => integrate((t) => { s[slot] = t; return f(s); }, a, b);
    if (from.list || to.list) {
      return { kind: "num", list: true, fixed: false, run: (s) => {
        const [a, b] = [from.run(s), to.run(s)];
        const length = Math.min(Array.isArray(a) ? a.length : Infinity, Array.isArray(b) ? b.length : Infinity);
        return Array.from({ length }, (_, i) => area(s, (Array.isArray(a) ? a[i] : a) as number, (Array.isArray(b) ? b[i] : b) as number));
      } };
    }
    const [a, b] = [from.run as NumberRun, to.run as NumberRun];
    return { kind: "num", list: false, fixed: false, run: (s) => area(s, a(s), b(s)) };
  }

  private differential(node: NodeOf<"diff">, scope: Scope): Code {
    let body: Node | null = node.body;
    try {
      for (let k = 0; k < node.order; k += 1) body = simplify(derivative(body, node.n, this.known, this.env.degrees));
    } catch (error) {
      if (!(error instanceof NoRule)) throw error;
      body = null;
    }
    // What is differentiated is checked even when nothing of it is left, so that d/dx of a point isn't taken for 0.
    if (body) {
      const code = this.code(body, scope);
      if (body.t === "num") this.code(node.body, scope);
      return code;
    }
    return this.numericSlope(node.body, node.n, node.order, this.letter(node.n, scope), scope);
  }

  private limit(node: NodeOf<"lim">, scope: Scope): Code {
    const to = this.code(node.to, scope);
    if (to.kind !== "num" || to.list) throw new MeaningProblem("A letter can only approach a number, or infinity.");
    const { scope: inner, slot } = this.bound(scope, node.n, { kind: "num", list: false });
    const body = this.code(node.body, inner);
    if (body.kind !== "num" || body.list) throw new MeaningProblem(`There is no limit of ${describeType(body)} here.`);
    const [f, at] = [body.run as NumberRun, to.run as NumberRun];
    return { kind: "num", list: false, fixed: false, run: (s) => { const x = at(s); return limitOf((t) => { s[slot] = t; return f(s); }, x, node.side); } };
  }

  private matrix(node: NodeOf<"matrix">, scope: Scope): Code {
    const width = node.rows[0]!.length;
    if (node.rows.length > 20 || width > 20) throw new MeaningProblem("Matrices go up to 20 × 20.");
    const entries = node.rows.flat().map((entry) => this.code(entry, scope));
    if (entries.some((e) => e.kind !== "num" || e.list)) throw new MeaningProblem("Each entry of a matrix has to be a number.");
    return lift(entries, "matrix", ((...v: number[]) => node.rows.map((_, i) => v.slice(i * width, (i + 1) * width))) as never);
  }
}

const isComplexPair = (a: Type, b: Type): boolean => (a.kind === "complex" && (b.kind === "num" || b.kind === "complex")) || (a.kind === "num" && b.kind === "complex");
const sentence = (text: string): string => text[0]!.toUpperCase() + text.slice(1);

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h | 0;
}

/** p/q in lowest terms where q is odd, so that x^(1/3) exists below zero. */
function fractionOf(node: Node): [number, number] | null {
  if (node.t === "neg") {
    const inner = fractionOf(node.a);
    return inner && [-inner[0], inner[1]];
  }
  if (node.t !== "op" || node.op !== "/") return null;
  const [p, q] = [literal(node.a), literal(node.b)];
  if (p === null || q === null || !Number.isInteger(p) || !Number.isInteger(q) || q === 0) return null;
  const gcd = (a: number, b: number): number => (b === 0 ? Math.abs(a) : gcd(b, a % b));
  const by = gcd(p, q) * Math.sign(q);
  return [p / by, q / by];
}

/** 0.30000000000000004 in a list that goes up in steps of 0.1 is 0.3. */
function cleaned(v: number, step: number): number {
  const round = Number(v.toPrecision(14));
  return Math.abs(round - v) < Math.abs(step) * 1e-9 ? round : v;
}

/** A sum without end: the value its partial sums settle on, or NaN if they don't. */
export function endless(term: (k: number) => number, from: number): number {
  let total = 0;
  let quiet = 0;
  /** Totals after 16, 32, 64, … terms. */
  const marks: number[] = [];
  /** The largest term between one total and the next. */
  const peaks: number[] = [];
  let peak = 0;
  let next = 16;
  for (let n = 1; n <= 65_536; n += 1) {
    tick();
    const v = term(from + n - 1);
    if (Number.isNaN(v)) return NaN;
    total += v;
    if (!Number.isFinite(total)) return total;
    quiet = Math.abs(v) <= 1e-17 * Math.max(1e-300, Math.abs(total)) ? quiet + 1 : 0;
    if (quiet >= 8) return total;
    peak = Math.max(peak, Math.abs(v));
    if (n === next) {
      marks.push(total);
      peaks.push(peak);
      peak = 0;
      next *= 2;
    }
  }
  // Terms that don't die away never add up to anything, even when their total keeps coming back to the same value.
  if (!(peaks.at(-1)! < 0.98 * peaks.at(-2)!)) return NaN;
  const steps = marks.slice(1).map((v, i) => v - marks[i]!);
  const [last, before] = [steps.at(-1)!, steps.at(-2)!];
  if (Math.abs(last) < 1e-15 * Math.max(1, Math.abs(total))) return total;
  // The steps have to shrink by a steady factor. Those of 1 + 1/2 + 1/3 + … don't shrink at all.
  if (!(Math.abs(last / before) < 0.95) || !(Math.abs(before / steps.at(-3)!) < 0.95)) return NaN;
  // Wynn's epsilon method finds where they are heading.
  let [low, high] = [new Array<number>(marks.length + 1).fill(0), marks];
  let best = marks.at(-1)!;
  for (let k = 1; k < marks.length; k += 1) {
    const row = high.slice(1).map((v, i) => low[i + 1]! + 1 / (v - high[i]!));
    if (row.some((v) => !Number.isFinite(v))) break;
    if (k % 2 === 0) best = row.at(-1)!;
    [low, high] = [high, row];
    if (k >= 8) break;
  }
  return Math.abs(best - marks.at(-1)!) <= 3 * Math.abs(last) ? best : NaN;
}
