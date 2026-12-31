import { describe, expect, it } from "vitest";
import { usesOf, type Node } from "@/lib/grapher/language/ast";
import { toLatex } from "@/lib/grapher/language/latex";
import { NO_WORDS, headingOf, parse } from "@/lib/grapher/language/parse";
import { SyntaxProblem, tokenize } from "@/lib/grapher/language/tokens";

/** A tree as text with every bracket in it, so that how things were grouped can be read at a glance. */
function show(node: Node): string {
  switch (node.t) {
    case "num": return String(node.v);
    case "name": return node.n;
    case "op": return `(${show(node.a)} ${node.op} ${show(node.b)})`;
    case "mul": return `(${show(node.a)} ${node.how === "plain" ? "*" : node.how} ${show(node.b)})`;
    case "neg": return `(-${show(node.a)})`;
    case "call": return `${node.f}${node.prime === -1 ? "⁻¹" : "'".repeat(node.prime)}(${node.args.map(show).join(", ")})`;
    case "tuple": return `<${node.items.map(show).join(", ")}>`;
    case "list": return `[${node.items.map(show).join(", ")}]`;
    case "range": return `${show(node.from)}${node.next ? `,${show(node.next)}` : ""}..${show(node.to)}`;
    case "index": return `${show(node.a)}@${show(node.at)}`;
    case "for": return `[${show(node.body)} for ${node.over.map((o) => `${o.n}=${show(o.list)}`).join(", ")}]`;
    case "cases": return `{${node.rules.map((r) => `${show(r.when)}${r.then ? `: ${show(r.then)}` : ""}`).join(", ")}${node.otherwise ? `, ${show(node.otherwise)}` : ""}}`;
    case "rel": return node.args.map((arg, i) => `${i > 0 ? ` ${node.signs[i - 1]} ` : ""}${show(arg)}`).join("");
    case "logic": return `(${node.args.map(show).join(` ${node.op} `)})`;
    case "series": return `${node.op}(${node.n}=${show(node.from)}..${show(node.to)}: ${show(node.body)})`;
    case "int": return `int(${node.from ? `${show(node.from)}..${show(node.to!)}: ` : ""}${show(node.body)} d${node.n})`;
    case "diff": return `d${node.order}/d${node.n}(${show(node.body)})`;
    case "lim": return `lim(${node.n}->${show(node.to)}${node.side === 0 ? "" : node.side > 0 ? "+" : "-"}: ${show(node.body)})`;
    case "matrix": return `|${node.rows.map((r) => r.map(show).join(" ")).join("; ")}|`;
    case "member": return `${show(node.a)}.${node.m}`;
    case "assign": return `${node.n} := ${show(node.value)}`;
    case "regress": return `${show(node.left)} ~ ${show(node.right)}`;
    case "seq": return node.items.map(show).join(" ; ");
  }
}
const words = { functions: new Set(["f", "g", "x"]), sequences: new Set(["u"]) };
const read = (text: string) => show(parse(text, NO_WORDS));

