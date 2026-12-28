import { describe, expect, it } from "vitest";
import { compile } from "@/lib/math/compile";
import { parseExpression } from "@/lib/math/evaluate";
import { createPlot, type Plot } from "@/lib/math/plot";
import { CLOSE, isOneFunction, reconstruct, type Candidate } from "@/lib/sketch/reconstruct";
import { splineThrough, splineJson } from "@/lib/sketch/spline";
import { cleaned, cornersOf, resampled, type Stroke } from "@/lib/sketch/stroke";
import { UNIT, drawn, graphOf } from "../hands/drawing";

/** The plot the app itself makes of a formula: from its LaTeX, as if a person had typed it. */
function plotOf(latex: string): Plot {
  const parsed = parseExpression({ latex });
  if (parsed.status !== "parsed") throw new Error(`${latex}: ${JSON.stringify(parsed)}`);
  const plotted = createPlot(parsed.json);
  if (plotted.status !== "plot") throw new Error(`${latex}: ${plotted.issue.message}`);
  return plotted.plot;
}
const best = (stroke: Stroke): Candidate => {
  const [first] = reconstruct({ strokes: [stroke], unit: UNIT });
  if (!first) throw new Error("Nothing was made of it");
  return first;
};
const numbers = (c: Candidate) => Object.fromEntries(c.parameters.map((p) => [p.symbol, p.value]));
/** Greatest distance between the drawing and the graph of the LaTeX, in pixels. Measured here, not taken from the engine. */
function distance(stroke: Stroke, latex: string, unit = UNIT): number {
  const plot = plotOf(latex);
  const near = (x: number, y: number) => {
    if (plot.kind === "y-of-x" || plot.kind === "x-of-y") {
      const along = plot.kind === "y-of-x" ? x : y;
      let least = Infinity;
      for (let d = -60; d <= 60; d += 1) {
        const t = along + d * unit[0]! * 0.5;
        const value = plot.f(t);
        const [px, py] = plot.kind === "y-of-x" ? [t, value] : [value, t];
        if (Number.isFinite(value)) least = Math.min(least, Math.hypot((px - x) / unit[0]!, (py - y) / unit[1]!));
      }
      return least;
    }
    if (plot.kind === "parametric") {
      let least = Infinity;
      for (let i = 0; i <= 800; i += 1) {
        const t = plot.from + ((plot.to - plot.from) * i) / 800;
        least = Math.min(least, Math.hypot((plot.x(t) - x) / unit[0]!, (plot.y(t) - y) / unit[1]!));
      }
      return least;
    }
    if (plot.kind === "implicit") {
      // One step of Newton’s method from the drawing to the curve.
      const h = 1e-5;
      const value = plot.f(x, y);
      const [gx, gy] = [(plot.f(x + h, y) - value) / h, (plot.f(x, y + h) - value) / h];
      return Math.abs(value) / Math.hypot(gx, gy) / unit[0]!;
    }
    return Infinity;
  };
  return Math.max(...stroke.map(([x, y]) => near(x!, y!)));
}

const SEEDS = [1, 2, 3, 4, 5];

