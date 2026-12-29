import { describe, expect, it } from "vitest";
import { compared, comparisonText } from "@/lib/diagram/compare";
import { Draft } from "@/lib/diagram/edit";
import type { Pt } from "@/lib/diagram/geometry";
import { circleEquation, describe as kindOf, lineEquation, measureSet, measuresOf, valueLatex, valueText } from "@/lib/diagram/measure";
import type { Parts } from "@/lib/diagram/model";
import { asFraction, closedForm, rounded, tidyNumber } from "@/lib/diagram/numbers";
import { resolve } from "@/lib/diagram/resolve";
import { cutBy, divided, shadedAs } from "@/lib/diagram/shade";
import { collected, multiplied, numberIn, signed, sizeIn, sumLatex, sumText, termIn, termsIn } from "@/lib/diagram/terms";
import { withImage } from "@/lib/diagram/tools";
import { corners, measured, none, shownIn } from "./kit";

const PLAIN = { unit: "none", decimals: 2 } as const;
const shapes = (...outlines: Pt[][]) => {
  const draft = new Draft(none);
  const ids = outlines.map((points) => draft.polygon(points));
  return { draft, ids: ids as [string, ...string[]] };
};
const circle = (draft: Draft, at: Pt, radius: number) => draft.add({ kind: "circle", centre: draft.point(at), radius: { by: "length", value: radius } });
const read = (parts: Parts, id: string) => Object.fromEntries(measuresOf(parts, resolve(parts.objects), id).map((m) => [m.part, valueLatex(m, PLAIN)]));

describe("numbers", () => {
  it("are rounded without a minus nought, and with a proper minus sign", () => expect([rounded(2.345, 2), rounded(-0.001, 2), rounded(-2.5, 1), rounded(3, 2)]).toEqual(["2.35", "0", "−2.5", "3"]));
  it("are found as fractions only when they are one", () => {
    expect([asFraction(0.75), asFraction(-1 / 3), asFraction(2), asFraction(Math.SQRT2), asFraction(Infinity)]).toEqual([[3, 4], [-1, 3], [2, 1], null, null]);
  });
  it("are written exactly when that is short", () => {
    expect(closedForm(Math.sqrt(18))).toBe("3\\sqrt{2}");
    expect(closedForm(Math.sqrt(3) / 2)).toBe("\\frac{\\sqrt{3}}{2}");
    expect(closedForm(6 * Math.PI, true)).toBe("6\\pi");
    expect(closedForm(1.23456789)).toBeNull();
    expect(tidyNumber(1 / 3)).toMatch(/0\.33|frac/);
  });
  it("are read as people type them", () => {
    expect([sizeIn("2.5"), sizeIn("3/4"), sizeIn("-2"), sizeIn("abc"), sizeIn("")]).toEqual([2.5, 0.75, -2, null, null]);
    expect(sizeIn("2sqrt3")).toBeCloseTo(2 * Math.sqrt(3));
    expect(sizeIn("pi/6")).toBeCloseTo(Math.PI / 6);
    expect(numberIn("40%")).toEqual(numberIn("2/5"));
    expect(numberIn("1/0")).toBeNull();
  });
});

describe("short algebra", () => {
  const product = (a: string, b: string) => sumText(collected(termsIn(a)!.flatMap((x) => termsIn(b)!.map((y) => multiplied(x, y)))));
  it("is multiplied out and collected", () => {
    expect(product("x + 3", "x + 2")).toBe("x² + 5x + 6");
    expect(product("2x - 1", "x - 4")).toBe("2x² − 9x + 4");
    expect(product("x + 3", "x - 3")).toBe("x² − 9");
    expect(product("a + b", "a + b")).toBe("a² + 2ab + b²");
    expect(product("1/2x", "4")).toBe("2x");
  });
  it("leaves words and anything harder alone", () => {
    expect([termIn("red"), termsIn("(x+1)^2"), termsIn("sin x"), termsIn("")]).toEqual([null, null, null, null]);
  });
  it("is printed with proper signs", () => {
    expect([signed("x^2 - 3"), signed("pi r^2"), signed("theta"), signed("30 deg"), signed("x >= -2")]).toEqual(["x² − 3", "π r²", "θ", "30°", "x ≥ −2"]);
    expect(sumLatex(termsIn("x² - 2x + 1")!)).toBe("x^{2}-2x+1");
  });
});

