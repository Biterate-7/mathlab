import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SPACE, newExpression, newGraph, type Graph } from "@/lib/grapher/project/model";
import { GraphStore } from "@/lib/grapher/project/store";
import { SvgPen } from "@/lib/grapher/render/pen";
import { paintPlane } from "@/lib/grapher/render/plane";
import { in3, isInBox, boxOf, frameOf } from "@/lib/grapher/render/space-scene";
import { project, sightOf, turned, zoomedTo, type P3 } from "@/lib/grapher/render/space-camera";
import { ticksFor, tickLabel } from "@/lib/grapher/render/ticks";
import { fittingView } from "@/lib/grapher/runtime/fit";
import { layersOf } from "@/lib/grapher/runtime/layers";
import { Session } from "@/lib/grapher/runtime/session";
import { panned, scaleOf, squared, zoomed } from "@/lib/grapher/runtime/view";

const open: Session[] = [];
function start(lines: string[], given: Partial<Graph> = {}): Session {
  const session = new Session(new GraphStore(newGraph({ items: lines.map((latex, i) => newExpression({ id: `i${i}`, latex })), view: { x: [-10, 10], y: [-10, 10] }, ...given })));
  session.setSize({ width: 1000, height: 1000 });
  open.push(session);
  return session;
}
/** The same, once its curves have been worked out, which happens a moment later. */
async function drawn(lines: string[]): Promise<Session> {
  const session = start(lines);
  await vi.waitFor(() => {
    layersOf(session);
    if (!lines.every((_, i) => session.drawing(`i${i}`) ?? !session.statement(`i${i}`)?.plots.some((p) => p.p !== "points"))) throw new Error("not drawn yet");
  });
  return session;
}
afterEach(() => {
  for (const session of open.splice(0)) session.dispose();
});

const auto = { step: null, divisions: 0, isPi: false };
describe("grid lines and numbers", () => {
  it.each([[-10, 10], [0, 1], [-3e-7, 5e-7], [1e8, 1.0001e8], [-4e12, 9e12], [0.1, 0.10003]] as [number, number][])("numbers %d to %d with a few different numbers", (low, high) => {
    const { major, label, step } = ticksFor([low, high], 1000, auto);
    expect(major.length).toBeGreaterThan(3);
    expect(major.length).toBeLessThan(16);
    expect(new Set(major.map(label)).size).toBe(major.length);
    expect(Number((step / 10 ** Math.floor(Math.log10(step) + 1e-9)).toFixed(6))).toSatisfy((v: number) => [1, 2, 2.5, 5, 10].includes(v));
  });
  it("writes fractions of π", () => {
    const { major, label } = ticksFor([-Math.PI, Math.PI], 500, { ...auto, isPi: true });
    expect(major.map(label)).toEqual(["−π", "−π/2", "0", "π/2", "π"]);
  });
  it("uses a step that is asked for, unless its lines would run together", () => {
    expect(ticksFor([0, 1], 1000, { ...auto, step: 0.25 }).major.map(ticksFor([0, 1], 1000, { ...auto, step: 0.25 }).label)).toEqual(["0.00", "0.25", "0.50", "0.75", "1.00"].map((l) => (l === "0.00" ? "0" : l)));
    expect(ticksFor([0, 1000], 1000, { ...auto, step: 0.001 }).major.length).toBeLessThan(120);
  });
  it("writes very large and very small numbers as powers of ten", () => {
    expect([tickLabel(2e6, 1e6), tickLabel(-1e-6, 1e-6), tickLabel(0, 1), tickLabel(-3, 1)]).toEqual(["2 × 10⁶", "−10⁻⁶", "0", "−3"]);
  });
});

describe("the picture", () => {
  const svg = (session: Session) => {
    const { settings } = session.store.graph;
    const pen = new SvgPen(1000, 1000, (text) => text.length * 7);
    paintPlane(pen, { view: session.view, size: session.size, settings, steps: { x: null, y: null }, layers: layersOf(session), pictures: [], imageOf: () => null });
    return pen.toString("A & B <graph>");
  };
  it("is well formed, safe and has no numbers that aren’t", async () => {
    const text = svg(await drawn(["y=\\tan(x)", "y=\\frac{1}{x}", "x^2+y^2\\le 9", "(1,2)", "y=\\sqrt{x}"]));
    expect(text).toContain("<title>A &amp; B &lt;graph&gt;</title>");
    expect(text).not.toMatch(/NaN|Infinity|undefined/);
    expect(text.match(/<g[ >]/g)?.length ?? 0).toBe(text.match(/<\/g>/g)?.length ?? 0);
  });
  it("dashes the edge of a strict inequality only", async () => {
    const dashes = async (line: string) => /stroke-dasharray="[\d.]+/.test(svg(await drawn([line])));
    expect([await dashes("y>x^2"), await dashes("y\\ge x^2")]).toEqual([true, false]);
  });
});