describe("reading mathematics", () => {
  it.each([
    ["y=x^2", "y = (x ^ 2)"],
    ["y=-x^2", "y = (-(x ^ 2))"],
    ["2x+3", "((2 * x) + 3)"],
    ["\\frac{1}{2}x", "((1 / 2) * x)"],
    ["\\frac12x", "((1 / 2) * x)"],
    ["3\\frac{1}{2}", "(3 + (1 / 2))"],
    ["1/2x", "((1 / 2) * x)"],
    ["x^{23}y", "((x ^ 23) * y)"],
    ["x^2y", "((x ^ 2) * y)"],
    ["2^{-x}", "(2 ^ (-x))"],
    ["e^x", "(e ^ x)"],
    ["\\exponentialE^{x}", "(e ^ x)"],
    ["\\sqrt[3]{x+1}", "nthroot((x + 1), 3)"],
    ["\\sqrt{x}", "sqrt(x)"],
    ["|x-1|", "abs((x - 1))"],
    ["\\left|x\\right|+\\left|y\\right|", "(abs(x) + abs(y))"],
    ["|x|y|x|", "((abs(x) * y) * abs(x))"],
    ["n!", "factorial(n)"],
    ["x_1+x_{12}", "(x_1 + x_12)"],
    ["\\theta+\\alpha_2", "(theta + alpha_2)"],
    ["30\\degree", "(30 * (pi / 180))"],
    ["x^{\\circ}", "(x * (pi / 180))"],
    ["\\left\\lfloor x\\right\\rfloor", "floor(x)"],
    ["\\binom{5}{2}", "ncr(5, 2)"],
  ])("%s", (text, tree) => expect(read(text)).toBe(tree));

  it.each([
    ["\\sin2x", "sin((2 * x))"],
    ["\\sin\\left(x\\right)^2", "(sin(x) ^ 2)"],
    ["\\sin^2x", "(sin(x) ^ 2)"],
    ["\\sin^{-1}x", "arcsin(x)"],
    ["\\sin x\\cos x", "(sin(x) * cos(x))"],
    ["\\log_2x", "log(x, 2)"],
    ["\\log_{10}\\left(x\\right)", "log(x, 10)"],
    ["\\ln x+1", "(ln(x) + 1)"],
    ["a\\sin\\left(bx+c\\right)", "(a * sin(((b * x) + c)))"],
    ["\\operatorname{mean}\\left(L\\right)", "mean(L)"],
    ["2mean(L)", "(2 * mean(L))"],
    ["mean", "(((m * e) * a) * n)"],
    ["y = a sin(bx + c)", "y = (a * sin(((b * x) + c)))"],
    ["r = 2cos(3θ)", "r = (2 * cos((3 * theta)))"],
    ["segment(A,B)", "segment(A, B)"],
  ])("functions: %s", (text, tree) => expect(read(text)).toBe(tree));

  it.each([
    ["\\sum_{n=1}^{5}n^2", "sum(n=1..5: (n ^ 2))"],
    ["\\sum_{n=1}^5n^2+1", "(sum(n=1..5: (n ^ 2)) + 1)"],
    ["\\prod_{k=1}^{n}k", "prod(k=1..n: k)"],
    ["\\int_0^3x^2dx", "int(0..3: (x ^ 2) dx)"],
    ["\\int_{0}^{3}x^2\\,\\mathrm{d}x+1", "(int(0..3: (x ^ 2) dx) + 1)"],
    ["\\int_0^x\\sin\\left(t\\right)dt", "int(0..x: sin(t) dt)"],
    ["\\int_1^2\\frac{dx}{x}", "int(1..2: (1 / x) dx)"],
    ["\\int x+1\\,dx", "int((x + 1) dx)"],
    ["\\frac{d}{dx}x^2", "d1/dx((x ^ 2))"],
    ["\\frac{d^2}{dx^2}\\left(x^3\\right)", "d2/dx((x ^ 3))"],
    ["\\frac{\\mathrm{d}}{\\mathrm{d}t}t", "d1/dt(t)"],
    ["\\lim_{x\\to0}\\frac{\\sin x}{x}", "lim(x->0: (sin(x) / x))"],
    ["\\lim_{x\\to0^{+}}\\frac{1}{x}", "lim(x->0+: (1 / x))"],
    ["\\lim_{x\\to\\infty}\\frac{1}{x}", "lim(x->infinity: (1 / x))"],
    ["\\lim_{x\\to2^-}x", "lim(x->2-: x)"],
  ])("calculus: %s", (text, tree) => expect(read(text)).toBe(tree));

  it.each([
    ["y = {x < 0: -x, x >= 0: x}", "y = {x < 0: (-x), x >= 0: x}"],
    ["y=\\left\\{x<0:-x,x\\ge0:x\\right\\}", "y = {x < 0: (-x), x >= 0: x}"],
    ["y=x^2\\left\\{0<x<3\\right\\}", "y = ((x ^ 2) * {0 < x < 3})"],
    ["\\{x>0:1,2\\}", "{x > 0: 1, 2}"],
    ["\\begin{cases}-x&x<0\\\\x&x\\ge0\\end{cases}", "{x < 0: (-x), x >= 0: x}"],
    ["\\begin{cases}1&\\text{if }x<0\\\\2&\\text{otherwise}\\end{cases}", "{x < 0: 1, 2}"],
    ["x^2\\le y\\le x", "(x ^ 2) <= y <= x"],
    ["x>0\\land y>0", "(x > 0 and y > 0)"],
    ["\\left(1,2\\right)", "<1, 2>"],
    ["A=(1,2,3)", "A = <1, 2, 3>"],
    ["[1,2,3]", "[1, 2, 3]"],
    ["\\left[1...10\\right]", "[1..10]"],
    ["\\left[1,3...15\\right]", "[1,3..15]"],
    ["[1,2,\\ldots,10]", "[1,2..10]"],
    ["L[2]", "L@2"],
    ["L\\left[1...3\\right]", "L@[1..3]"],
    ["L[L>2]", "L@L > 2"],
    ["\\left[n^2\\operatorname{for}n=\\left[1...5\\right]\\right]", "[(n ^ 2) for n=[1..5]]"],
    ["[(a,b) for a=[1,2], b=[3,4]]", "[<a, b> for a=[1, 2], b=[3, 4]]"],
    ["A.x+1", "(A.x + 1)"],
    ["\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}", "|1 2; 3 4|"],
    ["a\\to a+1", "a := (a + 1)"],
    ["a\\to a+1,b\\to0", "a := (a + 1) ; b := 0"],
    ["\\{a<5:a\\to a+1\\}", "{a < 5: a := (a + 1)}"],
    ["y_1\\sim mx_1+b", "y_1 ~ ((m * x_1) + b)"],
    ["u\\cdot v", "(u dot v)"],
    ["\\overrightarrow{AB}", "vector(A, B)"],
  ])("structure: %s", (text, tree) => expect(read(text)).toBe(tree));

  it("reads a letter before brackets by what it stands for", () => {
    expect(show(parse("a(x+1)", words))).toBe("(a * (x + 1))");
    expect(show(parse("f(x+1)^2", words))).toBe("(f((x + 1)) ^ 2)");
    expect(show(parse("f'(x)+f''(2)", words))).toBe("(f'(x) + f''(2))");
    expect(show(parse("f^{-1}(x)", words))).toBe("f⁻¹(x)");
    expect(show(parse("f^{\\prime}(x)", words))).toBe("f'(x)");
    expect(show(parse("f(g(x))", words))).toBe("f(g(x))");
    expect(show(parse("u_{n-1}+u_2", words))).toBe("(u((n - 1)) + u(2))");
    expect(show(parse("tangent(f,2)", words))).toBe("tangent(f(), 2)");
  });

  it.each([
    ["y=", true], ["\\frac{1}{}", true], ["(1,2", true], ["2+", true], ["\\sqrt{\\placeholder{}}", true], ["|x", true],
    ["x)", false], ["2+*3", false], ["\\sum n", true], ["\\int x", true], ["x\\foo", false], ["\\{x\\}", false], ["mean", null],
  ])("says what is wrong with %s", (text, isUnfinished) => {
    if (isUnfinished === null) return expect(() => read(text)).not.toThrow();
    try {
      read(text);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(SyntaxProblem);
      expect((error as SyntaxProblem).message.length).toBeGreaterThan(10);
    }
  });

  it("finds what a line defines", () => {
    const heading = (text: string) => headingOf(tokenize(text));
    expect(heading("f(x)=x^2")).toEqual({ is: "function", name: "f", params: ["x"] });
    expect(heading("f\\left(a,b\\right)=a+b")).toEqual({ is: "function", name: "f", params: ["a", "b"] });
    expect(heading("f(0)=1")).toEqual({ is: "base", name: "f" });
    expect(heading("a=3")).toEqual({ is: "variable", name: "a" });
    expect(heading("a_n=5")).toEqual({ is: "variable", name: "a_n" });
    expect(heading("u_n=2u_{n-1}")).toEqual({ is: "sequence", name: "u", letter: "n", shift: 0 });
    expect(heading("u_{n+1}=2u_n")).toEqual({ is: "sequence", name: "u", letter: "n", shift: 1 });
    expect(heading("u_1=1")).toEqual({ is: "term", name: "u", index: 1 });
    expect(heading("y=2")).toEqual({ is: "variable", name: "y" });
    expect(heading("a(x+1)=3")).toBeNull();
  });

  it("knows which letters come from outside", () => {
    const uses = (text: string) => [...usesOf(parse(text, words)).names].sort().join("");
    expect(uses("\\sum_{k=1}^{n}ak")).toBe("an");
    expect(uses("\\int_0^bx^2dx+x")).toBe("bx");
    expect(uses("[ak\\operatorname{for}k=L]")).toBe("La");
  });

  it("writes mathematics that reads back the same", () => {
    for (const text of [
      "y=-x^2+3x-1", "\\frac{x+1}{x-1}", "\\left(x+1\\right)^{2}", "2\\cdot3x", "\\sin\\left(2x\\right)^{2}", "\\sqrt[3]{x}", "\\left|x\\right|", "\\sum_{n=1}^{5}n^{2}", "\\int_{0}^{3}x^{2}dx",
      "\\left\\{x<0:-x,x\\ge0:x\\right\\}", "\\left[1,3...15\\right]", "\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}", "\\log_{2}\\left(x\\right)", "a-\\left(b-c\\right)", "a\\left(b+c\\right)", "-\\left(x+1\\right)", "x!",
      "\\frac{d}{dx}\\left(x^{2}\\right)", "\\lim_{x\\to 0^{+}}\\frac{1}{x}", "e^{-x^{2}}", "\\operatorname{mean}\\left(L\\right)",
    ]) expect(read(toLatex(parse(text)))).toBe(read(text));
  });

  it("refuses to be nested without end", () => {
    expect(() => read(`${"(".repeat(5000)}x${")".repeat(5000)}`)).toThrow(SyntaxProblem);
  });
});
