import { describe, expect, it } from "vitest";
import { sectionArea, topOf } from "@/lib/math/solids";
import { figureDefinitions } from "@/lib/notebook/figure-definitions";
import type { Shape, Solid, Vector } from "@/lib/notebook/figures";
import { approach, homeCamera, orbit, projector, slide } from "@/lib/space/camera";
import { flatten } from "@/lib/space/flatten";
import { areaOf, baseBelow, creases, cutAcross, enclosed, mapped, placed, revolved, solidMesh, surfaceMesh, sweptSlice } from "@/lib/space/geometry";
import { revolutionScene, solidScene, surfaceScene } from "@/lib/space/space-scene";

const solid = (more: Partial<Solid>): Solid => ({ ...figureDefinitions.solid.create(), radius: 2, height: 5, width: 3, length: 4, ...more });
const near = (actual: number, expected: number, part = 0.006) => expect(Math.abs(actual - expected)).toBeLessThanOrEqual(Math.abs(expected) * part + 1e-9);

describe("solid shapes", () => {
  it.each([
    ["cube", 27, 54], ["cuboid", 60, 94], ["sphere", (32 * Math.PI) / 3, 16 * Math.PI], ["cylinder", 20 * Math.PI, 28 * Math.PI],
    ["cone", (20 * Math.PI) / 3, 2 * Math.PI * (2 + Math.sqrt(29))],
  ] as [Shape, number, number][])("a %s encloses its own volume, facing outwards", (shape, volume, surface) => {
    const mesh = solidMesh(solid({ shape }));
    near(enclosed(mesh), volume);
    near(areaOf(mesh), surface);
  });
  it("finds sharp edges and only those", () => {
    expect(creases(solidMesh(solid({ shape: "cube" })))).toHaveLength(12);
    expect(creases(solidMesh(solid({ shape: "sphere" })))).toHaveLength(0);
    expect(creases(solidMesh(solid({ shape: "cylinder" })))).toHaveLength(144);
  });
  it("turns and moves without changing size", () => {
    const mesh = solidMesh(solid({ shape: "cone" }));
    near(enclosed(mapped(mesh, placed([0, 0, 0], [30, -50, 110]))), enclosed(mesh), 1e-9);
    const p = placed([1, 2, 3], [90, 0, 0])([0, 1, 0]);
    [1, 2, 4].forEach((v, i) => expect(p[i]).toBeCloseTo(v, 12));
  });
});

describe("cross-sections", () => {
  it.each(["cube", "cuboid", "sphere", "cylinder", "cone"] as Shape[])("cutting a %s gives the area the formula says", (shape) => {
    const s = solid({ shape });
    const mesh = solidMesh(s);
    for (const part of [0.2, 0.5, 0.83]) {
      const z = topOf(s) * part;
      const cut = cutAcross(mesh, z - baseBelow(s));
      near(areaOf(cut.face), sectionArea(s, z), 0.01);
      expect(cut.outline.every((p) => Math.abs(p[2] - (z - baseBelow(s))) < 1e-9)).toBe(true);
      expect(Math.max(...cut.below.points.map((p) => p[2]))).toBeLessThanOrEqual(z - baseBelow(s) + 1e-9);
      expect(Math.min(...cut.above.points.map((p) => p[2]))).toBeGreaterThanOrEqual(z - baseBelow(s) - 1e-9);
      near(areaOf(cut.below) + areaOf(cut.above), areaOf(mesh), 1e-6);
    }
  });
  it("gives a box a four-cornered cut", () => {
    expect(cutAcross(solidMesh(solid({ shape: "cuboid" })), 0.3).outline).toHaveLength(4);
  });
});

