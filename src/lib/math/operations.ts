import { answer, describe, pointLatex, show, type Described } from "./answer";
import { compareFunctions } from "./compare";
import { compile } from "./compile";
import { concavity, continuity, inflections } from "./curvature";
import { box, ce, isInexact, limited, OperationError, stop, toLatex, type Expr } from "./engine";
import { formatDecimal } from "./evaluate";
import {
  asymptotesOf, covers, derivativeOf, domainOf, limitAt, only, rangeOf, setLatex, singularitiesOf, stationaryPoints, symmetryOf, trendsOf, type Domain,
} from "./functions";
import { solveInequality } from "./inequality";
import { solveSystem } from "./linear";
import { headOf, someNode } from "./mathjson";
import { operateOnMatrices } from "./matrix";
import { extreme } from "./extremes";
import { moveCurve } from "./moves";
import { compareAt, computed, hasCorner, numeric, orderedNames, quadrature, sameEverywhere, slopeOf, verified, type RealFunction } from "./numeric";
import type { Operation, OperationResult, OperationValue, ResultPart } from "./operation-types";
import { operateOnPolynomial } from "./polynomials";
import { present } from "./present";
import { probability } from "./probability";
import { measureData } from "./statistics";
import { derivativeSteps } from "./steps";
import { jsonOf, nameLatex, readSubject, readValue, variableOf, type Subject } from "./subject";
import { operateOnComplex, operateOnVectors } from "./vectors";
import { condensed, realZeros, symbolicSolutions, turns, type Zeros } from "./zeros";

/**
 * Every operation follows the same course: read the LaTeX, let the engine work
 * out an answer, test the answer by a second method, and refuse to give one
 * that fails its test.
 */
const LONGEST_ANSWER = 1200;

export function operate(operation: Operation): OperationResult {
  ce.angularUnit = "rad";
  try {
    const outcome = limited(() => run(operation));
    if ("status" in outcome) return outcome;
    if (outcome.latex.length > LONGEST_ANSWER) stop("unsupported", "The answer is too long to be of use.");
    return { status: "done", value: outcome };
  } catch (error) {
    if (error instanceof OperationError) return { status: "issue", issue: error.issue };
    throw error;
  }
}

function run(o: Operation): OperationValue {
  switch (o.op) {
    case "transform": return o.into === "completed-square" ? completeSquare(o.expression) : transform(o.expression, o.into);
    case "substitute": return substitute(o.expression, o.values);
    case "solve": return solve(o.equations, o.variables);
    case "differentiate": return differentiate(o.expression, o.variable, o.order, o.at);
    case "derivative_steps": return explainDerivative(o.expression, o.variable);
    case "tangent": return tangent(o.expression, o.variable, o.at, o.isNormal);
    case "integrate": return integrate(o.expression, o.variable, o.from, o.to);
    case "limit": return limit(o.expression, o.variable, o.approaches, o.side);
    case "analyse": return analyse(o.expression, o.variable, o.aspect);
    case "compare": return compareFunctions(o.first, o.second, o.variable);
    case "table": return table(o);
    case "matrix": return operateOnMatrices(o.operation, o.matrices);
    case "polynomial": return operateOnPolynomial(o.operation, o.expression, o.by, o.variable, o.power);
    case "statistics": return measureData(o.measure, o.data);
    case "probability": return probability(o.distribution, o.range);
    case "vector": return operateOnVectors(o.operation, o.vectors);
    case "complex": return operateOnComplex(o.operation, o.value);
    case "extreme": return extreme(o.expression, o.variable, o.wants, o.from, o.to);
    case "move_curve": return moveCurve(o.expression, o.variable, o.move);
    case "present": return present(o.lines, o.style);
  }
}

const refuse = () => stop("unsupported", "MathLab worked out an answer, but it failed a numerical check, so it isn’t shown.");

/** The expression as it was written, as a plain function. */
export function original(subject: Subject, names: string[]): RealFunction {
  try {
    return compile(subject.raw, names);
  } catch {
    return numeric(subject.body, names);
  }
}

const relation = (d: Described) => (d.exact ? "=" : "\\approx");
export const usesAngles = (json: Expr) => someNode(jsonOf(json), (n) => /^(Sin|Cos|Tan|Sec|Csc|Cot)$/.test(headOf(n) ?? ""));
export const RADIANS = "Angles are in radians.";

/** Says so when an answer has a wider domain than what it came from. */
function domainNotes(subject: Subject, result: Expr, variable: string): string[] {
  try {
    const before = domainOf(subject, variable);
    const after = domainOf({ ...subject, body: result, raw: jsonOf(result) }, variable);
    if (before.repeating || after.repeating) return [];
    const ends = [before, after].flatMap((d) => d.intervals.flatMap((i) => [i.low, i.high])).flatMap((p) => (p ? [p.value] : []));
    const tries = [...ends, ...ends.flatMap((x) => [x - 1e-3, x + 1e-3])];
    if (!tries.some((x) => covers(x, after) && !covers(x, before))) return [];
    return [`This holds only where the original is defined: $${domainLatex(before, variable)}$.`];
  } catch (error) {
    if (error instanceof OperationError) return [];
    throw error;
  }
}

// --------------------------------------------------------------- algebra

const TRANSFORMS = {
  simplified: (e: Expr) => e.simplify(),
  expanded: (e: Expr) => ce.function("Expand", [e]).evaluate(),
  factorised: (e: Expr) => tidyFactors(ce.function("Factor", [e]).evaluate()),
} as const;

