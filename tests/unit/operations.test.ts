import { describe, expect, it } from "vitest";
import { parseExpression } from "@/lib/math/evaluate";
import type { FunctionAspect, MatrixOperation, Operation, OperationValue } from "@/lib/math/operation-types";
import { operate } from "@/lib/math/operations";
import { createPlot } from "@/lib/math/plot";

const L = String.raw;

function value(operation: Operation): OperationValue {
  const result = operate(operation);
  if (result.status === "issue") throw new Error(result.issue.message);
  return result.value;
}
function problem(operation: Operation): string {
  const result = operate(operation);
  return result.status === "issue" ? result.issue.message : `no issue: ${result.value.latex}`;
}
const differentiate = (expression: string, { order = 1, at = null as string | null, variable = null as string | null } = {}): Operation => ({
  op: "differentiate", expression, variable, order, at,
});
const transform = (expression: string, into: "simplified" | "expanded" | "factorised"): Operation => ({ op: "transform", expression, into });
const solve = (equations: string | string[], ...variables: string[]): Operation => ({ op: "solve", equations: [equations].flat(), variables });
const integrate = (expression: string, from: string | null = null, to: string | null = null): Operation => ({ op: "integrate", expression, variable: null, from, to });
const limit = (expression: string, approaches: string, side: "both" | "left" | "right" = "both"): Operation => ({ op: "limit", expression, variable: null, approaches, side });
const analyse = (expression: string, aspect: FunctionAspect): Operation => ({ op: "analyse", expression, variable: null, aspect });
const compare = (first: string, second: string): Operation => ({ op: "compare", first, second, variable: null });
const matrix = (operation: MatrixOperation, ...matrices: string[]): Operation => ({ op: "matrix", operation, matrices });
const labelled = (v: OperationValue) => v.parts.map((p) => `${p.latex} ${p.label}`);

describe("algebra", () => {
  it.each([
    [L`\frac{x^2-1}{x-1}`, "simplified", "x+1"],
    [L`\sin^2x+\cos^2x`, "simplified", "1"],
    ["(x+1)^3", "expanded", "x^3+3x^2+3x+1"],
    ["f(x)=(x+2)(x-2)", "expanded", "f(x)=x^2-4"],
    ["6x^2+5x-6", "factorised", "(2x+3)(3x-2)"],
    ["2x^2-8", "factorised", "2(x-2)(x+2)"],
    ["x^3-6x^2+11x-6", "factorised", "(x-3)(x-2)(x-1)"],
    ["a^2-b^2", "factorised", "(a+b)(a-b)"],
  ] as const)("%s %s is %s", (expression, into, latex) => {
    const v = value(transform(expression, into));
    expect(v.latex).toBe(latex);
    expect(v.check.status).toBe("verified");
  });

  it("says when simplifying loses a restriction", () => {
    expect(value(transform(L`\frac{x^2-1}{x-1}`, "simplified")).notes.join()).toContain("only where the original is defined");
    expect(value(transform("2x+3x", "simplified")).notes).toEqual([]);
  });
  it("says when there is nothing to factorise", () => {
    expect(value(transform("x^2+1", "factorised")).notes.join()).toContain("can’t be factorised");
  });

  it.each([
    ["f(x)=x^2+1", "x", "3", "f(3)=10"],
    ["x^2+y", "x", "y+1", "y^2+3y+1"],
    [L`\sin x`, "x", L`\frac{\pi}{3}`, L`\frac{\sqrt{3}}{2}`],
    ["x^2", "x", "x=5", "25"],
  ])("puts into %s the value %s = %s", (expression, symbol, v, latex) => {
    expect(value({ op: "substitute", expression, values: [{ symbol, value: v }] }).latex).toBe(latex);
  });
  it("won’t substitute where the expression is undefined", () => {
    expect(problem({ op: "substitute", expression: L`\frac{1}{x}`, values: [{ symbol: "x", value: "0" }] })).toContain("no defined value");
    expect(problem({ op: "substitute", expression: L`\frac{x^2-1}{x-1}`, values: [{ symbol: "x", value: "1" }] })).toMatch(/defined/);
    expect(problem({ op: "substitute", expression: "x^2", values: [{ symbol: "t", value: "1" }] })).toContain("t doesn’t appear");
  });
});

