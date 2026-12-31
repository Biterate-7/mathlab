import * as D from "../analysis/distributions";
import * as S from "../analysis/summary";
import { as, constant, gathered, lift, lift1, lift2, settled, together, type Code, type Frame } from "./code";
import { tick } from "./guard";
import * as G from "./shapes";
import {
  COMPLEX_FUNCTIONS, MeaningProblem, cAbs, cArg, cDiv, cExp, cLn, cMul, cx, describeType, determinant, eigenvalues, identity, inverseOf, matrixProduct, over, reduced, transposed,
  type Complex, type Kind, type Matrix, type Pt, type Scalar, type Shape, cosine, sine,
} from "./values";

/** What every function does, by the kind of thing it is given. */
export interface Setting {
  degrees: boolean;
  /** Roots and logarithms of negative numbers have answers. */
  complex: boolean;
  /** A stream of random numbers that starts again whenever its line is worked out. */
  random(): () => number;
}
type Builtin = (args: Code[], setting: Setting, name: string) => Code;

const DEGREE = Math.PI / 180;

export function gamma(x: number): number {
  if (Number.isInteger(x)) {
    if (x <= 0) return NaN;
    if (x > 171) return Infinity;
    let product = 1;
    for (let k = 2; k < x; k += 1) product *= k;
    return product;
  }
  if (x > 171.7) return Infinity;
  return x < 0.5 ? Math.PI / (Math.sin(Math.PI * x) * gamma(1 - x)) : Math.exp(D.logGamma(x));
}
/** The nth root over the reals, where odd roots of negatives exist. */
export const realRoot = (x: number, n: number): number => {
  if (n === 2) return Math.sqrt(x);
  if (n === 3) return Math.cbrt(x);
  return x < 0 && Number.isInteger(n) && n % 2 !== 0 ? -((-x) ** (1 / n)) : x ** (1 / n);
};
const gcd = (a: number, b: number): number => {
  if (!Number.isInteger(a) || !Number.isInteger(b)) return NaN;
  let [x, y] = [Math.abs(a), Math.abs(b)];
  while (y > 0) [x, y] = [y, x % y];
  return x;
};
export function choose(n: number, r: number): number {
  if (!Number.isInteger(n) || !Number.isInteger(r) || n < 0) return NaN;
  if (r < 0 || r > n) return 0;
  let result = 1;
  const k = Math.min(r, n - r);
  // Each step at least doubles it, so one with many steps soon passes the largest number there is.
  for (let i = 1; i <= k && result < Infinity; i += 1) result = (result * (n - k + i)) / i;
  return Math.round(result) === result || result > 2 ** 53 ? result : Math.round(result);
}
function arrange(n: number, r: number): number {
  if (!Number.isInteger(n) || !Number.isInteger(r) || n < 0) return NaN;
  if (r < 0 || r > n) return 0;
  let result = 1;
  for (let i = 0; i < r && result < Infinity; i += 1) result *= n - i;
  return result;
}
export const REAL: Record<string, (x: number) => number> = {
  sin: sine, cos: cosine, tan: (x) => (cosine(x) === 0 ? NaN : sine(x) === 0 ? 0 : Math.tan(x)), sec: (x) => over(1, cosine(x)), csc: (x) => over(1, sine(x)), cot: (x) => (sine(x) === 0 ? NaN : cosine(x) / sine(x)),
  arcsin: Math.asin, arccos: Math.acos, arctan: Math.atan, arcsec: (x) => Math.acos(1 / x), arccsc: (x) => Math.asin(1 / x), arccot: (x) => Math.PI / 2 - Math.atan(x),
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, sech: (x) => 1 / Math.cosh(x), csch: (x) => over(1, Math.sinh(x)), coth: (x) => over(1, Math.tanh(x)),
  arsinh: Math.asinh, arcosh: Math.acosh, artanh: (x) => (Math.abs(x) < 1 ? Math.atanh(x) : NaN),
  exp: Math.exp, ln: (x) => (x > 0 ? Math.log(x) : NaN), sqrt: Math.sqrt, sign: Math.sign, floor: Math.floor, ceil: Math.ceil, factorial: (x) => gamma(x + 1), gamma, erf: (x) => Math.sign(x) * D.gammaShare(0.5, x * x).below,
};
const CIRCULAR = new Set(["sin", "cos", "tan", "sec", "csc", "cot"]);
const ARCS = new Set(["arcsin", "arccos", "arctan", "arcsec", "arccsc", "arccot"]);
/** These leave the real line for some inputs. */
const LEAVES = new Set(["sqrt", "ln", "arcsin", "arccos"]);