/** Clears fractions inside linear factors, so 6(x − 2/3)(x + 3/2) reads (3x − 2)(2x + 3). */
function tidyFactors(expr: Expr): Expr {
  const json = jsonOf(expr);
  if (!Array.isArray(json) || json[0] !== "Multiply") return expr;
  let constant = 1;
  const factors: Expr[] = [];
  for (const part of json.slice(1)) {
    if (typeof part === "number" && Number.isInteger(part)) constant *= part;
    else factors.push(box(part));
  }
  const cleared = factors.map((factor) => {
    const coefficients = factor.unknowns.length === 1 ? factor.polynomialCoefficients(factor.unknowns[0]!) : null;
    if (!coefficients || coefficients.every((c) => Number.isInteger(c.N().re))) return factor;
    for (let q = 2; q <= Math.abs(constant); q += 1) {
      if (constant % q !== 0) continue;
      const scaled = coefficients.map((c) => c.N().re * q);
      if (!scaled.every((c) => Math.abs(c - Math.round(c)) < 1e-9)) continue;
      constant /= q;
      return ce.function("Expand", [ce.function("Multiply", [ce.number(q), factor])]).evaluate();
    }
    return factor;
  });
  return ce.function("Multiply", constant === 1 ? cleared : [ce.number(constant), ...cleared]);
}

function transform(latex: string, into: keyof typeof TRANSFORMS): OperationValue {
  const subject = readSubject(latex);
  const change = TRANSFORMS[into];
  if (subject.sides) {
    const sides = subject.sides.map((side) => {
      const result = change(side);
      if (sameEverywhere(side, result) === "differ") refuse();
      return show(result);
    });
    return answer(sides.join("="), verified("Each side matches the original at 12 sample points."), { operand: sides.join("=") });
  }
  const names = orderedNames([subject.body], subject.variable ?? undefined);
  const result = change(subject.body);
  const agreement = compareAt(original(subject, names), numeric(result, names), names.length);
  const constant = subject.body.unknowns.length === 0;
  if (agreement === "differ") refuse();
  const text = show(result);
  const name = subject.variable && nameLatex(subject.name, subject.variable);
  const notes = into === "simplified" && subject.variable && !constant ? domainNotes(subject, result, subject.variable) : [];
  if (text === toLatex(subject.body) && into !== "simplified") notes.push(`It was already ${into}, or can’t be ${into} further.`);
  const line = name ? `${name}=${text}` : text;
  return answer(line, agreement === "agree" ? verified("The result matches the original at 12 sample points.") : computed("Found by the symbolic engine."), {
    operand: line,
    exact: !isInexact(jsonOf(result)),
    notes,
  });
}

/** a(x + p)² + q, for anything quadratic in one of its letters. An equation keeps 0 on its right. */
function completeSquare(latex: string): OperationValue {
  const subject = readSubject(latex);
  const body = TRANSFORMS.expanded(subject.body);
  const { unknowns } = body;
  const inPowersOf = (letter: string) => {
    const coefficients = body.polynomialCoefficients(letter);
    return coefficients?.length === 3 && coefficients.every((c) => !c.unknowns.includes(letter)) ? coefficients : null;
  };
  const variable = [subject.variable, "x", ...unknowns].find((v) => v !== null && unknowns.includes(v) && inPowersOf(v));
  if (!variable) return stop("unsupported", "Only a quadratic, such as $x^2+6x+5$, has a square to complete.");
  const [a, b, c] = inPowersOf(variable) as [Expr, Expr, Expr];
  const inside = ce.function("Divide", [b, ce.function("Multiply", [ce.number(2), a])]).simplify();
  const outside = ce.function("Subtract", [c, ce.function("Multiply", [a, ce.function("Square", [inside])])]).simplify();
  const letter = toLatex(ce.symbol(variable));
  const square = inside.isSame(0) ? `${letter}^2` : `\\left(${letter}${signed(inside)}\\right)^2`;
  const text = `${times(a, square)}${outside.isSame(0) ? "" : signed(outside)}`;
  const names = orderedNames([subject.body], variable);
  if (compareAt(numeric(subject.body, names), numeric(readValue(text), names), names.length) !== "agree") refuse();
  const name = subject.variable && nameLatex(subject.name, subject.variable);
  const line = subject.sides ? `${text}=0` : name ? `${name}=${text}` : text;
  return answer(line, verified("The result matches the original at 12 sample points."), { operand: line, exact: !isInexact(jsonOf(inside)) && !isInexact(jsonOf(outside)) });
}
/** With its sign in front, to follow something else. */
const signed = (expr: Expr): string => {
  const text = show(expr);
  return text.startsWith("-") ? text : `+${text}`;
};
/** A number in front of something, left out when it is 1. */
const times = (factor: Expr, what: string): string => {
  if (factor.isSame(1)) return what;
  if (factor.isSame(-1)) return `-${what}`;
  const text = grouped(factor);
  // \pi x, where running them together would make another command.
  return `${text}${/\\[a-zA-Z]+$/.test(text) && /^[a-zA-Z]/.test(what) ? " " : ""}${what}`;
};