describe("completing the square", () => {
  const complete = (expression: string): Operation => ({ op: "transform", expression, into: "completed-square" });
  it.each([
    ["x^2+6x+5", L`\left(x+3\right)^2-4`],
    ["x^2-4x+4", L`\left(x-2\right)^2`],
    ["x^2+9", "x^2+9"],
    ["2x^2+8x+1", L`2\left(x+2\right)^2-7`],
    ["-x^2+2x", L`-\left(x-1\right)^2+1`],
    ["x^2+x", L`\left(x+\frac{1}{2}\right)^2-\frac{1}{4}`],
    ["t^2+2t", L`\left(t+1\right)^2-1`],
    ["f(x)=x^2+2x", L`f(x)=\left(x+1\right)^2-1`],
    ["x^2+6x=7", L`\left(x+3\right)^2-16=0`],
  ])("%s", (expression, expected) => {
    const v = value(complete(expression));
    expect([v.latex, v.check.status]).toEqual([expected, "verified"]);
  });
  it.each(["x^3+1", "2x+1", L`\sin x`, "5"])("refuses %s", (expression) => {
    expect(problem(complete(expression))).toMatch(/quadratic/);
  });
});

describe("tangents and normals", () => {
  const line = (expression: string, at: string, isNormal = false): Operation => ({ op: "tangent", expression, variable: null, at, isNormal });
  it.each([
    ["x^2", "2", "y=4x-4", L`y=-\frac{1}{4}x+\frac{9}{2}`],
    ["y=x^3", "0", "y=0", "x=0"],
    [L`\sin x`, "0", "y=x", "y=-x"],
    ["e^x", "0", "y=x+1", "y=-x+1"],
    [L`\frac{1}{x}`, "1", "y=-x+2", "y=x"],
  ])("%s at %s", (expression, at, tangent, normal) => {
    for (const [isNormal, expected] of [[false, tangent], [true, normal]] as const) {
      const v = value(line(expression, at, isNormal));
      expect([v.latex, v.check.status]).toEqual([expected, "verified"]);
    }
  });
  it("refuses a corner, a gap and anything but a function", () => {
    expect(problem(line(L`\left|x\right|`, "0"))).toMatch(/slope|derivative/);
    expect(problem(line(L`\frac{1}{x}`, "0"))).toMatch(/defined|derivative/);
    expect(problem(line("x^2+y^2=1", "0"))).toMatch(/for a function/);
    expect(problem(line("x^2", "a"))).toMatch(/has to be a number/);
  });
});

