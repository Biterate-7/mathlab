import { ComputeEngine } from "@cortex-js/compute-engine";
import { describe, expect, it } from "vitest";
import { gamma } from "@/lib/math/compile";
import { evaluateExpression, formatDecimal, parseExpression } from "@/lib/math/evaluate";
import { createPlot, looksGraphable, type Plot } from "@/lib/math/plot";

const L = String.raw;

/** Writes a result the way the interface reads it: "= exact ≈ decimal". */
function calc(latex: string, angleUnit: "radians" | "degrees" = "radians"): string {
  const result = evaluateExpression({ latex, angleUnit });
  if (result.status === "empty") return "empty";
  if (result.status === "issue") return `${result.issue.code}: ${result.issue.message}`;
  const { exact, decimal } = result.value;
  return [exact && `= ${exact}`, decimal && `${decimal.relation} ${decimal.latex}`].filter(Boolean).join(" ");
}

describe("calculations", () => {
  it.each([
    [L`2+2`, "= 4"],
    [L`2+2=`, "= 4"],
    [L`2\times3^{2}-\frac{8}{4}`, "= 16"],
    [L`-2^2`, "= -4"],
    [L`2^{3^2}`, "= 512"],
    [L`0.1+0.2`, "= 0.3"],
    [L`12.5\times4`, "= 50"],
    [L`5!`, "= 120"],
    [L`\frac{10^{20}+1}{1}-10^{20}`, "= 1"],
    [L`\log_2 8`, "= 3"],
    [L`\ln(\exponentialE)`, "= 1"],
    [L`\binom{5}{2}`, "= 10"],
    [L`\sum_{k=1}^{10}k^2`, "= 385"],
    [L`\prod_{k=1}^5k`, "= 120"],
    [L`\sqrt[3]{-8}`, "= -2"],
    [L`3\times10^{8}`, L`= 300\,000\,000`],
    [L`\int_0^{\pi}\sin x\,\mathrm{d}x`, "= 2"],
    [L`\lim_{x\to0}\frac{\sin x}{x}`, "= 1"],
    [L`\exponentialE^{\imaginaryI\pi}`, "= -1"],
    [L`\begin{vmatrix}1&2\\3&4\end{vmatrix}`, "= -2"],
    [L`2=2`, L`= \text{True}`],
    [L`3<2`, L`= \text{False}`],
  ])("%s %s", (latex, expected) => expect(calc(latex)).toBe(expected));

  it("shows an exact form beside its decimal", () => {
    expect(calc(L`\frac13+\frac14`)).toBe(L`= \frac{7}{12} ≈ 0.583333333333`);
    expect(calc(L`2^{-3}`)).toBe(L`= \frac{1}{8} = 0.125`);
    expect(calc(L`\sqrt8`)).toBe(L`= 2\sqrt{2} ≈ 2.82842712475`);
    expect(calc(L`\int_0^1x^2dx`)).toBe(L`= \frac{1}{3} ≈ 0.333333333333`);
    expect(calc(L`\sum_{n=1}^{\infty}\frac{1}{n^2}`)).toBe(L`= \frac{\pi^2}{6} ≈ 1.64493406685`);
  });

  it("marks rounded and estimated values as approximate", () => {
    expect(calc(L`0.5\sqrt2`)).toBe("≈ 0.707106781187");
    expect(calc(L`\int_0^1\sin(x^2)dx`)).toBe("≈ 0.310268301723");
    expect(calc("100!")).toBe(L`≈ 9.33262154439\times10^{157}`);
    expect(calc("10^{10^{10}}")).toContain(L`= 1\times10^{10000000000}`);
  });

  it("stops work that would never finish", () => {
    const started = performance.now();
    expect(calc(L`\sum_{k=1}^{1000000000}\sin(k^2)`)).toMatch(/^too-long/);
    expect(performance.now() - started).toBeLessThan(4000);
  });

  it("respects the angle unit", () => {
    expect(calc(L`\sin30`, "degrees")).toBe(L`= \frac{1}{2} = 0.5`);
    expect(calc(L`\arctan1`, "degrees")).toBe("= 45");
    expect(calc(L`\sin\frac{\pi}{6}`)).toBe(L`= \frac{1}{2} = 0.5`);
    expect(calc(L`\sin30`)).toContain("≈ -0.98803162409");
  });

  it("handles matrices and complex numbers", () => {
    expect(calc(L`\begin{pmatrix}1&2\\3&4\end{pmatrix}\begin{pmatrix}5&6\\7&8\end{pmatrix}`)).toBe(
      L`= \begin{pmatrix}19 & 22 \\ 43 & 50\end{pmatrix}`,
    );
    expect(calc(L`(1+2\imaginaryI)(3-\imaginaryI)`)).toMatch(/5.*5.*i/);
    expect(calc(L`\sqrt{-4}`)).toMatch(/2.*i/i);
  });

  it.each([
    ["", "empty"],
    [L`\frac{1}{0}`, "undefined-value"],
    [L`\frac00`, "undefined-value"],
    [L`\tan\frac{\pi}{2}`, "undefined-value"],
    [L`x+1`, "undefined-symbol: x has no value"],
    [L`x^2=4`, "unsupported: This is an equation"],
    [L`2+`, "incomplete"],
    [L`\frac{2}{\placeholder{}}`, "incomplete"],
    [L`2\placeholder{}`, "incomplete"],
    [L`(2+3`, "syntax: A bracket"],
    [L`\foo{2}`, L`syntax: \foo isn’t recognised`],
    [L`1,000+1`, "syntax: Commas"],
    [L`f(2)`, "unsupported"],
    [L`\text{hello}`, "syntax: This is text"],
    [L`\int_{-1}^{1}\frac{1}{x}dx`, "un"],
    [L`\lim_{x\to0}\frac1x`, "un"],
  ])("refuses %s with %s", (latex, expected) => expect(calc(latex)).toMatch(new RegExp(`^${expected.replace(/\\/g, "\\\\")}`)));

  it("reports divergence instead of a finite value", () => {
    expect(calc(L`\int_{-1}^{1}\frac{1}{x^2}dx`)).toBe(L`= \infty`);
    expect(calc(L`\sum_{n=1}^{\infty}\frac1n`)).toBe(L`= \infty`);
  });

  it("says how an ambiguous division was read", () => {
    const result = evaluateExpression({ latex: L`6\div2(1+2)`, angleUnit: "radians" });
    expect(result).toMatchObject({ value: { exact: "1", note: expect.stringContaining("divisor") } });
    expect(evaluateExpression({ latex: L`6\div2`, angleUnit: "radians" })).toMatchObject({ value: { note: null } });
  });

  it.each([
    ["0.99999999999999", "1"],
    ["-1234567.5", L`-1\,234\,567.5`],
    ["0.000001234", L`0.000001234`],
    ["1.5e-9", L`1.5\times10^{-9}`],
    ["1e+20", L`1\times10^{20}`],
    ["1000", "1000"],
  ])("formats %s as %s", (text, latex) => expect(formatDecimal(text)?.latex).toBe(latex));
});