describe("solids of revolution", () => {
  it("encloses the volume the integral gives", () => {
    near(enclosed(revolved(Math.sqrt, 0, 4, "x", 360)), 8 * Math.PI);
    near(enclosed(revolved((x) => x * x, 0, 2, "y", 360)), 8 * Math.PI);
    near(enclosed(revolved((x) => x, 1, 2, "x", 360)), (7 * Math.PI) / 3);
  });
  it("grows in proportion to the angle", () => {
    near(enclosed(revolved(Math.sqrt, 0, 4, "x", 90)), 2 * Math.PI);
    near(enclosed(revolved((x) => x * x, 0, 2, "y", 270)), 6 * Math.PI);
  });
  it("sweeps slices into discs and shells", () => {
    near(areaOf(sweptSlice(2, 4, "x", 360)), 4 * Math.PI);
    near(areaOf(sweptSlice(3, 2, "y", 180)), 6 * Math.PI);
  });
  it("starts from the region as a flat graph shows it", () => {
    const { bodies } = revolutionScene(figureDefinitions.revolution.create(), { json: ["Sqrt", "x"], variable: "x", parameters: [], latex: "", low: 0, high: 4 });
    const region = bodies.find((b) => b.id === "region")!;
    expect(areaOf(region.mesh)).toBeCloseTo(16 / 3, 1);
    expect(region.mesh.points.every((p) => Math.abs(p[1]) < 1e-12)).toBe(true);
  });
});

describe("surfaces", () => {
  it("puts every point on the function and leaves holes where it has no value", () => {
    const mesh = surfaceMesh((x, y) => Math.sqrt(4 - x * x - y * y), [-3, 3], [-3, 3])!;
    expect(mesh.points.every(([x, y, z]) => Math.abs(z * z + x * x + y * y - 4) < 1e-9)).toBe(true);
    expect(mesh.points.length).toBeLessThan(57 * 57);
    expect(surfaceMesh(() => NaN, [0, 1], [0, 1])).toBeNull();
  });
  it("crops a pole, and says when heights are not to scale", () => {
    expect(surfaceMesh((x, y) => 1 / (x * x + y * y + 1e-6), [-1, 1], [-1, 1])!.cropped).toBe(true);
    const figure = figureDefinitions.surface.create();
    expect(surfaceScene(figure, (x, y) => x * y)!.facts.stretch).toBeLessThanOrEqual(1);
    const steep = surfaceScene(figure, (x) => 1000 * x)!;
    expect(steep.facts.stretch).toBeLessThan(0.01);
    expect(steep.facts.stretch * 6000).toBeGreaterThan(1);
  });
});

describe("looking", () => {
  const bounds = { center: [0, 0, 0] as Vector, radius: 2 };
  it("fits the whole scene, wide or tall", () => {
    for (const [w, h] of [[800, 400], [300, 500]] as const) {
      const project = projector(homeCamera(bounds, w / h), w, h);
      for (const p of [[2, 0, 0], [0, 2, 0], [0, 0, 2], [0, 0, -2], [-2, 0, 0]] as Vector[]) {
        const { x, y } = project(p);
        expect(x > 0 && x < w && y > 0 && y < h).toBe(true);
      }
    }
  });
  it("keeps the vertical upright, and has a direction from straight above", () => {
    const camera = homeCamera(bounds, 1);
    expect(projector(camera, 100, 100)([0, 0, 1]).y).toBeLessThan(50);
    const above = projector(homeCamera(bounds, 1, "above"), 100, 100);
    expect(above([1, 0, 0]).x).toBeGreaterThan(50);
    expect(above([0, 1, 0]).y).toBeLessThan(50);
  });
  it("orbits within limits, slides with the pointer and zooms within reach", () => {
    const camera = homeCamera(bounds, 1);
    expect(orbit(camera, 0, 400).elevation).toBe(90);
    expect(orbit(camera, 700, 0).azimuth).toBeGreaterThanOrEqual(-180);
    const before = projector(camera, 200, 200)([0, 0, 0]);
    const after = projector(slide(camera, 30, -10, 200), 200, 200)([0, 0, 0]);
    expect(after.x - before.x).toBeCloseTo(30, 6);
    expect(after.y - before.y).toBeCloseTo(-10, 6);
    expect(approach(camera, 1e-9, bounds).distance).toBeGreaterThan(0);
  });
  it("draws a scene flat with its labels, far parts first", () => {
    const space = solidScene(solid({ shape: "sphere", section: 1 }));
    const flat = flatten(space, homeCamera(space.bounds, 2), 600, 300, "A sphere");
    expect(flat.items.length).toBeGreaterThan(500);
    expect(flat.items.some((i) => i.kind === "text" && i.text === "r = 2")).toBe(true);
    expect(JSON.stringify(flat)).not.toContain("null");
  });
});
