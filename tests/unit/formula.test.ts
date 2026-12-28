import { describe, expect, it } from "vitest";
import { compile } from "@/lib/math/compile";
import { parseExpression } from "@/lib/math/evaluate";
import { add, between, canWrite, latexOf, less, polynomial, power, significant, times } from "@/lib/math/formula";
import { createPlot, type Plot } from "@/lib/math/plot";
import type { MathJson } from "@/lib/math/types";

const parse = (latex: string): MathJson => {
  const result = parseExpression({ latex });
  if (result.status !== "parsed") throw new Error(`${latex}: ${JSON.stringify(result)}`);
  return result.json;
};
const plot = (latex: string): Plot => {
  const result = createPlot(parse(latex));
  if (result.status !== "plot") throw new Error(`${latex}: ${result.issue.message}`);
  return result.plot;
};
const f = (latex: string) => {
  const p = plot(latex);
  if (p.kind !== "y-of-x") throw new Error(p.kind);
  return p.f;
};
const XS = [-3.1, -1.7, -0.4, 0.3, 0.9, 2.2, 3.6];
const agree = (a: number, b: number) => (Number.isNaN(a) ? expect(b).toBeNaN() : expect(b).toBeCloseTo(a, 9));

describe("writing formulas", () => {
  const written: [name: string, json: MathJson, latex?: string][] = [
    ["a parabola", add(times(1.5, power(less("x", 0.3), 2)), -0.25), "1.5\\left(x-0.3\\right)^{2}-0.25"],
    ["a plain square", power("x", 2), "x^{2}"],
    ["a negated square", times(-1, power("x", 2)), "-x^{2}"],
    ["a cubic", polynomial([-1, 0.25, 0, -0.5]), "-0.5x^{3}+0.25x-1"],
    ["the zero function", polynomial([0, 0, 0]), "0"],
    ["growth", add(times(2.1, ["Power", "e", times(0.35, "x")]), 1), "2.1e^{0.35x}+1"],
    ["a logarithm", add(times(-1.2, ["Ln", less("x", -5)]), -0.5)],
    ["a wave", add(times(1.5, ["Sin", add(times(2, "x"), 0.3)]), 1), "1.5\\sin\\left(2x+0.3\\right)+1"],
    ["a wave times x", ["Multiply", ["Sin", "x"], "x"]],
    ["a V", add(times(-1.5, ["Abs", less("x", 1)]), 2)],
    ["a root", times(2, ["Sqrt", less("x", -4)])],
    ["taking away a sum", ["Subtract", 1, ["Add", "x", 2]], "1-\\left(x+2\\right)"],
    ["taking away a negative", ["Subtract", "x", -2]],
    ["a product of sums", ["Multiply", ["Add", "x", 1], ["Subtract", "x", 2]]],
    ["a product with a negative inside", ["Multiply", "x", -2]],
    ["numbers side by side", ["Multiply", 2, 3.5, "x"]],
    ["a fraction", ["Divide", ["Add", "x", 1], ["Add", ["Power", "x", 2], 1]]],
    ["a power of a sine", ["Power", ["Sin", "x"], 2]],
    ["a power of a negative", ["Power", -2, 2]],
    ["powers of powers", ["Power", ["Power", "x", 2], 3]],
    ["pi beside x", ["Cos", ["Multiply", "Pi", "x"]]],
    ["very small numbers", times(1.25e-9, "x")],
    ["very large numbers", times(2.5e21, "x")],
  ];
  it.each(written)("writes %s so that it reads back the same", (_, json, latex) => {
    const text = latexOf(json);
    if (latex) expect(text).toBe(latex);
    const [before, after] = [compile(json, ["x"]), f(`y=${text}`)];
    for (const x of XS) {
      const value = before(x);
      if (Number.isNaN(value)) expect(after(x)).toBeNaN();
      else expect(after(x)).toBeCloseTo(value, value !== 0 && Math.abs(value) < 1e-6 ? 15 : 9);
    }
  });

  it("writes rules for different ranges", () => {
    const json: MathJson = ["Which", between(-2, "x", 0, false), power("x", 2), between(0, "x", 3), times(0.5, "x")];
    const text = latexOf(json);
    expect(text).toBe("\\begin{cases}x^{2} & -2\\le x<0\\\\ 0.5x & 0\\le x\\le 3\\end{cases}");
    for (const x of XS) agree(compile(json, ["x"])(x), f(`y=${text}`)(x));
  });

  it("refuses what it can’t write instead of writing something else", () => {
    expect(canWrite(["Integrate", "x"])).toBe(false);
    expect(canWrite(["Sin", ["Mystery", "x"]])).toBe(false);
    expect(canWrite(["Multiply", Infinity, "x"])).toBe(false);
  });

  it("rounds to significant figures", () => {
    expect([significant(0.0012345, 3), significant(-1234.5, 2), significant(0, 3)]).toEqual([0.00123, -1200, 0]);
  });
});

describe("functions in pieces", () => {
  it("uses the first rule that applies and leaves gaps where none does", () => {
    const g = f("y=\\begin{cases}x^2 & 0\\le x<2\\\\ 3 & x>3\\end{cases}");
    expect([g(-1), g(0), g(1.5), g(2), g(2.5), g(3), g(4)]).toEqual([NaN, 0, 2.25, NaN, NaN, NaN, 3]);
  });
  it("reads commas, and and otherwise", () => {
    const g = f("y=\\begin{cases}1, & x<0\\\\ 2, & \\text{otherwise}\\end{cases}");
    expect([g(-1), g(5)]).toEqual([1, 2]);
  });
  it("says what is wrong with a case that has no condition", () => {
    expect(createPlot(["Which", "x", 1])).toMatchObject({ status: "issue", issue: { code: "syntax" } });
  });
});

describe("paths", () => {
  it("reads a path and the range of its parameter", () => {
    const p = plot("\\left(2\\cos\\left(t\\right),\\ 3\\sin\\left(t\\right)\\right),\\ 0\\le t\\le 2\\pi");
    if (p.kind !== "parametric") throw new Error(p.kind);
    expect([p.from, p.to]).toEqual([0, 2 * Math.PI]);
    expect([p.x(0), p.y(Math.PI / 2)]).toEqual([2, 3]);
  });
  it("gives a path without a range a usual one, and still reads points", () => {
    expect(plot("(t^2, t)")).toMatchObject({ kind: "parametric", from: -10, to: 10 });
    expect(plot("(1, 2)")).toEqual({ kind: "point", x: 1, y: 2 });
    expect(plot("A=(1, 2)")).toEqual({ kind: "point", x: 1, y: 2 });
  });
  it("won’t go backwards, or into space", () => {
    expect(createPlot(parse("(t, t), 2\\le t\\le 1"))).toMatchObject({ status: "issue" });
    expect(createPlot(parse("(t, t, t)"))).toMatchObject({ status: "issue", issue: { code: "unsupported" } });
  });
  it("writes a path that reads back the same", () => {
    const json: MathJson = ["Path", ["Tuple", ["Cos", "t"], times(2, ["Sin", "t"])], between(0, "t", 1.5)];
    const p = plot(latexOf(json));
    if (p.kind !== "parametric") throw new Error(p.kind);
    expect([p.from, p.to, p.x(1), p.y(1)]).toEqual([0, 1.5, Math.cos(1), 2 * Math.sin(1)]);
  });
});
