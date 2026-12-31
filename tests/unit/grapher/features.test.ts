import { describe, expect, it } from "vitest";
import { DEFAULT_OPTIONS, Engine, type Options } from "@/lib/grapher/engine/engine";
import type { Window } from "@/lib/grapher/sampling/curve";
import { drawn, findingsOf } from "@/lib/grapher/sampling/draw";

const view: Window = { x: [-10, 10], y: [-10, 10], width: 1000, height: 1000 };
const graph = (latex: string[], options: Partial<Options> = {}) => {
  const engine = new Engine();
  engine.update(latex.map((text, i) => ({ id: String(i), kind: "line", latex: text })), { ...DEFAULT_OPTIONS, ...options });
  for (const s of engine.statements) if (s.problem) throw new Error(s.problem.message);
  return engine;
};
const about = (...latex: string[]) => {
  const engine = graph(latex);
  const found = findingsOf(engine, "0", latex.map((_, i) => String(i)), view);
  const points = (kind: string) => found.features.filter((f) => f.kind === kind).map((f) => [f.x, f.y]).sort((a, b) => a[0]! - b[0]! || a[1]! - b[1]!);
  return { ...found, points };
};
const close = (x: number, y: number, digits = 7) => [expect.closeTo(x, digits), expect.closeTo(y, digits)];

describe("points of interest", () => {
  it("finds where a cubic crosses, turns and bends", () => {
    const { points, stretches } = about("y=x^3-3x");
    expect(points("zero")).toEqual([close(-Math.sqrt(3), 0), [0, 0], close(Math.sqrt(3), 0)]);
    expect(points("max")).toEqual([[-1, 2]]);
    expect(points("min")).toEqual([[1, -2]]);
    expect(points("inflection")).toEqual([[0, 0]]);
    expect(points("intercept")).toEqual([[0, 0]]);
    expect(stretches.map((s) => s.way)).toEqual(["rising", "falling", "rising"]);
  });
  it("finds zeros that are only touched, and corners", () => {
    expect(about("y=(x-2)^2").points("zero")).toEqual([close(2, 0, 5)]);
    expect(about("y=x^2").points("zero")).toEqual([[0, 0]]);
    const corner = about("y=|x-1|-3");
    expect(corner.points("min")).toEqual([close(1, -3, 6)]);
    expect(corner.points("inflection")).toEqual([]);
  });
  it("finds nothing to say about a constant, and doesn't mistake poles for zeros", () => {
    expect(about("y=3").features.map((f) => f.kind)).toEqual(["intercept"]);
    expect(about("y=\\frac{1}{x}").features).toEqual([]);
    expect(about("y=2x+1").features.map((f) => f.kind).sort()).toEqual(["intercept", "zero"]);
  });
  it("finds every kind of asymptote", () => {
    const lines = (latex: string) => about(latex).asymptotes.map((a) => (a.kind === "vertical" ? `x=${a.at}` : `y=${a.m}x+${a.c}`)).sort();
    expect(lines("y=\\frac{1}{x}")).toEqual(["x=0", "y=0x+0"]);
    expect(lines("y=\\frac{2x+1}{x-3}")).toEqual(["x=3", "y=0x+2"]);
    expect(lines("y=\\frac{x^2+1}{x}")).toEqual(["x=0", "y=1x+0"]);
    expect(lines("y=\\frac{1}{x^2-4}")).toEqual(["x=-2", "x=2", "y=0x+0"]);
    expect(lines("y=e^x")).toEqual(["y=0x+0"]);
    expect(lines("y=\\ln x")).toEqual(["x=0"]);
    expect(lines("y=x^2")).toEqual([]);
    expect(lines("y=2x+3")).toEqual([]);
    expect(lines("y=\\sin x")).toEqual([]);
    expect(about("y=\\tan x").asymptotes.filter((a) => a.kind === "vertical")).toHaveLength(6);
    expect(lines("y=\\arctan x")).toHaveLength(2);
  });
  it("finds holes", () => {
    const { points, asymptotes } = about("y=\\frac{x^2-1}{x-1}");
    expect(points("hole")).toEqual([[1, 2]]);
    expect(asymptotes).toEqual([]);
    expect(about("y=\\frac{\\sin x}{x}").points("hole")).toEqual([[0, 1]]);
  });
  it("finds where curves of every kind meet", () => {
    expect(about("y=x^2", "y=x+2").points("crossing")).toEqual([[-1, 1], [2, 4]]);
    expect(about("x^2+y^2=25", "y=x+1").points("crossing")).toEqual([[-4, -3], [3, 4]]);
    expect(about("x^2+y^2=25", "y=5").points("crossing")).toEqual([close(0, 5, 4)]);
    expect(about("x^2+y^2=25", "(x-5)^2+y^2=25").points("crossing")).toEqual([close(2.5, -Math.sqrt(18.75)), close(2.5, Math.sqrt(18.75))]);
    expect(about("r=2", "r=2\\cos\\theta+1").points("crossing")).toEqual([close(1, -Math.sqrt(3)), close(1, Math.sqrt(3))]);
    expect(about("(3\\cos t,2\\sin t)", "y=1").points("crossing")).toEqual([close(-3 * Math.cos(Math.PI / 6), 1), close(3 * Math.cos(Math.PI / 6), 1)]);
    expect(about("x=y^2", "y=x-2").points("crossing")).toEqual([[1, -1], [4, 2]]);
    expect(about("y=e^x", "y=\\ln x").points("crossing")).toEqual([]);
    expect(about("y=[1,2]x").points("crossing")).toEqual([[0, 0]]);
  });
  it("finds where circles and moving points meet the axes", () => {
    const circle = about("x^2+y^2=25");
    expect([circle.points("zero"), circle.points("intercept")]).toEqual([[[-5, 0], [5, 0]], [[0, -5], [0, 5]]]);
    expect(about("(3\\cos t,2\\sin t)").points("max")).toEqual([close(0, 2)]);
  });
  it("notices where a restricted curve ends", () => {
    const engine = new Engine();
    engine.update([{ id: "0", kind: "line", latex: "y=x^2", fields: { from: "-1", to: "2" } }]);
    expect(findingsOf(engine, "0", [], view).features.filter((f) => f.kind === "end").map((f) => [f.x, f.y])).toEqual([[-1, 1], [2, 4]]);
  });
});

