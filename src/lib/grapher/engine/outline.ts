import { add, call, div, literal, mul, name, neg, num, replace, someNode, sub, usesOf, type Node, type NodeOf } from "../language/ast";
import type { Heading } from "../language/parse";
import { compile, compileNumber, type Env, type FunctionDef, type Program } from "./compile";
import type { Problem } from "./engine";
import type { Edge, Plot, Range, Rule } from "./plots";
import type { Source } from "./study";
import { derivative, simplify } from "./symbolic";
import { MeaningProblem, describeType } from "./values";

/** What the other lines say, as far as it bears on what this one means. */
export interface Context {
  dimension: 2 | 3;
  degrees: boolean;
  isDefined(n: string): boolean;
  /** Found by fitting a model to data. */
  isFitted(n: string): boolean;
  /** Whether x(t), y(t) or z(t) is given somewhere. */
  components(letter: string, axis: string): boolean;
  bases(f: string): ReadonlyMap<string, Node>;
  sequences: ReadonlySet<string>;
  /** An integral without limits: found, not to be found, or not asked for yet. */
  antiderivative(node: Node): Node | null | undefined;
}
/** The range a letter runs through: what the line's settings say, or else these. */
export type RangeMaker = (from: string, to: string, low: () => number, high: () => number) => Range;
export interface Drawing {
  plots: Plot[];
  letters?: string[];
  note?: string | null;
  program?: Program | null;
}
export type Draw = (env: Env, range: RangeMaker) => Drawing;

export type Outline =
  | { is: "empty" }
  | { is: "wrong"; problem: Problem }
  | { is: "value"; name: string | null; body: Node; draw: Draw | null; source: Source | null }
  | { is: "data"; name: string }
  | { is: "function"; def: FunctionDef; draw: Draw; also: Node[]; source: Source | null }
  | { is: "base"; body: Node }
  | { is: "draw"; bodies: Node[]; letters: readonly string[]; draw: Draw; source: Source | null }
  | { is: "fit"; left: Node; right: Node; params: string[] }
  | { is: "asks"; node: Node }
  | { is: "study" };

const X = name("x");
const Y = name("y");
const isName = (node: Node, n: string): boolean => node.t === "name" && node.n === n;
const uses = (node: Node, ...letters: string[]): boolean => {
  const { names } = usesOf(node);
  return letters.some((n) => names.has(n));
};
const NOTHING_KNOWN = { body: () => null };

export const asksForAntiderivative = (node: Node): NodeOf<"int"> | null => {
  let found: NodeOf<"int"> | null = null;
  someNode(node, (n) => {
    if (n.t === "int" && !n.from) found ??= n;
    return found !== null;
  });
  return found;
};
/** The same tree with every integral without limits replaced by what it came to. */
function withAntiderivatives(node: Node, context: Context): Node {
  const integral = asksForAntiderivative(node);
  if (!integral) return node;
  const found = context.antiderivative(integral);
  if (found === undefined) throw new Asks(integral);
  if (found === null) throw new MeaningProblem("No formula could be found for this integral. Give it limits, such as 0 and x, and it will be worked out numerically.");
  const swap = (n: Node): Node => (n === integral ? found : replaceNode(n, swap));
  return withAntiderivatives(swap(node), context);
}
const replaceNode = (node: Node, f: (n: Node) => Node): Node => {
  if (node.t === "rel" || node.t === "logic") return { ...node, args: node.args.map(f) };
  if (node.t === "op" || node.t === "mul") return { ...node, a: f(node.a), b: f(node.b) };
  if (node.t === "neg") return { ...node, a: f(node.a) };
  if (node.t === "call") return { ...node, args: node.args.map(f) };
  throw new MeaningProblem("An integral without limits can’t be used here. Give it limits, such as 0 and x.");
};
class Asks extends Error {
  constructor(readonly node: NodeOf<"int">) {
    super("");
  }
}

