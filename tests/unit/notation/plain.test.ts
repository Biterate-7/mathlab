import { describe, expect, it } from "vitest";
import { fromPlain, symbolAtEnd, symbolsFrom } from "@/lib/notation/plain";

describe("mathematics typed as plain text", () => {
  it.each([
    ["∬ f(x,y) dx dy", "\\iint f(x,y)\\,dx\\,dy"],
    ["∮ f(z) dz", "\\oint f(z)\\,dz"],
    ["∫_0^1 x² dx", "\\int_0^1x^{2}\\,dx"],
    ["∑_(i=1)^n xᵢ", "\\sum_{i=1}^nx_{i}"],
    ["∀x ∈ ℝ, x² ≥ 0", "\\forall x\\in\\mathbb{R},x^{2}\\ge0"],
    ["A ∪ B ⊆ C", "A\\cup B\\subseteq C"],
    ["√(x²+y²)", "\\sqrt{x^{2}+y^{2}}"],
    ["∂f/∂x = 2αx", "\\frac{\\partial f}{\\partial x}=2\\alpha x"],
    ["iint_D f(x,y) dx dy", "\\iint_Df(x,y)\\,dx\\,dy"],
    ["∇ × F = 0", "\\nabla\\times F=0"],
    ["x <= 3", "x\\le3"],
    ["p => q", "p\\Rightarrow q"],
    ["θ = 30°", "\\theta=30\\degree"],
    ["∂²f/∂x∂y", "\\frac{\\partial^{2}f}{\\partial x\\partial y}"],
    ["lim_(x→0) sin(x)/x", "\\lim_{x\\to0}\\sin(x)/x"],
    ["P(A|B)", "P(A|B)"],
    ["abs(x) ≤ 3", "\\left|x\\right|\\le3"],
    ["abs(abs(x)-1) ≤ 3", "\\left|\\left|x\\right|-1\\right|\\le3"],
    ["sin(θ)^10", "\\sin(\\theta)^{10}"],
  ])("writes %s", (text, latex) => expect(fromPlain(text)).toBe(latex));

  it.each(["the integral of x", "x + 1", "We know ∬ is a double integral", "introduction to ∫", "", "hello", "50% of 20"])("leaves %s alone", (text) => expect(fromPlain(text)).toBeNull());
});

describe("names typed in a line of plain text", () => {
  it.each([["iint", "∬"], ["x = alpha", "α"], ["forall x in RR", "ℝ"], ["oiint", "∯"], ["p neq", "≠"]])("knows the symbol at the end of %s", (text, char) => expect(symbolAtEnd(text)?.char).toBe(char));
  // Names that are English words, and names within a sentence, stay as they are.
  it.each(["sum", "the iint", "differentiate alpha", "integral", "introduction", "x in", "because", "find pi"])("leaves %s alone", (text) => expect(symbolAtEnd(text)).toBeNull());
  it("suggests a symbol from the first letters of its name", () => {
    expect(symbolsFrom("iin")?.found.map((n) => n.char)).toEqual(["∬"]);
    expect(symbolsFrom("the iin")).toBeNull();
  });
});
