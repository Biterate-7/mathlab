/**
 * An expression as a tree. The parser makes these, and everything else reads
 * them: evaluation, differentiation, finding what depends on what, and writing
 * mathematics back out. Nothing after the parser looks at text.
 */
export type RelationSign = "=" | "<" | "<=" | ">" | ">=" | "!=";

export type Node =
  | { t: "num"; v: number }
  /** A letter, with its subscript if it has one: x, theta, x_1. */
  | { t: "name"; n: string }
  | { t: "op"; op: "+" | "-" | "/" | "^" | "pm"; a: Node; b: Node }
  /** How a product was written matters for vectors: · is the scalar product and × the vector one. */
  | { t: "mul"; how: "plain" | "dot" | "cross"; a: Node; b: Node }
  | { t: "neg"; a: Node }
  /** A function of MathLab's or the student's own. `prime` counts derivatives, and is -1 for the inverse. */
  /** isTerm: written with a subscript, as the terms of a sequence are. */
  | { t: "call"; f: string; args: Node[]; prime: number; isTerm?: boolean }
  | { t: "tuple"; items: Node[] }
  | { t: "list"; items: Node[] }
  /** 1...10 or 1, 3...15. Only ever inside a list or an index. */
  | { t: "range"; from: Node; next: Node | null; to: Node }
  | { t: "index"; a: Node; at: Node }
  | { t: "for"; body: Node; over: { n: string; list: Node }[] }
  /** A value where a condition holds. A rule without a value counts as 1, so that it can restrict anything it multiplies. */
  | { t: "cases"; rules: { when: Node; then: Node | null }[]; otherwise: Node | null }
  | { t: "rel"; signs: RelationSign[]; args: Node[] }
  | { t: "logic"; op: "and" | "or"; args: Node[] }
  | { t: "series"; op: "sum" | "prod"; n: string; from: Node; to: Node; body: Node }
  | { t: "int"; n: string; from: Node | null; to: Node | null; body: Node }
  | { t: "diff"; n: string; order: number; body: Node }
  | { t: "lim"; n: string; to: Node; side: -1 | 0 | 1; body: Node }
  | { t: "matrix"; rows: Node[][] }
  | { t: "member"; a: Node; m: "x" | "y" | "z" }
  /** a → a + 1, carried out when something is clicked. */
  | { t: "assign"; n: string; value: Node }
  | { t: "regress"; left: Node; right: Node }
  /** Several things on one line, such as two assignments. */
  | { t: "seq"; items: Node[] };

export type NodeOf<T extends Node["t"]> = Extract<Node, { t: T }>;

export const num = (v: number): Node => ({ t: "num", v });
export const name = (n: string): Node => ({ t: "name", n });
export const add = (a: Node, b: Node): Node => ({ t: "op", op: "+", a, b });
export const sub = (a: Node, b: Node): Node => ({ t: "op", op: "-", a, b });
export const mul = (a: Node, b: Node): Node => ({ t: "mul", how: "plain", a, b });
export const div = (a: Node, b: Node): Node => ({ t: "op", op: "/", a, b });
export const pow = (a: Node, b: Node): Node => ({ t: "op", op: "^", a, b });
export const neg = (a: Node): Node => ({ t: "neg", a });
export const call = (f: string, ...args: Node[]): Node => ({ t: "call", f, args, prime: 0 });