describe("solving", () => {
  it.each([
    ["x^2-5x+6=0", L`x=2,\quad x=3`],
    ["x^2=2", L`x=-\sqrt{2},\quad x=\sqrt{2}`],
    [L`\frac{x^2-1}{x-1}=0`, "x=-1"],
    [L`\sqrt{x+3}=x+1`, "x=1"],
    [L`e^x=5`, L`x=\ln(5)`],
    [L`\sin x=0`, L`x=n\pi`],
    [L`\sin x=\frac12`, L`x=\frac{\pi}{6}+2n\pi,\quad x=\frac{5\pi}{6}+2n\pi`],
    [L`\tan x=1`, L`x=\frac{\pi}{4}+n\pi`],
    ["f(x)=x^2-4", L`x=-2,\quad x=2`],
  ])("solves %s", (equation, latex) => {
    const v = value(solve(equation));
    expect(v.latex).toBe(latex);
    expect(v.check.status).toBe("verified");
  });

  it("labels rounded solutions, and never claims a numerical search is a proof", () => {
    const v = value(solve(L`\cos x=x`));
    expect(v).toMatchObject({ latex: L`x\approx0.7390851`, exact: false });
    expect(v.notes.join()).toContain("isn’t a proof");
    expect(value(solve("x^3-3x-1=0")).parts).toHaveLength(3);
  });
  it("tells apart no solutions, every value, and no real solutions", () => {
    expect(value(solve("x=x+1")).latex).toContain("No real solutions");
    expect(value(solve("2x+3=x+x+3")).latex).toBe(L`x\in\mathbb{R}`);
    const complex = value(solve("x^2+1=0"));
    expect(complex.latex).toBe(L`x=i,\quad x=-i`);
    expect(complex.notes.join()).toContain("no real solutions");
  });
  it("rearranges a formula", () => {
    expect(value(solve("y=2x+3", "x")).latex).toBe(L`x=\frac{y}{2}-\frac{3}{2}`);
    expect(value(solve(L`A=\pi r^2`, "r")).parts).toHaveLength(2);
  });
  it("solves systems, and says when there is no single answer", () => {
    expect(value(solve(["x+y=3", "x-y=1"])).latex).toBe(L`x=2,\ y=1`);
    expect(value(solve(["y=x^2", "y=x+2"])).parts.map((p) => p.latex)).toEqual(["x=2", "y=4", "x=-1", "y=1"]);
    expect(value(solve(["x+y=3", "x+y=4"])).latex).toContain("No solution");
    expect(problem(solve(["x+y=3", "2x+2y=6"]))).toContain("infinitely many");
  });
  it("solves inequalities, and refuses those whose solutions never end", () => {
    expect(value(solve("2x>4")).latex).toBe("x>2");
    expect(problem(solve("\\sin x>0"))).toContain("repeat forever");
  });
});