export function outlineOf(whole: Node, heading: Heading, context: Context, { isColumn, isLast }: { isColumn: boolean; isLast: boolean }): Outline {
  let node: Node;
  try {
    node = withAntiderivatives(whole, context);
  } catch (error) {
    if (error instanceof Asks) return { is: "asks", node: error.node };
    throw error;
  }
  if (node.t === "regress") return fitOf(node, context);
  node = bounded(node);
  if (node.t === "seq") {
    const { items } = node;
    if (items.every((item) => item.t === "tuple")) node = { t: "list", items };
    else if (items.every((item) => item.t === "rel" || item.t === "logic")) {
      if (items.some((item) => item.t === "rel" && item.signs.includes("="))) throw new MeaningProblem("Put each equation on a line of its own.");
      node = { t: "logic", op: "and", args: items };
    } else if (items.some((item) => item.t !== "assign" && item.t !== "cases")) throw new MeaningProblem("Put each of these on a line of its own.");
  }
  if (node.t === "rel" && node.signs.length === 1 && node.signs[0] === "=") return equation(node, heading, context, isColumn, isLast);
  if (node.t === "rel" || node.t === "logic") return comparison(node, context);
  return bare(node, null, context, isColumn);
}

/** A path with the range of its letter after it, as in (cos t, sin t), 0 ≤ t ≤ 2π, says the same as one with a restriction. */
function bounded(node: Node): Node {
  if ((node.t !== "seq" && node.t !== "tuple") || node.items.length !== 2) return node;
  const [path, range] = node.items as [Node, Node];
  const isRange = range.t === "rel" && range.args.length === 3 && range.signs.every((sign) => sign.startsWith("<"));
  return path.t === "tuple" && isRange ? mul(path, { t: "cases", rules: [{ when: range, then: null }], otherwise: null }) : node;
}

// ------------------------------------------------------------- fitting

function fitOf(node: NodeOf<"regress">, context: Context): Outline {
  const { names } = usesOf(node);
  const params = [...names].filter((n) => context.isFitted(n));
  if (params.length === 0) throw new MeaningProblem("There is nothing to find here. Use letters that have no value yet, as in y₁ ~ mx₁ + b.");
  if (params.length > 12) throw new MeaningProblem("A model can have up to 12 letters to find.");
  return { is: "fit", left: node.left, right: node.right, params };
}

// ----------------------------------------------------------- equations

function equation(node: NodeOf<"rel">, heading: Heading, context: Context, isColumn: boolean, isLast: boolean): Outline {
  const [left, right] = node.args as [Node, Node];
  if (heading?.is === "function") return functionOf(heading.name, heading.params, right, context, isLast);
  if (heading?.is === "sequence") {
    const body = heading.shift === 0 ? right : replace(right, heading.letter, sub(name(heading.letter), num(heading.shift)));
    return sequenceOf(heading.name, heading.letter, body, context);
  }
  if ((heading?.is === "base" || heading?.is === "term") && left.t === "call") {
    if (left.args.some((arg) => literal(arg) === null)) throw new MeaningProblem(`Give ${left.f} a value at a number, such as ${left.f}(0) = 1.`);
    return { is: "base", body: right };
  }
  if (left.t === "name" && heading && (heading.is === "variable" || heading.is === "term")) {
    const { n } = left;
    if (context.isDefined(n) && !uses(right, "x", "y", ...(context.dimension === 3 ? ["z"] : [])) && !uses(right, n)) return bare(right, n, context, isColumn);
    if (uses(right, n) && !["x", "y", "z", "r", "theta"].includes(n)) throw new MeaningProblem(`${n.replace("_", "")} can’t be defined through itself. To change its value with a click, write ${n.replace("_", "")} → … instead.`);
  }
  return context.dimension === 3 ? equationInSpace(left, right, context) : equationInPlane(left, right, context);
}

/** Restrictions such as {0 < x < 3} at the end of a line, apart from what they restrict. */
function parted(node: Node): { body: Node; when: Node[] } {
  if (node.t === "mul") {
    for (const [rule, rest] of [[node.b, node.a], [node.a, node.b]] as const) {
      if (rule.t !== "cases" || rule.otherwise || rule.rules.some((r) => r.then !== null)) continue;
      const inner = parted(rest);
      const whens = rule.rules.map((r) => r.when);
      return { body: inner.body, when: [...inner.when, whens.length === 1 ? whens[0]! : { t: "logic", op: "or", args: whens }] };
    }
  }
  return { body: node, when: [] };
}
const together = (when: Node[]): Node => (when.length === 1 ? when[0]! : { t: "logic", op: "and", args: when });
const only = (body: Node, when: Node[]): Node => (when.length === 0 ? body : { t: "cases", rules: [{ when: together(when), then: body }], otherwise: null });

