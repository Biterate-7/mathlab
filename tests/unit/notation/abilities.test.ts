import { describe, expect, it } from "vitest";
import { DEFAULT_OPTIONS, Engine } from "@/lib/grapher/engine/engine";
import { read } from "@/lib/math/engine";
import { evaluateExpression } from "@/lib/math/evaluate";
import { NOTATION, notation, supportFor } from "@/lib/notation/registry";

const evaluate = (latex: string) => evaluateExpression({ latex, angleUnit: "radians" });
const answer = (latex: string) => {
  const result = evaluate(latex);
  return result.status === "value" ? (result.value.exact ?? result.value.decimal?.latex) : result.status === "issue" ? result.issue.message : result.status;
};

describe("what MathLab says it can do with notation", () => {
  it("calculates everything it says it calculates", () => {
    expect(NOTATION.filter((n) => n.does.calculates && evaluate(n.does.calculates).status !== "value").map((n) => `${n.id}  ${n.does.calculates}  ${answer(n.does.calculates!)}`)).toEqual([]);
  });
  it("graphs everything it says it graphs", () => {
    const trouble = (latex: string) => {
      const engine = new Engine();
      engine.update([{ id: "0", kind: "line", latex }], DEFAULT_OPTIONS);
      const problem = engine.statements[0]!.problem;
      // A letter without a value is one a slider can be made for.
      return problem && problem.missing.length === 0 ? problem.message : null;
    };
    expect(NOTATION.flatMap((n) => (n.does.graphs && trouble(n.does.graphs) ? [`${n.id}  ${n.does.graphs}  ${trouble(n.does.graphs)}`] : []))).toEqual([]);
  });
  it("reads everything it says it reads", () => {
    expect(NOTATION.filter((n) => n.does.reads && read(n.does.reads).status !== "parsed").map((n) => `${n.id}  ${n.does.reads}`)).toEqual([]);
  });
  it("never gives a value to something it doesn't say it calculates", () => {
    expect(NOTATION.filter((n) => !n.does.calculates && evaluate(n.shows).status === "value").map((n) => `${n.id}  ${n.shows}  ${answer(n.shows)}`)).toEqual([]);
  });
  it("sorts entries by how far they go", () => {
    expect(supportFor(notation("definite-integral")!)).toBe("calculated");
    expect(supportFor(notation("oiint")!)).not.toBe("calculated");
    expect(supportFor(notation("nabla")!)).toBe("written");
  });
});

describe("calculating with more notation", () => {
  it.each([
    ["a double integral with limits", "\\iint_{0}^{2}x\\,dx\\,dy", "4"],
    ["the same written the other way round", "\\iint^2_0x\\,dx\\,dy", "4"],
    ["a triple integral with limits", "\\iiint_{0}^{1}xyz\\,dx\\,dy\\,dz", "\\frac{1}{8}"],
    ["integrals with limits of their own", "\\int_0^1\\int_0^x xy\\,dy\\,dx", "\\frac{1}{8}"],
    ["square brackets with limits", "\\left[x^2\\right]_1^3", "8"],
    ["square brackets around square brackets", "\\left[\\left[x\\right]_0^1+x\\right]_0^2", "2"],
    ["a line that follows from another", "\\therefore 2+2", "4"],
    ["a dot product", "\\left(1,2,3\\right)\\cdot\\left(4,5,6\\right)", "32"],
    ["a dot product of columns", "\\begin{pmatrix}1\\\\2\\end{pmatrix}\\cdot\\begin{pmatrix}3\\\\4\\end{pmatrix}", "11"],
    ["a cross product", "(1,0,0)\\times(0,1,0)", "\\begin{pmatrix}0 \\\\ 0 \\\\ 1\\end{pmatrix}"],
    ["a union", "\\left\\{1,2\\right\\}\\cup\\left\\{2,3\\right\\}", "\\left\\{1,2,3\\right\\}"],
    ["an intersection of nothing", "\\left\\{1,2\\right\\}\\cap\\left\\{3\\right\\}", "\\varnothing"],
    ["an interval", "\\left[0,1\\right)", "\\left[0,1\\right)"],
    ["membership", "2\\in\\left\\{1,2\\right\\}", "\\text{True}"],
  ])("works out %s", (_, latex, expected) => expect(answer(latex)).toBe(expected));

  it("is honest about what it can only write", () => {
    expect(answer("\\nabla f")).toBe("MathLab can write ∇ (Nabla), but can’t calculate with it.");
    expect(answer("a\\propto b")).toMatch(/can write ∝/);
    expect(answer("\\oint x\\,dx")).toMatch(/can’t evaluate this reliably/);
    expect(answer("\\hbar")).toMatch(/^ℏ has no value/);
    expect(answer("\\foo")).toBe("\\foo isn’t recognised.");
  });
  it("leaves ordinary brackets and products alone", () => {
    expect(answer("3\\cdot4")).toBe("12");
    expect(answer("\\left(2+3\\right)\\times2")).toBe("10");
  });
});