/** In degrees, sin 180 and the like should come out as exactly 0. */
function inDegrees(f: string, g: (x: number) => number): (x: number) => number {
  if (f === "sin") return (x) => (x % 180 === 0 ? 0 : g(x * DEGREE));
  if (f === "cos") return (x) => (Math.abs(x % 180) === 90 ? 0 : g(x * DEGREE));
  if (f === "tan") return (x) => (x % 180 === 0 ? 0 : Math.abs(x % 180) === 90 ? NaN : g(x * DEGREE));
  return (x) => g(x * DEGREE);
}

const numbers = (args: Code[], f: string): void => {
  for (const arg of args) if (arg.kind !== "num") throw new MeaningProblem(`${f} works on numbers, not on ${describeType(arg)}.`);
};
const unary = (f: string): Builtin => (args, { degrees, complex }) => {
  const [a] = args as [Code];
  const g = COMPLEX_FUNCTIONS[f];
  if (g && (a.kind === "complex" || (complex && LEAVES.has(f)))) return lift([as(a, "complex", f)], "complex", g as never);
  numbers(args, f);
  const real = REAL[f]!;
  if (degrees && CIRCULAR.has(f)) return lift1(a, inDegrees(f, real));
  if (degrees && ARCS.has(f)) return lift1(a, (x) => real(x) / DEGREE);
  return lift1(a, real);
};
/** Numbers in, a number out, and lists worked through one by one. */
const plain = (f: (...values: number[]) => number, defaults: number[] = []): Builtin => (args, _, name) => {
  numbers(args, name);
  const most = f.length || args.length;
  const all = [...args];
  for (let k = args.length; k < most; k += 1) {
    const value = defaults[k - (most - defaults.length)];
    if (value === undefined) throw new MeaningProblem(`${name} needs more values than this.`);
    all.push(constant("num", value));
  }
  return all.length === 1 ? lift1(all[0]!, f) : all.length === 2 ? lift2(all[0]!, all[1]!, f) : lift(all, "num", f as never);
};
/** Lists are gone through without a look at the clock, so their length is reported first. */
const counted = <T extends readonly unknown[]>(list: T): T => {
  tick(list.length);
  return list;
};
/** A list in, a number out. */
const summary = (f: (values: number[]) => number): Builtin => (args, _, name) => {
  const values = gathered(args, "num", name) as (s: Frame) => number[];
  return settled({ kind: "num", list: false, fixed: args.every((a) => a.fixed), run: (s) => f(counted(values(s))) });
};
/** A list in, a list out. */
const relisted = (f: (values: Scalar[]) => Scalar[], kinds: Kind[] | null = null): Builtin => (args, _, name) => {
  const { kind } = args[0]!;
  if (kinds && !kinds.includes(kind)) throw new MeaningProblem(`${name} works on ${describeType({ kind: kinds[0]!, list: true })}.`);
  const values = gathered(args, kind, name);
  return settled({ kind, list: true, fixed: args.every((a) => a.fixed), run: (s) => f(counted(values(s))) });
};
const pair = (f: (a: number[], b: number[]) => number): Builtin => (args, _, name) => {
  const [a, b] = args as [Code, Code];
  if (args.length !== 2 || !a.list || !b.list || a.kind !== "num" || b.kind !== "num") throw new MeaningProblem(`${name} compares two lists of numbers.`);
  return settled({
    kind: "num", list: false, fixed: a.fixed && b.fixed,
    run: (s) => {
      const [x, y] = [counted(a.run(s) as number[]), counted(b.run(s) as number[])];
      if (x.length !== y.length) throw new MeaningProblem(`The two lists need the same number of values. There are ${x.length} and ${y.length}.`);
      return f(x, y);
    },
  });
};
/** Fixed kinds in, one kind out. */
const typed = (kinds: Kind[], out: Kind, f: (...values: never[]) => Scalar): Builtin => (args, _, name) => {
  if (args.length !== kinds.length) throw new MeaningProblem(`${name} needs ${kinds.length === 1 ? "one value" : `${kinds.length} values`}: ${kinds.map((kind) => describeType({ kind, list: false })).join(", ")}.`);
  return lift(args.map((arg, i) => as(arg, kinds[i]!, name)), out, f);
};
const isPoint = (code: Code) => code.kind === "point" || code.kind === "point3";
const points = (args: Code[], count: number, name: string): void => {
  if (args.length !== count || !args.every(isPoint)) throw new MeaningProblem(`${name} needs ${count === 1 ? "a point" : `${count} points`}.`);
  if (new Set(args.map((a) => a.kind)).size > 1) throw new MeaningProblem("These points don’t have the same number of coordinates.");
};
const between = (s: "segment" | "line" | "ray" | "vector"): Builtin => (args, _, name) => {
  points(args, 2, name);
  return lift(args, "shape", ((a: Pt, b: Pt): Shape => ({ s, a, b })) as never);
};
const three = (f: (a: Pt, b: Pt, c: Pt) => Scalar, kind: Kind = "shape"): Builtin => (args, _, name) => {
  points(args, 3, name);
  return lift(args, kind, f as never);
};
const difference = (a: Pt, b: Pt) => Math.hypot(...a.map((v, i) => v - b[i]!));
const scalarProduct = (a: Pt, b: Pt) => a.reduce((sum, v, i) => sum + v * b[i]!, 0);
export const vectorProduct = (a: Pt, b: Pt): Pt => [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];