/** Solves for a letter where that takes no more than a division, as in 2y = 3x + 1. */
function solvedFor(difference: Node, letter: string): Node | null {
  try {
    const by = literal(simplify(derivative(difference, letter, NOTHING_KNOWN)));
    if (by === null || by === 0) return null;
    return simplify(div(neg(replace(difference, letter, num(0))), num(by)));
  } catch {
    return null;
  }
}

/** The equation of a curve given by one coordinate, such as y = x². */
function explicit(axis: "x" | "y", letter: string, whole: Node, when: Node[]): Outline & { is: "draw" } {
  const inner = when.map((w) => replace(w, axis, whole));
  const body = only(whole, inner);
  return {
    is: "draw", bodies: [body], letters: [letter], source: { type: "explicit", axis, letter, body },
    draw: (env, range) => {
      const f = compile(body, env, [letter]);
      if (f.kind !== "num" && f.kind !== "complex") throw new MeaningProblem(`${axis} has to equal a number, not ${describeType(f)}.`);
      return { plots: [{ p: "explicit", axis, f, range: range("from", "to", () => -Infinity, () => Infinity) }] };
    },
  };
}

/**
 * What is said of z alone, as in |z − 1| = 2, is about every z in the plane.
 * That holds even where a point has been called z, as in z = 3 + 4i on a line
 * of its own. Null if this isn't about z, or z has no value here anyway.
 */
function aboutEveryZ(node: Node, context: Context): Context | null {
  return context.dimension === 2 && context.isDefined("z") && uses(node, "z") ? { ...context, isDefined: (n) => n !== "z" && context.isDefined(n) } : null;
}

function equationInPlane(left: Node, right: Node, context: Context): Outline {
  const { body, when } = parted(right);
  for (const [axis, letter] of [["y", "x"], ["x", "y"]] as const) {
    if (isName(left, axis) && !uses(body, axis)) return explicit(axis, letter, body, when);
    if (isName(body, axis) && !uses(left, axis)) return explicit(axis, letter, left, when);
  }
  const isFree = (n: string) => !context.isDefined(n);
  if (isFree("r")) {
    const square = left.t === "op" && left.op === "^" && isName(left.a, "r") && literal(left.b) === 2;
    if (!uses(body, "r", "x", "y")) {
      if (isName(left, "r")) return polar(body, when, context);
      // r² = 4cos 2θ has two values of r for each angle.
      if (square) return polar({ t: "list", items: [call("sqrt", body), neg(call("sqrt", body))] }, when, context);
    }
  }
  if (isFree("theta") && isName(left, "theta") && !uses(body, "theta", "x", "y", "r")) {
    const through: Node = { t: "tuple", items: [call("cos", body), call("sin", body)] };
    return { is: "draw", bodies: [body], letters: [], source: null, draw: (env) => ({ plots: [], program: compile(call("line", { t: "tuple", items: [num(0), num(0)] }, through), env) }) };
  }
  if (uses(left, "x", "y") || uses(body, "x", "y") || (isFree("z") && (uses(left, "z") || uses(body, "z"))) || (isFree("r") && uses(sub(left, body), "r")) || (isFree("theta") && uses(sub(left, body), "theta"))) return implicit(left, body, when, context);
  const every = aboutEveryZ(sub(left, body), context);
  if (every) return implicit(left, body, when, every);
  return { is: "value", name: null, body: { t: "rel", signs: ["="], args: [left, right] }, draw: null, source: null };
}

