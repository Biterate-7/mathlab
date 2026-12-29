import { describe, expect, it } from "vitest";
import { operate } from "@/lib/math/operations";
import type { Operation, OperationValue } from "@/lib/math/operation-types";

/** The operations added for instructions in words: each answer is one that can be found by hand. */

function value(operation: Operation): OperationValue {
  const result = operate(operation);
  if (result.status !== "done") throw new Error(result.issue.message);
  return result.value;
}
function issue(operation: Operation): string {
  const result = operate(operation);
  return result.status === "issue" ? result.issue.message : `no issue: ${result.value.latex}`;
}
const plain = (latex: string) => latex.replace(/\\left|\\right|\\,|\s/g, "");

describe("inequalities", () => {
  const solve = (latex: string) => value({ op: "solve", equations: [latex], variables: [] });
  it.each([
    ["2x+3<7", "x<2"],
    ["5-x\\ge 2", "x\\le3"],
    ["x^2-4>0", "x<-2\\quad\\text{or}\\quadx>2"],
    ["x^2-4\\le 0", "-2\\lex\\le2"],
    ["x^2-5x+6<0", "2<x<3"],
    ["x^2+1>0", "x\\in\\mathbb{R}"],
    ["x^2+1<0", "\\text{Norealsolutions}"],
    ["(x-1)^2>0", "x\\ne1"],
    ["(x-1)^2\\le 0", "x=1"],
    ["\\frac{1}{x}>2", "0<x<\\frac{1}{2}"],
    ["\\frac{x+1}{x-2}\\ge 0", "x\\le-1\\quad\\text{or}\\quadx>2"],
    ["|x-3|<5", "-2<x<8"],
    ["1<2x+1\\le 7", "0<x\\le3"],
    ["\\sqrt{x}<3", "0\\lex<9"],
    ["x^3>x", "-1<x<0\\quad\\text{or}\\quadx>1"],
    ["x^2>2", "x<-\\sqrt{2}\\quad\\text{or}\\quadx>\\sqrt{2}"],
  ])("solves %s", (latex, expected) => {
    const answer = solve(latex);
    expect(plain(answer.latex)).toBe(expected);
    expect(answer.check.status).toBe("verified");
  });
  it("refuses what it can't be sure of", () => {
    expect(issue({ op: "solve", equations: ["\\sin x>\\frac12"], variables: [] })).toMatch(/repeat forever/);
    expect(issue({ op: "solve", equations: ["2x+y<5"], variables: [] })).toMatch(/several letters/);
  });
});

describe("polynomials", () => {
  const ask = (operation: "partial-fractions" | "divide" | "coefficient" | "degree", expression: string, by: string | null = null, power: number | null = null) =>
    value({ op: "polynomial", operation, expression, by, power, variable: null });
  it("splits into partial fractions", () => {
    expect(plain(ask("partial-fractions", "\\frac{3x+5}{x^2-1}").latex)).toBe("\\frac{4}{x-1}-\\frac{1}{x+1}");
    expect(ask("partial-fractions", "\\frac{1}{x^2+1}").notes[0]).toMatch(/already/);
    expect(issue({ op: "polynomial", operation: "partial-fractions", expression: "x^2", by: null, power: null, variable: null })).toMatch(/underneath/);
  });
  it("divides, with and without a remainder", () => {
    expect(plain(ask("divide", "x^3-1", "x-1").latex)).toBe("\\frac{x^3-1}{x-1}=x^2+x+1");
    const uneven = ask("divide", "x^3+4", "x-1");
    expect(uneven.parts.map((p) => plain(p.latex))).toEqual(["x^2+x+1", "5"]);
    expect(plain(uneven.latex)).toContain("+\\frac{5}{x-1}");
    expect(plain(ask("divide", "\\frac{x^2-9}{x-3}").latex)).toContain("=x+3");
  });
  it("reads off coefficients and degrees", () => {
    expect(ask("coefficient", "(x+2)^5", null, 2).operand).toBe("80");
    expect(ask("coefficient", "3x^2-5x+7", null, 1).operand).toBe("-5");
    expect(ask("coefficient", "x^2+1", null, 5).operand).toBe("0");
    expect(ask("degree", "(x+2)(x^2-1)").operand).toBe("3");
  });
});