describe("drawing lines", () => {
  const picture = (latex: string, options: Partial<Options> = {}) => drawn(graph([latex], options).statement("0")!, view, options.degrees ?? false);
  const area = (loops: readonly Float64Array[]) => Math.abs(loops.reduce((sum, p) => { let s = 0; for (let i = 0; i < p.length; i += 2) { const j = (i + 2) % p.length; s += p[i]! * p[j + 1]! - p[j]! * p[i + 1]!; } return sum + s / 2; }, 0));

  it("shades inequalities and dashes the edges that don't count", () => {
    const strict = picture("y>x^2");
    expect(strict.strokes.every((s) => s.isDashed)).toBe(true);
    const disc = picture("x^2+y^2\\le25");
    expect(disc.strokes.some((s) => s.isDashed)).toBe(false);
    expect(area(disc.fills[0]!.loops)).toBeCloseTo(25 * Math.PI, 1);
    const between = picture("x^2\\le y\\le x");
    expect(area(between.fills[0]!.loops)).toBeCloseTo(1 / 6, 2);
    // Each edge is drawn only where it borders the region.
    for (const s of between.strokes) for (let i = 0; i < s.points.length; i += 2) expect(s.points[i]!).toBeGreaterThan(-1e-6);
    expect(Math.max(...between.strokes.flatMap((s) => [...s.points]))).toBeCloseTo(1, 5);
    expect(area(picture("y>x\\{0<x<2\\}\\{y<4\\}").fills[0]!.loops)).toBeCloseTo(6, 1);
    expect(area(picture("1<|x|<2\\land|y|<1").fills[0]!.loops)).toBeCloseTo(4, 1);
    expect(area(picture("r\\le2").fills[0]!.loops)).toBeCloseTo(4 * Math.PI, 1);
  });
  it("draws one curve for each member of a list", () => {
    expect(new Set(picture("y=[1,2,3]x").strokes.map((s) => s.branch)).size).toBe(3);
  });
  it("draws polar curves in either unit", () => {
    const [rose, same] = [picture("r=2\\cos(3\\theta)"), picture("r=2\\cos(3\\theta)", { degrees: true })];
    const furthest = (d: typeof rose) => Math.max(...d.strokes.flatMap((s) => Array.from({ length: s.points.length / 2 }, (_, i) => Math.hypot(s.points[2 * i]!, s.points[2 * i + 1]!))));
    expect([furthest(rose), furthest(same)]).toEqual([expect.closeTo(2, 4), expect.closeTo(2, 4)]);
    expect(rose.strokes).toHaveLength(1);
  });
  it("marks sequences and complex solutions", () => {
    const engine = graph(["u_{n+1}=2u_n", "u_1=1"]);
    expect(drawn(engine.statement("0")!, view, false).dots.slice(0, 4)).toEqual([{ x: 1, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 4 }, { x: 4, y: 8 }]);
    expect(picture("z^3=8").dots.map(({ x, y }) => [x, y])).toEqual([close(-1, -Math.sqrt(3)), close(-1, Math.sqrt(3)), close(2, 0)]);
    expect(picture("z^2=-4").dots).toHaveLength(2);
  });
  it("draws signed areas in two parts", () => {
    const engine = new Engine();
    engine.update([{ id: "f", kind: "line", latex: "y=x^3" }, { id: "s", kind: "study", study: "area", of: "f", with: "", option: "", fields: { a: "-1", b: "2" } }]);
    const { fills } = drawn(engine.statement("s")!, view, false);
    expect(fills.map((f) => f.sign)).toEqual([-1, 1]);
    expect(fills.map((f) => area(f.loops))).toEqual([expect.closeTo(0.25, 3), expect.closeTo(4, 2)]);
  });
});