function substitute(latex: string, values: { symbol: string; value: string }[]): OperationValue {
  const subject = readSubject(latex);
  if (values.length === 0) stop("incomplete", "No values were given to substitute.");
  const replacements: Record<string, Expr> = {};
  for (const { symbol, value } of values) {
    const letter = symbol.trim();
    const known = subject.body.unknowns.includes(letter) || letter === subject.variable;
    if (!known) stop("undefined-symbol", `${letter} doesn’t appear in this expression.`);
    replacements[letter] = readValue(value);
  }
  const put = (e: Expr) => e.subs(replacements);
  if (subject.sides) {
    const sides = subject.sides.map((side) => show(put(side).simplify()));
    return answer(sides.join("="), computed("Substituted into each side."), { operand: sides.join("=") });
  }
  const result = put(subject.body).simplify();
  const inputs = Object.entries(replacements);
  const only = inputs[0]!;
  const name = inputs.length === 1 && only[0] === subject.variable && subject.name && subject.name.letter !== "y"
    ? nameLatex(subject.name, toLatex(only[1])) : null;
  const left = name ?? (subject.name?.letter === "y" ? "y" : null);

  if (result.unknowns.length > 0) {
    const text = show(result);
    return answer(left ? `${left}=${text}` : text, computed("Substituted and simplified by the symbolic engine."), { operand: text });
  }
  const names = Object.keys(replacements);
  const direct = original(subject, names)(...names.map((n) => replacements[n]!.N().re));
  const d = describe(result);
  const settled = result.N();
  if (Number.isNaN(direct) && Math.abs(settled.im) < 1e-12 && names.every((n) => replacements[n]!.N().im === 0)) {
    return stop("undefined-value", "The expression isn’t defined at this value.");
  }
  if (Number.isFinite(direct) && Math.abs(direct - settled.re) > 1e-7 * (1 + Math.abs(direct))) refuse();
  return answer(left ? `${left}${relation(d)}${d.latex}` : d.latex, Number.isFinite(direct) ? verified("A direct numerical evaluation gives the same value.") : computed("Found by the symbolic engine."), {
    operand: d.latex, exact: d.exact, decimal: d.decimal, notes: usesAngles(subject.body) ? [RADIANS] : [],
  });
}

// --------------------------------------------------------------- solving

function solve(equations: string[], variables: string[]): OperationValue {
  if (equations.length === 0) stop("incomplete", "There is no equation to solve.");
  if (equations.length > 1 || variables.length > 1) return solveSystem(equations, variables);
  const inequality = solveInequality(equations[0]!, variables[0] ?? null);
  if (inequality) return inequality;
  const subject = readSubject(equations[0]!);
  const notes: string[] = [];
  let { body } = subject;
  let { raw } = subject;
  if (subject.name?.letter === "y" && subject.name.primes === 0) {
    // y = … is an equation between two letters when solving for either.
    body = ce.function("Subtract", [ce.symbol("y"), body]);
    raw = ["Subtract", "y", raw];
    if (variables.length === 0) stop("undefined-symbol", "This has two letters. Say which one to solve for.");
  } else if (subject.kind !== "equation") {
    notes.push(subject.name ? `Solved $${nameLatex(subject.name, subject.variable ?? "x")}=0$.` : "There was no equals sign, so this was solved as equal to 0.");
  }
  const variable = variables[0] ?? variableOf(subject, null);
  if (!body.unknowns.includes(variable) && body.unknowns.length > 0) stop("undefined-symbol", `${variable} doesn’t appear in this equation.`);
  if (body.unknowns.length > 1) return rearrange(body, variable, notes);

  const zeros = realZeros(body, variable);
  if (zeros.everywhere) {
    return answer(`${variable}\\in\\mathbb{R}`, verified("Both sides agree at 12 sample points and their difference simplifies to 0."), {
      notes: [...notes, "Both sides are equal for every value at which they are defined."],
    });
  }
  // The engine may have cancelled a factor that the equation as written divides by.
  const f = original({ ...subject, body, raw }, [variable]);
  const points = zeros.points.filter((p) => Number.isFinite(f(p.value)) || Number.isFinite(f(p.value * (1 + 1e-12))));
  if (points.length < zeros.points.length) notes.push("A value that makes the equation undefined was left out.");
  if (points.length === 0) return withoutRealSolutions(variable, zeros, notes);
  return answerWithValues(variable, { ...zeros, points }, notes);
}

function answerWithValues(variable: string, zeros: Zeros, notes: string[]): OperationValue {
  const { points: shown, period } = zeros.period ? condensed(zeros.points, zeros.period) : zeros;
  const turn = period ? turns(period) : "";
  const parts: ResultPart[] = shown.map((p) => ({
    latex: zeros.period
      ? `${variable}=${p.latex === "0" ? turn : `${p.latex}+${turn}`}`
      : `${variable}${p.exact ? "=" : "\\approx"}${p.latex}`,
    label: null,
  }));
  if (zeros.period) notes.push("Here $n$ is any integer.");
  if (zeros.coverage === "searched") notes.push(coverageNote("solutions"));
  if (zeros.complex.length > 0) notes.push(`There ${zeros.complex.length === 1 ? "is also 1 solution that is" : `are also ${zeros.complex.length} solutions that are`} not real.`);
  const [single] = zeros.points;
  const alone = zeros.points.length === 1 && !zeros.period;
  return answer(parts.map((p) => p.latex).join(",\\quad "), verified("Each solution was put back into the equation."), {
    parts,
    operand: alone ? parts[0]!.latex : null,
    exact: zeros.points.every((p) => p.exact),
    decimal: alone && single!.exact ? decimalOf(single!.value, single!.latex) : null,
    notes,
  });
}