describe("recognising what was drawn", () => {
  const kinds: [string, id: string, f: (x: number) => number, from: number, to: number, expected: Record<string, [number, number]>][] = [
    ["a line", "line", (x) => 0.6 * x - 1, -6, 6, { m: [0.6, 0.04], c: [-1, 0.15] }],
    ["a parabola", "quadratic", (x) => x * x, -2.4, 2.4, { a: [1, 0.08], h: [0, 0.12], k: [0, 0.2] }],
    ["a wide, moved parabola", "quadratic", (x) => -0.3 * (x - 1.5) ** 2 + 4, -3.5, 6.5, { a: [-0.3, 0.03], h: [1.5, 0.15], k: [4, 0.15] }],
    ["a cubic", "cubic", (x) => 0.25 * x ** 3 - 1.5 * x, -3.4, 3.4, { a: [0.25, 0.04] }],
    ["a sine wave", "sine", (x) => 2 * Math.sin(x), -6.5, 6.5, { a: [2, 0.12], b: [1, 0.03] }],
    ["a fast wave", "sine", (x) => 1.5 * Math.sin(2.5 * x + 1) + 1, -5, 5, { a: [1.5, 0.12], b: [2.5, 0.05], k: [1, 0.12] }],
    ["growth", "exponential", (x) => Math.exp(0.7 * x), -5, 2.7, { b: [0.7, 0.07] }],
    ["decay", "exponential", (x) => 5 * Math.exp(-0.8 * x) - 1, -0.2, 6, { b: [-0.8, 0.08], c: [-1, 0.15] }],
    ["a logarithm", "logarithm", (x) => 2 * Math.log(x), 0.12, 8, { a: [2, 0.25], h: [0, 0.2] }],
    ["an absolute value", "absolute", (x) => 1.2 * Math.abs(x - 1) - 2, -3.5, 5.5, { a: [1.2, 0.08], h: [1, 0.12], k: [-2, 0.2] }],
  ];
  it.each(kinds)("knows %s", (_, id, f, from, to, expected) => {
    for (const seed of SEEDS) {
      const stroke = drawn(graphOf(f), from, to, { seed });
      const found = best(stroke);
      expect(`${found.id} (${seed})`).toBe(`${id} (${seed})`);
      const values = numbers(found);
      for (const [symbol, [value, within]] of Object.entries(expected)) expect(Math.abs(values[symbol]! - value), `${symbol} = ${values[symbol]} for ${found.latex}`).toBeLessThan(within);
      expect(distance(stroke, found.latex)).toBeLessThan(18);
    }
  });

  it("doesn’t mind which way it was drawn", () => {
    const stroke = drawn(graphOf((x) => x * x - 3), 2.5, -2.5);
    expect(best(stroke).id).toBe("quadratic");
  });

  it("knows a level line, an upright one and a sideways parabola", () => {
    expect(best(drawn((t) => [t, 2], -5, 5))).toMatchObject({ id: "constant", latex: expect.stringMatching(/^y=(2|1\.9\d*|2\.0\d*)$/) });
    expect(best(drawn((t) => [3, t], -5, 5))).toMatchObject({ id: "constant", name: "Vertical line", latex: expect.stringMatching(/^x=(3|2\.9\d*|3\.0\d*)$/) });
    expect(best(drawn((t) => [0.5 * t * t - 2, t], -3, 3))).toMatchObject({ id: "quadratic", name: "Sideways parabola", latex: expect.stringMatching(/^x=/) });
  });

  it("knows circles and ellipses, as equations", () => {
    for (const seed of SEEDS) {
      const circle = best(drawn((t) => [1 + 3 * Math.cos(t), -1 + 3 * Math.sin(t)], 0.4, 0.4 + 2 * Math.PI, { seed }));
      expect(circle).toMatchObject({ id: "circle", form: "equation" });
      expect(Math.abs(numbers(circle).r! - 3)).toBeLessThan(0.12);
      const ellipse = best(drawn((t) => [4 * Math.cos(t), 2 * Math.sin(t)], 0, 2 * Math.PI, { seed }));
      expect(ellipse).toMatchObject({ id: "ellipse", form: "equation" });
      expect([Math.abs(numbers(ellipse).a! - 4), Math.abs(numbers(ellipse).b! - 2)].every((d) => d < 0.15)).toBe(true);
    }
  });

  it("knows a rectangle, and a triangle", () => {
    const polygon = (corners: number[][]) => (t: number) => {
      const i = Math.min(corners.length - 1, Math.floor(t));
      const [a, b] = [corners[i]!, corners[(i + 1) % corners.length]!];
      return a.map((v, k) => v + (b[k]! - v) * (t - i));
    };
    const box = drawn(polygon([[-3, -2], [3, -2], [3, 2], [-3, 2]]), 0, 4, { tremble: 0.8, drift: 1.5, pictures: 160 });
    const found = best(box);
    expect(found).toMatchObject({ name: "Rectangle", form: "path", outline: { kind: "rectangle" } });
    expect(distance(box, found.latex)).toBeLessThan(18);
    expect(best(drawn(polygon([[-3, -2], [3, -2], [0, 3]]), 0, 3, { tremble: 0.8, drift: 1.5, pictures: 160 }))).toMatchObject({ name: "Triangle", form: "path" });
  });
});

