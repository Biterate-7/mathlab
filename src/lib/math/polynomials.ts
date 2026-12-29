import { answer, describe, show } from "./answer";
import { box, ce, isInexact, stop, toLatex, type Expr } from "./engine";
import { argsOf, headOf, someNode } from "./mathjson";
import { compareAt, numeric, orderedNames, verified } from "./numeric";
import type { OperationValue, PolynomialOperation } from "./operation-types";
import { jsonOf, nameLatex, readSubject, variableOf, type Subject } from "./subject";

/** Partial fractions, division, coefficients and degrees. */

const refuse = () => stop("unsupported", "MathLab worked out an answer, but it failed a numerical check, so it isn’t shown.");
const expanded = (e: Expr): Expr => ce.function("Expand", [e]).evaluate();

/** The coefficients, highest power first, with those of a product multiplied out. */
function coefficientsOf(expr: Expr, variable: string): Expr[] | null {
  const found = expanded(expr).polynomialCoefficients(variable);
  return found && found.every((c) => !c.unknowns.includes(variable)) ? [...found] : null;
}
const isPolynomial = (expr: Expr, variable: string) => coefficientsOf(expr, variable) !== null;

/** The top and bottom of a fraction, whether or not it was written as one. */
function fractionOf(subject: Subject): [Expr, Expr] {
  const json = jsonOf(subject.body);
  if (headOf(json) === "Divide") return argsOf(json).map(box) as [Expr, Expr];
  const together = ce.function("Together", [subject.body]).evaluate();
  const joined = jsonOf(together);
  return headOf(joined) === "Divide" ? (argsOf(joined).map(box) as [Expr, Expr]) : [subject.body, ce.number(1)];
}

export function partialFractions(latex: string, asked: string | null): OperationValue {
  const subject = readSubject(latex);
  if (subject.kind === "equation") stop("unsupported", "This is an equation. Partial fractions are for a fraction, such as $\\frac{1}{x(x+1)}$.");
  const variable = variableOf(subject, asked);
  const [top, bottom] = fractionOf(subject);
  if (!bottom.unknowns.includes(variable)) stop("unsupported", `There’s no $${variable}$ underneath, so there are no partial fractions.`);
  if (!isPolynomial(top, variable) || !isPolynomial(bottom, variable)) stop("unsupported", "MathLab splits a fraction of two polynomials, such as $\\frac{1}{x(x+1)}$, into partial fractions.");
  const result = box(["PartialFraction", ["Divide", jsonOf(top), jsonOf(bottom)], variable]).evaluate();
  if (someNode(jsonOf(result), (node) => headOf(node) === "PartialFraction")) stop("unsupported", "MathLab couldn’t split this into partial fractions.");
  const names = orderedNames([subject.body], variable);
  if (compareAt(numeric(subject.body, names), numeric(result, names), names.length) !== "agree") refuse();
  const text = show(result);
  const name = subject.variable && nameLatex(subject.name, subject.variable);
  const line = name ? `${name}=${text}` : text;
  const isSame = headOf(jsonOf(result)) !== "Add";
  return answer(line, verified("The result matches the original at 12 sample points."), {
    operand: line, exact: !isInexact(jsonOf(result)), notes: isSame ? ["Its denominator doesn’t split into simpler factors, so it is already a partial fraction."] : [],
  });
}