const decimalOf = (value: number, exact: string): string | null => {
  const text = formatDecimal(String(value), 7)?.latex ?? null;
  return text === exact ? null : text;
};
const coverageNote = (things: string) =>
  `The search for ${things} was numerical and covered −1000 to 1000, so it isn’t a proof that none were missed.`;

function withoutRealSolutions(variable: string, zeros: Zeros, notes: string[]): OperationValue {
  if (zeros.complex.length > 0) {
    const parts = zeros.complex.map((s) => ({ latex: `${variable}=${describe(s).latex}`, label: "not real" }));
    return answer(parts.map((p) => p.latex).join(",\\quad "), computed("Found by the symbolic engine."), {
      parts, notes: [...notes, "There are no real solutions."], exact: zeros.complex.every((s) => describe(s).exact),
    });
  }
  if (zeros.coverage === "all") {
    return answer("\\text{No real solutions}", verified("The engine found none, and nor did a numerical search."), { notes });
  }
  return answer("\\text{No real solutions found}", computed("The engine and a numerical search both found none."), { notes: [...notes, coverageNote("solutions")] });
}

function rearrange(body: Expr, variable: string, notes: string[]): OperationValue {
  const names = orderedNames([body], variable);
  const f = numeric(body, names);
  const kept = symbolicSolutions(body, variable).flatMap((solution) => {
    const g = numeric(solution, names);
    // Put back in, the solution must make the equation true wherever it is real.
    const agreement = compareAt((...v) => f(g(...v), ...v.slice(1)), (...v) => (Number.isFinite(g(...v)) ? 0 : NaN), names.length, 1e-7);
    const varied = names.slice(1).map((_, i) => [NaN, ...names.slice(1).map((__, j) => 0.6 + 1.7 * ((i + 2 * j) % 3))]);
    const elsewhere = varied.every((v) => { const y = f(g(...v), ...v.slice(1)); return Number.isNaN(y) || Math.abs(y) < 1e-6; });
    return agreement === "differ" || !elsewhere ? [] : [{ solution, sure: agreement === "agree" }];
  });
  if (kept.length === 0) return stop("unsupported", `MathLab can’t rearrange this for ${variable}.`);
  const parts = kept.map(({ solution }) => ({ latex: `${variable}=${show(solution.simplify())}`, label: null }));
  return answer(parts.map((p) => p.latex).join(",\\quad "), kept.every((k) => k.sure) ? verified("Each solution was put back into the equation at sample values.") : computed("Found by the symbolic engine."), {
    parts, operand: parts.length === 1 ? parts[0]!.latex : null,
    notes: [...notes, "This assumes the letters take values for which it is defined."],
  });
}

// -------------------------------------------------------------- calculus

function differentiate(latex: string, asked: string | null, order: number, at: string | null): OperationValue {
  const subject = readSubject(latex);
  if (subject.kind === "equation") return implicitly(subject, asked, order, at);
  const variable = variableOf(subject, asked);
  if (!Number.isInteger(order) || order < 1 || order > 6) stop("unsupported", "MathLab finds derivatives up to the sixth.");
  const names = orderedNames([subject.body], variable);
  let result = subject.body;
  let previous = subject.body;
  let agreement: "agree" | "differ" | "unknown" = "agree";
  for (let i = 0; i < order; i += 1) {
    const next = derivativeOf(result, variable);
    const f = i === 0 ? original(subject, names) : numeric(result, names);
    const step = compareAt(slopeOf(f), numeric(next, names), names.length, 1e-5);
    if (step === "differ") refuse();
    if (step === "unknown") agreement = "unknown";
    previous = result;
    result = next;
  }
  const check = agreement === "agree" ? verified("The slope measured numerically matches at 12 sample points.") : computed("Found by the symbolic engine.");
  const name = nameLatex(subject.name, variable, order);
  const d = order === 1 ? `\\frac{d}{d${variable}}` : `\\frac{d^{${order}}}{d${variable}^{${order}}}`;
  const left = name ?? `${d}\\left(${toLatex(subject.body)}\\right)`;
  const text = show(result);

  if (at !== null) {
    const point = readValue(at);
    const x = point.N().re;
    const f = original(subject, names);
    if (point.unknowns.length === 0 && names.length === 1 && Number.isNaN(f(x))) stop("undefined-value", "The function isn’t defined at this value, so it has no derivative there.");
    const value = result.subs({ [variable]: point });
    if (value.unknowns.length === 0 && !Number.isFinite(value.N().re)) stop("undefined-value", "The function has no derivative at this value.");
    if (value.unknowns.length === 0) {
      // The formula can give a value at a corner, as sgn(0) = 0 does for |x|.
      if (names.length === 1 && hasCorner(order === 1 ? f : numeric(previous, names), x)) {
        stop("undefined-value", order === 1 ? "The function has no single slope at this value." : "The function has no derivative of this order at this value.");
      }
      const v = describe(value);
      const there = subject.name && subject.name.letter !== "y" ? nameLatex(subject.name, toLatex(point), order)! : `\\left.${left}\\right|_{${variable}=${toLatex(point)}}`;
      return answer(`${there}${relation(v)}${v.latex}`, check, {
        operand: v.latex, exact: v.exact, decimal: v.decimal, notes: [`The derivative is $${left}=${text}$.`],
      });
    }
    const symbolic = show(value.simplify());
    return answer(`\\left.${left}\\right|_{${variable}=${toLatex(point)}}=${symbolic}`, check, { operand: symbolic });
  }
  const line = `${left}=${text}`;
  return answer(line, check, {
    operand: name ? line : text,
    exact: !isInexact(jsonOf(result)),
    notes: names.length === 1 ? [...cornerNotes(subject, result, variable), ...domainNotes(subject, result, variable)] : [`${names.slice(1).join(", ")} held constant.`],
  });
}

