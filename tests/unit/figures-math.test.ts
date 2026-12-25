import { describe, expect, it } from "vitest";
import { exploreArea, exploreRevolution } from "@/lib/math/area";
import { compile } from "@/lib/math/compile";
import { approximate } from "@/lib/math/riemann";
import { measureSolid, type SolidInput } from "@/lib/math/solids";

const area = (expression: string, from: string, to: string, parameters: { symbol: string; value: number }[] = []) => {
  const result = exploreArea({ expression, from, to, parameters });
  if (result.status === "issue") throw new Error(result.issue.message);
  return result.value;
};
const areaIssue = (expression: string, from: string, to: string) => {
  const result = exploreArea({ expression, from, to, parameters: [] });
  return result.status === "issue" ? result : null;
};

describe("areas", () => {
  it("gives the exact integral, checked by a second method", () => {
    const a = area("x^2", "0", "2");
    expect(a.signed).toMatchObject({ latex: "\\frac{8}{3}", exact: true, check: { status: "verified" } });
    expect(a.geometric.latex).toBe("\\frac{8}{3}");
    expect(a.integral).toBe("\\int_{0}^{2}x^2\\,dx");
    expect(a).toMatchObject({ low: 0, high: 2, variable: "x", crossings: [] });
  });
  it("keeps signed and geometric area apart", () => {
    const cubic = area("x^3", "-1", "2");
    expect(cubic.signed.latex).toBe("\\frac{15}{4}");
    expect(cubic.geometric.latex).toBe("\\frac{17}{4}");
    expect(cubic.crossings).toEqual([{ value: 0, latex: "0" }]);
    const sine = area("\\sin(x)", "0", "2\\pi");
    expect(sine.signed.value).toBeCloseTo(0, 12);
    expect(sine.geometric).toMatchObject({ latex: "4", exact: true });
    expect(sine.crossings.map((c) => c.latex)).toEqual(["\\pi"]);
    const below = area("x^2-4", "-2", "2");
    expect(below.signed.latex).toBe("-\\frac{32}{3}");
    expect(below.geometric.latex).toBe("\\frac{32}{3}");
  });
  it("follows limits given backwards or equal", () => {
    expect(area("x", "2", "0")).toMatchObject({ signed: { latex: "-2" }, geometric: { latex: "2" } });
    expect(area("x", "1", "1")).toMatchObject({ signed: { latex: "0" }, geometric: { latex: "0" } });
  });
  it("labels a numerical value as one", () => {
    const a = area("e^{-x^2}", "0", "1");
    expect(a.signed.value).toBeCloseTo(0.746824132812427, 7);
    expect(area("\\sqrt{x^3+1}", "0", "1").signed.exact).toBe(false);
  });
  it("reads named functions, other letters and parameters", () => {
    expect(area("f(x)=x^2+1", "0", "1").signed.latex).toBe("\\frac{4}{3}");
    expect(area("t^2", "0", "3")).toMatchObject({ variable: "t", signed: { latex: "9" } });
    const a = area("a x^2+b", "0", "1", [{ symbol: "a", value: 3 }, { symbol: "b", value: 0.5 }]);
    expect(a.parameters).toEqual(["a", "b"]);
    expect(a.signed.latex).toBe("\\frac{3}{2}");
    expect(compile(a.json, ["x"])(2)).toBe(12.5);
    expect(area("a x", "0", "2").signed.latex).toBe("2");
  });
  it("refuses an area that doesn’t exist but still hands back the curve", () => {
    const pole = areaIssue("\\frac{1}{x}", "-1", "1");
    expect(pole?.issue.message).toMatch(/isn’t defined for every value/);
    expect(pole?.curve?.variable).toBe("x");
    expect(areaIssue("x^2", "0", "\\infty")?.issue.message).toMatch(/finite/);
    expect(areaIssue("x^2", "0", "")?.issue.message).toMatch(/upper limit/);
    expect(areaIssue("", "0", "1")?.curve).toBeNull();
    expect(areaIssue("x^2+y^2=1", "0", "1")?.issue.message).toMatch(/equation/);
  });
});