/** Divides one polynomial by another. */
export function divide(first: string, second: string | null, asked: string | null): OperationValue {
  const subject = readSubject(first);
  if (subject.kind === "equation") stop("unsupported", "This is an equation. Divide one polynomial by another.");
  const [top, bottom] = second === null ? fractionOf(subject) : [subject.body, readSubject(second).body];
  const letters = [...new Set([...top.unknowns, ...bottom.unknowns])];
  const variable = asked ?? subject.variable ?? letters[0] ?? "x";
  if (bottom.isSame(0)) stop("undefined-value", "Nothing can be divided by 0.");
  if (!bottom.unknowns.includes(variable)) stop("unsupported", `Say what to divide by, such as “divide x cubed minus one by x minus one”.`);
  if (letters.length > 1) stop("unsupported", `This has several letters (${letters.join(", ")}). MathLab divides polynomials in one letter.`);
  if (!isPolynomial(top, variable) || !isPolynomial(bottom, variable)) stop("unsupported", "Only polynomials, such as $x^3-1$, can be divided this way.");
  const work = (head: string) => box([head, jsonOf(expanded(top)), jsonOf(expanded(bottom)), variable]).evaluate();
  const [quotient, remainder] = [work("PolynomialQuotient"), work("PolynomialRemainder")];
  const back = ce.function("Add", [ce.function("Multiply", [quotient, bottom]), remainder]);
  if (compareAt(numeric(top, [variable]), numeric(back, [variable])) !== "agree") refuse();
  const [q, r] = [show(quotient), show(remainder)];
  const isExact = remainder.isSame(0);
  const left = `\\frac{${toLatex(top)}}{${toLatex(bottom)}}`;
  const over = isExact ? "" : r.startsWith("-") && headOf(jsonOf(remainder)) !== "Add" ? `-\\frac{${r.slice(1)}}{${toLatex(bottom)}}` : `+\\frac{${r}}{${toLatex(bottom)}}`;
  const whole = quotient.isSame(0) ? over.replace(/^\+/, "") : `${q}${over}`;
  return answer(`${left}=${whole}`, verified("Multiplying back and adding the remainder gives the original at 12 sample points."), {
    operand: whole, parts: [{ latex: q, label: "quotient" }, { latex: r, label: "remainder" }],
    notes: [isExact ? "It divides exactly, so the remainder is 0." : `The quotient is $${q}$ and the remainder is $${r}$.`],
  });
}

const ordinal = (power: number, letter: string) => (power === 0 ? "\\text{Constant term}" : `\\text{Coefficient of }${letter}${power === 1 ? "" : `^{${power}}`}`);

/** The number in front of one power, once everything is multiplied out. */
export function coefficient(latex: string, asked: string | null, power: number): OperationValue {
  const subject = readSubject(latex);
  const variable = variableOf(subject, asked);
  const coefficients = coefficientsOf(subject.body, variable);
  if (!coefficients) return stop("unsupported", "Only a polynomial, such as $(x+2)^5$, has coefficients to read off.");
  if (!Number.isInteger(power) || power < 0) stop("syntax", "The power has to be a whole number.");
  const degree = coefficients.length - 1;
  const names = orderedNames([subject.body], variable);
  const built = ce.function("Add", coefficients.map((c, i) => ce.function("Multiply", [c, ce.function("Power", [ce.symbol(variable), ce.number(degree - i)])])));
  if (compareAt(numeric(subject.body, names), numeric(built, names), names.length) !== "agree") refuse();
  const value = coefficients[degree - power] ?? ce.number(0);
  const text = value.unknowns.length > 0 ? show(value.simplify()) : describe(value).latex;
  return answer(`${ordinal(power, variable)}=${text}`, verified("Putting all the coefficients back together gives the original at 12 sample points."), {
    operand: text, notes: power > degree ? [`There is no such term, since the highest power of $${variable}$ is ${degree}.`] : [],
  });
}

export function degreeOf(latex: string, asked: string | null): OperationValue {
  const subject = readSubject(latex);
  const variable = variableOf(subject, asked);
  const coefficients = coefficientsOf(subject.body, variable);
  if (!coefficients) return stop("unsupported", "Only a polynomial, such as $x^3+2x$, has a degree.");
  const degree = coefficients.length - 1;
  const kind = ["constant", "linear", "quadratic", "cubic", "quartic", "quintic"][degree];
  return answer(`\\text{Degree}=${degree}`, verified("Every power was read off after multiplying out."), { operand: String(degree), notes: kind ? [`It is ${kind}.`] : [] });
}

export function operateOnPolynomial(operation: PolynomialOperation, expression: string, by: string | null, variable: string | null, power: number | null): OperationValue {
  switch (operation) {
    case "partial-fractions": return partialFractions(expression, variable);
    case "divide": return divide(expression, by, variable);
    case "coefficient": return coefficient(expression, variable, power ?? 1);
    case "degree": return degreeOf(expression, variable);
  }
}