/** The line touching a curve at a point, or crossing it at right angles there. */
function tangent(latex: string, asked: string | null, at: string, isNormal: boolean): OperationValue {
  const subject = readSubject(latex);
  if (subject.kind === "equation") stop("unsupported", "MathLab finds these for a function, such as $y=x^2$, and not yet for a curve given by an equation.");
  const variable = variableOf(subject, asked);
  only(subject.body, variable);
  const point = readValue(at);
  if (point.unknowns.length > 0) stop("undefined-symbol", "The point has to be a number.");
  // This refuses a point where there is no slope, such as a corner.
  differentiate(latex, variable, 1, at);
  const put = (e: Expr) => e.subs({ [variable]: point }).simplify();
  const [slope, height] = [put(derivativeOf(subject.body, variable)), put(subject.body)];
  const [x, y, m] = [describe(point), describe(height), describe(slope)];
  const where = `$${pointLatex(x.latex, y.latex)}$, where the gradient is $${m.latex}$`;
  const notes = [isNormal ? `It crosses the curve at right angles at ${where}.` : `It touches the curve at ${where}.`, ...(usesAngles(subject.body) ? [RADIANS] : [])];
  if (isNormal && slope.isSame(0)) {
    return answer(`${variable}${relation(x)}${x.latex}`, verified("The curve is level at this point."), { operand: `${variable}=${x.latex}`, exact: x.exact, notes });
  }
  const along = isNormal ? ce.function("Divide", [ce.number(-1), slope]).simplify() : slope;
  const start = ce.function("Subtract", [height, ce.function("Multiply", [along, point])]).simplify();
  const f = original(subject, [variable]);
  const value = (e: Expr) => e.N().re;
  const isClose = (p: number, q: number, tolerance: number) => Math.abs(p - q) <= tolerance * (1 + Math.abs(p) + Math.abs(q));
  const meets = isClose(f(value(point)), value(along) * value(point) + value(start), 1e-8);
  if (!meets || !isClose(slopeOf(f)(value(point)), value(slope), 1e-5)) refuse();
  const [d, c] = [describe(along), describe(start)];
  const exact = d.exact && c.exact;
  const [steep, begins] = exact ? [along, start] : [readValue(d.latex), readValue(c.latex)];
  const line = steep.isSame(0) ? show(begins) : `${times(steep, variable)}${begins.isSame(0) ? "" : signed(begins)}`;
  return answer(`y${exact ? "=" : "\\approx "}${line}`, verified(`It passes through the point, and the slope of the curve measured there numerically ${isNormal ? "is at right angles to it" : "is the same"}.`), {
    operand: `y=${line}`, exact, notes,
  });
}

/** Values where the function exists but its derivative doesn't. */
function cornerNotes(subject: Subject, slope: Expr, variable: string): string[] {
  const f = original(subject, [variable]);
  const corners = singularitiesOf(slope, variable).filter((c) => hasCorner(f, c.value));
  return corners.length === 0 ? [] : [`There is no derivative at $${[...new Set(corners.map((c) => `${variable}=${c.latex}`))].join(",\\ ")}$.`];
}

/** dy/dx for a curve given by an equation in x and y. */
function implicitly(subject: Subject, asked: string | null, order: number, at: string | null): OperationValue {
  const { body } = subject;
  const variable = asked ?? "x";
  const [other, ...more] = body.unknowns.filter((n) => n !== variable);
  if (!body.unknowns.includes(variable) || !other || more.length > 0) {
    return stop("unsupported", "An equation can only be differentiated when it links two letters, such as x and y. To differentiate a function, use its formula.");
  }
  if (order !== 1 || at !== null) stop("unsupported", "MathLab finds only the first derivative of an equation like this, as a formula.");
  const [fx, fy] = [derivativeOf(body, variable), derivativeOf(body, other)];
  for (const [partial, first, second] of [[fx, variable, other], [fy, other, variable]] as const) {
    if (compareAt(slopeOf(numeric(body, [first, second])), numeric(partial, [first, second]), 2, 1e-5) === "differ") refuse();
  }
  const result = ce.function("Negate", [ce.function("Divide", [fx, fy])]).simplify();
  const text = show(result);
  return answer(`\\frac{d${other}}{d${variable}}=${text}`, verified("Both partial derivatives match slopes measured numerically."), {
    operand: text, notes: [`Found by differentiating both sides, treating $${other}$ as a function of $${variable}$. It holds where the denominator isn’t 0.`],
  });
}

function explainDerivative(latex: string, asked: string | null): OperationValue {
  const subject = readSubject(latex);
  const variable = variableOf(subject, asked);
  return { ...differentiate(latex, asked, 1, null), steps: derivativeSteps(subject, variable) };
}

const integralOf = (body: Expr, variable: string, limits: Expr[] = []) =>
  box(["Integrate", ["Function", jsonOf(body), variable], limits.length ? ["Limits", variable, ...limits.map(jsonOf)] : variable]).evaluate();