const HALF_TURN = (context: Context) => (context.degrees ? num(180) : name("pi"));
/** r and θ in terms of x and y, and z in the plane of complex numbers. */
function inCoordinates(node: Node, context: Context, isEquation: boolean): Node {
  let out = node;
  // Beside x and y, r is a letter like any other: the r of x² + y² = r² needs a value.
  const isPolar = context.dimension === 3 || !uses(node, "x", "y");
  const [isR, isTheta] = [isPolar && !context.isDefined("r") && uses(node, "r"), isPolar && !context.isDefined("theta") && uses(node, "theta")];
  if (isR || isTheta) {
    const far = call("norm", { t: "tuple", items: [X, Y] });
    const turn = call("arctan", Y, X);
    // Each point has two pairs of polar coordinates, one of them with r below zero.
    const both = isEquation && isR && isTheta;
    out = replace(out, "r", both ? { t: "list", items: [far, neg(far)] } : far);
    out = replace(out, "theta", both ? { t: "list", items: [turn, add(turn, HALF_TURN(context))] } : turn);
  }
  if (context.dimension === 2 && !context.isDefined("z")) out = replace(out, "z", add(X, mul(name("#i"), Y)));
  return out;
}

function implicit(left: Node, right: Node, when: Node[], context: Context): Outline {
  const isComplex = !context.isDefined("z") && uses(sub(left, right), "z");
  const difference = inCoordinates(sub(left, right), context, true);
  const conditions = when.map((w) => inCoordinates(w, context, false));
  if (!isComplex) {
    for (const [axis, letter] of [["y", "x"], ["x", "y"]] as const) {
      const solved = solvedFor(difference, axis);
      if (solved) return explicit(axis, letter, solved, conditions);
    }
  }
  return {
    is: "draw", bodies: [difference, ...conditions], letters: ["x", "y"], source: null,
    draw: (env) => {
      const f = compile(difference, env, ["x", "y"]);
      const where = conditions.length > 0 ? ruleOf(together(conditions), env, ["x", "y"]) : null;
      if (f.kind === "complex" && isComplex) {
        const real = compile(sub(left, right), { ...env, complex: true }, [["z", "complex"]]);
        return { plots: [{ p: "roots", f: real }], note: "The points are the values of z that satisfy this." };
      }
      if (f.kind !== "num" && f.kind !== "complex") throw new MeaningProblem(`The two sides have to be numbers, and their difference is ${describeType(f)}.`);
      return { plots: [{ p: "implicit", f, where }] };
    },
  };
}

function polar(body: Node, when: Node[], context: Context): Outline {
  const { low, high, rest } = endsOf("theta", when);
  const whole = only(body, rest.map((w) => replace(w, "r", body)));
  const turn = context.degrees ? 360 : 2 * Math.PI;
  return {
    is: "draw", bodies: [whole, ...[low, high].filter((n) => n !== null)], letters: ["theta"], source: { type: "polar", body: whole },
    draw: (env, range) => {
      const f = compile(whole, env, ["theta"]);
      if (f.kind !== "num") throw new MeaningProblem(`r has to equal a number, not ${describeType(f)}.`);
      const first = low ? compileNumber(low, env, []) : () => 0;
      return { plots: [{ p: "polar", f, range: range("from", "to", first, high ? compileNumber(high, env, []) : () => first() + turnsOf(f, turn) * turn) }], letters: ["theta"] };
    },
  };
}
/** How many turns a polar curve takes to come back to where it began. One that never does gets six. */
function turnsOf(f: Program, turn: number): number {
  if (f.fixed) return 1;
  const run = f.run as unknown as (angle: number) => number | number[];
  const at = (angle: number) => [run(angle)].flat();
  const angles = [0.13, 0.71, 1.37, 2.03, 2.9].map((k) => (k * turn) / (2 * Math.PI));
  const now = angles.map(at);
  for (let k = 1; k <= 12; k += 1) {
    if (angles.every((angle, i) => at(angle + k * turn).every((v, j) => Object.is(v, now[i]![j]) || Math.abs(v - now[i]![j]!) < 1e-7 * Math.max(1, Math.abs(v))))) return k;
  }
  return 6;
}