/** Something moved about, whether it is a point or a whole shape. */
const moving = (count: number, make: (rest: Scalar[], degrees: boolean) => G.Movable, check: (rest: Code[], name: string) => Code[]): Builtin => (args, { degrees }, name) => {
  const [what, ...given] = args;
  if (!what || given.length < 1 || given.length > count) throw new MeaningProblem(`${name} doesn’t have the right number of values.`);
  if (!isPoint(what) && what.kind !== "shape") throw new MeaningProblem(`${name} moves points and shapes, not ${describeType(what)}.`);
  const rest = check(given, name);
  return lift([what, ...rest], what.kind, ((it: Scalar, ...values: Scalar[]) => {
    const move = make(values, degrees);
    return what.kind === "shape" ? move.shape(it as Shape) : move.f(it as Pt);
  }) as never);
};
const ORIGIN = constant("point", [0, 0]);

const extreme = (f: (v: S.Numbers) => number, two: (a: number, b: number) => number): Builtin => (args, setting, name) => {
  // max(a, L) goes through the list, while max(L) and max(a, b) look for one value.
  if (args.length === 2 && args.some((a) => a.list)) {
    numbers(args, name);
    return lift2(args[0]!, args[1]!, two);
  }
  return summary(f)(args, setting, name);
};
const tails = (below: (x: number, ...rest: number[]) => number) => (a: number, b: number, ...rest: number[]): number => {
  // The far tail keeps its figures if it is measured from the other side.
  if (a === Infinity || b === -Infinity) return 0;
  return a > 0 && below(-1) < 0.5 ? below(-a, ...rest) - below(-b, ...rest) : below(b, ...rest) - below(a, ...rest);
};