describe("statistics", () => {
  const measure = (name: Extract<Operation, { op: "statistics" }>["measure"], ...data: string[][]) => value({ op: "statistics", measure: name, data });
  const data = ["2", "4", "4", "5", "9"];
  it.each([
    ["mean", "\\frac{24}{5}"], ["median", "4"], ["mode", "4"], ["range", "7"], ["sum", "24"], ["count", "5"], ["maximum", "9"], ["minimum", "2"], ["variance", "\\frac{134}{25}"], ["interquartile-range", "4"],
  ] as const)("finds the %s", (name, operand) => {
    expect(measure(name, data).operand).toBe(operand);
  });
  it("gives both kinds of standard deviation", () => {
    const answer = measure("standard-deviation", ["2", "4", "4", "4", "5", "5", "7", "9"]);
    expect(answer.operand).toBe("2");
    expect(answer.notes[0]).toMatch(/2\.138/);
  });
  it("says when there is no mode, and lists several", () => {
    expect(measure("mode", ["1", "2", "3"]).latex).toMatch(/No mode/);
    expect(measure("mode", ["1", "1", "2", "2", "3"]).parts.map((p) => p.latex)).toEqual(["1", "2"]);
  });
  it("finds the median between two numbers", () => {
    expect(measure("median", ["1", "2", "3", "10"]).operand).toBe("\\frac{5}{2}");
  });
  it("fits a line and measures correlation", () => {
    expect(measure("regression", ["1", "2", "3"], ["3", "5", "7"]).latex).toBe("y=2x+1");
    expect(measure("correlation", ["1", "2", "3"], ["3", "5", "7"]).operand).toBe("1");
    expect(measure("correlation", ["1", "2", "3", "4"], ["4", "3", "2", "1"]).operand).toBe("-1");
    expect(issue({ op: "statistics", measure: "correlation", data: [["1", "2", "3"], ["1", "2"]] })).toMatch(/same number/);
  });
  it("summarises in a table", () => {
    expect(measure("summary", data).table?.rows.map((r) => r[1])).toContain("4");
  });
});

describe("probability", () => {
  const binomial = (trials: string, chance: string, range: Extract<Operation, { op: "probability" }>["range"]) => value({ op: "probability", distribution: { kind: "binomial", trials, chance }, range });
  const normal = (mean: string, deviation: string, range: Extract<Operation, { op: "probability" }>["range"]) => value({ op: "probability", distribution: { kind: "normal", mean, deviation }, range });
  it("works out binomial chances", () => {
    expect(binomial("10", "0.5", { relation: "=", value: "3" }).latex).toContain("0.11719");
    expect(binomial("5", "\\frac{1}{6}", { relation: ">=", value: "1" }).latex).toContain("0.59812");
    expect(binomial("50", "0.1", { relation: "<=", value: "5" }).latex).toContain("0.61612");
    expect(binomial("4", "0.5", { between: ["1", "3"] }).latex).toContain("0.875");
  });
  it("works out normal chances", () => {
    expect(normal("0", "1", { relation: "<", value: "1.96" }).latex).toContain("0.975");
    expect(normal("100", "15", { between: ["85", "115"] }).latex).toContain("0.68269");
    expect(normal("0", "1", { relation: "=", value: "1" }).latex).toContain("=0");
  });
  it("refuses what makes no sense", () => {
    expect(issue({ op: "probability", distribution: { kind: "binomial", trials: "10", chance: "1.5" }, range: { relation: "=", value: "3" } })).toMatch(/from 0 to 1/);
    expect(issue({ op: "probability", distribution: { kind: "normal", mean: "0", deviation: "-1" }, range: { relation: "<", value: "3" } })).toMatch(/more than 0/);
  });
});

