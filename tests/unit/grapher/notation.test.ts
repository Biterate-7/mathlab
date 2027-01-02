import { describe, expect, it } from "vitest";
import { DEFAULT_OPTIONS, Engine } from "@/lib/grapher/engine/engine";

const read = (latex: string) => {
  const engine = new Engine();
  engine.update([{ id: "0", kind: "line", latex }], DEFAULT_OPTIONS);
  return engine.statements[0]!;
};
const problem = (latex: string) => read(latex).problem?.message;
describe("notation in graphs", () => {
  it.each(["y=x\\bmod3", "y=\\iint_0^1xy\\,dx\\,dy", "\\iiint_0^1xyz\\,dx\\,dy\\,dz", "y=x⋅2", "y=α", "y=\\left\\lfloor x\\right\\rfloor", "x≤3", "y=\\operatorname{\\mathrm{normalpdf}}\\left(x,0,1\\right)"])("takes %s", (latex) => {
    const told = problem(latex);
    // A letter without a value only needs a slider.
    expect(told === undefined || latex.includes("α")).toBe(true);
  });
  it.each([["7\\bmod3", 1], ["\\iint_0^1xy\\,dx\\,dy", 0.25], ["\\iiint_0^2 1\\,dx\\,dy\\,dz", 8], ["3⋅2", 6]])("works out %s", (latex, value) => expect(read(latex).value).toBeCloseTo(value, 8));
  it("says what it can't use, by its name", () => {
    expect(problem("y=\\nabla x")).toBe("MathLab can write ∇ (Nabla), but can’t use it in a graph.");
    expect(problem("y=∇x")).toBe("MathLab can write ∇ (Nabla), but can’t use it in a graph.");
    expect(problem("y=\\iint xy\\,dx\\,dy")).toMatch(/limits/);
  });
  it("doesn't trip over a line that reads as it did before", () => {
    for (const latex of ["y=x^2", "y=5\\times x", "y=\\sin(x)", "x^2+y^2=9", "y=\\int_0^xt^2dt"]) expect([latex, problem(latex)]).toEqual([latex, undefined]);
  });
});