const unresolved = (e: Expr) => someNode(jsonOf(e), (n) => /^(Integrate|NIntegrate|Limit|D|Function)$/.test(headOf(n) ?? ""));

function integrate(latex: string, asked: string | null, from: string | null, to: string | null): OperationValue {
  const subject = readSubject(latex);
  if (subject.kind === "equation") stop("unsupported", "This is an equation. Integrate a function or an expression.");
  const variable = variableOf(subject, asked);
  if ((from === null) !== (to === null)) stop("incomplete", "A definite integral needs both a lower and an upper limit.");
  const { body } = subject;
  const names = orderedNames([body], variable);
  const integrand = grouped(body);
  if (from !== null && to !== null) return definite(subject, variable, integrand, readValue(from), readValue(to));

  const found = integralOf(body, variable).simplify();
  if (unresolved(found)) stop("unsupported", "MathLab couldn’t find a formula for this integral. It can still work out a definite integral numerically.");
  const slope = compareAt(slopeOf(numeric(found, names)), original(subject, names), names.length, 1e-5);
  if (slope === "differ") refuse();
  const text = show(found);
  return answer(`\\int ${integrand}\\,d${variable}=${text}+C`, slope === "agree" ? verified("The slope of the result, measured numerically, matches the integrand.") : computed("Found by the symbolic engine."), {
    operand: text, notes: ["$C$ is any constant."],
  });
}

/** In brackets only if it is a sum. */
const grouped = (expr: Expr): string =>
  /^(Add|Subtract|Negate)$/.test(headOf(jsonOf(expr)) ?? "") ? `\\left(${toLatex(expr)}\\right)` : toLatex(expr);

export function definite(subject: Subject, variable: string, integrand: string, a: Expr, b: Expr): OperationValue {
  const { body } = subject;
  const left = `\\int_{${toLatex(a)}}^{${toLatex(b)}}${integrand}\\,d${variable}`;
  const symbolicLimits = a.unknowns.length + b.unknowns.length > 0 || body.unknowns.some((n) => n !== variable);
  if (symbolicLimits) {
    const F = integralOf(body, variable).simplify();
    if (unresolved(F)) return stop("unsupported", "MathLab couldn’t find a formula for this integral.");
    const text = show(ce.function("Subtract", [F.subs({ [variable]: b }), F.subs({ [variable]: a })]).simplify());
    return answer(`${left}=${text}`, computed("Found from the antiderivative."), { operand: text, notes: ["This assumes the integrand is defined throughout the range."] });
  }
  const [low, high] = [a.N().re, b.N().re];
  if (Number.isNaN(low) || Number.isNaN(high)) stop("undefined-value", "The limits must be real numbers.");
  checkIntegrable(subject, variable, Math.min(low, high), Math.max(low, high));

  const measured = quadrature(original(subject, [variable]), low, high);
  const exact = integralOf(body, variable, [a, b]).simplify().evaluate();
  const value = exact.N();
  const known = !unresolved(exact) && Math.abs(value.im || 0) < 1e-12 && Number.isFinite(value.re);
  const agree = (v: number) => measured !== null && Math.abs(v - measured) <= 1e-6 * (1 + Math.abs(v));
  const notes = usesAngles(body) ? [RADIANS] : [];
  if (known && agree(value.re)) {
    const d = describe(exact);
    if (d.exact) {
      return answer(`${left}=${d.latex}`, verified("Numerical integration gives the same value."), { operand: d.latex, decimal: d.decimal, notes });
    }
  }
  if (measured === null) {
    return stop("undefined-value", "This integral doesn’t settle on a value. It may be infinite.");
  }
  const rounded = formatDecimal(String(measured), 7)!.latex;
  return answer(`${left}\\approx${rounded}`, computed("Found by numerical integration, refined until it stopped changing."), {
    operand: rounded, exact: false, notes: [...notes, "No exact form was found."],
  });
}

function checkIntegrable(subject: Subject, variable: string, low: number, high: number): void {
  let domain: Domain;
  try {
    domain = domainOf(subject, variable);
  } catch (error) {
    if (error instanceof OperationError) return;
    throw error;
  }
  const refuseAt = (where: string) =>
    stop("undefined-value", `The function isn’t defined for every value between the limits${where}, so MathLab won’t give this integral a value.`);
  if (domain.repeating) {
    const { points, period } = domain.repeating;
    for (const p of points) {
      const next = p.value + Math.ceil((low - p.value) / period.value + 1e-9) * period.value;
      if (next < high - 1e-9) refuseAt("");
    }
    return;
  }
  const covers = domain.intervals.some((i) => (i.low?.value ?? -Infinity) <= low + 1e-12 && (i.high?.value ?? Infinity) >= high - 1e-12);
  if (!covers) refuseAt(` (it needs $${domainLatex(domain, variable)}$)`);
}

