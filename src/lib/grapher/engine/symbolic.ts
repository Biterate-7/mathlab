import { add, call, div, literal, mapParts, mentions, mul, name, neg, num, pow, replace, someNode, sub, type Node } from "../language/ast";
import { CONSTANTS } from "../language/names";

/** Differentiation by rule. What there is no rule for is refused, so that it can be done numerically instead. */
export class NoRule extends Error {}

/** What differentiation needs to know about the student's own functions. */
export interface Definitions {
  body(f: string): { params: string[]; body: Node; isRecursive: boolean } | null;
}

const two = num(2);
const one = num(1);
const f1 = (f: string, a: Node) => call(f, a);

/** The derivative of each function by its own input. */
const RULES: Record<string, (u: Node) => Node> = {
  sin: (u) => f1("cos", u),
  cos: (u) => neg(f1("sin", u)),
  tan: (u) => pow(f1("sec", u), two),
  sec: (u) => mul(f1("sec", u), f1("tan", u)),
  csc: (u) => neg(mul(f1("csc", u), f1("cot", u))),
  cot: (u) => neg(pow(f1("csc", u), two)),
  arcsin: (u) => div(one, f1("sqrt", sub(one, pow(u, two)))),
  arccos: (u) => neg(div(one, f1("sqrt", sub(one, pow(u, two))))),
  arctan: (u) => div(one, add(one, pow(u, two))),
  arccot: (u) => neg(div(one, add(one, pow(u, two)))),
  arcsec: (u) => div(one, mul(f1("abs", u), f1("sqrt", sub(pow(u, two), one)))),
  arccsc: (u) => neg(div(one, mul(f1("abs", u), f1("sqrt", sub(pow(u, two), one))))),
  sinh: (u) => f1("cosh", u),
  cosh: (u) => f1("sinh", u),
  tanh: (u) => pow(f1("sech", u), two),
  sech: (u) => neg(mul(f1("sech", u), f1("tanh", u))),
  csch: (u) => neg(mul(f1("csch", u), f1("coth", u))),
  coth: (u) => neg(pow(f1("csch", u), two)),
  arsinh: (u) => div(one, f1("sqrt", add(pow(u, two), one))),
  arcosh: (u) => div(one, f1("sqrt", sub(pow(u, two), one))),
  artanh: (u) => div(one, sub(one, pow(u, two))),
  exp: (u) => f1("exp", u),
  ln: (u) => div(one, u),
  sqrt: (u) => div(one, mul(two, f1("sqrt", u))),
  abs: (u) => f1("sign", u),
};
/** Level between their jumps. */
const FLAT = new Set(["sign", "floor", "ceil", "round"]);

const isDependent = (node: Node, x: string) => mentions(node, x);

/** Trigonometric rules assume radians, so in degrees every angle carries a factor of π/180. */
const CIRCULAR = new Set(["sin", "cos", "tan", "sec", "csc", "cot"]);
const ARCS = new Set(["arcsin", "arccos", "arctan", "arcsec", "arccsc", "arccot"]);
const DEGREE = div(name("pi"), num(180));

