import { answer, describe, show } from "./answer";
import { ce, isInexact, stop, type Expr } from "./engine";
import { argsOf, headOf } from "./mathjson";
import { computed, verified } from "./numeric";
import type { ComplexOperation, OperationValue, VectorOperation } from "./operation-types";
import { boxRaw, jsonOf, readValue } from "./subject";
import type { MathJson } from "./types";

/** Vectors written as (1, 2, 3) or as a column, and complex numbers. */

const refuse = () => stop("unsupported", "MathLab worked out an answer, but it failed a numerical check, so it isn’t shown.");

/** The components of a vector, however it is written. Null when it isn't one. */
function componentsOf(json: MathJson): MathJson[] | null {
  const head = headOf(json);
  if (head === "Delimiter") return componentsOf(argsOf(json)[0]!);
  if (head === "Sequence" || head === "Tuple") return argsOf(json);
  if (head === "Matrix") return componentsOf(argsOf(json)[0]!);
  if (head !== "List") return null;
  const rows = argsOf(json);
  if (rows.every((row) => headOf(row) === "List" && argsOf(row).length === 1)) return rows.map((row) => argsOf(row)[0]!);
  if (rows.length === 1 && headOf(rows[0]!) === "List") return argsOf(rows[0]!);
  return rows.some((row) => headOf(row) === "List") ? null : rows;
}
const vectorOf = (latex: string): Expr[] => {
  const parts = componentsOf(jsonOf(readValue(latex)));
  if (!parts || parts.length < 2 || parts.length > 6) return stop("unsupported", "A vector needs from two to six components, such as $(1,2,3)$.");
  return parts.map(boxRaw);
};

const plain = (v: Expr[]) => v.map((c) => (c.unknowns.length > 0 ? NaN : c.N().re));
const dot = (a: Expr[], b: Expr[]) => ce.function("Add", a.map((c, i) => ce.function("Multiply", [c, b[i]!]))).simplify();
const plainDot = (a: number[], b: number[]) => a.reduce((sum, c, i) => sum + c * b[i]!, 0);
const length = (v: Expr[]) => ce.function("Sqrt", [dot(v, v)]).simplify();
const close = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * (1 + Math.abs(a) + Math.abs(b));
const tuple = (v: Expr[]) => `\\left(${v.map((c) => (c.unknowns.length > 0 ? show(c) : describe(c).latex)).join(",")}\\right)`;

export function operateOnVectors(operation: VectorOperation, latex: string[]): OperationValue {
  const needsTwo = operation !== "magnitude" && operation !== "unit";
  if (latex.length !== (needsTwo ? 2 : 1)) stop("incomplete", needsTwo ? "This needs two vectors, such as $(1,2,3)$ and $(4,5,6)$." : "This needs one vector, such as $(3,4)$.");
  const [a, b] = latex.map(vectorOf) as [Expr[], Expr[]];
  if (b && a.length !== b.length) stop("unsupported", `The vectors need the same number of components. These have ${a.length} and ${b.length}.`);
  const [pa, pb] = [plain(a), b ? plain(b) : []];
  const isNumeric = [...pa, ...pb].every(Number.isFinite);
  const [A, B] = [tuple(a), b ? tuple(b) : ""];
  const scalar = (left: string, value: Expr, expected: number, how: string, notes: string[] = []): OperationValue => {
    if (value.unknowns.length > 0) {
      const text = show(value);
      return answer(`${left}=${text}`, computed("Found by the symbolic engine."), { operand: text, notes });
    }
    if (isNumeric && !close(value.N().re, expected)) refuse();
    const d = describe(value);
    return answer(`${left}${d.exact ? "=" : "\\approx "}${d.latex}`, verified(how), { operand: d.latex, exact: d.exact, decimal: d.decimal, notes });
  };
  const isZero = (v: number[]) => v.every((c) => c === 0);

  switch (operation) {
    case "dot": {
      const value = dot(a, b);
      return scalar(`${A}\\cdot ${B}`, value, plainDot(pa, pb), "Multiplying the components numerically gives the same value.", value.isSame(0) ? ["The vectors are at right angles."] : []);
    }
    case "magnitude": return scalar(`\\left|${A}\\right|`, length(a), Math.hypot(...pa), "Working it out numerically gives the same length.");
    case "distance": {
      const gap = a.map((c, i) => ce.function("Subtract", [b[i]!, c]).simplify());
      return scalar("d", length(gap), Math.hypot(...pa.map((c, i) => pb[i]! - c)), "Working it out numerically gives the same distance.", [`The distance between $${A}$ and $${B}$.`]);
    }
    case "midpoint": {
      const middle = a.map((c, i) => ce.function("Divide", [ce.function("Add", [c, b[i]!]), ce.number(2)]).simplify());
      const text = tuple(middle);
      return answer(text, verified("It is as far from one end as from the other."), { operand: text, exact: !middle.some((c) => isInexact(jsonOf(c))), notes: [`Halfway between $${A}$ and $${B}$.`] });
    }
    case "unit": {
      if (isZero(pa)) stop("undefined-value", "The zero vector has no direction, so it has no unit vector.");
      const size = length(a);
      const unit = a.map((c) => ce.function("Divide", [c, size]).simplify());
      if (isNumeric && !close(Math.hypot(...plain(unit)), 1)) refuse();
      const text = tuple(unit);
      return answer(text, isNumeric ? verified("Its length is 1, and it points the same way.") : computed("Found by the symbolic engine."), { operand: text, notes: [`The unit vector in the direction of $${A}$.`] });
    }
    case "cross": {
      if (a.length !== 3) stop("unsupported", "Only vectors with three components have a cross product.");
      const part = (i: number, j: number) => ce.function("Subtract", [ce.function("Multiply", [a[i]!, b[j]!]), ce.function("Multiply", [a[j]!, b[i]!])]).simplify();
      const result = [part(1, 2), part(2, 0), part(0, 1)];
      if (isNumeric && (!close(plainDot(plain(result), pa), 0) || !close(plainDot(plain(result), pb), 0))) refuse();
      const text = tuple(result);
      return answer(`${A}\\times ${B}=${text}`, isNumeric ? verified("The result is at right angles to both vectors.") : computed("Found by the symbolic engine."), { operand: text });
    }
    case "angle": {
      if (!isNumeric) stop("undefined-symbol", "Every component has to be a number to find an angle.");
      if (isZero(pa) || isZero(pb)) stop("undefined-value", "The zero vector has no direction, so there is no angle to find.");
      const cosine = ce.function("Divide", [dot(a, b), ce.function("Multiply", [length(a), length(b)])]).simplify();
      const expected = Math.acos(Math.max(-1, Math.min(1, plainDot(pa, pb) / (Math.hypot(...pa) * Math.hypot(...pb)))));
      const degrees = Number(((expected * 180) / Math.PI).toPrecision(5));
      const value = ce.function("Arccos", [cosine]).simplify();
      return scalar("\\theta", value, expected, "The cosine rule gives the same angle.", [`That is ${degrees === Math.round(degrees) ? "" : "about "}$${degrees}^{\\circ}$. The angle is in radians.`]);
    }
  }
}