export const BUILTINS: Record<string, Builtin> = {
  ...Object.fromEntries(Object.keys(REAL).map((f) => [f, unary(f)])),
  arctan: (args, setting, name) => {
    if (args.length !== 2) return unary("arctan")(args, setting, name);
    numbers(args, name);
    return lift2(args[0]!, args[1]!, setting.degrees ? (y, x) => Math.atan2(y, x) / DEGREE : Math.atan2);
  },
  abs: (args) => {
    const [a] = args as [Code];
    if (a.kind === "complex") return lift([a], "num", cAbs as never);
    if (isPoint(a)) return lift([a], "num", ((p: Pt) => Math.hypot(...p)) as never);
    // |M| is how the determinant is written.
    if (a.kind === "matrix") return lift([a], "num", determinant as never);
    if (a.kind === "shape") return lift([a], "num", G.lengthOf as never);
    numbers(args, "| |");
    return lift1(a, Math.abs);
  },
  log: (args, { complex }) => {
    const [a, base] = args as [Code, Code | undefined];
    if (a.kind === "complex" || complex) return lift([as(a, "complex", "log"), as(base ?? constant("num", 10), "complex", "log")], "complex", ((z: Complex, b: Complex) => cDiv(cLn(z), cLn(b))) as never);
    numbers(args, "log");
    if (!base) return lift1(a, (x) => (x > 0 ? Math.log10(x) : NaN));
    return lift2(a, base, (x, b) => (!(x > 0) || !(b > 0) || b === 1 ? NaN : b === 2 ? Math.log2(x) : b === 10 ? Math.log10(x) : Math.log(x) / Math.log(b)));
  },
  nthroot: plain((x: number, n: number) => realRoot(x, n), [2]),
  round: plain((x: number, places: number) => {
    const by = 10 ** Math.trunc(places);
    const v = x * by;
    // Half goes away from zero, as it is taught, where Math.round takes −2.5 up to −2.
    return (Math.sign(v) * Math.round(Math.abs(v))) / by + 0;
  }, [0]),
  mod: plain((a: number, b: number) => a - b * Math.floor(a / b)),
  gcd: plain((a: number, b: number) => gcd(a, b)),
  lcm: plain((a: number, b: number) => (a === 0 && b === 0 ? 0 : Math.abs(a * b) / gcd(a, b))),
  ncr: plain((n: number, r: number) => choose(n, r)),
  npr: plain((n: number, r: number) => arrange(n, r)),
  random: (args, setting) => {
    const draw = setting.random();
    if (args.length === 0) return { kind: "num", list: false, fixed: false, run: () => draw() };
    const [n] = args as [Code];
    if (n.kind !== "num" || n.list) throw new MeaningProblem("random(n) needs one number: how many to make.");
    return { kind: "num", list: true, fixed: false, run: (s) => {
      const length = Math.min(10_000, Math.max(0, Math.floor(n.run(s) as number))) || 0;
      tick(length);
      return Array.from({ length }, draw);
    } };
  },

  mean: summary(S.mean), median: summary(S.median), min: extreme(S.smallest, Math.min), max: extreme(S.largest, Math.max), total: summary(S.sum), span: summary(S.range),
  var: summary(S.variance), varp: summary(S.variancePopulation), stdev: summary((v) => Math.sqrt(S.variance(v))), stdevp: summary((v) => Math.sqrt(S.variancePopulation(v))),
  iqr: summary((v) => S.quartile(v, 3) - S.quartile(v, 1)),
  mad: summary((v) => {
    const middle = S.mean(v);
    return S.mean(v.map((x) => Math.abs(x - middle)));
  }),
  count: (args) => {
    const values = gathered(args, args[0]!.kind, "count");
    return settled({ kind: "num", list: false, fixed: args.every((a) => a.fixed), run: (s) => values(s).length });
  },
  mode: relisted((v) => S.modes(v as number[]), ["num"]),
  quantile: (args) => atShare(args, "quantile", S.quantile),
  quartile: (args) => atShare(args, "quartile", S.quartile),
  cov: pair(S.covariance), corr: pair(S.correlation), spearman: pair(S.spearman),
  sort: (args, setting, name) => {
    const [list, by] = args as [Code, Code | undefined];
    if (!by || !by.list || !list.list) return relisted((v) => S.sorted(v as number[]), ["num"])(args, setting, name);
    numbers([by], name);
    return settled({
      kind: list.kind, list: true, fixed: list.fixed && by.fixed,
      run: (s) => {
        const [values, order] = [counted(list.run(s) as Scalar[]), by.run(s) as number[]];
        return values.map((v, i) => ({ v, at: order[i] ?? Infinity })).sort((p, q) => p.at - q.at).map(({ v }) => v);
      },
    });
  },
  unique: relisted((v) => {
    const seen = new Set<string>();
    return v.filter((x) => {
      const [before, key] = [seen.size, JSON.stringify(x)];
      tick(1 + key.length / 16);
      return seen.add(key).size > before;
    });
  }),
  reverse: relisted((v) => [...v].reverse()),
  join: (args) => {
    const kind = args.some((a) => a.kind === "complex") ? "complex" : args[0]!.kind;
    const parts = args.map((a) => as(a, kind, "join"));
    return settled({ kind, list: true, fixed: args.every((a) => a.fixed), run: (s) => together(parts, s) });
  },
  repeat: (args) => {
    const [list, n] = args as [Code, Code | undefined];
    if (!n || n.kind !== "num" || n.list) throw new MeaningProblem("repeat needs a list and how many times to repeat it.");
    return settled({
      kind: list.kind, list: true, fixed: list.fixed && n.fixed,
      run: (s) => {
        const values = [list.run(s)].flat() as Scalar[];
        const times = Math.max(0, Math.floor(n.run(s) as number)) || 0;
        if (values.length === 0) return [];
        if (times * values.length > 100_000) throw new MeaningProblem("That would make a list of more than 100 000 values.");
        tick(times * values.length);
        return Array.from({ length: times }, () => values).flat();
      },
    });
  },
  shuffle: (args, setting) => {
    const values = gathered(args, args[0]!.kind, "shuffle");
    const draw = setting.random();
    return {
      kind: args[0]!.kind, list: true, fixed: false,
      run: (s) => {
        const out = [...counted(values(s))];
        for (let i = out.length - 1; i > 0; i -= 1) {
          const j = Math.floor(draw() * (i + 1));
          [out[i], out[j]] = [out[j]!, out[i]!];
        }
        return out;
      },
    };
  },
  cumsum: relisted((v) => {
    let total = 0;
    return (v as number[]).map((x) => (total += x));
  }, ["num"]),
  differences: relisted((v) => (v as number[]).slice(1).map((x, i) => x - (v[i] as number)), ["num"]),

  normalpdf: plain((x: number, m: number, sd: number) => D.normalPdf(x, m, sd), [0, 1]),
  normalcdf: plain((a: number, b: number, m: number, sd: number) => (sd > 0 ? tails(D.normalBelow)((a - m) / sd, (b - m) / sd) : NaN), [0, 1]),
  invnorm: plain((p: number, m: number, sd: number) => D.normalInverse(p, m, sd), [0, 1]),
  tpdf: plain((x: number, df: number) => D.tPdf(x, df)),
  tcdf: plain((a: number, b: number, df: number) => tails((x) => D.tBelow(x, df))(a, b)),
  invt: plain((p: number, df: number) => D.tInverse(p, df)),
  chisqpdf: plain((x: number, df: number) => D.chiPdf(x, df)),
  chisqcdf: plain((a: number, b: number, df: number) => D.chiAbove(a, df) - D.chiAbove(b, df)),
  binompdf: plain((n: number, p: number, k: number) => D.binomialAt(n, p, k)),
  binomcdf: plain((n: number, p: number, a: number, b: number) => D.binomialBetween(n, p, a, b)),
  poissonpdf: plain((rate: number, k: number) => D.poissonAt(rate, k)),
  poissoncdf: plain((rate: number, a: number, b: number) => D.poissonBetween(rate, a, b)),
  exppdf: plain((x: number, rate: number) => (rate > 0 ? (x < 0 ? 0 : rate * Math.exp(-rate * x)) : NaN)),
  uniformpdf: plain((x: number, a: number, b: number) => (b > a ? (x >= a && x <= b ? 1 / (b - a) : 0) : NaN)),

  segment: between("segment"), line: between("line"), ray: between("ray"), vector: between("vector"),
  polygon: (args, _, name) => {
    if (args.length === 1 && args[0]!.list && isPoint(args[0]!)) {
      const [list] = args as [Code];
      return settled({ kind: "shape", list: false, fixed: list.fixed, run: (s) => ({ s: "polygon", pts: list.run(s) as Pt[] }) });
    }
    if (args.length < 3) throw new MeaningProblem("A polygon needs at least three points.");
    points(args, args.length, name);
    return lift(args, "shape", ((...pts: Pt[]): Shape => ({ s: "polygon", pts })) as never);
  },
  circle: (args, _, name) => {
    const [c, r] = args as [Code, Code | undefined];
    if (c.kind !== "point" || !r || (r.kind !== "num" && r.kind !== "point") || args.length !== 2) throw new MeaningProblem(`${name} needs a centre and a radius, or a centre and a point on it.`);
    return lift([c, r], "shape", ((at: Pt, by: number | Pt): Shape => ({ s: "circle", c: at, r: typeof by === "number" ? Math.abs(by) : difference(at, by) })) as never);
  },
  sphere: (args, _, name) => {
    const [c, r] = args as [Code, Code | undefined];
    if (c.kind !== "point3" || !r || (r.kind !== "num" && r.kind !== "point3")) throw new MeaningProblem(`${name} needs a centre with three coordinates, and a radius.`);
    return lift([c, r], "shape", ((at: Pt, by: number | Pt): Shape => ({ s: "sphere", c: at, r: typeof by === "number" ? Math.abs(by) : difference(at, by) })) as never);
  },
  arc: three(G.arcThrough), circumcircle: three(G.circumcircle), incircle: three(G.incircle), bisector: three(G.bisector),
  angle: (args, { degrees }, name) => {
    points(args, 3, name);
    return lift(args, "num", ((a: Pt, b: Pt, c: Pt) => G.angleAt(a, b, c) / (degrees ? DEGREE : 1)) as never);
  },
  distance: (args, _, name) => {
    points(args, 2, name);
    return lift(args, "num", difference as never);
  },
  midpoint: (args, _, name) => {
    if (args.length === 1 && args[0]!.kind === "shape") return lift(args, "point", G.centreOf as never);
    points(args, 2, name);
    return lift(args, args[0]!.kind, ((a: Pt, b: Pt) => a.map((v, i) => (v + b[i]!) / 2)) as never);
  },
  length: (args, setting, name) => {
    const [a] = args as [Code];
    if (a.kind === "shape" && !a.list) return lift([a], "num", G.lengthOf as never);
    if (isPoint(a) && !a.list) return lift([a], "num", ((p: Pt) => Math.hypot(...p)) as never);
    return BUILTINS.count!(args, setting, name);
  },
  area: typed(["shape"], "num", G.enclosedBy as never), perimeter: typed(["shape"], "num", G.perimeterOf as never), radius: typed(["shape"], "num", G.radiusOf as never), slope: typed(["shape"], "num", G.slopeOf as never),
  center: typed(["shape"], "point", G.centreOf as never), centroid: typed(["shape"], "point", G.centreOf as never),
  intersection: (args, _, name) => {
    const [a, b, n = constant("num", 1)] = args as [Code, Code | undefined, Code | undefined];
    if (a.kind !== "shape" || b?.kind !== "shape" || n.kind !== "num") throw new MeaningProblem(`${name} needs two shapes, and may be told which crossing is wanted.`);
    return lift([a, b, n], "point", ((p: Shape, q: Shape, k: number) => G.crossingsOf(p, q)[k - 1] ?? [NaN, NaN]) as never);
  },
  perpendicular: typed(["shape", "point"], "shape", G.perpendicular as never), parallel: typed(["shape", "point"], "shape", G.parallel as never),
  perpbisector: typed(["point", "point"], "shape", G.perpendicularBisector as never), foot: typed(["point", "shape"], "point", G.footOn as never),
  touching: (args, _, name) => {
    const [circle, p] = args as [Code, Code | undefined];
    if (circle.kind !== "shape" || p?.kind !== "point" || circle.list || p.list) throw new MeaningProblem(`${name} needs a circle and a point.`);
    return settled({ kind: "shape", list: true, fixed: circle.fixed && p.fixed, run: (s) => G.tangentsFrom(circle.run(s) as Shape, p.run(s) as Pt) });
  },
  vertices: (args, _, name) => {
    const [a] = args as [Code];
    if (a.kind !== "shape" || a.list) throw new MeaningProblem(`${name} needs a polygon.`);
    return settled({
      kind: "point", list: true, fixed: a.fixed,
      run: (s) => {
        const shape = a.run(s) as Shape;
        return shape.s === "polygon" ? shape.pts : "a" in shape ? [shape.a, shape.b] : [];
      },
    });
  },
  norm: (args, _, name) => {
    points(args, 1, name);
    return lift(args, "num", ((p: Pt) => Math.hypot(...p)) as never);
  },
  unit: (args, _, name) => {
    points(args, 1, name);
    return lift(args, args[0]!.kind, ((p: Pt) => p.map((v) => v / Math.hypot(...p))) as never);
  },
  dot: (args, _, name) => {
    points(args, 2, name);
    return lift(args, "num", scalarProduct as never);
  },
  cross: (args, _, name) => {
    points(args, 2, name);
    if (args[0]!.kind === "point") return lift(args, "num", ((a: Pt, b: Pt) => a[0]! * b[1]! - a[1]! * b[0]!) as never);
    return lift(args, "point3", vectorProduct as never);
  },
  polar: (args, { degrees }, name) => {
    numbers(args, name);
    if (args.length !== 2) throw new MeaningProblem("polar needs a distance and an angle.");
    return lift(args, "point", ((r: number, t: number) => [r * cosine(degrees ? t * DEGREE : t), r * sine(degrees ? t * DEGREE : t)]) as never);
  },

  translate: moving(1, ([by]) => G.translation(typeof by === "object" && "s" in by && "a" in by ? by.b.map((v, i) => v - by.a[i]!) : (by as Pt)), (rest, name) => {
    if (!isPoint(rest[0]!) && rest[0]!.kind !== "shape") throw new MeaningProblem(`${name} needs a vector, such as (2, 1).`);
    return rest;
  }),
  rotate: moving(2, ([angle, about], degrees) => G.rotation((angle as number) * (degrees ? DEGREE : 1), about as Pt), ([angle, about = ORIGIN], name) => {
    if (angle!.kind !== "num" || about.kind !== "point") throw new MeaningProblem(`${name} needs an angle, and may have a centre after it.`);
    return [angle!, about];
  }),
  dilate: moving(2, ([factor, about]) => G.enlargement(factor as number, about as Pt), ([factor, about = ORIGIN], name) => {
    if (factor!.kind !== "num" || !isPoint(about)) throw new MeaningProblem(`${name} needs a scale factor, and may have a centre after it.`);
    return [factor!, about];
  }),
  reflect: moving(1, ([line]) => G.reflection(line as Shape), (rest, name) => {
    if (rest[0]!.kind !== "shape") throw new MeaningProblem(`${name} needs a line to mirror in, such as line((0,0),(1,1)).`);
    return rest;
  }),

  det: typed(["matrix"], "num", determinant as never), inverse: typed(["matrix"], "matrix", inverseOf as never), transpose: typed(["matrix"], "matrix", transposed as never),
  trace: typed(["matrix"], "num", ((m: Matrix) => {
    if (m.length !== m[0]!.length) throw new MeaningProblem("Only a square matrix has a trace.");
    return m.reduce((sum, row, i) => sum + row[i]!, 0);
  }) as never),
  rank: typed(["matrix"], "num", ((m: Matrix) => reduced(m).pivots.length) as never), rref: typed(["matrix"], "matrix", ((m: Matrix) => reduced(m).rows) as never),
  identity: typed(["num"], "matrix", ((n: number) => {
    if (!Number.isInteger(n) || n < 1 || n > 20) throw new MeaningProblem("The size of an identity matrix goes from 1 to 20.");
    return identity(n);
  }) as never),
  eigenvalues: (args, _, name) => {
    const [m] = args as [Code];
    if (m.kind !== "matrix" || m.list) throw new MeaningProblem(`${name} needs a square matrix.`);
    return settled({ kind: "complex", list: true, fixed: m.fixed, run: (s) => eigenvalues(m.run(s) as Matrix) });
  },

  real: typed(["complex"], "num", ((z: Complex) => z.re) as never), imag: typed(["complex"], "num", ((z: Complex) => z.im) as never),
  conj: typed(["complex"], "complex", ((z: Complex) => cx(z.re, -z.im)) as never),
  arg: (args, { degrees }, name) => lift([as(args[0]!, "complex", name)], "num", ((z: Complex) => cArg(z) / (degrees ? DEGREE : 1)) as never),
  cis: (args, { degrees }, name) => {
    numbers(args, name);
    return lift([args[0]!], "complex", ((t: number) => cExp(cx(0, degrees ? t * DEGREE : t))) as never);
  },
  roots: (args, _, name) => {
    const [z, n] = [as(args[0]!, "complex", name), args[1]];
    if (!n || n.kind !== "num" || n.list || z.list) throw new MeaningProblem("roots needs a number and which root, as in roots(1, 5).");
    return settled({
      kind: "complex", list: true, fixed: z.fixed && n.fixed,
      run: (s) => {
        const [value, k] = [z.run(s) as Complex, Math.round(n.run(s) as number)];
        if (!(k >= 1 && k <= 1000)) throw new MeaningProblem("The order of a root goes from 1 to 1000.");
        tick(k);
        const [r, t] = [cAbs(value) ** (1 / k), cArg(value) / k];
        return Array.from({ length: k }, (_unused, i) => cMul(cx(r), cExp(cx(0, t + (2 * Math.PI * i) / k))));
      },
    });
  },
};

function atShare(args: Code[], name: string, f: (v: S.Numbers, p: number) => number): Code {
  const [list, p] = args as [Code, Code | undefined];
  if (list.kind !== "num" || !list.list || p?.kind !== "num") throw new MeaningProblem(`${name} needs a list and a number.`);
  if (!p.list) return settled({ kind: "num", list: false, fixed: list.fixed && p.fixed, run: (s) => f(counted(list.run(s) as number[]), p.run(s) as number) });
  return settled({ kind: "num", list: true, fixed: list.fixed && p.fixed, run: (s) => (p.run(s) as number[]).map((q) => f(counted(list.run(s) as number[]), q)) });
}
export { matrixProduct };