describe("Riemann sums", () => {
  const f = (x: number) => x * x;
  it("samples each strip where its method says", () => {
    expect(approximate(f, 0, 2, 4, "left").sum).toBe(1.75);
    expect(approximate(f, 0, 2, 4, "right").sum).toBe(3.75);
    expect(approximate(f, 0, 2, 4, "midpoint").sum).toBe(2.625);
    expect(approximate(f, 0, 2, 4, "trapezium").sum).toBe(2.75);
    expect(approximate(f, 0, 2, 4, "midpoint").strips.map((s) => s.sample)).toEqual([0.25, 0.75, 1.25, 1.75]);
  });
  it("closes in on the integral at the rate theory gives", () => {
    const error = (n: number, method: "left" | "midpoint" | "trapezium") => Math.abs(approximate(f, 0, 2, n, method).sum - 8 / 3);
    expect(error(100, "left") / error(200, "left")).toBeCloseTo(2, 1);
    expect(error(100, "midpoint") / error(200, "midpoint")).toBeCloseTo(4, 3);
    expect(error(100, "trapezium") / error(100, "midpoint")).toBeCloseTo(2, 3);
  });
  it("changes sign with the limits, and reports a gap instead of a number", () => {
    expect(approximate(f, 2, 0, 4, "midpoint").sum).toBe(-2.625);
    expect(approximate((x) => 1 / x, 0, 1, 4, "left")).toMatchObject({ gap: 0 });
    expect(approximate((x) => 1 / x, 0, 1, 4, "right").gap).toBeNull();
  });
});

describe("solids of revolution", () => {
  const turn = (expression: string, from: string, to: string, axis: "x" | "y") => exploreRevolution({ expression, from, to, axis, parameters: [] });
  const volume = (...args: Parameters<typeof turn>) => {
    const result = turn(...args);
    if (result.status === "issue") throw new Error(result.issue.message);
    return result.value.volume;
  };
  it("agrees with solids whose volume is known", () => {
    expect(volume("x", "0", "3", "x").value).toBeCloseTo(9 * Math.PI, 9);
    expect(volume("\\sqrt{4-x^2}", "-2", "2", "x").value).toBeCloseTo((32 * Math.PI) / 3, 9);
    expect(volume("2", "0", "5", "x").latex).toMatch(/^20\\pi$/);
    // A cylinder of radius 2 and height 3 less nothing, by shells.
    expect(volume("3", "0", "2", "y").value).toBeCloseTo(12 * Math.PI, 9);
    expect(volume("x^2", "0", "2", "y").value).toBeCloseTo(8 * Math.PI, 9);
    expect(volume("x^2", "-2", "0", "y").value).toBeCloseTo(8 * Math.PI, 9);
  });
  it("counts parts below the axis as solid too", () => {
    expect(volume("x-1", "0", "2", "x").value).toBeCloseTo((2 * Math.PI) / 3, 9);
    expect(volume("x-1", "0", "2", "y").value).toBeCloseTo(2 * Math.PI * (1 / 6 + 5 / 6), 9);
  });
  it("refuses a region that would overlap itself", () => {
    expect(turn("x^2", "-1", "2", "y")).toMatchObject({ status: "issue", issue: { message: expect.stringContaining("both sides") }, curve: { variable: "x" } });
  });
});

describe("solids", () => {
  const base: SolidInput = { shape: "sphere", radius: 4, height: 5, width: 3, length: 2, section: null };
  const measure = (more: Partial<SolidInput>) => {
    const result = measureSolid({ ...base, ...more });
    if (result.status === "issue") throw new Error(result.issue.message);
    return result.value;
  };
  it.each([
    [{ shape: "sphere" }, 256 * Math.PI / 3, 64 * Math.PI],
    [{ shape: "cube" }, 27, 54],
    [{ shape: "cuboid" }, 30, 62],
    [{ shape: "cylinder" }, 80 * Math.PI, 72 * Math.PI],
    [{ shape: "cone", radius: 3, height: 4 }, 12 * Math.PI, 24 * Math.PI],
    [{ shape: "sphere", radius: 0.5 }, Math.PI / 6, Math.PI],
  ] as [Partial<SolidInput>, number, number][])("measures %o", (more, volume, surface) => {
    const { measurements } = measure(more);
    expect(measurements.map((m) => m.name)).toEqual(["Volume", "Surface area"]);
    expect(measurements[0]!.value).toBeCloseTo(volume, 9);
    expect(measurements[1]!.value).toBeCloseTo(surface, 9);
    expect(measurements[0]).toMatchObject({ exact: true, check: { status: "verified" } });
  });
  it("gives a sphere of radius 4 its exact measurements", () => {
    expect(measure({}).measurements.map((m) => m.latex)).toEqual(["\\frac{256\\pi}{3}", "64\\pi"]);
  });
  it("cuts a sphere in circles that grow to the middle and shrink again", () => {
    const at = (section: number) => measure({ section }).section!.value;
    expect(at(4)).toBeCloseTo(16 * Math.PI, 9);
    expect(at(1)).toBeCloseTo(7 * Math.PI, 9);
    expect(at(7)).toBeCloseTo(at(1), 9);
    expect(at(0)).toBe(0);
    expect(measure({ section: 9 }).section).toBeNull();
  });
  it("gives a plane an area and no volume", () => {
    expect(measure({ shape: "plane", section: 1 })).toMatchObject({ measurements: [{ name: "Area", latex: "6" }], section: null });
  });
});