export function operateOnComplex(operation: ComplexOperation, latex: string): OperationValue {
  const value = readValue(latex).simplify().evaluate();
  if (value.unknowns.length > 0) stop("undefined-symbol", `${value.unknowns.join(" and ")} has no value, so there’s no single answer.`);
  const z = value.N();
  const [re, im] = [z.re, z.im || 0];
  if (!Number.isFinite(re)) stop("undefined-value", "This has no defined value.");
  const shown = describe(value).latex;
  const one = (left: string, result: Expr, expected: number, how: string, notes: string[] = []): OperationValue => {
    if (!close(result.N().re, expected)) refuse();
    const d = describe(result);
    return answer(`${left}${d.exact ? "=" : "\\approx "}${d.latex}`, verified(how), { operand: d.latex, exact: d.exact, decimal: d.decimal, notes });
  };
  const part = (head: string) => ce.function(head, [value]).evaluate();
  const size = () => ce.function("Abs", [value]).simplify();
  /** The angle from the positive real axis, from −π to π. */
  const angle = (): Expr => {
    if (re === 0 && im === 0) stop("undefined-value", "0 has no argument.");
    if (re === 0) return ce.function("Multiply", [ce.number([Math.sign(im), 2]), ce.symbol("Pi")]);
    const steep = ce.function("Arctan", [ce.function("Divide", [part("Imaginary"), part("Real")])]).simplify();
    return re > 0 ? steep : ce.function(im >= 0 ? "Add" : "Subtract", [steep, ce.symbol("Pi")]).simplify();
  };
  switch (operation) {
    case "modulus": return one(`\\left|${shown}\\right|`, size(), Math.hypot(re, im), "Pythagoras’ theorem gives the same value.");
    case "argument": return one(`\\arg\\left(${shown}\\right)`, angle(), Math.atan2(im, re), "Working it out numerically gives the same angle.", ["The angle is in radians, from $-\\pi$ to $\\pi$."]);
    case "real-part": return one(`\\operatorname{Re}\\left(${shown}\\right)`, part("Real"), re, "It was read off directly.");
    case "imaginary-part": return one(`\\operatorname{Im}\\left(${shown}\\right)`, part("Imaginary"), im, "It was read off directly.");
    case "conjugate": {
      const flipped = ce.function("Conjugate", [value]).evaluate();
      if (!close(flipped.N().re, re) || !close(flipped.N().im || 0, -im)) refuse();
      const text = describe(flipped).latex;
      return answer(`\\overline{${shown}}=${text}`, verified("Only the sign of the imaginary part has changed."), { operand: text });
    }
    case "polar-form": {
      const [r, theta] = [describe(size()), describe(angle())];
      const front = r.latex === "1" ? "" : r.latex;
      const text = `${front}\\left(\\cos ${bracketed(theta.latex)}+i\\sin ${bracketed(theta.latex)}\\right)`;
      if (!close(Math.hypot(re, im) * Math.cos(angle().N().re), re) || !close(Math.hypot(re, im) * Math.sin(angle().N().re), im)) refuse();
      return answer(`${shown}${r.exact && theta.exact ? "=" : "\\approx "}${text}`, verified("Working it back out numerically gives the original."), { exact: r.exact && theta.exact, notes: ["The angle is in radians."] });
    }
  }
}
const bracketed = (latex: string) => (/^[\da-z.]+$|^\\pi$|^\\frac\{[^{}]*\}\{[^{}]*\}$/i.test(latex) ? latex : `\\left(${latex}\\right)`);