export function derivative(node: Node, x: string, known: Definitions, isDegrees = false): Node {
  const d = (n: Node): Node => derive(n);
  function derive(n: Node): Node {
    if (!isDependent(n, x) && !(n.t === "call" && n.args.length === 0)) return n.t === "tuple" || n.t === "list" ? mapParts(n, () => num(0)) : num(0);
    switch (n.t) {
      case "name": return one;
      case "neg": return neg(d(n.a));
      case "op":
        if (n.op === "+") return add(d(n.a), d(n.b));
        if (n.op === "-") return sub(d(n.a), d(n.b));
        if (n.op === "/") {
          if (!isDependent(n.b, x)) return div(d(n.a), n.b);
          return div(sub(mul(d(n.a), n.b), mul(n.a, d(n.b))), pow(n.b, two));
        }
        if (n.op === "^") {
          if (!isDependent(n.b, x)) return mul(mul(n.b, pow(n.a, lowered(n.b))), d(n.a));
          if (n.a.t === "name" && n.a.n === "e") return mul(n, d(n.b));
          if (!isDependent(n.a, x)) return mul(mul(n, f1("ln", n.a)), d(n.b));
          return mul(n, add(mul(d(n.b), f1("ln", n.a)), div(mul(n.b, d(n.a)), n.a)));
        }
        break;
      case "mul": {
        const [da, db] = [isDependent(n.a, x) ? { ...n, a: d(n.a) } : null, isDependent(n.b, x) ? { ...n, b: d(n.b) } : null];
        return da && db ? add(da, db) : (da ?? db)!;
      }
      case "tuple": case "list": return mapParts(n, d);
      case "member": return { ...n, a: d(n.a) };
      case "index":
        if (!isDependent(n.at, x)) return { ...n, a: d(n.a) };
        break;
      case "cases": {
        // A rule without a value counts as 1 where it holds, and that is level.
        return { ...n, rules: n.rules.map((r) => ({ when: r.when, then: r.then ? d(r.then) : num(0) })), otherwise: n.otherwise && d(n.otherwise) };
      }
      case "series":
        if (n.op === "sum" && !isDependent(n.from, x) && !isDependent(n.to, x)) return { ...n, body: d(n.body) };
        break;
      case "for":
        if (n.over.every((o) => !isDependent(o.list, x))) return { ...n, body: d(n.body) };
        break;
      case "int": {
        if (!n.from || !n.to) break;
        // Leibniz's rule: the ends move, and so may what is under the sign.
        let total: Node = num(0);
        if (isDependent(n.to, x)) total = add(total, mul(replace(n.body, n.n, n.to), d(n.to)));
        if (isDependent(n.from, x)) total = sub(total, mul(replace(n.body, n.n, n.from), d(n.from)));
        if (n.n !== x && isDependent(n.body, x)) total = add(total, { ...n, body: d(n.body) });
        return total;
      }
      case "diff": {
        let inner = n.body;
        for (let k = 0; k < n.order; k += 1) inner = simplify(derivative(inner, n.n, known, isDegrees));
        return d(inner);
      }
      case "call": return deriveCall(n);
    }
    throw new NoRule();
  }

  function deriveCall(n: Extract<Node, { t: "call" }>): Node {
    const own = known.body(n.f);
    if (own) {
      if (own.isRecursive || n.prime < 0 || n.args.length !== own.params.length) throw new NoRule();
      if (own.params.length === 1) {
        const [u] = n.args as [Node];
        // f′ is worked out when it is used, so f″ and beyond need nothing special.
        return mul({ ...n, prime: n.prime + 1 }, d(u));
      }
      // All at once, since an argument may use a letter that is also a parameter.
      const stand = own.params.map((p) => `${p}#`);
      const apart = own.params.reduce((body, p, i) => replace(body, p, name(stand[i]!)), own.body);
      return d(stand.reduce((body, p, i) => replace(body, p, n.args[i]!), apart));
    }
    const [u, second] = n.args;
    if (!u) throw new NoRule();
    if (FLAT.has(n.f)) return num(0);
    if (n.f === "nthroot" && second && !isDependent(second, x)) return d(pow(u, div(one, second)));
    if (n.f === "log") {
      const base = second ?? num(10);
      if (isDependent(base, x)) return d(div(f1("ln", u), f1("ln", base)));
      return div(d(u), mul(u, f1("ln", base)));
    }
    if (n.f === "mod" && second && !isDependent(second, x)) return d(u);
    const rule = RULES[n.f];
    if (!rule || n.args.length !== 1) throw new NoRule();
    const plain = mul(rule(u), d(u));
    if (isDegrees && CIRCULAR.has(n.f)) return mul(DEGREE, plain);
    if (isDegrees && ARCS.has(n.f)) return div(plain, DEGREE);
    return plain;
  }
  return derive(node);
}