describe("calculus", () => {
  it.each([
    ["f(x)=x^3-3x^2-9x+5", "f'(x)=3x^2-6x-9"],
    ["y=x^2", L`\frac{dy}{dx}=2x`],
    ["f'(x)=3x^2", "f''(x)=6x"],
    [L`g(t)=\sin(2t)`, L`g'(t)=2\cos(2t)`],
    [L`\frac{\sin x}{x}`, L`\frac{d}{dx}\left(\frac{\sin(x)}{x}\right)=\frac{x\cos(x)-\sin(x)}{x^2}`],
    ["ax^2+bx", L`\frac{d}{dx}\left(ax^2+bx\right)=2ax+b`],
    ["x^2+y^2=25", L`\frac{dy}{dx}=\frac{-x}{y}`],
  ])("differentiates %s", (expression, latex) => {
    const v = value(differentiate(expression));
    expect(v.latex).toBe(latex);
    expect(v.check.status).toBe("verified");
  });

  it("finds a derivative at a point only where there is one", () => {
    expect(value(differentiate("f(x)=x^3", { at: "2" })).latex).toBe("f'(2)=12");
    expect(value(differentiate("x|x|", { at: "0" })).operand).toBe("0");
    expect(problem(differentiate("|x|", { at: "0" }))).toContain("no single slope");
    expect(problem(differentiate(L`\sqrt{x}`, { at: "0" }))).toContain("no derivative");
    expect(problem(differentiate(L`\ln x`, { at: "-1" }))).toContain("isn’t defined");
    expect(problem(differentiate("x|x|", { order: 2, at: "0" }))).toContain("no derivative");
  });
  it("mentions corners and lost restrictions", () => {
    expect(value(differentiate("|x|")).notes.join()).toContain("no derivative at $x=0$");
    expect(value(differentiate(L`\ln x`)).notes.join()).toContain("only where the original is defined");
    expect(value(differentiate("x|x|")).notes).toEqual([]);
  });
  it("names the rule used at each step", () => {
    const rules = value({ op: "derivative_steps", expression: L`x^2\sin(3x)`, variable: null }).steps!.map((s) => s.rule.split(/[:,]/)[0]);
    expect(rules).toEqual(expect.arrayContaining(["Product rule", "Chain rule", "Power rule"]));
    const quotient = value({ op: "derivative_steps", expression: L`\frac{\sin x}{x}`, variable: null }).steps!;
    expect(quotient[0]).toEqual({ rule: expect.stringContaining("Quotient rule"), latex: L`u=\sin(x),\quad v=x,\quad u'=\cos(x),\quad v'=1` });
  });

  it.each([
    ["x^2", null, null, L`\int x^2\,dx=\frac{x^3}{3}+C`],
    [L`\frac1x`, null, null, L`\int \frac{1}{x}\,dx=\ln(\left|x\right|)+C`],
    ["xe^x", null, null, L`\int xe^{x}\,dx=xe^{x}-e^{x}+C`],
    ["x^2", "0", "3", L`\int_{0}^{3}x^2\,dx=9`],
    [L`\frac1{x^2}`, "1", L`\infty`, L`\int_{1}^{\infty}\frac{1}{x^2}\,dx=1`],
    [L`e^{-x^2}`, L`-\infty`, L`\infty`, L`\int_{-\infty}^{\infty}e^{-x^2}\,dx=\sqrt{\pi}`],
    [L`\ln x`, "0", "1", L`\int_{0}^{1}\ln(x)\,dx=-1`],
  ])("integrates %s from %s to %s", (expression, from, to, latex) => {
    const v = value(integrate(expression, from, to));
    expect(v.latex).toBe(latex);
    expect(v.check.status).toBe("verified");
  });
  it("keeps the constant out of what is used next", () => expect(value(integrate("x^2")).operand).toBe(L`\frac{x^3}{3}`));
  it("labels a numerical integral as rounded", () => {
    expect(value(integrate("x^x", "0", "1"))).toMatchObject({ exact: false, operand: "0.7834305", notes: [expect.stringContaining("No exact form")] });
  });
  it("won’t give a value to an integral that has none", () => {
    expect(problem(integrate(L`\frac1x`, "-1", "1"))).toContain("isn’t defined for every value");
    expect(problem(integrate(L`\tan x`, "0", "2"))).toContain("isn’t defined for every value");
    expect(problem(integrate(L`\frac1x`, "1", L`\infty`))).toContain("may be infinite");
    expect(problem(integrate("x^x"))).toContain("couldn’t find a formula");
  });

  it.each([
    [L`\frac{\sin x}{x}`, "0", "1"],
    [L`\frac{x^2-1}{x-1}`, "1", "2"],
    [L`(1+\frac1x)^x`, L`\infty`, "e"],
    [L`\frac1{x^2}`, "0", L`\infty`],
    [L`e^{-x}`, L`\infty`, "0"],
  ])("finds the limit of %s at %s", (expression, approaches, operand) => {
    expect(value(limit(expression, approaches)).operand).toBe(operand);
  });
  it("shows both sides when they differ", () => {
    const v = value(limit(L`\frac1x`, "0"));
    expect(v.operand).toBeNull();
    expect(v.parts.map((p) => p.latex.split("=")[1])).toEqual([L`-\infty`, L`\infty`]);
    expect(v.notes.join()).toContain("doesn’t exist");
  });
  it("admits when it can’t establish a limit", () => {
    expect(problem(limit(L`\sin\frac1x`, "0"))).toContain("may not exist");
    expect(problem(limit(L`\sin x`, L`\infty`))).toContain("may not exist");
  });
});