describe("not pretending", () => {
  const wild = graphOf((x) => 2 * Math.sin(x) + 0.05 * x * x + 1.5 * Math.exp(-((x - 2) ** 2) * 0.8) - (x > -2 ? 1.2 / (1 + Math.exp(-4 * (x + 1))) : 0));

  it("follows a freeform drawing with a spline and says what it is", () => {
    for (const seed of SEEDS) {
      const stroke = drawn(wild, -7, 7, { seed, pictures: 150 });
      const found = best(stroke);
      expect(found).toMatchObject({ id: "spline", name: "Freeform curve", form: "pieces", drawn: null });
      expect(found.latex).toContain("\\begin{cases}");
      expect(distance(stroke, found.latex)).toBeLessThan(16);
    }
  });

  it("offers nothing as close that is far from the drawing", () => {
    for (const [f, from, to] of [[wild, -7, 7], [graphOf((x) => x * x), -2.4, 2.4], [graphOf((x) => 2 * Math.sin(x)), -6, 6]] as const) {
      const stroke = drawn(f, from, to, { pictures: 150 });
      for (const c of reconstruct({ strokes: [stroke], unit: UNIT })) {
        if (c.isClose) expect(distance(stroke, c.latex), c.latex).toBeLessThan(45);
        else expect(c.error).toBeGreaterThan(CLOSE);
      }
    }
  });

  it("reports the closeness of the formula as written", () => {
    const stroke = drawn(graphOf((x) => x * x), -2.4, 2.4, { tremble: 0, drift: 0 });
    const found = best(stroke);
    expect(found.latex).toBe("y=x^{2}");
    expect(found.error).toBeLessThan(0.002);
  });

  it("makes nothing of a slip of the finger", () => {
    expect(reconstruct({ strokes: [], unit: UNIT })).toEqual([]);
    expect(reconstruct({ strokes: [[[0, 0]]], unit: UNIT })).toEqual([]);
    expect(reconstruct({ strokes: [drawn((t) => [t, t], 0, 0.2)], unit: UNIT })).toEqual([]);
    expect(reconstruct({ strokes: [[[0, NaN], [1, 1], [2, Infinity]]], unit: UNIT })).toEqual([]);
  });

  it("follows a curve that crosses itself with a path", () => {
    const stroke = drawn((t) => [3 * Math.sin(2 * t), 2.5 * Math.sin(3 * t + 0.6)], 0, 5.2, { pictures: 170 });
    const found = best(stroke);
    expect(found.form).toBe("path");
    expect(distance(stroke, found.latex)).toBeLessThan(26);
  });

  it("closes a closed outline", () => {
    const stroke = drawn((t) => [(3 + 0.8 * Math.cos(3 * t)) * Math.cos(t), (3 + 0.8 * Math.cos(3 * t)) * Math.sin(t)], 0, 2 * Math.PI, { pictures: 150 });
    const found = best(stroke);
    expect(found).toMatchObject({ name: "Closed curve", form: "path" });
    const plot = plotOf(found.latex);
    if (plot.kind !== "parametric") throw new Error(plot.kind);
    expect(plot.x(plot.from)).toBeCloseTo(plot.x(plot.to), 9);
    expect(distance(stroke, found.latex)).toBeLessThan(18);
  });
});