describe("measurements", () => {
  it("of a triangle are its sides, angles, area, perimeter and more", () => {
    const { draft, ids: [id] } = shapes([[0, 0], [4, 0], [4, 3]]);
    expect(read(draft, id)).toMatchObject({ "side:0": "4", "side:1": "3", "side:2": "5", "angle:1": "90^{\\circ}", "angle:0": "\\approx 36.9^{\\circ}", area: "6", perimeter: "12" });
  });
  it("are exact where that is short", () => {
    const { draft, ids: [id] } = shapes([[0, 0], [1, 0], [1, 1], [0, 1]], []);
    const diagonal = draft.segment((draft.objects.find((o) => o.id === id) as { points: string[] }).points[0]!, (draft.objects.find((o) => o.id === id) as { points: string[] }).points[2]!);
    expect(read(draft, diagonal)).toMatchObject({ length: "\\sqrt{2}\\approx 1.41", gradient: "1", equation: "y=x" });
  });
  it("of a circle keep to π", () => {
    const { draft } = shapes();
    const id = circle(draft, [1, -2], 3);
    expect(read(draft, id)).toMatchObject({ radius: "3", diameter: "6", circumference: "6\\pi\\approx 18.85", area: "9\\pi\\approx 28.27" });
    expect(circleEquation([1, -2], 3)).toBe("(x-1)^2+(y+2)^2=9");
    expect(circleEquation([0, 0], 2)).toBe("x^2+y^2=4");
  });
  it("of a sector and a vector", () => {
    const { draft } = shapes();
    const [o, a, b] = [draft.point([0, 0]), draft.point([6, 0]), draft.point([0, 6])];
    const sector = draft.add({ kind: "arc", form: "sector", of: [o, a, b] });
    expect(measured(draft, sector, "area")).toBeCloseTo(9 * Math.PI);
    const vector = draft.segment(a, b, "vector");
    expect(read(draft, vector)).toMatchObject({ length: "6\\sqrt{2}\\approx 8.49", components: "\\begin{pmatrix}-6\\\\6\\end{pmatrix}", direction: "135^{\\circ}" });
  });
  it("give lines their equations", () => {
    expect([lineEquation([0, 1], [2, 5]), lineEquation([3, 0], [3, 4]), lineEquation([0, 2], [5, 2]), lineEquation([0, 0], [2, -1])]).toEqual(["y=2x+1", "x=3", "y=2", expect.stringMatching(/^y=-(?:0\.5|\\frac\{1\}\{2\}|\\frac\{x\}\{2\})/)]);
  });
  it("can be set, where that means something", () => {
    const { draft, ids: [id] } = shapes([[0, 0], [4, 0], [4, 3]]);
    expect(measured(measureSet(draft, id, "side:0", 8)!, id, "side:0")).toBeCloseTo(8);
    expect(measured(measureSet(draft, id, "area", 24)!, id, "area")).toBeCloseTo(24);
    const round = circle(draft, [0, 0], 1);
    expect(measured(measureSet(draft, round, "area", 4 * Math.PI)!, round, "radius")).toBeCloseTo(2);
  });
  it("carry the unit they are in", () => {
    expect(valueText({ value: 5, of: "length" }, { unit: "cm", decimals: 2 })).toBe("5 cm");
    expect(valueText({ value: 12.345, of: "area" }, { unit: "cm", decimals: 1 })).toBe("12.3 cm²");
    expect(valueText({ value: 36.87, of: "angle" }, { unit: "cm", decimals: 3 })).toBe("36.9°");
  });
});

describe("what a shape happens to be", () => {
  it.each<[string, Pt[]]>([
    ["Right-angled scalene", [[0, 0], [4, 0], [4, 3]]], ["Right-angled isosceles", [[0, 0], [3, 0], [3, 3]]], ["Obtuse scalene", [[0, 0], [5, 0], [-2, 1]]], ["Equilateral", [[0, 0], [2, 0], [1, Math.sqrt(3)]]],
    ["Square", [[0, 0], [2, 0], [2, 2], [0, 2]]], ["Rectangle", [[0, 0], [3, 0], [3, 2], [0, 2]]], ["Rhombus", [[0, 0], [5, 0], [8, 4], [3, 4]]], ["Parallelogram", [[0, 0], [4, 0], [5, 2], [1, 2]]],
    ["Trapezium", [[0, 0], [5, 0], [3, 2], [1, 2]]], ["Kite", [[0, 0], [1, -1], [4, 0], [1, 1]]], ["Quadrilateral", [[0, 0], [5, 1], [4, 4], [0, 3]]], ["Concave", [[0, 0], [4, 0], [4, 4], [2, 1], [0, 4]]],
  ])("%s", (name, points) => expect(kindOf(points)).toBe(name));
});

