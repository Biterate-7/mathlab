import { describe, expect, it, vi } from "vitest";
import { crossingNear, pick, placeOf, pointAt } from "@/lib/graph/pick";
import type { Curve, TracePoint } from "@/lib/graph/types";
import type { Plot } from "@/lib/math/plot";

const size = { width: 800, height: 400 };
const view = { xMin: -10, xMax: 10, yMin: -5, yMax: 5 };
const curves = (...plots: Plot[]): Curve[] => plots.map((plot, i) => ({ id: String(i), color: `#${i}`, plot }));
const y = (f: (x: number) => number): Plot => ({ kind: "y-of-x", f });
const near = (list: Curve[], p: { x: number; y: number }, reach = 26) => {
  const { left, top } = placeOf(p, view, size);
  return crossingNear(list, view, size, { left: left + 9, top: top - 6 }, reach);
};

describe("places and points", () => {
  it("are each other's opposite, with up as up", () => {
    expect(placeOf({ x: -10, y: 5 }, view, size)).toEqual({ left: 0, top: 0 });
    const { x, y: height } = pointAt(placeOf({ x: 3.2, y: -1.7 }, view, size), view, size);
    expect([x, height]).toEqual([expect.closeTo(3.2, 9), expect.closeTo(-1.7, 9)]);
  });
});

describe("where curves meet", () => {
  it.each<[string, Curve[], { x: number; y: number }]>([
    ["two lines", curves(y((x) => x), y((x) => 2 - x)), { x: 1, y: 1 }],
    ["a parabola and a line", curves(y((x) => x * x), y((x) => x + 2)), { x: 2, y: 4 }],
    ["a line and an upright one", curves(y((x) => x / 2), { kind: "x-of-y", f: () => 3 }), { x: 3, y: 1.5 }],
    ["two sideways curves", curves({ kind: "x-of-y", f: (v) => v * v }, { kind: "x-of-y", f: (v) => 2 - v }), { x: 1, y: 1 }],
    ["a circle and a line, in either order", curves({ kind: "implicit", f: (a, b) => a * a + b * b - 25 }, y((x) => (4 * x) / 3)), { x: 3, y: 4 }],
    ["a tangent, which touches without crossing", curves(y((x) => x * x), y((x) => 2 * x - 1)), { x: 1, y: 1 }],
    ["sine and the axis", curves(y(Math.sin), y(() => 0)), { x: Math.PI, y: 0 }],
  ])("%s", (_, list, at) => {
    const found = near(list, at)!;
    expect(found).toMatchObject({ isCrossing: true, plots: [list[0]!.plot, list[1]!.plot] });
    expect(found.x).toBeCloseTo(at.x, 6);
    expect(found.y).toBeCloseTo(at.y, 6);
  });
  it("takes the nearest of several", () => {
    const list = curves(y((x) => x), y((x) => -x), y(() => 0.3));
    expect(near(list, { x: 0.3, y: 0.3 }, 60)!.x).toBeCloseTo(0.3, 9);
  });
  it.each<[string, Curve[], { x: number; y: number }]>([
    ["a pole", curves(y((x) => 1 / x), y(() => 0)), { x: 0, y: 0 }],
    ["a jump", curves(y((x) => Math.floor(x) + 0.5), y(() => 1)), { x: 1, y: 1 }],
    ["curves that only pass near each other", curves(y((x) => x * x + 0.2), y(() => 0)), { x: 0, y: 0 }],
    ["one curve drawn twice", curves(y((x) => x), y((x) => x)), { x: 1, y: 1 }],
    ["a curve with no value there", curves(y((x) => Math.sqrt(x)), y(() => 1)), { x: -3, y: 1 }],
    ["a single curve", curves(y((x) => x)), { x: 1, y: 1 }],
    ["two circles, which can't be followed", curves({ kind: "implicit", f: (a, b) => a * a + b * b - 1 }, { kind: "implicit", f: (a, b) => (a - 1) ** 2 + b * b - 1 }), { x: 0.5, y: 0.866 }],
  ])("isn't at %s", (_, list, at) => expect(near(list, at)).toBeNull());
  it("isn't found from too far away", () => {
    const list = curves(y((x) => x), y((x) => 2 - x));
    expect(crossingNear(list, view, size, { left: 0, top: 0 }, 26)).toBeNull();
  });
});

describe("what a hand points at", () => {
  const list = curves(y((x) => x), y((x) => 2 - x), { kind: "point", x: 1, y: 1 });
  const traced = (curveId: string, at: { x: number; y: number }): TracePoint => ({ curveId, color: "#t", ...at, ...placeOf(at, view, size) });

  it("is a plotted point before a crossing, and a crossing before a curve", () => {
    const at = placeOf({ x: 1, y: 1 }, view, size);
    expect(pick({ trace: () => traced("2", { x: 1, y: 1 }), getViewport: () => view }, list, size, at)).toMatchObject({ isCrossing: false, plots: [list[2]!.plot] });
    expect(pick({ trace: () => traced("0", { x: 1.1, y: 1.1 }), getViewport: () => view }, list, size, at)).toMatchObject({ isCrossing: true, x: expect.closeTo(1, 9) as number });
    const away = placeOf({ x: 4, y: 4 }, view, size);
    expect(pick({ trace: () => traced("0", { x: 4, y: 4 }), getViewport: () => view }, list, size, away)).toMatchObject({ isCrossing: false, x: 4 });
  });
  it("is looked for a little further out than the mouse needs", () => {
    const target = placeOf({ x: 4, y: 4 }, view, size);
    // Tracing that reaches 14 pixels, as the graph's own does.
    const trace = vi.fn((left: number, top: number) => (Math.hypot(left - target.left, top - target.top) < 14 ? traced("0", { x: 4, y: 4 }) : null));
    const from = (away: number) => pick({ trace, getViewport: () => view }, list, size, { left: target.left, top: target.top + away });
    expect(from(24)).toMatchObject({ x: 4 });
    expect(from(60)).toBeNull();
  });
  it("is nothing where there is nothing", () => {
    expect(pick({ trace: () => null, getViewport: () => view }, [], size, { left: 5, top: 5 })).toBeNull();
  });
});