type Curve = Exclude<Plot, { kind: "point" | "parametric" }>;
function plot(latex: string): Curve {
  const result = plotAny(latex);
  if (result.kind === "point" || result.kind === "parametric") throw new Error(`${latex} is a ${result.kind}`);
  return result;
}
function plotAny(latex: string): Plot {
  const parsed = parseExpression({ latex });
  if (parsed.status !== "parsed") throw new Error(`${latex}: ${JSON.stringify(parsed)}`);
  const result = createPlot(parsed.json);
  if (result.status !== "plot") throw new Error(`${latex}: ${result.issue.message}`);
  return result.plot;
}
function plotIssue(latex: string): string {
  const parsed = parseExpression({ latex });
  if (parsed.status === "issue") return parsed.issue.message;
  if (parsed.status === "empty") return "empty";
  const result = createPlot(parsed.json);
  return result.status === "issue" ? result.issue.message : "no issue";
}

describe("graph expressions", () => {
  // The engine evaluates each expression independently of our compiler.
  const ce = new ComputeEngine();
  it.each([
    "x^2", "x^2-4x+3", L`\frac1x`, L`\sin x`, L`\sin(x)`, L`2\sin x\cos x`, L`\sin^2x`, "e^x", L`\exponentialE^{-x}`,
    L`xe^{-x}`, "x(x+1)", L`(x-1)(x+2)`, L`\ln x`, L`\log x`, L`\log_2 x`, L`\log_3 x`, L`\sqrt{x}`, L`\sqrt[3]{x}`,
    L`x^{\frac23}`, L`x^{-2}`, "|x-3|", L`\arctan x`, L`\tan^{-1}(x)`, L`\sinh x`, L`\lfloor x\rfloor`,
    L`\sum_{n=0}^{5}\frac{x^n}{n!}`, L`\sin(2\pi x)`, L`3\frac12x`, L`3\frac12`, L`2^{x}`, L`\frac{x+1}{x-1}`,
    L`\sec x`, L`\cos(x)^2`, L`x\cdot\sin x`, L`-x^2`, L`\max(x,1)`, L`\exp(x)`, L`x!`, L`\frac{d}{dx}(x^3)`, L`0.5x`,
  ])("compiles %s correctly", (latex) => {
    const { kind, f } = plot(latex);
    expect(kind).toBe("y-of-x");
    for (const x of [0.7, 2.3, 4]) {
      const expected = ce.parse(latex).evaluate().subs({ x }).N().re;
      expect((f as (x: number) => number)(x)).toBeCloseTo(expected, 8);
    }
  });

  it("uses real roots for negative inputs", () => {
    const at = (latex: string, x: number) => (plot(latex).f as (x: number) => number)(x);
    expect(at(L`\sqrt[3]{x}`, -8)).toBeCloseTo(-2);
    expect(at(L`x^{\frac13}`, -8)).toBeCloseTo(-2);
    expect(at(L`x^{\frac23}`, -8)).toBeCloseTo(4);
    expect(at(L`\sqrt{x}`, -4)).toBeNaN();
    expect(at(L`\ln x`, -1)).toBeNaN();
  });

  it("recognises each form of equation", () => {
    expect(plot("y=x^2").kind).toBe("y-of-x");
    expect(plot("x^2=y").kind).toBe("y-of-x");
    expect(plot("f(x)=x^2").kind).toBe("y-of-x");
    expect((plot("g(t)=t^2").f as (x: number) => number)(3)).toBe(9);
    expect(plot("x=3").kind).toBe("x-of-y");
    expect(plot("x=y^2").kind).toBe("x-of-y");
    const circle = plot("x^2+y^2=4");
    expect(circle.kind).toBe("implicit");
    expect(circle.f(2, 0)).toBe(0);
    expect(plot("5").f(1, 0)).toBe(5);
  });

  it.each([
    ["y=ax", "a has no value"],
    ["y=f(x)", "f isn’t defined"],
    ["y=", "empty"],
    [L`y=\frac{x}{\placeholder{}}`, "empty"],
    ["y>x", "Inequalities"],
    ["x+y", "as an equation"],
    ["1=2", "nothing to graph"],
    [L`\left[1,2\right]`, "can’t be graphed"],
    [L`y=\imaginaryI x`, "Complex"],
    [L`y=\sum_{n=0}^{\infty}x^n`, "Infinite sums"],
    [L`y=\begin{pmatrix}1&2\\3&4\end{pmatrix}`, "can’t be graphed"],
  ])("explains why %s can’t be drawn", (latex, message) => expect(plotIssue(latex)).toContain(message));

  it("draws points", () => {
    expect(plotAny("(1,2)")).toEqual({ kind: "point", x: 1, y: 2 });
    expect(plotAny(L`\left(-\frac12,\sqrt{4}\right)`)).toEqual({ kind: "point", x: -0.5, y: 2 });
    expect(plotAny("A=(0,3)")).toEqual({ kind: "point", x: 0, y: 3 });
  });

  it("offers graphing only where it makes sense", () => {
    expect(["y=x^2", L`\sin x`, "2x+1", "x"].every(looksGraphable)).toBe(true);
    expect([L`\exp(2)`, L`\frac12`, "a+b", L`\begin{pmatrix}x\end{pmatrix}`].some(looksGraphable)).toBe(false);
  });

  it("computes the gamma function", () => {
    expect(gamma(5)).toBe(24);
    expect(gamma(0.5)).toBeCloseTo(Math.sqrt(Math.PI), 10);
    expect(gamma(-1)).toBeNaN();
  });
});