describe("comparing shapes", () => {
  it("knows a shape however it is turned, flipped and grown", () => {
    const { draft, ids } = shapes([[0, 0], [4, 0], [4, 3]], [[10, 0], [10, 4], [7, 4]], [[0, 0], [-8, 0], [-8, 6]], [[0, 0], [4, 0], [4, 2]]);
    const of = (i: number) => compared(shownIn(draft, ids[0]), shownIn(draft, ids[i]!));
    expect(of(1)).toMatchObject({ kind: "congruent" });
    expect(of(2)).toMatchObject({ kind: "similar", factor: 2 });
    expect(of(3)).toMatchObject({ kind: "different" });
    expect(compared(shownIn(draft, circle(draft, [0, 0], 2)), shownIn(draft, circle(draft, [5, 5], 3)))).toMatchObject({ kind: "similar", factor: 1.5 });
  });
  it("says so with the corners in the order that they match", () => {
    const { draft, ids: [id, other] } = shapes([[0, 0], [4, 0], [4, 3]], [[10, 3], [6, 0], [10, 0]]);
    expect(comparisonText(draft, resolve(draft.objects), [id, other!])).toBe("Triangle ABC and EFD are congruent.");
    const image = withImage(draft, id, { by: "enlarge", factor: 2, centre: draft.point([0, 0]) }, false);
    expect(comparisonText(draft, resolve(draft.objects), [id, image])).toBe("Triangle ABC and A′B′C′ are similar. Lengths in the second are 2 times those in the first, and its area 4 times.");
  });
});

describe("shading and dividing", () => {
  const overlapping = () => {
    const { draft, ids } = shapes([[0, 0], [4, 0], [4, 4], [0, 4]], [[2, 2], [6, 2], [6, 6], [2, 6]]);
    return { draft, ids };
  };
  const areaShaded = (made: ReturnType<typeof shadedAs>) => made!.ids.reduce((sum, id) => sum + measured(made!.parts, id, "area"), 0);
  it("shades the overlap, all of both, or one without the other", () => {
    const { draft, ids } = overlapping();
    const resolved = resolve(draft.objects);
    expect(areaShaded(shadedAs(draft, resolved, "intersection", ids, { fill: "blue" }))).toBeCloseTo(4);
    expect(areaShaded(shadedAs(draft, resolved, "union", ids, { fill: "blue" }))).toBeCloseTo(28);
    expect(areaShaded(shadedAs(draft, resolved, "difference", ids, { fill: "blue" }))).toBeCloseTo(12);
  });
  it("shades nothing where there is no overlap", () => {
    const { draft, ids } = shapes([[0, 0], [1, 0], [1, 1]], [[5, 5], [6, 5], [6, 6]]);
    expect(shadedAs(draft, resolve(draft.objects), "intersection", ids, { fill: "blue" })).toBeNull();
  });
  it.each<[string, Pt[], number]>([["a rectangle", [[0, 0], [6, 0], [6, 4], [0, 4]], 5], ["a triangle", [[0, 0], [5, 0], [1, 3]], 4], ["a dented shape", [[0, 0], [6, 0], [6, 4], [3, 1], [0, 4]], 3]])("divides %s into parts of the same area", (_, points, count) => {
    const { draft, ids: [id] } = shapes(points);
    const made = divided(draft, resolve(draft.objects), id, "parts", count)!;
    const shown = shownIn(made.parts, made.ids[0]!);
    const areas = shown.kind === "cells" ? shown.cells.map((cell) => cell.reduce((sum, ring) => sum + Math.abs(ring.reduce((s, [x, y], i) => { const [u, v] = ring[(i + 1) % ring.length]!; return s + (x * v - u * y) / 2; }, 0)), 0)) : [];
    expect(areas).toHaveLength(count);
    for (const area of areas) expect(area).toBeCloseTo(areas[0]!, 4);
  });
  it("divides a circle into sectors, and a shape along a line", () => {
    const { draft, ids: [id] } = shapes([[0, 0], [6, 0], [6, 4], [0, 4]]);
    const round = circle(draft, [10, 0], 2);
    const sectors = divided(draft, resolve(draft.objects), round, "parts", 6)!;
    expect(measured(sectors.parts, sectors.ids[0]!, "parts")).toBe(6);
    const line = draft.segment(draft.point([2, -1]), draft.point([2, 5]), "line");
    const cut = cutBy(draft, id, line)!;
    const shaded = { ...cut.parts, objects: cut.parts.objects.map((o) => (o.kind === "partition" ? { ...o, shaded: [0] } : o)) };
    expect([1 / 3, 2 / 3].some((share) => Math.abs(share - measured(shaded, cut.ids[0]!, "shaded")) < 1e-6)).toBe(true);
  });
});

it("moves images exactly where the transformation says", () => {
  const { draft, ids: [id] } = shapes([[1, 1], [4, 1], [4, 3]]);
  const origin = draft.point([0, 0]);
  const image = (move: Parameters<typeof withImage>[2]) => corners(draft, withImage(draft, id, move, false)).map((p) => p.map((v) => Number(v.toFixed(9)) + 0));
  expect(image({ by: "translate", x: -2, y: 5 })).toEqual([[-1, 6], [2, 6], [2, 8]]);
  expect(image({ by: "rotate", degrees: 90, centre: origin })).toEqual([[-1, 1], [-1, 4], [-3, 4]]);
  expect(image({ by: "enlarge", factor: -0.5, centre: origin })).toEqual([[-0.5, -0.5], [-2, -0.5], [-2, -1.5]]);
});