/** Where a letter starts and stops, if a restriction such as {0 < t < 3} says so in as many words. */
function endsOf(letter: string, when: Node[]): { low: Node | null; high: Node | null; rest: Node[] } {
  let [low, high]: (Node | null)[] = [null, null];
  const rest = when.filter((w) => {
    if (w.t !== "rel" || w.signs.some((s) => s === "=" || s === "!=")) return true;
    const k = w.args.findIndex((arg) => isName(arg, letter));
    if (k < 0 || w.args.some((arg, i) => i !== k && uses(arg, letter)) || low || high || w.args.length > 3 || (w.args.length === 3 && k !== 1)) return true;
    const isUp = w.signs[0]!.startsWith("<");
    if (w.signs.some((s) => s.startsWith("<") !== isUp)) return true;
    const [before, after] = [w.args[k - 1] ?? null, w.args[k + 1] ?? null];
    [low, high] = isUp ? [before, after] : [after, before];
    return false;
  });
  return { low: low!, high: high!, rest };
}

/** In space y = x² is a sheet, and still a curve that can be studied and turned about an axis. */
function curveIn(left: Node, body: Node, when: Node[], context: Context): Source | null {
  if (["r", "theta"].some((n) => !context.isDefined(n) && uses(body, n)) || uses(body, "z")) return null;
  if (isName(left, "y") && !uses(body, "y")) return explicit("y", "x", body, when).source;
  if (isName(left, "x") && !uses(body, "x")) return explicit("x", "y", body, when).source;
  return null;
}
function equationInSpace(left: Node, right: Node, context: Context): Outline {
  const { body, when } = parted(right);
  const difference = inCoordinates(sub(left, body), context, false);
  const conditions = when.map((w) => inCoordinates(w, context, false));
  if (!uses(difference, "x", "y", "z")) return { is: "value", name: null, body: { t: "rel", signs: ["="], args: [left, right] }, draw: null, source: null };
  for (const axis of ["z", "y", "x"] as const) {
    const whole = isName(left, axis) && !uses(body, axis) ? inCoordinates(body, context, false) : isName(body, axis) && !uses(left, axis) ? inCoordinates(left, context, false) : solvedFor(difference, axis);
    if (whole) return { ...surface(axis, whole, conditions), source: curveIn(left, body, when, context) };
  }
  return {
    is: "draw", bodies: [difference, ...conditions], letters: ["x", "y", "z"], source: null,
    draw: (env) => {
      const f = compile(difference, env, ["x", "y", "z"]);
      if (f.kind !== "num") throw new MeaningProblem(`The two sides have to be numbers, and their difference is ${describeType(f)}.`);
      return { plots: [{ p: "implicit3", f, where: conditions.length > 0 ? ruleOf(together(conditions), env, ["x", "y", "z"]) : null }] };
    },
  };
}
export const ACROSS = { z: ["x", "y"], y: ["x", "z"], x: ["y", "z"] } as const;
function surface(axis: "x" | "y" | "z", whole: Node, when: Node[], letters: readonly [string, string] = ACROSS[axis]): Outline & { is: "draw" } {
  const conditions = when.map((w) => replace(w, axis, whole));
  return {
    is: "draw", bodies: [whole, ...conditions], letters, source: null,
    draw: (env) => {
      const f = compile(whole, env, letters);
      if (f.kind !== "num") throw new MeaningProblem(`${axis} has to equal a number, not ${describeType(f)}.`);
      return { plots: [{ p: "surface", axis, f, where: conditions.length > 0 ? ruleOf(together(conditions), env, letters) : null }] };
    },
  };
}

// -------------------------------------------------------- inequalities

