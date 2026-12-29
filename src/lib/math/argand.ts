import { CompileError, compile, displaySymbol } from "./compile";
import { RELATIONS, argsOf, headOf, numberValue, someNode } from "./mathjson";
import type { Plot } from "./plot";
import type { MathIssue, MathJson } from "./types";

/**
 * Complex numbers on a graph, with the real part along x and the imaginary part
 * along y. A number such as 3 + 4i is a point, and an equation between real
 * numbers that holds for some z, such as |z − 1| = 2, is a curve.
 */
type Complex = readonly [re: number, im: number];
type Compiled = (z: Complex) => Complex;

const fail = (code: MathIssue["code"], message: string): never => {
  throw new CompileError({ code, message });
};

const isUnit = (json: MathJson) => json === "i" || json === "ImaginaryUnit";
const uses = (json: MathJson, name: string) => someNode(json, (node) => node === name);

/** Whether i or z appears, other than as the letter a sum counts with. */
function isComplex(json: MathJson): boolean {
  if (isUnit(json) || json === "z" || headOf(json) === "Complex") return true;
  const args = argsOf(json);
  const isCounted = ["Sum", "Product"].includes(headOf(json) ?? "") && ["i", "z"].includes(String(argsOf(args[1] ?? "")[0]));
  return !isCounted && args.some(isComplex);
}

// -------------------------------------------------------------- arithmetic

const times = ([a, b]: Complex, [c, d]: Complex): Complex => [a * c - b * d, a * d + b * c];
const minus = ([a, b]: Complex, [c, d]: Complex): Complex => [a - c, b - d];
const over = ([a, b]: Complex, [c, d]: Complex): Complex => {
  const size = c * c + d * d;
  return [(a * c + b * d) / size, (b * c - a * d) / size];
};
const sizeOf = ([a, b]: Complex) => Math.hypot(a, b);
/** Zero points nowhere, so it has no argument. */
const angleOf = ([a, b]: Complex) => (a === 0 && b === 0 ? NaN : Math.atan2(b, a));
const turned = (size: number, angle: number): Complex => [size * Math.cos(angle), size * Math.sin(angle)];

const MOST_MULTIPLIED = 64;
function power(base: Complex, exponent: Complex): Complex {
  const [n, im] = exponent;
  // Multiplied out, (1 + i)² is exactly 2i.
  if (im === 0 && Number.isInteger(n) && Math.abs(n) <= MOST_MULTIPLIED) {
    let total: Complex = [1, 0];
    for (let i = 0; i < Math.abs(n); i += 1) total = times(total, base);
    return n < 0 ? over([1, 0], total) : total;
  }
  const size = sizeOf(base);
  if (size === 0) return n > 0 ? [0, 0] : [NaN, NaN];
  const [re, angle] = times(exponent, [Math.log(size), angleOf(base)]);
  return turned(Math.exp(re), angle);
}

const real = (f: (z: Complex) => number) => (z: Complex): Complex => [f(z), 0];
const conjugate = ([a, b]: Complex): Complex => [a, -b];
const FUNCTIONS: Record<string, (z: Complex) => Complex> = {
  Abs: real(sizeOf),
  Argument: real(angleOf),
  Arg: real(angleOf),
  Real: real(([a]) => a),
  Re: real(([a]) => a),
  Imaginary: real(([, b]) => b),
  Im: real(([, b]) => b),
  Conjugate: conjugate,
  ConjugateTranspose: conjugate,
  Negate: ([a, b]) => [-a, -b],
  Sqrt: (z) => power(z, [0.5, 0]),
  Exp: ([a, b]) => turned(Math.exp(a), b),
  Ln: (z) => [Math.log(sizeOf(z)), angleOf(z)],
};

function compileComplex(json: MathJson): Compiled {
  const literal = numberValue(json);
  if (literal !== null) return () => [literal, 0];
  if (isUnit(json)) return () => [0, 1];
  if (json === "z") return (z) => z;
  if (!isComplex(json)) {
    const value = compile(json, [])();
    if (!Number.isNaN(value)) return () => [value, 0];
    // √−4 has no value among the real numbers, but it has one here.
  }
  if (typeof json === "string") return fail("undefined-symbol", `${displaySymbol(json)} has no value here.`);

  const head = headOf(json) ?? "";
  const args = argsOf(json);
  if (args.length === 0) return fail("incomplete", "Part of this expression is still empty.");
  // Re z, without brackets, is read as a product.
  if (head === "InvisibleOperator" && typeof args[0] === "string" && ["Re", "Im", "Arg"].includes(args[0]) && args.length === 2) return compileComplex([args[0], args[1]!]);
  const [first, ...rest] = args.map(compileComplex) as [Compiled, ...Compiled[]];
  const called = FUNCTIONS[head];
  if (called) return rest.length > 0 ? fail("syntax", "A function here needs exactly one input.") : (z) => called(first(z));
  switch (head) {
    case "Delimiter":
      return first;
    case "Add":
      return (z) => rest.reduce<Complex>(([a, b], term) => { const [c, d] = term(z); return [a + c, b + d]; }, first(z));
    case "Subtract":
      return (z) => rest.reduce((total, term) => minus(total, term(z)), first(z));
    case "Multiply":
    case "InvisibleOperator":
      return (z) => rest.reduce((total, factor) => times(total, factor(z)), first(z));
    case "Divide":
    case "Rational":
      return (z) => over(first(z), rest[0]!(z));
    case "Complex":
      return (z) => [first(z)[0], rest[0]!(z)[0]];
    case "Root":
      return (z) => power(first(z), over([1, 0], rest[0]!(z)));
    case "Power":
      if (args[0] === "e" || args[0] === "ExponentialE") return (z) => FUNCTIONS.Exp!(rest[0]!(z));
      return (z) => power(first(z), rest[0]!(z));
  }
  return fail("unsupported", "This uses an operation that can’t be graphed with complex numbers yet.");
}