describe("moving the view", () => {
  const view = { x: [-10, 10], y: [-5, 5] } as const;
  const at = { x: [...view.x], y: [...view.y] } as { x: [number, number]; y: [number, number] };
  it("zooms about the pointer, which stays over the same place", () => {
    const next = zoomed(at, 0.5, 0.5, { x: 4, y: 2 });
    const size = { width: 800, height: 400 };
    expect(scaleOf(next, size).toX(4)).toBeCloseTo(scaleOf(at, size).toX(4), 9);
    expect(scaleOf(next, size).toY(2)).toBeCloseTo(scaleOf(at, size).toY(2), 9);
    expect(next.x[1] - next.x[0]).toBeCloseTo(10, 9);
  });
  it("won’t zoom so far that numbers run out", () => {
    let next = at;
    for (let i = 0; i < 400; i += 1) next = zoomed(next, 0.5, 0.5, { x: 1, y: 1 });
    expect(next.x[1]).toBeGreaterThan(next.x[0]);
    for (let i = 0; i < 4000; i += 1) next = zoomed(next, 2, 2, { x: 1, y: 1 });
    expect(next.x.every(Number.isFinite)).toBe(true);
  });
  it("pans, and squares up the scales", () => {
    expect(panned(at, 1, -2)).toEqual({ x: [-9, 11], y: [-7, 3] });
    const { x, y } = squared(at, { width: 1000, height: 1000 });
    expect(y[1] - y[0]).toBeCloseTo(x[1] - x[0], 9);
  });
  it("fits in the points of interest, points and shapes", async () => {
    const points = fittingView(start(["(40,3)", "(-2,90)"]))!;
    expect(points.x[0]).toBeLessThan(-2);
    expect(points.x[1]).toBeGreaterThan(40);
    expect(points.y[1]).toBeGreaterThan(90);
    const curve = fittingView(await drawn(["y=(x-30)(x-50)"]))!;
    expect(curve.x[0]).toBeLessThan(30);
    expect(curve.x[1]).toBeGreaterThan(50);
    expect(curve.y[0]).toBeLessThan(-100);
    expect(fittingView(start([""]))).toBeNull();
  });
});

describe("looking at a 3D graph", () => {
  const size = { width: 800, height: 600 };
  it("puts the middle of the box in the middle of the picture, with z up", () => {
    const sight = sightOf(DEFAULT_SPACE);
    for (const isFlat of [true, false]) {
      expect(project([0, 0, 0], sight, isFlat, size)).toMatchObject({ x: 400, y: 300 });
      const top = project([0, 0, 1], sight, isFlat, size)!;
      expect(top.x).toBeCloseTo(400, 9);
      expect(top.y).toBeLessThan(300);
    }
  });
  it("draws nearer things larger, except with parallel lines", () => {
    const sight = sightOf({ ...DEFAULT_SPACE, turn: 0, tilt: 0 });
    const width = (x: number, isFlat: boolean) => {
      const [a, b] = ([[x, -1, 0], [x, 1, 0]] as P3[]).map((p) => project(p, sight, isFlat, size)!.x);
      return Math.abs(a! - b!);
    };
    expect(width(1, false)).toBeGreaterThan(width(-1, false));
    expect(width(1, true)).toBeCloseTo(width(-1, true), 9);
  });
  it("stops straight above and below, and zooms within reason", () => {
    expect(turned(DEFAULT_SPACE, 0, 50).tilt).toBe(Math.PI / 2);
    expect(turned(DEFAULT_SPACE, 0, -50).tilt).toBe(-Math.PI / 2);
    expect(Math.abs(turned(DEFAULT_SPACE, 100, 0).turn)).toBeLessThanOrEqual(Math.PI);
    expect([zoomedTo(1, 1e9), zoomedTo(1, 0)]).toEqual([20, 0.2]);
  });
  it("knows what is inside the box, and frames it", () => {
    const box = boxOf(DEFAULT_SPACE);
    expect([isInBox([5, 5, 5], box), isInBox([5.01, 0, 0], box)]).toEqual([true, false]);
    expect(in3([1, 2])).toEqual([1, 2, 0]);
    expect(JSON.stringify(frameOf(box, start([]).store.graph.settings))).not.toMatch(/null/);
  });
});