/** A condition as something that can be measured, so that its edge can be found exactly. */
export function ruleOf(node: Node, env: Env, letters: readonly string[]): Rule {
  if (node.t === "logic") {
    const parts = node.args.map((arg) => ruleOf(arg, env, letters));
    return node.op === "and" ? { all: parts } : { any: parts };
  }
  if (node.t === "cases" && !node.otherwise && node.rules.every((r) => r.then === null)) return ruleOf(together(node.rules.map((r) => r.when)), env, letters);
  if (node.t !== "rel") throw new MeaningProblem("A condition compares two things, as in x > 0.");
  const parts = node.signs.map((sign, i): Rule => {
    const [a, b] = [node.args[i]!, node.args[i + 1]!];
    const gap = sign === "<" || sign === "<=" ? sub(b, a) : sign === ">" || sign === ">=" ? sub(a, b) : neg(call("abs", sub(a, b)));
    const f = compile(gap, env, letters);
    if (f.kind === "complex") throw new MeaningProblem("Complex numbers have no order. Compare |z|, Re(z) or Im(z) instead.");
    if (f.kind !== "num") throw new MeaningProblem(`Only numbers can be compared, not ${describeType(f)}.`);
    return { f, isStrict: sign === "<" || sign === ">" };
  });
  return parts.length === 1 ? parts[0]! : { all: parts };
}

/** Every edge of a region, each with what else has to hold along it. */
function edgesOf(node: Node, env: Env, where: Rule[]): Edge[] {
  const others = (parts: Node[], i: number, isAll: boolean): Rule[] => parts.filter((_, k) => k !== i).map((part): Rule => (isAll ? ruleOf(part, env, ["x", "y"]) : { not: ruleOf(part, env, ["x", "y"]) }));
  if (node.t === "logic") return node.args.flatMap((arg, i) => edgesOf(arg, env, [...where, ...others(node.args, i, node.op === "and")]));
  if (node.t !== "rel") return [];
  const pairs = node.signs.map((sign, i): NodeOf<"rel"> => ({ t: "rel", signs: [sign], args: [node.args[i]!, node.args[i + 1]!] }));
  return pairs.map((pair, i): Edge => {
    const all = [...where, ...others(pairs, i, true)];
    const [a, b] = pair.args as [Node, Node];
    const isStrict = pair.signs[0] === "<" || pair.signs[0] === ">";
    const rest: Rule | null = all.length === 0 ? null : all.length === 1 ? all[0]! : { all };
    for (const [axis, letter] of [["y", "x"], ["x", "y"]] as const) {
      const solved = isName(a, axis) && !uses(b, axis) ? b : isName(b, axis) && !uses(a, axis) ? a : solvedFor(sub(a, b), axis);
      if (solved) return { axis, f: compile(solved, env, [letter]), isStrict, where: rest };
    }
    return { axis: null, f: compile(sub(a, b), env, ["x", "y"]), isStrict, where: rest };
  });
}

function comparison(node: NodeOf<"rel"> | NodeOf<"logic">, context: Context): Outline {
  const free = ["x", "y", "z", "r", "theta"].filter((n) => !context.isDefined(n));
  if (!uses(node, ...free)) {
    // A plain z > 3 compares its value. The size, angle or a part of z is what a region in the plane is given by.
    const isOfParts = someNode(node, (n) => n.t === "call" && ["abs", "arg", "real", "imag"].includes(n.f) && uses(n, "z"));
    const every = isOfParts ? aboutEveryZ(node, context) : null;
    return every ? comparison(node, every) : { is: "value", name: null, body: node, draw: null, source: null };
  }
  // A restriction after the last part, as in y > x {x > 0}, limits the region without drawing an edge.
  let main: Node = node;
  let when: Node[] = [];
  if (node.t === "rel") {
    const last = parted(node.args.at(-1)!);
    main = { ...node, args: [...node.args.slice(0, -1), last.body] };
    when = last.when;
  }
  if (someNode(main, (n) => n.t === "rel" && n.signs.some((s) => s === "=" || s === "!="))) throw new MeaningProblem("An equation and an inequality can’t share a line. Put a restriction after the equation instead, as in y = x {x > 0}.");
  const whole = inCoordinates(main, context, false);
  const limits = when.map((w) => inCoordinates(w, context, false));
  const letters = context.dimension === 3 ? ["x", "y", "z"] : ["x", "y"];
  return {
    is: "draw", bodies: [whole, ...limits], letters, source: null,
    draw: (env) => {
      const rule: Rule = limits.length > 0 ? { all: [ruleOf(whole, env, letters), ruleOf(together(limits), env, letters)] } : ruleOf(whole, env, letters);
      if (context.dimension === 3) return { plots: [{ p: "solid", rule }] };
      return { plots: [{ p: "region", rule, edges: edgesOf(whole, env, limits.length > 0 ? [ruleOf(together(limits), env, letters)] : []) }] };
    },
  };
}