// ---------------------------------------------------------------- plotting

/** What something written with i or z looks like on a graph. Null if it isn't about complex numbers. */
export function complexPlot(json: MathJson): Plot | null {
  if (!isComplex(json) || uses(json, "x") || uses(json, "y")) return null;
  const [left, right, extra] = argsOf(json);
  const head = headOf(json) ?? "";
  if (!RELATIONS.has(head)) return pointAt(json);
  if (head !== "Equal" || right === undefined || extra !== undefined) return null;
  // In z = 3 + 4i and w = 2 − i the left side is only a name.
  if (typeof left === "string" && !isUnit(left) && !uses(right, "z")) return pointAt(right);
  return locus(left!, right);
}

/** The number that 3 + 4i or z = 3 + 4i says, and the name it was given. */
export function complexNumber(json: MathJson): { name: string | null; at: Complex } | null {
  const plot = complexPlot(json);
  if (plot?.kind !== "point") return null;
  return { name: headOf(json) === "Equal" ? (argsOf(json)[0] as string) : null, at: [plot.x, plot.y] };
}

function pointAt(json: MathJson): Plot {
  if (uses(json, "z")) return fail("syntax", "Write this as an equation, such as |z| = 2.");
  const [x, y] = compileComplex(json)([NaN, NaN]);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return fail("undefined-value", "This number has no defined value.");
  return { kind: "point", x, y };
}

/** Places with nothing special about them, for finding out what is true everywhere. */
const PLACES: Complex[] = [[0.31, 0.72], [-1.13, 0.44], [0.87, -1.21], [-2.58, -0.93], [3.64, 1.17]];

function locus(left: MathJson, right: MathJson): Plot {
  if (!uses(left, "z") && !uses(right, "z")) return fail("unsupported", "There’s nothing to graph here without z.");
  const [l, r] = [compileComplex(left), compileComplex(right)];
  const isReal = (side: Compiled) => PLACES.every((z) => { const [a, b] = side(z); return Math.abs(b) <= 1e-9 * (1 + Math.abs(a)); });
  if (!isReal(l) || !isReal(r)) {
    return fail("unsupported", "Both sides have to be real, as in |z − 1| = 2. To graph the solutions of an equation, solve it first and graph each one.");
  }
  const [turning, other] = argumentOf(left) !== null ? [argumentOf(left)!, right] : [argumentOf(right), left];
  if (turning === null) return { kind: "implicit", f: (x, y) => l([x, y])[0] - r([x, y])[0] };

  if (!uses(other, "z")) {
    const [angle] = compileComplex(other)([NaN, NaN]);
    // Arguments are given from −π to π, or from 0 to 2π.
    if (!(angle >= -Math.PI - 1e-9 && angle <= 2 * Math.PI + 1e-9)) return fail("undefined-value", "No number has this argument. Arguments go from −π to π.");
    const ray = rayOf(compileComplex(turning), angle);
    if (ray) return ray;
  }
  // Two angles are the same when they point the same way, wherever each of them starts again from −π.
  const apart = (x: number, y: number) => l([x, y])[0] - r([x, y])[0];
  return { kind: "implicit", f: (x, y) => { const by = apart(x, y); return Math.cos(by) > 0 ? Math.sin(by) : NaN; } };
}

/** What the argument is taken of, if that is all this is. */
function argumentOf(json: MathJson): MathJson | null {
  const [inner] = argsOf(json);
  if (inner === undefined) return null;
  if (headOf(json) === "Delimiter") return argumentOf(inner);
  return ["Argument", "Arg"].includes(headOf(json) ?? "") ? inner : null;
}

/** Where a z + b points one way: a half-line from −b/a. Null if the argument is of anything more than that. */
function rayOf(of: Compiled, angle: number): Plot | null {
  const b = of([0, 0]);
  const a = minus(of([1, 0]), b);
  const isLinear = sizeOf(a) > 0 && PLACES.every((z) => { const [p, q] = [times(a, z), minus(of(z), b)]; return sizeOf(minus(p, q)) <= 1e-9 * (1 + sizeOf(p)); });
  if (!isLinear) return null;
  const [x0, y0] = over([-b[0], -b[1]], a);
  const [across, up] = turned(1, angle - angleOf(a));
  // Drawn along whichever axis it is nearer to, so that it is never too steep to follow.
  if (Math.abs(across) >= Math.abs(up)) return { kind: "y-of-x", f: (x) => ((x - x0) * across >= 0 ? y0 + ((x - x0) * up) / across : NaN) };
  return { kind: "x-of-y", f: (y) => ((y - y0) * up >= 0 ? x0 + ((y - y0) * across) / up : NaN) };
}
