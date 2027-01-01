import { describe, expect, it } from "vitest";
import { CannotTest, goodnessOfFit, independence, meanT, meanZ, meansT, meansZ, pdfOf, proportion, proportions, sampleOf } from "@/lib/grapher/analysis/inference";
import { chiInverse, normalInverse, tInverse } from "@/lib/grapher/analysis/distributions";

/** Area under a density, as a check that doesn't use the same formulas. */
function area(f: (x: number) => number, a: number, b: number, n = 20_000): number {
  const h = (b - a) / n;
  let total = f(a) + f(b);
  for (let k = 1; k < n; k += 1) total += f(a + k * h) * (k % 2 ? 4 : 2);
  return (total * h) / 3;
}

describe("critical values match printed tables", () => {
  it("normal", () => {
    expect(normalInverse(0.975)).toBeCloseTo(1.959964, 6);
    expect(normalInverse(0.95)).toBeCloseTo(1.644854, 6);
  });
  it("t", () => {
    expect(tInverse(0.975, 10)).toBeCloseTo(2.228139, 5);
    expect(tInverse(0.95, 1)).toBeCloseTo(6.313752, 5);
    expect(tInverse(0.995, 30)).toBeCloseTo(2.749996, 5);
  });
  it("chi-squared", () => {
    expect(chiInverse(0.95, 1)).toBeCloseTo(3.841459, 5);
    expect(chiInverse(0.95, 4)).toBeCloseTo(9.487729, 5);
    expect(chiInverse(0.99, 10)).toBeCloseTo(23.209251, 5);
  });
});

describe("means", () => {
  it("one mean with a known spread", () => {
    const out = meanZ({ n: 36, mean: 52 }, 6, 50, "two", 0.05);
    expect(out.statistic).toBeCloseTo(2, 12);
    expect(out.p).toBeCloseTo(0.0455003, 6);
    expect(out.interval!.low).toBeCloseTo(50.040036, 5);
    expect(out.interval!.high).toBeCloseTo(53.959964, 5);
  });
  it("one mean with a spread from the sample", () => {
    // Student’s sleep data, second drug: t = 3.6799 on 9 degrees of freedom, p = 0.005076.
    const out = meanT(sampleOf([1.9, 0.8, 1.1, 0.1, -0.1, 4.4, 5.5, 1.6, 4.6, 3.4]), 0, "two", 0.05);
    expect(out.statistic).toBeCloseTo(3.6799, 4);
    expect(out.distribution.df).toBe(9);
    expect(out.p).toBeCloseTo(0.005076, 5);
    expect(out.interval!.low).toBeCloseTo(0.8976775, 5);
    expect(out.interval!.high).toBeCloseTo(3.7623225, 5);
  });
  it("two means, with separate and with shared spreads", () => {
    // Student’s sleep data: Welch t = -1.8608, df = 17.776, p = 0.07939; pooled p = 0.07919.
    const a = sampleOf([0.7, -1.6, -0.2, -1.2, -0.1, 3.4, 3.7, 0.8, 0, 2]);
    const b = sampleOf([1.9, 0.8, 1.1, 0.1, -0.1, 4.4, 5.5, 1.6, 4.6, 3.4]);
    const welch = meansT(a, b, false, 0, "two", 0.05);
    expect(welch.statistic).toBeCloseTo(-1.8608, 4);
    expect(welch.distribution.df).toBeCloseTo(17.776, 3);
    expect(welch.p).toBeCloseTo(0.07939, 5);
    const pooled = meansT(a, b, true, 0, "two", 0.05);
    expect(pooled.distribution.df).toBe(18);
    expect(pooled.p).toBeCloseTo(0.07919, 5);
    expect(meansT(a, b, true, 0, "less", 0.05).p).toBeCloseTo(0.07919 / 2, 5);
    expect(meansT(a, b, true, 0, "greater", 0.05).p).toBeCloseTo(1 - 0.07919 / 2, 5);
  });
  it("two means with known spreads", () => {
    const out = meansZ({ n: 50, mean: 10 }, { n: 40, mean: 9 }, 2, 2.5, 0, "greater", 0.05);
    expect(out.statistic).toBeCloseTo(1 / Math.sqrt(4 / 50 + 6.25 / 40), 12);
  });
});

describe("proportions", () => {
  it("one", () => {
    const out = proportion(60, 100, 0.5, "greater", 0.05);
    expect(out.statistic).toBeCloseTo(2, 12);
    expect(out.p).toBeCloseTo(0.02275, 5);
  });
  it("two", () => {
    const out = proportions(45, 100, 30, 100, "two", 0.05);
    expect(out.statistic).toBeCloseTo(0.15 / Math.sqrt(0.375 * 0.625 * 0.02), 10);
    expect(out.p).toBeCloseTo(0.028460, 5);
  });
});

describe("counts", () => {
  it("goodness of fit for a die", () => {
    const out = goodnessOfFit([5, 8, 9, 8, 10, 20], null, 0, 0.05);
    expect(out.statistic).toBeCloseTo(13.4, 10);
    expect(out.distribution.df).toBe(5);
    expect(out.p).toBeCloseTo(0.019905, 5);
    expect(out.expected).toEqual([[10, 10, 10, 10, 10, 10]]);
  });
  it("takes ratios for what is expected", () => {
    // Mendel’s peas, 9 : 3 : 3 : 1.
    const out = goodnessOfFit([315, 108, 101, 32], [9, 3, 3, 1], 0, 0.05);
    expect(out.statistic).toBeCloseTo(0.470024, 5);
    expect(out.p).toBeCloseTo(0.925426, 5);
  });
  it("independence", () => {
    const out = independence([[20, 30], [30, 20]], 0.05);
    expect(out.statistic).toBeCloseTo(4, 12);
    expect(out.distribution.df).toBe(1);
    expect(out.p).toBeCloseTo(0.0455003, 6);
  });
});

describe("the picture agrees with the number", () => {
  it("p is the area under the curve past the statistic", () => {
    const t = meanT({ n: 12, mean: 5.4, sd: 1.1 }, 5, "greater", 0.05);
    expect(0.5 - area((x) => pdfOf(t.distribution, x), 0, t.statistic)).toBeCloseTo(t.p, 8);
    const chi = independence([[12, 9, 5], [6, 11, 14]], 0.05);
    expect(1 - area((x) => pdfOf(chi.distribution, x), 0, chi.statistic)).toBeCloseTo(chi.p, 6);
  });
  it("the critical values cut off the significance level", () => {
    const t = meanT({ n: 12, mean: 5.4, sd: 1.1 }, 5, "two", 0.1);
    expect(area((x) => pdfOf(t.distribution, x), t.critical[0]!, t.critical[1]!)).toBeCloseTo(0.9, 8);
  });
});

describe("what can’t be tested", () => {
  it.each([
    () => meanT(sampleOf([3]), 0, "two", 0.05), () => meanT(sampleOf([2, 2, 2]), 0, "two", 0.05), () => proportion(11, 10, 0.5, "two", 0.05), () => proportion(5, 10, 1, "two", 0.05),
    () => meanZ({ n: 10, mean: 1 }, 0, 0, "two", 0.05), () => independence([[1, 2]], 0.05), () => independence([[0, 0], [1, 2]], 0.05), () => goodnessOfFit([1, 2], [1, 0], 0, 0.05), () => meanT({ n: 5, mean: 1, sd: 1 }, 0, "two", 1.5),
  ])("says so (%#)", (run) => expect(run).toThrow(CannotTest));
});
