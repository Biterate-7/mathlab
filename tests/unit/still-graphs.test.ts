import { describe, expect, it } from "vitest";
import { curveLayer, piecesOf, regionLayer } from "@/lib/graph/curves";
import { tracePoint } from "@/lib/graph/view";
import { GROUNDS, shadeOf } from "@/lib/grapher/project/colors";
import { newExpression, newGraph, type Graph } from "@/lib/grapher/project/model";
import { GraphStore } from "@/lib/grapher/project/store";
import { paintPlane } from "@/lib/grapher/render/plane";
import { ScenePen } from "@/lib/grapher/render/scene-pen";
import { layersOf, picturesOf, stepsOf } from "@/lib/grapher/runtime/layers";
import { Session } from "@/lib/grapher/runtime/session";
import { workOutGraph } from "@/lib/visualisation/graph-scene";
import type { Window } from "@/lib/grapher/sampling/curve";
import type { SceneItem } from "@/lib/visualisation/scene";

/** Graphs drawn once, for paper and for earlier versions, by the painter that draws them on the page. */

const lines = (...latex: string[]) => latex.map((one, i) => newExpression({ id: `i${i}`, latex: one, color: i === 0 ? "blue" : "orange" }));
const still = (given: Partial<Graph>) => workOutGraph(newGraph({ view: { x: [-5, 5], y: [-5, 5] }, ...given }), 500, 500);
const strokes = (items: readonly SceneItem[], color: string | null) => items.flatMap((item) => (item.kind === "path" && item.stroke === color ? item.lines : []));

describe("a graph drawn once", () => {
  it("has each curve in its place and colour", async () => {
    const { scene, key } = await still({ items: lines("y=x^2", "x^2+y^2=9") });
    expect(key.map((k) => [k.latex, k.problem])).toEqual([["y=x^2", null], ["x^2+y^2=9", null]]);
    expect(key[0]!.color).not.toBe(key[1]!.color);
    const parabola = strokes(scene!.items, key[0]!.color).flat();
    for (const [px, py] of parabola) if (py > 0 && py < 500) expect((250 - py) / 50).toBeCloseTo(((px - 250) / 50) ** 2, 1);
    const circle = strokes(scene!.items, key[1]!.color).flat();
    expect(circle.length).toBeGreaterThan(20);
    for (const [px, py] of circle) expect(Math.hypot(px - 250, py - 250)).toBeCloseTo(150, 0);
  });
  it("uses the values that sliders are at, and gives them no colour in the key", async () => {
    const { scene, key } = await still({ items: lines("y=ax", "a=2") });
    expect(key[1]).toEqual({ latex: "a=2", color: null, problem: null });
    const spots = strokes(scene!.items, key[0]!.color).flat().filter(([, y]) => y > 0 && y < 500);
    for (const [px, py] of spots) expect(250 - py).toBeCloseTo(2 * (px - 250), 0);
  });
  it("says what is wrong with a line, draws the rest, and leaves out what is hidden", async () => {
    const { scene, key } = await still({ items: [...lines("y=x", "y=+"), newExpression({ latex: "y=3", isHidden: true })] });
    expect(key).toHaveLength(2);
    expect(key[1]).toMatchObject({ color: null, problem: expect.any(String) });
    expect(strokes(scene!.items, key[0]!.color).length).toBeGreaterThan(0);
  });
  it("is drawn on white, whatever colours the graph has", async () => {
    const graph = newGraph({ items: lines("y=x") });
    const [light, dark] = await Promise.all([still(graph), still({ ...graph, settings: { ...graph.settings, theme: "dark" } })]);
    expect(dark.scene).toEqual(light.scene);
  });
  it("is drawn for a dark page where that is asked for, in the colours the graph itself would have", async () => {
    const { scene, key } = await workOutGraph(newGraph({ items: lines("y=x") }), 500, 500, "dark");
    expect(key[0]!.color).toBe(shadeOf("blue", "dark"));
    expect(strokes(scene!.items, shadeOf("blue", "dark")).length).toBeGreaterThan(0);
    expect(scene!.items[0]).toMatchObject({ fill: GROUNDS.dark.paper });
  });
  it("shades a region", async () => {
    const { scene } = await still({ items: lines("y>x") });
    expect(scene!.items.some((item) => item.kind === "path" && item.fill)).toBe(true);
  });
  it("carries the key of a 3D graph even where there is nothing to draw it with", async () => {
    const graph = newGraph({ items: lines("z=x^2+y^2") });
    const { scene, key } = await still({ ...graph, settings: { ...graph.settings, dimension: 3 } });
    expect(scene).toBeNull();
    expect(key).toHaveLength(1);
  });
  it("shows what the graph on the page shows", async () => {
    const graph = newGraph({ items: lines("y=\\sin(x)", "(1,2)"), view: { x: [-5, 5], y: [-5, 5] } });
    const { scene } = await still(graph);
    const session = new Session(new GraphStore(graph));
    session.setSize({ width: 500, height: 500 });
    await session.whenStill();
    const pen = new ScenePen();
    paintPlane(pen, { view: session.view, size: session.size, settings: session.shownSettings, steps: stepsOf(session), layers: layersOf(session), pictures: picturesOf(session), imageOf: () => null });
    session.dispose();
    expect(scene!.items).toEqual(pen.items);
  });
});

describe("the curves of figures", () => {
  const window: Window = { x: [-5, 5], y: [-5, 5], width: 500, height: 500 };
  const plot = { kind: "y-of-x", f: (x: number) => x * x } as Parameters<typeof piecesOf>[0];
  it("come from the samplers graphs use", () => {
    const [piece] = piecesOf(plot, window);
    const { points } = piece!;
    for (let i = 0; i < points.length; i += 2) expect(points[i + 1]).toBeCloseTo(points[i]! ** 2, 6);
  });
  it("carry their colour, and shade what lies under them", () => {
    expect(curveLayer({ id: "c", color: "#123456", plot }, window)).toMatchObject({ color: "#123456", drawn: { strokes: [{}] } });
    const region = regionLayer({ id: "r", color: "#123456", opacity: 0.2, outline: false, polygons: [[[0, 0], [1, 0], [1, 1]]] });
    expect(region.drawn).toMatchObject({ strokes: [], fills: [{ loops: [Float64Array.from([0, 0, 1, 0, 1, 1])] }] });
  });
  it("can be followed with the pointer", () => {
    const curves = [{ id: "c", color: "#123456", plot }] as Parameters<typeof tracePoint>[0];
    const viewport = { xMin: -5, xMax: 5, yMin: -5, yMax: 5 };
    expect(tracePoint(curves, viewport, 500, 500, 300, 200)).toMatchObject({ x: expect.closeTo(1, 1), y: expect.closeTo(1, 1) });
    expect(tracePoint(curves, viewport, 500, 500, 250, 480)).toBeNull();
  });
});