// ----------------------------------------------------------- functions

function functionOf(f: string, params: string[], right: Node, context: Context, isLast: boolean): Outline {
  const base = context.bases(f);
  const isRecursive = usesOf(right).functions.has(f);
  const def: FunctionDef = { name: f, params, body: right, base, isRecursive, sequence: null };
  const isWhole = base.size > 0 || isRecursive;
  const { body, when } = isWhole ? { body: call(f, ...params.map(name)), when: [] as Node[] } : parted(right);
  const make = (draw: Draw, source: Source | null = null, also: Node[] = []): Outline => ({ is: "function", def, draw, also, source });
  const [p, q] = params as [string, string | undefined];

  if (/^[xyz]$/.test(f) && params.length === 1 && !/^[xyz]$/.test(p)) return component(f, p, context, isLast, make);
  if (params.length === 1) {
    const axis = p === "y" ? "x" : "y";
    const curve = explicit(axis, p, body, when);
    return make((env, range) => {
      const kind = compile(body, env, [p]).kind;
      if (kind === "point" || kind === "point3") return parametric(p, body, when, context).draw(env, range);
      if (kind === "complex" && !env.complex) return { plots: [], note: "This gives complex numbers, so it isn’t drawn as a curve." };
      if (context.dimension === 3 || (kind !== "num" && kind !== "complex")) return { plots: [] };
      return curve.draw(env, range);
    }, curve.source);
  }
  if (params.length === 2 && q !== undefined) {
    return make((env, range) => {
      const { kind } = compile(body, env, [p, q]);
      if (kind === "point3") return sheet(p, q, body, when, context).draw(env, range);
      if (context.dimension !== 3 || kind !== "num") return { plots: [] };
      const axis = p === "x" && q === "z" ? "y" : p === "y" && q === "z" ? "x" : "z";
      return surface(axis, body, when, [p, q]).draw(env, range);
    });
  }
  return make(() => ({ plots: [] }));
}

/** x(t), y(t) and z(t) on lines of their own make one curve, drawn by the last of them. */
function component(f: string, t: string, context: Context, isLast: boolean, make: (draw: Draw, source?: Source | null, also?: Node[]) => Outline): Outline {
  const axes = (context.dimension === 3 ? ["x", "y", "z"] : ["x", "y"]).filter((axis) => context.components(t, axis));
  const missing = ["x", "y"].find((axis) => !axes.includes(axis));
  if (missing) return make(() => ({ plots: [], note: `Add ${missing}(${t}) = … and the curve will be drawn.` }));
  if (!isLast) return make(() => ({ plots: [] }));
  const body: Node = { t: "tuple", items: axes.map((axis) => call(axis, name(t))) };
  const curve = parametric(t, body, [], context);
  return make(curve.draw, curve.source, [replace(body, t, num(0))]);
}

function parametric(letter: string, body: Node, when: Node[], context: Context): Outline & { is: "draw" } {
  const { low, high, rest } = endsOf(letter, when);
  const whole = only(body, rest);
  const isAcross = letter === "x" || letter === "y";
  const turn = context.degrees ? 360 : 2 * Math.PI;
  return {
    is: "draw", bodies: [whole, ...[low, high].filter((n) => n !== null)], letters: [letter], source: { type: "parametric", letter, body: whole },
    draw: (env, range) => {
      const f = compile(whole, env, [letter]);
      if (f.kind !== "point" && f.kind !== "point3") throw new MeaningProblem(`A curve needs points, not ${describeType(f)}.`);
      const ends = range("from", "to", low ? compileNumber(low, env, []) : () => (isAcross ? -10 : 0), high ? compileNumber(high, env, []) : () => (isAcross ? 10 : turn));
      return { plots: [{ p: "parametric", f, letter, range: ends }], letters: [letter] };
    },
  };
}