describe("curves in pieces", () => {
  it("meets at the corners of a zigzag", () => {
    const zigzag = (x: number) => (x < -1 ? 2 * x + 5 : x < 2 ? -x + 2 : 1.5 * x - 3);
    const stroke = drawn(graphOf(zigzag), -4, 5, { tremble: 0.8, drift: 1.5, pictures: 130 });
    const found = best(stroke);
    expect(found).toMatchObject({ name: "Straight pieces", form: "pieces" });
    const plot = plotOf(found.latex);
    if (plot.kind !== "y-of-x") throw new Error(plot.kind);
    for (const corner of [-1, 2]) expect(Math.abs(plot.f(corner - 0.3) - plot.f(corner + 0.3))).toBeLessThan(1.2);
    expect(distance(stroke, found.latex)).toBeLessThan(18);
  });

  it("makes strokes side by side into one function with a rule for each", () => {
    const strokes = [drawn(graphOf((x) => x * x), -2, 1, { seed: 2 }), drawn(graphOf((x) => 0.5 * x - 3), 2, 6, { seed: 3 })];
    expect(isOneFunction({ strokes, unit: UNIT })).toBe(true);
    const [found] = reconstruct({ strokes, unit: UNIT });
    expect(found).toMatchObject({ name: "2 pieces", form: "pieces" });
    const plot = plotOf(found!.latex);
    if (plot.kind !== "y-of-x") throw new Error(plot.kind);
    expect(plot.f(0)).toBeCloseTo(0, 0);
    expect(plot.f(1.5)).toBeNaN();
    expect(plot.f(4)).toBeCloseTo(-1, 0);
    // The second stroke is above the first, so no function could hold both.
    expect(isOneFunction({ strokes: [strokes[0]!, drawn(graphOf(() => 3), -2, 1)], unit: UNIT })).toBe(false);
  });

  it("goes on with a stroke that was only interrupted", () => {
    const stroke = drawn(graphOf((x) => x * x), -2.4, 2.4);
    const [found] = reconstruct({ strokes: [stroke.slice(0, 40), stroke.slice(41)], unit: UNIT });
    expect(found!.id).toBe("quadratic");
  });
});

describe("drawing in space", () => {
  const unit = [0.02, 0.02, 0.02];
  it("follows a helix with a path of three parts", () => {
    const stroke = drawn((t) => [2 * Math.cos(t), 2 * Math.sin(t), t / 3], 0, 9, { pictures: 170 }, unit);
    const [found] = reconstruct({ strokes: [stroke], unit });
    expect(found).toMatchObject({ form: "path" });
    const parts = (found!.json as unknown as [string, [string, ...never[]]])[1].slice(1).map((part) => compile(part, ["t"]));
    const ends = stroke.at(-1)!;
    parts.forEach((part, axis) => expect(Math.abs(part(1) - ends[axis]!)).toBeLessThan(0.25));
  });
  it("knows a straight one", () => {
    expect(reconstruct({ strokes: [drawn((t) => [t, 2 * t, 1 - t], 0, 3, {}, unit)], unit })[0]).toMatchObject({ name: "Straight path" });
  });
});

describe("the parts it is made of", () => {
  it("takes out repeated places and misread ones", () => {
    const stroke: Stroke = [[0, 0], [1, 0], [1, 0], [2, 0], [40, 50], [3, 0], [4, 0], [NaN, 0], [5, 0]];
    expect(cleaned(stroke)).toEqual([[0, 0], [1, 0], [2, 0], [3, 0], [4, 0], [5, 0]]);
  });
  it("marks out even steps", () => {
    const even = resampled([[0, 0], [1, 0], [1.5, 0], [9, 0], [10, 0]], 11);
    expect(even.map(([x]) => Math.round(x! * 1e6) / 1e6)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });
  it("tells a corner from a tight bend", () => {
    const corner = resampled([[0, 0], [100, 100], [200, 0]], 100);
    expect(cornersOf(corner)).toHaveLength(1);
    const bend = resampled(Array.from({ length: 200 }, (_, i) => [i, 100 - ((i - 100) / 14) ** 2 * 2]), 100);
    expect(cornersOf(bend)).toHaveLength(0);
  });
  it("writes a spline that is the spline", () => {
    const knots = { xs: [-3, -1, 0.5, 2, 4], ys: [1, -2, 0.5, 3, -1] };
    const [f, g] = [splineThrough(knots), compile(splineJson(knots), ["x"])];
    for (let x = -3; x <= 4; x += 0.1) expect(g(x)).toBeCloseTo(f(x), 3);
    expect([g(-3.01), g(4.01)]).toEqual([NaN, NaN]);
    knots.xs.forEach((x, i) => expect(f(x)).toBeCloseTo(knots.ys[i]!, 9));
  });
});