const lowered = (power: Node): Node => {
  const v = literal(power);
  return v !== null ? num(v - 1) : power.t === "op" && power.op === "/" && literal(power.a) !== null && literal(power.b) !== null ? div(num(literal(power.a)! - literal(power.b)!), power.b) : sub(power, one);
};

/** Tidies what the rules leave behind: ×1, +0, sums of numbers and signs. */
export function simplify(node: Node): Node {
  const n = mapParts(node, simplify);
  if (n.t === "neg") {
    if (n.a.t === "num") return num(-n.a.v);
    return n.a.t === "neg" ? n.a.a : n;
  }
  if (n.t === "mul") {
    const [a, b] = [literal(n.a), literal(n.b)];
    // Zero times something that is nowhere defined is still undefined, but a rule never makes that.
    if (a === 0 || b === 0) return isPlain(a === 0 ? n.b : n.a) ? num(0) : n;
    if (a === 1) return n.b;
    if (b === 1) return n.a;
    if (a === -1) return simplify(neg(n.b));
    if (b === -1) return simplify(neg(n.a));
    if (n.how !== "plain") return n;
    if (a !== null && b !== null) return num(a * b);
    // Numbers go to the front and are multiplied together.
    if (b !== null) return simplify(mul(n.b, n.a));
    if (n.a.t === "neg") return simplify(neg(mul(n.a.a, n.b)));
    if (n.b.t === "neg") return simplify(neg(mul(n.a, n.b.a)));
    if (a !== null && n.b.t === "mul" && n.b.how === "plain" && literal(n.b.a) !== null) return simplify(mul(num(a * literal(n.b.a)!), n.b.b));
    if (a === null && n.b.t === "mul" && n.b.how === "plain" && literal(n.b.a) !== null) return simplify(mul(n.b.a, mul(n.a, n.b.b)));
    if (n.a.t === "mul" && n.a.how === "plain" && literal(n.a.a) !== null) return simplify(mul(n.a.a, mul(n.a.b, n.b)));
    if (n.a.t === "op" && n.a.op === "/" && literal(n.a.a) === 1) return simplify(div(n.b, n.a.b));
    if (n.b.t === "op" && n.b.op === "/" && literal(n.b.a) === 1) return simplify(div(n.a, n.b.b));
    return n;
  }
  if (n.t !== "op") return n;
  const [a, b] = [literal(n.a), literal(n.b)];
  if (n.op === "+") {
    if (a === 0) return n.b;
    if (b === 0) return n.a;
    if (a !== null && b !== null) return num(a + b);
    if (n.b.t === "neg") return sub(n.a, n.b.a);
    if (b !== null && b < 0) return sub(n.a, num(-b));
    return n;
  }
  if (n.op === "-") {
    if (b === 0) return n.a;
    if (a === 0) return simplify(neg(n.b));
    if (a !== null && b !== null) return num(a - b);
    if (n.b.t === "neg") return add(n.a, n.b.a);
    return n;
  }
  if (n.op === "/") {
    if (b === 1) return n.a;
    if (a === 0 && b !== 0 && isPlain(n.b)) return num(0);
    if (n.a.t === "neg") return simplify(neg(div(n.a.a, n.b)));
    if (a !== null && b !== null && b !== 0 && Number.isInteger(a / b)) return num(a / b);
    return n;
  }
  if (n.op === "^") {
    if (b === 1) return n.a;
    if (b === 0) return one;
    if (a === 1) return one;
  }
  return n;
}
/** Nothing in it that could turn out not to be a number, such as a condition. */
const isPlain = (node: Node): boolean => !someNode(node, (n) => n.t === "cases" || n.t === "tuple" || n.t === "list" || n.t === "matrix" || (n.t === "name" && n.n === "infinity"));

export const isConstantName = (n: string): boolean => CONSTANTS.has(n);