describe("function analysis", () => {
  const cubic = "f(x)=x^3-3x^2-9x+5";
  const rational = L`\frac{x^2+1}{x-1}`;
  it.each([
    [L`\frac{\ln x}{x-2}`, L`x\in \left(0,2\right)\cup\left(2,\infty\right)`],
    [L`\sqrt{4-x^2}`, L`x\in \left[-2,2\right]`],
    [L`\frac{1}{x^2-4}`, L`x\in \left(-\infty,-2\right)\cup\left(-2,2\right)\cup\left(2,\infty\right)`],
    [L`\tan x`, L`x\neq \frac{\pi}{2}+n\pi`],
    [cubic, L`x\in \mathbb{R}`],
  ])("domain of %s", (expression, latex) => expect(value(analyse(expression, "domain")).latex).toBe(latex));

  it.each([
    [L`\sin x`, L`y\in \left[-1,1\right]`],
    ["x^4", L`y\in \left[0,\infty\right)`],
    [rational, L`y\in \left(-\infty,2-2\sqrt{2}\right]\cup\left[2+2\sqrt{2},\infty\right)`],
    [L`\frac{1}{x^2-4}`, L`y\in \left(-\infty,-\frac{1}{4}\right]\cup\left(0,\infty\right)`],
    ["5", L`y\in \left\{5\right\}`],
    [L`e^x`, L`y\in \left(0,\infty\right)`],
  ])("range of %s", (expression, latex) => expect(value(analyse(expression, "range")).latex).toBe(latex));

  it("finds and classifies stationary points", () => {
    expect(labelled(value(analyse(cubic, "stationary_points")))).toEqual([L`\left(-1,10\right) local maximum`, L`\left(3,-22\right) local minimum`]);
    expect(labelled(value(analyse("x^3", "stationary_points")))).toEqual([L`\left(0,0\right) stationary point of inflection`]);
    expect(labelled(value(analyse("x^4", "stationary_points")))).toEqual([L`\left(0,0\right) local minimum`]);
    expect(value(analyse("|x|", "stationary_points"))).toMatchObject({ parts: [], notes: expect.arrayContaining([expect.stringContaining("no derivative at $x=0$")]) });
    expect(value(analyse(L`\sin x`, "stationary_points")).notes.join()).toContain(L`repeat every $2\pi$`);
  });
  it("finds intercepts, asymptotes, trends and symmetry", () => {
    expect(labelled(value(analyse("x^2-4", "intercepts")))).toEqual([L`\left(-2,0\right) x-intercept`, L`\left(2,0\right) x-intercept`, L`\left(0,-4\right) y-intercept`]);
    expect(labelled(value(analyse(rational, "asymptotes")))).toEqual(["x=1 vertical asymptote", "y=x+1 oblique asymptote"]);
    expect(labelled(value(analyse(L`xe^{-x}`, "asymptotes")))).toEqual(["y=0 horizontal asymptote"]);
    expect(value(analyse(cubic, "monotonicity")).parts.map((p) => p.label)).toEqual(["increasing", "decreasing", "increasing"]);
    expect(value(analyse("x^4", "symmetry")).notes.join()).toContain("even");
    expect(value(analyse(L`\sin x`, "symmetry")).notes.join()).toContain("odd");
  });
  it("refuses what it can’t analyse", () => {
    expect(problem(analyse("ax^2", "domain"))).toContain("a has no value");
    expect(problem(analyse("x^2+y^2=4", "range"))).toContain("equation");
    expect(problem(analyse(L`\tan x`, "range"))).toContain("can’t establish");
  });
});

describe("comparison", () => {
  it("decides whether functions are equal", () => {
    expect(value(compare("(x+1)^2", "x^2+2x+1")).latex).toBe("(x+1)^2=x^2+2x+1");
    expect(value(compare(L`\frac{x^2-1}{x-1}`, "x+1")).notes.join()).toContain("domains differ");
  });
  it("finds where graphs meet and how they are related", () => {
    expect(labelled(value(compare("x^2", "2x+3")))).toEqual([L`\left(-1,1\right) intersection`, L`\left(3,9\right) intersection`]);
    expect(value(compare("x^2", "(x-3)^2+4")).notes.join()).toContain("shifted right by $3$, then shifted up by $4$");
    expect(value(compare(L`\sin x`, L`\cos x`)).notes.join()).toContain(L`shifted left by $\frac{\pi}{2}$`);
    expect(value(compare("x^2", "-2x^2")).notes.join()).toContain("reflected in the x-axis, then stretched vertically by a factor of $2$");
  });
});