function limit(latex: string, asked: string | null, approaches: string, side: "both" | "left" | "right"): OperationValue {
  const subject = readSubject(latex);
  if (subject.kind === "equation") stop("unsupported", "This is an equation. Take the limit of a function or an expression.");
  const variable = variableOf(subject, asked);
  only(subject.body, variable);
  const target = readValue(approaches);
  if (target.unknowns.length > 0) stop("undefined-symbol", "The value being approached must be a number or infinity.");
  const goal = target.N().re;
  const f = original(subject, [variable]);
  const check = verified("Values of the function close to the limit agree.");
  const operator = (mark = "") => `\\lim_{${variable}\\to ${toLatex(target)}${mark}}`;
  const quoted = subject.name ? nameLatex(subject.name, variable)! : grouped(subject.body);
  const line = (mark: string, d: Described) => `${operator(mark)}${quoted}${relation(d)}${d.latex}`;
  const settle = (mark: string, value: Expr | null, notes: string[] = []) => {
    if (!value) return stop("unsupported", "MathLab couldn’t establish this limit. It may not exist.");
    const d = describe(value);
    if (/infty/.test(d.latex)) notes.push("The values grow without bound, so there is no finite limit.");
    return answer(line(mark, d), check, { operand: d.latex, exact: d.exact, decimal: d.decimal, notes });
  };
  if (!Number.isFinite(goal)) return settle("", limitAt(subject.body, variable, target, "left"));
  if (side !== "both") return settle(side === "left" ? "^{-}" : "^{+}", limitAt(subject.body, variable, target, side));

  const [offLeft, offRight] = [f(goal - 1e-4), f(goal + 1e-4)].map(Number.isNaN);
  if (offLeft && offRight) stop("undefined-value", "The function isn’t defined near this value.");
  if (offLeft || offRight) {
    const from = offLeft ? "right" : "left";
    return settle(offLeft ? "^{+}" : "^{-}", limitAt(subject.body, variable, target, from), [`The function is only defined to the ${from} of this value, so this is a one-sided limit.`]);
  }
  const [l, r] = [limitAt(subject.body, variable, target, "left"), limitAt(subject.body, variable, target, "right")];
  if (!l || !r) return settle("", null);
  const [ln, rn] = [l.N().re, r.N().re];
  if (ln === rn || Math.abs(ln - rn) < 1e-9 * (1 + Math.abs(ln))) return settle("", r);
  const parts = [{ latex: line("^{-}", describe(l)), label: "from the left" }, { latex: line("^{+}", describe(r)), label: "from the right" }];
  return answer(parts.map((p) => p.latex).join(",\\quad "), check, { parts, notes: ["The two sides differ, so the limit doesn’t exist."] });
}

// ------------------------------------------------------ function analysis

export const domainLatex = (domain: Domain, variable: string): string =>
  domain.repeating
    ? domain.repeating.points.map((p) => `${variable}\\neq ${p.latex === "0" ? "" : `${p.latex}+`}${turns(domain.repeating!.period)}`).join(",\\quad ")
    : `${variable}\\in ${setLatex(domain.intervals)}`;