/** The same node with each of its parts passed through `f`. */
export function mapParts(node: Node, f: (part: Node) => Node): Node {
  switch (node.t) {
    case "num": case "name": return node;
    case "op": return { ...node, a: f(node.a), b: f(node.b) };
    case "mul": return { ...node, a: f(node.a), b: f(node.b) };
    case "neg": case "member": return { ...node, a: f(node.a) };
    case "call": return { ...node, args: node.args.map(f) };
    case "tuple": case "list": case "seq": return { ...node, items: node.items.map(f) };
    case "range": return { ...node, from: f(node.from), next: node.next && f(node.next), to: f(node.to) };
    case "index": return { ...node, a: f(node.a), at: f(node.at) };
    case "for": return { ...node, body: f(node.body), over: node.over.map((o) => ({ ...o, list: f(o.list) })) };
    case "cases": return { ...node, rules: node.rules.map((r) => ({ when: f(r.when), then: r.then && f(r.then) })), otherwise: node.otherwise && f(node.otherwise) };
    case "rel": case "logic": return { ...node, args: node.args.map(f) };
    case "series": return { ...node, from: f(node.from), to: f(node.to), body: f(node.body) };
    case "int": return { ...node, from: node.from && f(node.from), to: node.to && f(node.to), body: f(node.body) };
    case "diff": return { ...node, body: f(node.body) };
    case "lim": return { ...node, to: f(node.to), body: f(node.body) };
    case "matrix": return { ...node, rows: node.rows.map((row) => row.map(f)) };
    case "assign": return { ...node, value: f(node.value) };
    case "regress": return { ...node, left: f(node.left), right: f(node.right) };
  }
}

export function partsOf(node: Node): Node[] {
  const parts: Node[] = [];
  mapParts(node, (part) => {
    parts.push(part);
    return part;
  });
  return parts;
}

export const someNode = (node: Node, test: (node: Node) => boolean): boolean => test(node) || partsOf(node).some((part) => someNode(part, test));

/** The letters a node binds for its own use, such as the k of a sum. */
export function boundBy(node: Node): string[] {
  switch (node.t) {
    case "series": case "int": case "lim": return [node.n];
    case "for": return node.over.map((o) => o.n);
    default: return [];
  }
}

export interface Uses {
  /** Letters that need a value from outside. */
  names: Set<string>;
  /** Functions called, both MathLab’s and the student’s. */
  functions: Set<string>;
}

/** What an expression needs from outside itself. */
export function usesOf(node: Node, uses: Uses = { names: new Set(), functions: new Set() }, bound: readonly string[] = []): Uses {
  if (node.t === "name") {
    if (!bound.includes(node.n)) uses.names.add(node.n);
    return uses;
  }
  if (node.t === "call") uses.functions.add(node.f);
  if (node.t === "diff" && !bound.includes(node.n)) uses.names.add(node.n);
  // Assigning to a letter needs it to exist.
  if (node.t === "assign") uses.names.add(node.n);
  const own = boundBy(node);
  if (own.length === 0) {
    for (const part of partsOf(node)) usesOf(part, uses, bound);
    return uses;
  }
  const inner = [...bound, ...own];
  const outside: (Node | null)[] =
    node.t === "series" || node.t === "int" ? [node.from, node.to] : node.t === "lim" ? [node.to] : node.t === "for" ? node.over.map((o) => o.list) : [];
  for (const part of outside) if (part) usesOf(part, uses, bound);
  usesOf((node as NodeOf<"series">).body, uses, inner);
  return uses;
}

export const mentions = (node: Node, letter: string): boolean => usesOf(node).names.has(letter);

/** Puts an expression in place of a letter, leaving letters that a sum or integral uses for itself alone. */
export function replace(node: Node, letter: string, by: Node): Node {
  if (node.t === "name") return node.n === letter ? by : node;
  if (boundBy(node).includes(letter)) {
    if (node.t === "series") return { ...node, from: replace(node.from, letter, by), to: replace(node.to, letter, by) };
    if (node.t === "int") return { ...node, from: node.from && replace(node.from, letter, by), to: node.to && replace(node.to, letter, by) };
    if (node.t === "lim") return { ...node, to: replace(node.to, letter, by) };
    if (node.t === "for") return { ...node, over: node.over.map((o) => ({ ...o, list: replace(o.list, letter, by) })) };
  }
  return mapParts(node, (part) => replace(part, letter, by));
}

/** The number a node is written as, minus sign included, or null. */
export function literal(node: Node): number | null {
  if (node.t === "num") return node.v;
  if (node.t === "neg") {
    const inner = literal(node.a);
    return inner === null ? null : -inner;
  }
  return null;
}