describe("tables and matrices", () => {
  it("tabulates, marking gaps", () => {
    const v = value({ op: "table", expressions: ["f(x)=x^2", L`\frac1x`], variable: null, from: -1, to: 1, rows: 3 });
    expect(v.table).toEqual({ columns: ["x", "f(x)", L`\frac{1}{x}`], rows: [["-1", "1", "-1"], ["0", "0", L`\text{undefined}`], ["1", "1", "1"]] });
    expect(problem({ op: "table", expressions: ["x"], variable: null, from: 0, to: 1, rows: 500 })).toContain("50 rows");
  });
  const M = L`\begin{pmatrix}1&2\\3&4\end{pmatrix}`;
  it.each([
    ["determinant", [M], "-2"],
    ["trace", [M], "5"],
    ["rank", [M], "2"],
    ["inverse", [M], L`\begin{pmatrix}-2 & 1 \\ \frac{3}{2} & -\frac{1}{2}\end{pmatrix}`],
    ["transpose", [M], L`\begin{pmatrix}1 & 3 \\ 2 & 4\end{pmatrix}`],
    ["multiply", [M, M], L`\begin{pmatrix}7 & 10 \\ 15 & 22\end{pmatrix}`],
    ["determinant", [L`\begin{pmatrix}a&b\\c&d\end{pmatrix}`], "ad-bc"],
  ] as const)("finds the %s", (operation, matrices, operand) => expect(value(matrix(operation, ...matrices)).operand).toBe(operand));
  it("explains impossible matrix operations", () => {
    expect(problem(matrix("inverse", L`\begin{pmatrix}1&2\\2&4\end{pmatrix}`))).toContain("determinant 0");
    expect(problem(matrix("multiply", M, L`\begin{pmatrix}1&2&3\end{pmatrix}`))).toContain("2 columns");
    expect(problem(matrix("determinant", "x^2"))).toContain("isn’t a matrix");
  });
});

describe("input that can’t be used", () => {
  it.each([
    ["", "no expression"],
    ["x+", "missing"],
    [L`\frac{x}{\placeholder{}}`, "empty"],
    ["f(x)+1", "f isn’t defined"],
    ["(x+1", "bracket"],
  ])("explains what is wrong with %s", (expression, message) => expect(problem(differentiate(expression))).toContain(message));
});

describe("answers can be used again", () => {
  // A second opinion that shares nothing with the engine: finite differences on our own compiler.
  const at = (latex: string, x: number): number => {
    const parsed = parseExpression({ latex });
    if (parsed.status !== "parsed") throw new Error(`${latex} can’t be read back`);
    const result = createPlot(parsed.json);
    if (result.status !== "plot" || result.plot.kind !== "y-of-x") throw new Error(`${latex} can’t be graphed`);
    return result.plot.f(x);
  };
  it.each([
    "x^3-2x", L`\frac{\sin x}{x}`, L`x^2e^{-x}`, L`\ln(x^2+1)`, L`\sqrt{x+1}`, L`\sin(x)\cos(3x)`, L`\frac{x+1}{x^2+2}`, L`2^x`, L`\arctan x`,
    L`\tan x`, L`x\ln x`, L`\cos^3x`, L`x^x`, L`\sqrt[3]{x}`, L`\sinh x`, L`e^{\sin x}`, L`\frac{1}{(x+2)^3}`, L`|x-5|`,
  ])("the derivative of %s graphs correctly", (expression) => {
    const result = value(differentiate(expression)).operand!;
    for (const x of [0.4, 1.1, 2.6]) {
      const h = 1e-5;
      expect(at(result, x)).toBeCloseTo((at(expression, x + h) - at(expression, x - h)) / (2 * h), 4);
    }
  });
  it("reads a rounded solution back as a value", () => {
    const x = value(solve(L`\cos x=x`)).operand!;
    expect(Number(value({ op: "substitute", expression: "x", values: [{ symbol: "x", value: x }] }).operand)).toBeCloseTo(0.739085, 5);
  });
});