describe("vectors and complex numbers", () => {
  const vector = (operation: Extract<Operation, { op: "vector" }>["operation"], ...vectors: string[]) => value({ op: "vector", operation, vectors });
  const complex = (operation: Extract<Operation, { op: "complex" }>["operation"], z: string) => value({ op: "complex", operation, value: z });
  it("works with vectors", () => {
    expect(vector("dot", "(1,2,3)", "(4,5,6)").operand).toBe("32");
    expect(plain(vector("cross", "(1,0,0)", "(0,1,0)").operand!)).toBe("(0,0,1)");
    expect(vector("magnitude", "(3,4)").operand).toBe("5");
    expect(plain(vector("unit", "(3,4)").operand!)).toBe("(\\frac{3}{5},\\frac{4}{5})");
    expect(plain(vector("angle", "(1,0)", "(0,1)").operand!)).toBe("\\frac{\\pi}{2}");
    expect(vector("distance", "(1,2)", "(4,6)").operand).toBe("5");
    expect(plain(vector("midpoint", "(1,2)", "(4,6)").operand!)).toBe("(\\frac{5}{2},4)");
    expect(vector("magnitude", "\\begin{pmatrix}2\\\\3\\\\6\\end{pmatrix}").operand).toBe("7");
    expect(issue({ op: "vector", operation: "dot", vectors: ["(1,2)", "(1,2,3)"] })).toMatch(/same number/);
  });
  it("works with complex numbers", () => {
    expect(complex("modulus", "3+4i").operand).toBe("5");
    expect(complex("conjugate", "3+4i").operand).toBe("3-4i");
    expect(plain(complex("argument", "1+i").operand!)).toBe("\\frac{\\pi}{4}");
    expect(plain(complex("argument", "-1-i").operand!)).toMatch(/3\\pi|-\\frac\{3/);
    expect(complex("real-part", "(1+2i)(3-i)").operand).toBe("5");
    expect(plain(complex("polar-form", "1+i").latex)).toContain("\\sqrt{2}(\\cos\\frac{\\pi}{4}+i\\sin\\frac{\\pi}{4})");
  });
  it("finds eigenvectors that the matrix really stretches", () => {
    const answer = value({ op: "matrix", operation: "eigenvectors", matrices: ["\\begin{pmatrix}2&1\\\\1&2\\end{pmatrix}"] });
    expect(answer.parts).toHaveLength(2);
    expect(answer.check.status).toBe("verified");
  });
});

describe("how a curve bends", () => {
  const analyse = (expression: string, aspect: "inflections" | "concavity" | "continuity") => value({ op: "analyse", expression, variable: null, aspect });
  it("finds points of inflection", () => {
    expect(plain(analyse("x^3-3x^2", "inflections").latex)).toBe("(1,-2)");
    expect(analyse("x^3", "inflections").parts[0]!.label).toBe("stationary point of inflection");
    expect(analyse("x^4", "inflections").latex).toMatch(/No points/);
    expect(analyse("2x+1", "inflections").latex).toMatch(/No points/);
  });
  it("describes concavity", () => {
    expect(analyse("x^3", "concavity").parts.map((p) => p.label)).toEqual(["concave down", "concave up"]);
    expect(analyse("x^2", "concavity").parts.map((p) => p.label)).toEqual(["concave up"]);
  });
  it("decides continuity", () => {
    expect(analyse("x^2", "continuity").notes[0]).toMatch(/everywhere/);
    expect(analyse("\\frac{1}{x-1}", "continuity").notes[0]).toMatch(/breaks at/);
  });
});

describe("moving a graph", () => {
  const move = (expression: string, change: Extract<Operation, { op: "move_curve" }>["move"]) => plain(value({ op: "move_curve", expression, variable: null, move: change }).operand!);
  it("shifts, stretches and reflects", () => {
    expect(move("x^2", { right: "3" })).toBe("y=(x-3)^2");
    expect(move("x^2", { up: "2" })).toMatch(/^y=(x\^2\+2|2\+x\^2)$/);
    expect(move("x^2", { right: "-1", up: "-4" })).toBe("y=(x+1)^2-4");
    expect(move("\\sin x", { stretchUp: "2" })).toBe("y=2\\sin(x)");
    expect(move("\\sqrt{x}", { isFlipped: true })).toBe("y=-\\sqrt{x}");
    expect(move("e^x", { isMirrored: true })).toBe("y=e^{-x}");
  });
});

describe("numbers written another way", () => {
  const present = (line: string, as: "decimal" | "fraction", places: number | null = null) => plain(value({ op: "present", lines: [line], style: { as, places } }).latex);
  it("writes decimals", () => {
    expect(present("x=\\sqrt{2}", "decimal", 3)).toBe("x\\approx1.414");
    expect(present("x=\\frac{1}{2}", "decimal")).toBe("x=0.5");
    expect(present("x=-\\frac{1}{3},\\quad x=\\frac{2}{3}", "decimal", 2)).toBe("x\\approx-0.33,\\quadx\\approx0.67");
    expect(present("\\left(\\frac{1}{4},2\\right)", "decimal")).toBe("(0.25,2)");
    expect(present("\\int_{0}^{1}x^2dx=\\frac{1}{3}", "decimal", 4)).toBe("\\int_{0}^{1}x^2dx\\approx0.3333");
    expect(present("x<-\\sqrt{2}", "decimal", 2)).toBe("x<-1.41");
    expect(present("0.999", "decimal", 2)).toBe("1.00");
    expect(present("\\pi", "decimal", 12)).toBe("3.141592653590");
  });
  it("writes fractions", () => {
    expect(present("x=0.375", "fraction")).toBe("x=\\frac{3}{8}");
    expect(present("0.5x^2", "fraction")).toMatch(/\\frac\{1\}\{2\}x\^2/);
  });
  it("never makes digits up", () => {
    expect(issue({ op: "present", lines: ["x\\approx 0.7390851"], style: { as: "decimal", places: 12 } })).toMatch(/no more digits/);
    expect(issue({ op: "present", lines: ["x=\\sqrt{2}"], style: { as: "fraction", places: null } })).toMatch(/irrational/);
    expect(issue({ op: "present", lines: ["x=3"], style: { as: "decimal", places: 2 } })).toMatch(/already/);
  });
  it("counts significant figures, and gives percentages", () => {
    const styled = (line: string, style: Extract<Operation, { op: "present" }>["style"]) => plain(value({ op: "present", lines: [line], style }).latex);
    expect(styled("\\pi", { as: "decimal", places: null, figures: 3 })).toBe("3.14");
    expect(styled("\\frac{1}{700}", { as: "decimal", places: null, figures: 2 })).toBe("0.0014");
    expect(styled("\\frac{3}{4}", { as: "percent", places: null })).toBe("75\\%");
    expect(styled("\\frac{1}{3}", { as: "percent", places: 1 })).toBe("33.3\\%");
  });
  it("says a decimal is exact only when it is", () => {
    const mean = (...data: string[]) => plain(value({ op: "statistics", measure: "mean", data: [data] }).latex);
    expect(mean("5", "6")).toBe("\\bar{x}=\\frac{11}{2}=5.5");
    expect(mean("1", "1", "2")).toBe("\\bar{x}=\\frac{4}{3}\\approx1.3333");
    // 1/3 to five figures times 3 is nearly 1, and nearly isn't enough.
    expect(mean("0.33333", "0.33333", "0.33334")).not.toContain("=0.33333");
  });
});

describe("the largest a function gets between two ends", () => {
  const extreme = (expression: string, wants: "maximum" | "minimum", from: string, to: string): Operation => ({ op: "extreme", expression, variable: null, wants, from, to });
  it("looks at the ends as well as the turning points", () => {
    expect(plain(value(extreme("x^3-3x", "maximum", "0", "3")).latex)).toBe("y_{\\text{max}}=18\\text{at}x=3");
    expect(plain(value(extreme("x^3-3x", "minimum", "0", "3")).latex)).toBe("y_{\\text{min}}=-2\\text{at}x=1");
    expect(plain(value(extreme("4x-x^2", "maximum", "0", "3")).latex)).toBe("y_{\\text{max}}=4\\text{at}x=2");
  });
  it("refuses where there may be none", () => {
    expect(issue(extreme("\\frac{1}{x}", "maximum", "-1", "1"))).toMatch(/isn’t defined all the way/);
    expect(issue(extreme("x^2", "maximum", "3", "1"))).toMatch(/smaller one/);
  });
});
