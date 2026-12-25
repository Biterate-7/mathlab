import { describe, expect, it } from "vitest";
import { exploreSeries, type SeriesValue } from "@/lib/math/series";

const explore = (term: string, more: Partial<Parameters<typeof exploreSeries>[0]> = {}): SeriesValue => {
  const result = exploreSeries({ term, index: "k", from: 1, to: 10, infinite: false, ...more });
  if (result.status === "issue") throw new Error(result.issue.message);
  return result.value;
};
const issue = (term: string, more: Partial<Parameters<typeof exploreSeries>[0]> = {}) => {
  const result = exploreSeries({ term, index: "k", from: 1, to: 10, infinite: false, ...more });
  return result.status === "issue" ? result.issue.message : null;
};
const judged = (term: string, from = 1) => explore(term, { infinite: true, from, to: from + 9 }).convergence!;

describe("finite sums", () => {
  it("adds exactly, term by term", () => {
    const s = explore("k");
    expect(s.terms.map((t) => t.value)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(s.partial.map((t) => t.latex)).toEqual(["1", "3", "6", "10", "15", "21", "28", "36", "45", "55"]);
    expect(s.total).toMatchObject({ latex: "55", exact: true, decimal: null });
    expect(s.convergence).toBeNull();
  });
  it.each([
    ["k", 1, "\\frac{n(n+1)}{2}"],
    ["k^2", 1, "\\frac{n(n+1)(2n+1)}{6}"],
    ["k^3", 1, "\\frac{n^{2}(n+1)^{2}}{4}"],
    ["2k-1", 1, "n^{2}"],
    ["2k+1", 0, "(n+1)^{2}"],
    ["3", 1, "3n"],
    ["\\frac{1}{2^k}", 1, "1-\\frac{1}{2^{n}}"],
    ["2^k", 0, "2\\cdot 2^{n}-1"],
    ["3\\cdot 2^{-k}", 0, "6-\\frac{3}{2^{n}}"],
    ["\\left(-2\\right)^k", 0, "\\frac{1}{3}+\\frac{2}{3}\\cdot \\left(-2\\right)^{n}"],
  ])("finds a formula for the sum of %s from %d", (term, from, latex) => {
    expect(explore(term, { from, to: from + 7 }).closedForm).toEqual({ letter: "n", latex });
  });
  it("uses another letter when the index is n, and reads any index", () => {
    expect(explore("n^2", { index: "n" }).closedForm?.latex).toBe("\\frac{N(N+1)(2N+1)}{6}");
    expect(explore("i", { index: "i" }).total.latex).toBe("55");
    expect(explore("e", { index: "e" }).total.latex).toBe("55");
  });
  it("keeps fractions exact and says when a value is rounded", () => {
    expect(explore("\\frac{1}{k}", { to: 4 }).total).toMatchObject({ latex: "\\frac{25}{12}", exact: true, decimal: "2.083333333" });
    const roots = explore("\\sqrt{k}", { to: 3 });
    expect(roots.total.exact).toBe(false);
    expect(roots.total.value).toBeCloseTo(1 + Math.SQRT2 + Math.sqrt(3), 12);
    expect(roots.closedForm).toBeNull();
  });
  it("handles negative and shifted ranges", () => {
    expect(explore("k", { from: -3, to: 5 }).total.latex).toBe("9");
    expect(explore("k", { from: 4, to: 6 }).closedForm?.latex).toBe("\\frac{(n-3)(n+4)}{2}");
  });
  it("explains terms it can’t add", () => {
    expect(issue("")).toMatch(/Write the term/);
    expect(issue("\\frac{1}{k-3}")).toBe("The term has no value when k is 3.");
    expect(issue("a k")).toMatch(/a has no value/);
    expect(issue("k", { index: "n" })).toMatch(/The index is n/);
    expect(issue("\\sqrt{-k}")).toMatch(/no value when k is 1/);
  });
});

describe("infinite series", () => {
  it.each([
    ["\\frac{1}{2^k}", 1, "1"],
    ["\\frac{1}{2^k}", 0, "2"],
    ["\\left(-\\frac{1}{3}\\right)^k", 0, "\\frac{3}{4}"],
    ["0.5^k", 0, "2"],
    ["\\frac{k}{2^k}", 1, "2"],
    ["\\frac{k^2}{3^k}", 1, "\\frac{3}{2}"],
    ["\\frac{1}{k^2}", 1, "\\frac{\\pi^{2}}{6}"],
    ["\\frac{1}{k(k+1)}", 1, "1"],
    ["\\frac{1}{k^2+3k+2}", 0, "1"],
    ["\\frac{1}{k!}", 0, "e"],
    ["\\frac{1}{k!}", 1, "e-1"],
    ["\\frac{2^k}{k!}", 0, "e^{2}"],
    ["\\frac{(-1)^{k+1}}{k}", 1, "\\ln 2"],
  ])("sums %s from %d exactly", (term, from, latex) => {
    expect(judged(term, from)).toMatchObject({ verdict: "converges", limit: { latex } });
  });
  it.each([
    ["\\frac{1}{k^3}", "Comparison with a p-series"],
    ["\\frac{1}{k^{1.5}}", "Comparison with a p-series"],
    ["\\frac{(-1)^k}{\\sqrt{k}}", "Alternating series test"],
    ["\\frac{1}{(2k+1)!}", "Ratio test"],
    ["e^{-k}", "Ratio test"],
  ])("shows that %s converges without inventing its sum", (term, test) => {
    expect(judged(term)).toMatchObject({ verdict: "converges", limit: null, test });
  });
  it.each([
    ["\\frac{1}{k}"], ["\\frac{1}{\\sqrt{k}}"], ["\\frac{k}{k+1}"], ["2^k"], ["k"], ["\\frac{k!}{10^k}"], ["\\frac{1}{100k+7}"], ["\\frac{1}{2^k}+\\frac{1}{k}"], ["(-2)^k"], ["\\cos\\left(\\frac{1}{k}\\right)"],
  ])("shows that %s diverges", (term) => {
    expect(judged(term)).toMatchObject({ verdict: "diverges", limit: null });
  });
  it("refuses a series with an undefined term, even one far beyond those shown", () => {
    expect(issue("\\frac{1}{k-50}", { infinite: true })).toBe("The term has no value when k is 50, so the series isn’t defined.");
  });
  it("tells oscillation from divergence", () => {
    expect(judged("(-1)^k", 0)).toMatchObject({ verdict: "oscillates", reason: expect.stringContaining("$1$ and $0$") });
    expect(judged("(-1)^{k+1}")).toMatchObject({ verdict: "oscillates", reason: expect.stringContaining("$1$ and $0$") });
  });
  it("admits what it can’t settle, however steady the partial sums look", () => {
    // Σ 1/(k (ln k)²) converges and Σ 1/(k ln k) diverges, and neither can be told from its partial sums.
    for (const term of ["\\frac{1}{k\\ln(k)}", "\\frac{1}{k\\ln(k)^2}", "\\frac{\\sin(k)}{k}"]) {
      expect(judged(term, 2)).toMatchObject({ verdict: "unknown", test: null, limit: null });
    }
  });
});

it("offers a picture only for the sums it shows", () => {
  expect(explore("k").arrangement).toBe("triangle");
  expect(explore("2k-1").arrangement).toBe("gnomon");
  expect(explore("2k+1", { from: 0 }).arrangement).toBe("gnomon");
  expect(explore("k^2").arrangement).toBe("squares");
  expect(explore("\\frac{1}{2^k}").arrangement).toBe("halves");
  for (const [term, from] of [["k", 2], ["2k-1", 2], ["\\frac{1}{3^k}", 1], ["k+0.1", 1], ["\\frac{1}{2^k}", 0]] as const) {
    expect(explore(term, { from }).arrangement).toBeNull();
  }
});
