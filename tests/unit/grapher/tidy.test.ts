import { describe, expect, it } from "vitest";
import { Engine } from "@/lib/grapher/engine/engine";

const tidy = (...texts: string[]) => new Engine().tidied(texts);

describe("plain text that is pasted in", () => {
  it.each([
    ["y=x^2", "y=x^{2}"], ["y = sqrt(x)", "y=\\sqrt{x}"], ["x^2+y^2<=25", "x^{2}+y^{2}\\le 25"], ["r=2cos(3theta)", "r=2\\cos(3\\theta )"], ["(1,2)", "(1,2)"],
    ["int_0^3 x^2 dx", "\\int_{0}^{3}x^{2}\\,dx"], ["sum_(n=1)^10 n", "\\sum_{n=1}^{10}n"], ["lim_(x->0) sin(x)/x", "\\lim_{x\\to 0}\\frac{\\sin(x)}{x}"],
    ["x^10", "x^{10}"], ["x_12+1", "x_{12}+1"], ["d/dx x^3", "\\frac{d}{dx}\\left(x^{3}\\right)"], ["d^2/dx^2 sin(x)", "\\frac{d^{2}}{dx^{2}}\\left(\\sin(x)\\right)"],
    ["y>x and y<2", "y>x\\land y<2"], ["M=[[1,2],[3,4]]", "M=\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}"], ["[1,2,3]", "\\left[1,2,3\\right]"],
  ])("reads %s", (text, latex) => expect(tidy(text)[0]).toBe(latex));
  it("knows a function from the line that defines it, wherever that is", () => {
    expect(tidy("y=f(x+1)", "f(x)=x^3")).toEqual(["y=f(x+1)", "f(x)=x^{3}"]);
  });
  it("knows a sequence from the lines that define it", () => {
    expect(tidy("u_n=u_(n-1)+u_(n-2)", "u_0=0", "u_10")).toEqual(["u_{n}=u_{n-1}+u_{n-2}", "u_{0}=0", "u_{10}"]);
  });
  it("leaves LaTeX, and what it can’t read, as it was", () => {
    expect(tidy("\\frac{1}{2}", "y=((")).toEqual(["\\frac{1}{2}", "y=(("]);
  });
  it("means the same as before", () => {
    const engine = new Engine();
    for (const [text, value] of [["int_0^3 x^2 dx", 9], ["sum_(n=1)^10 n", 55], ["prod_(k=1)^5 k", 120], ["2^(1+2)", 8], ["-2^2", -4], ["(2+3)*4", 20]] as const) expect(engine.calculate(engine.tidied([text])[0]!).run()).toBeCloseTo(value, 9);
  });
});