/** A surface given by two letters, such as (cos u sin v, sin u sin v, cos v). */
function sheet(p: string, q: string, body: Node, when: Node[], context: Context): Outline & { is: "draw" } {
  const first = endsOf(p, when);
  const second = endsOf(q, first.rest);
  const whole = only(body, second.rest);
  const turn = context.degrees ? 360 : 2 * Math.PI;
  const ends = [first.low, first.high, second.low, second.high];
  return {
    is: "draw", bodies: [whole, ...ends.filter((n) => n !== null)], letters: [p, q], source: null,
    draw: (env, range) => {
      const f = compile(whole, env, [p, q]);
      if (f.kind !== "point3") throw new MeaningProblem(`A surface needs points in space, not ${describeType(f)}.`);
      const [a, b, c, d] = ends.map((n, i) => (n ? compileNumber(n, env, []) : () => (i % 2 === 0 ? 0 : turn))) as [() => number, () => number, () => number, () => number];
      return { plots: [{ p: "surface-parametric", f, letters: [p, q], ranges: [range("from", "to", a, b), range("from2", "to2", c, d)] }], letters: [p, q] };
    },
  };
}

function sequenceOf(f: string, letter: string, body: Node, context: Context): Outline {
  const base = context.bases(f);
  const isRecursive = usesOf(body).functions.has(f);
  if (isRecursive && base.size === 0) throw new MeaningProblem(`${f} needs a first term. Add a line such as ${f}₁ = 1.`);
  const start = base.size > 0 ? Math.min(...[...base.keys()].map(Number)) : 1;
  const def: FunctionDef = { name: f, params: [letter], body, base, isRecursive, sequence: { start } };
  return { is: "function", def, also: [], source: null, draw: (env) => {
    const run = env.recursive(f);
    run([start]);
    return { plots: context.dimension === 2 ? [{ p: "sequence", f: (n) => run([n]), from: start }] : [] };
  } };
}

// ---------------------------------------------------- everything else

function bare(whole: Node, own: string | null, context: Context, isColumn: boolean): Outline {
  const { body, when } = parted(whole);
  const isFree = (n: string) => !context.isDefined(n) && uses(whole, n);
  const value = (draw: Draw | null, source: Source | null = null): Outline => ({ is: "value", name: own, body: whole, draw, source });
  if (isColumn || own !== null) return value(null);

  if (context.dimension === 3) {
    const flat = inCoordinates(body, context, false);
    if (isFree("u") && isFree("v")) return value(whenKind(body, ["u", "v"], (kind, env, range) => (kind === "point3" ? sheet("u", "v", body, when, context).draw(env, range) : null)));
    if (uses(flat, "x", "y") && !uses(flat, "z")) return value(whenKind(flat, ["x", "y"], (kind, env, range) => (kind === "num" ? surface("z", flat, when).draw(env, range) : null)));
  }
  const letter = ["t", "theta", "x", "u", "s"].find(isFree);
  const isBoth = uses(whole, "x") && uses(whole, "y");
  if (letter && !isBoth && !(letter !== "x" && uses(whole, "x"))) {
    const curve = parametric(letter, body, when, context);
    const plain = letter === "x" && !uses(whole, "y") && context.dimension === 2 ? explicit("y", "x", body, when) : null;
    const isPoints = body.t === "tuple" || body.t === "for" || body.t === "list";
    return value(whenKind(body, [letter], (kind, env, range) => {
      if (kind === "point" || kind === "point3") return curve.draw(env, range);
      return plain && (kind === "num" || (kind === "complex" && env.complex)) ? plain.draw(env, range) : null;
    }), isPoints ? curve.source : (plain?.source ?? curve.source));
  }
  if (uses(whole, "x", "y") && !context.isDefined("x")) {
    return value(() => {
      throw new MeaningProblem(`This has ${isBoth ? "x and y" : "y"} in it but isn’t an equation. Write what it equals, as in x² + y² = 25.`);
    });
  }
  return value(null);
}
/** Draws something according to the kind of thing it turns out to be. */
const whenKind = (body: Node, letters: string[], draw: (kind: Program["kind"], env: Env, range: RangeMaker) => Drawing | null): Draw => (env, range) => draw(compile(body, env, letters).kind, env, range) ?? { plots: [] };