function analyse(latex: string, asked: string | null, aspect: Extract<Operation, { op: "analyse" }>["aspect"]): OperationValue {
  const subject = readSubject(latex);
  if (subject.kind === "equation") stop("unsupported", "This is an equation. Only a function of one variable can be analysed.");
  const variable = variableOf(subject, asked);
  only(subject.body, variable);
  const { body } = subject;
  const name = nameLatex(subject.name, variable);
  const list = (parts: ResultPart[]) => parts.map((p) => p.latex).join(",\\quad ");

  switch (aspect) {
    case "inflections": return inflections(subject, variable);
    case "concavity": return concavity(subject, variable);
    case "continuity": return continuity(subject, variable);
    case "domain": {
      const domain = domainOf(subject, variable);
      const notes = domain.repeating ? ["Here $n$ is any integer."] : [];
      if (domain.searched) notes.push(coverageNote("boundaries"));
      return answer(domainLatex(domain, variable), verified("The formula was tried at 400 values on both sides of the boundaries."), { notes });
    }
    case "range": {
      const { intervals, searched } = rangeOf(subject, variable);
      return answer(`${name ?? "y"}\\in ${setLatex(intervals)}`, verified("Found from turning points and end behaviour. 1,500 sampled values all lie inside it."), {
        notes: searched ? [coverageNote("turning points")] : [],
        exact: intervals.every((i) => (i.low?.exact ?? true) && (i.high?.exact ?? true)),
      });
    }
    case "intercepts": {
      const f = original(subject, [variable]);
      const zeros = realZeros(body, variable);
      if (zeros.everywhere) return answer(`${name ?? "y"}=0`, verified("It is zero everywhere."), { notes: ["Every point of the graph is on the x-axis."] });
      const pattern = zeros.period ? condensed(zeros.points, zeros.period) : zeros;
      const crossings = pattern.points.filter((p) => Number.isFinite(f(p.value)));
      const parts: ResultPart[] = crossings.map((p) => ({ latex: pointLatex(p.latex, "0"), label: `${variable}-intercept` }));
      const notes: string[] = [];
      if (zeros.period && crossings.length > 0) notes.push(`These repeat every $${toLatex(pattern.period!.expr)}$.`);
      else if (zeros.coverage === "searched") notes.push(coverageNote("intercepts"));
      if (crossings.length === 0) notes.push(`It doesn’t meet the ${variable}-axis.`);
      let exact = crossings.every((p) => p.exact);
      if (Number.isFinite(f(0))) {
        const y = describe(body.subs({ [variable]: ce.number(0) }));
        exact &&= y.exact;
        if (!parts.some((p) => p.latex === pointLatex("0", "0"))) parts.push({ latex: pointLatex("0", y.latex), label: "y-intercept" });
        else notes.push("The origin is on both axes.");
      } else notes.push("It doesn’t meet the y-axis.");
      if (parts.length === 0) return answer("\\text{No intercepts}", verified("Searched symbolically and numerically."), { notes });
      return answer(list(parts), verified("Each point was put back into the function."), { parts, notes, exact });
    }
    case "stationary_points": {
      const s = stationaryPoints(body, variable);
      if (s.constant) return answer("\\text{Every point is stationary}", verified("The derivative is zero throughout."), { notes: ["The function is constant."] });
      const notes: string[] = [];
      if (s.period && s.points.length > 0) notes.push(`These repeat every $${toLatex(s.period.expr)}$.`);
      else if (s.coverage === "searched") notes.push(coverageNote("stationary points"));
      if (s.corners.length > 0) notes.push(`It has no derivative at $${s.corners.map((c) => `${variable}=${c.latex}`).join(",\\ ")}$, so that is not counted as stationary.`);
      if (s.points.length === 0) return answer("\\text{No stationary points}", verified("Searched symbolically and numerically."), { notes });
      const parts = s.points.map((p) => ({ latex: pointLatex(p.x.latex, p.y.latex), label: p.kind }));
      return answer(list(parts), verified("Each was classified from the sign of the slope on either side."), {
        parts, notes, exact: s.points.every((p) => p.x.exact && p.y.exact), operand: parts.length === 1 ? parts[0]!.latex : null,
      });
    }
    case "monotonicity": {
      const { trends, searched } = trendsOf(subject, variable);
      const parts = trends.map((t) => ({ latex: `${variable}\\in ${setLatex([t.interval])}`, label: t.direction }));
      return answer(parts.map((p) => `\\text{${p.label} on }${p.latex.replace(/^.*?\\in /, "")}`).join(",\\quad "), verified("The slope was measured inside each interval."), {
        parts, notes: searched ? [coverageNote("turning points")] : [],
      });
    }
    case "asymptotes": {
      const parts = asymptotesOf(subject, variable, "y").map((a) => ({ latex: a.latex, label: `${a.kind} asymptote` }));
      if (parts.length === 0) return answer("\\text{No asymptotes}", verified("Checked at each boundary of the domain and far from 0."));
      return answer(list(parts), verified("Values of the function close to each limit agree."), {
        parts, operand: parts.length === 1 ? parts[0]!.latex : null, notes: parts.some((p) => /\+?\d*n/.test(p.latex)) ? ["Here $n$ is any integer."] : [],
      });
    }
    case "symmetry": {
      const { kind, symbolic } = symmetryOf(body, variable);
      const f = subject.name?.letter === "y" || !subject.name ? "f" : subject.name.letter + "'".repeat(subject.name.primes);
      const [text, note] = {
        even: [`${f}(-${variable})=${f}(${variable})`, "The function is even: its graph is symmetrical about the y-axis."],
        odd: [`${f}(-${variable})=-${f}(${variable})`, "The function is odd: its graph has rotational symmetry about the origin."],
        neither: [`${f}(-${variable})\\neq\\pm ${f}(${variable})`, "The function is neither even nor odd."],
      }[kind];
      return answer(text!, symbolic ? verified("Confirmed by simplifying, and at 12 sample points.") : computed("Tested at 12 sample points only."), { notes: [note!] });
    }
  }
}

function table({ expressions, variable: asked, from, to, rows }: Extract<Operation, { op: "table" }>): OperationValue {
  if (expressions.length === 0 || expressions.length > 6) stop("unsupported", "A table can show from one to six expressions.");
  if (!Number.isInteger(rows) || rows < 2 || rows > 50) stop("unsupported", "A table can have from 2 to 50 rows.");
  if (!(Number.isFinite(from) && Number.isFinite(to) && from < to)) stop("syntax", "The table must run from a smaller value to a larger one.");
  const subjects = expressions.map(readSubject);
  if (subjects.some((s) => s.kind === "equation")) stop("unsupported", "This is an equation. A table needs functions or expressions.");
  const variable = asked ?? subjects.map((s) => s.variable).find((v) => v !== null) ?? "x";
  subjects.forEach((s) => only(s.body, variable));
  const functions = subjects.map((s) => original(s, [variable]));
  let rounded = false;
  const cell = (y: number): string => {
    if (!Number.isFinite(y)) return "\\text{undefined}";
    // Differences this far down are noise from the arithmetic, not lost digits.
    const clean = Number(y.toPrecision(13));
    const text = formatDecimal(String(Math.abs(clean) < 1e-13 ? 0 : clean), 7)!;
    if (text.relation === "≈") rounded = true;
    return text.latex;
  };
  const values = Array.from({ length: rows }, (_, i) => Number((from + ((to - from) * i) / (rows - 1)).toPrecision(15)));
  const body = values.map((x) => [cell(x), ...functions.map((f) => cell(f(x)))]);
  const columns = [variable, ...subjects.map((s) => nameLatex(s.name, s.variable ?? variable) ?? toLatex(s.body))];
  const formulas = subjects.map((s, i) => (s.name ? `${columns[i + 1]}=${toLatex(s.body)}` : toLatex(s.body)));
  return answer(formulas.join(",\\quad "), computed("Each value was worked out directly from the formula."), {
    table: { columns, rows: body }, exact: !rounded,
    notes: [...(rounded ? ["Values are rounded to 7 significant figures."] : []), ...(subjects.some((s) => usesAngles(s.body)) ? [RADIANS] : [])],
  });
}
