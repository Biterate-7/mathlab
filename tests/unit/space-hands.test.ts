import { beforeEach, describe, expect, it } from "vitest";
import { readPaths } from "@/lib/form/read";
import type { Grip, Handle, Pull } from "@/lib/hands/handles";
import type { Spot } from "@/lib/hands/types";
import { compile } from "@/lib/math/compile";
import { parseExpression } from "@/lib/math/evaluate";
import { integrate, isBounded } from "@/lib/math/integrate";
import type { MathJson } from "@/lib/math/types";
import { figureDefinitions } from "@/lib/notebook/figure-definitions";
import type { Camera, Form, Revolution, Solid, Surface, Vector } from "@/lib/notebook/figures";
import { planeThrough, readSurfaceForm, surfaceJson } from "@/lib/shape/surface";
import { homeCamera } from "@/lib/space/camera";
import { placed, size, subtract } from "@/lib/space/geometry";
import { formScene } from "@/lib/space/form-scene";
import { FlatSheet, inTheAir } from "@/lib/space/sheet";
import { anglesOf } from "@/lib/space/placement";
import { Sight } from "@/lib/space/sight";
import { revolutionScene, solidScene, surfaceScene } from "@/lib/space/space-scene";
import { areaHandles, gatherArea, regionNow, type AreaChange } from "@/lib/visualisation/area-handles";
import { Change } from "@/lib/visualisation/change";
import { formHandles, gatherForm, type FormChange } from "@/lib/visualisation/form-handles";
import { gatherRevolution, revolutionHandles, type RevolutionChange, type Turned } from "@/lib/visualisation/revolution-handles";
import { regionWithoutArea } from "@/lib/visualisation/profile";
import { gatherSolid, quickSolid, solidHandles, type SolidChange } from "@/lib/visualisation/solid-handles";
import { gatherSurface, surfaceHandles, type SurfaceChange } from "@/lib/visualisation/surface-handles";

const L = String.raw;
const parse = (latex: string): MathJson => {
  const result = parseExpression({ latex });
  if (result.status !== "parsed") throw new Error(`${latex}: ${JSON.stringify(result)}`);
  return result.json;
};
const xy = (json: MathJson) => compile(json, ["x", "y"]);
const CAMERA: Camera = { azimuth: -55, elevation: 25, distance: 18, target: [0, 0, 0] };
const sight = new Sight(CAMERA, 1280, 760);
const offset = (spot: Spot, left: number, top: number): Spot => ({ left: spot.left + left, top: spot.top + top });

let commits: [string, unknown][] = [];
beforeEach(() => { commits = []; });
const changing = <T,>() => new Change<T>((label, change) => commits.push([label, change]));
const named = (handles: Handle[], label: string): Handle & { spot: Spot } => {
  const found = handles.find((h) => h.label === label && h.spot);
  if (!found) throw new Error(`No ${label} among ${handles.map((h) => h.label).join(", ")}`);
  return found as Handle & { spot: Spot };
};
/** Takes hold of something, carries it by so many pixels, and lets go. */
function carry(handle: Handle & { spot: Spot }, left: number, top: number): void {
  const grip = handle.grab(handle.spot)!;
  for (let i = 1; i <= 5; i += 1) grip.move(offset(handle.spot, (left * i) / 5, (top * i) / 5));
  grip.drop();
}
/** Two hands so many times as far apart as they were. */
const apart = (factor: number): Pull => ({ factor, dx: 0, dy: 0, twist: 0 });
/** Where the two hands are, either side of the middle of the picture. */
const LEVEL: [Spot, Spot] = [{ left: 540, top: 380 }, { left: 740, top: 380 }];
const UPRIGHT: [Spot, Spot] = [{ left: 640, top: 280 }, { left: 640, top: 480 }];
const SLANTED: [Spot, Spot] = [{ left: 560, top: 460 }, { left: 720, top: 300 }];
const last = <T,>() => commits.at(-1)![1] as T;

describe("seeing where things are", () => {
  it("finds the place on a plane that it shows at a spot", () => {
    for (const place of [[1, 2, 0], [-3, 0.5, 0], [0, 0, 0]] as Vector[]) sight.onPlane(sight.spot(place), [5, 5, 0], [0, 0, 1])!.forEach((v, i) => expect(v).toBeCloseTo(place[i]!, 8));
  });
  it("finds how far along a line a place is", () => {
    expect(sight.onLine(sight.spot([1, 2, 3.5]), [1, 2, 0], [0, 0, 1])).toBeCloseTo(3.5, 8);
  });
  it("won’t follow a line that points at the viewer, or a plane seen from its edge", () => {
    const above = new Sight({ ...CAMERA, elevation: 90 }, 800, 600);
    expect(above.canFollow([0, 0, 0], [0, 0, 1])).toBe(false);
    expect(above.onLine({ left: 400, top: 200 }, [0, 0, 0], [0, 0, 1])).toBeNull();
    const level = new Sight({ ...CAMERA, elevation: 0 }, 800, 600);
    expect(level.faces([0, 0, 0], [0, 0, 1])).toBe(false);
  });
  it("draws on the plane that faces the viewer, and stays on it", () => {
    let isBlank = true;
    const sheet = new FlatSheet(() => isBlank);
    const [front, top] = [new Sight({ ...CAMERA, azimuth: -90, elevation: 5 }, 800, 600), new Sight({ ...CAMERA, elevation: 80 }, 800, 600)];
    expect(sheet.names(front)).toEqual(["x", "z"]);
    expect(sheet.names(top)).toEqual(["x", "y"]);
    isBlank = false;
    expect(sheet.names(front)).toEqual(["x", "y"]);
    const dot = sheet.place(top, { left: 500, top: 250 })!;
    expect(top.spot(sheet.toSpace(top, dot))).toEqual({ left: expect.closeTo(500), top: expect.closeTo(250) });
  });
  it("brings a drawing forward as the hand comes nearer, without moving it on screen", () => {
    const at = { left: 700, top: 300 };
    const [still, near] = [inTheAir(sight, at, 0)!, inTheAir(sight, at, 0.2)!];
    expect(subtract(near, still).reduce((sum, v, i) => sum + v * sight.back[i]!, 0)).toBeGreaterThan(1);
    expect(sight.spot(near).left).toBeCloseTo(700, 6);
  });
});

describe("a change by hand", () => {
  it("is one step however far it goes, and none if nothing moved", () => {
    const change = changing<number>();
    const grip = change.hold("Moved", (to) => to.left);
    grip.drop();
    expect(commits).toEqual([]);
    const again = change.hold("Moved", (to) => (to.left > 5 ? null : to.left));
    for (const left of [1, 2, 3, 9]) again.move({ left, top: 0 });
    expect(change.store.getState()).toEqual({ now: 3, isHeld: true });
    again.drop();
    expect(commits).toEqual([["Moved", 3]]);
    // It stays on screen until the engine has caught up.
    expect(change.store.getState().now).toBe(3);
    change.settle();
    expect(change.store.getState().now).toBeNull();
  });
});

describe("a solid of revolution", () => {
  const figure: Revolution = { ...figureDefinitions.revolution.create() };
  const region: Turned = { json: parse(L`\sqrt{x}`), variable: "x", low: 0, high: 4 };
  const own = new Sight(homeCamera(revolutionScene(figure, region).bounds, 1280 / 760), 1280, 760);
  const handles = (f = figure) => revolutionHandles(f, region, own, changing<RevolutionChange>().hold);

  it("moves the slice to where the hand goes, and no further than the limits", () => {
    const slice = named(handles(), "Slice");
    const wanted = own.spot([3, 0, 0]);
    const from = own.spot([2, 0, 0]);
    carry(slice, wanted.left - from.left, wanted.top - from.top);
    expect(last<RevolutionChange>().patch.slice).toBeCloseTo(0.75, 1);
    carry(slice, 4000, 0);
    expect(last<RevolutionChange>().patch.slice).toBe(1);
  });
  it("changes the upper limit together with the region that is drawn", () => {
    carry(named(handles(), "Upper limit"), 60, 0);
    const { patch, region: next } = last<RevolutionChange>();
    expect(Number(patch.to)).toBe(next.high);
    expect(next.high).toBeGreaterThan(4);
    expect(next.low).toBe(0);
  });
  it("won’t take the lower limit where the function has no value", () => {
    carry(named(handles(), "Lower limit"), -200, 0);
    for (const [, change] of commits) expect((change as RevolutionChange).region.low).toBeGreaterThanOrEqual(0);
  });
  it("turns with the hand, between nothing and a full turn", () => {
    carry(named(handles({ ...figure, angle: 90 }), "Turn"), 40, 40);
    const { angle } = last<RevolutionChange>().patch;
    expect(angle).not.toBe(90);
    expect(angle).toBeGreaterThanOrEqual(0);
    expect(angle).toBeLessThanOrEqual(360);
  });
  it("saves the very function it draws, whatever is moved", () => {
    for (const handle of handles().filter((h) => h.id.startsWith("profile") && h.spot)) {
      commits = [];
      carry(handle as Handle & { spot: Spot }, 14, -30);
      if (commits.length === 0) continue;
      const { patch, region: next } = last<RevolutionChange>();
      const [saved, shown] = [compile(parse(patch.expression!), ["x"]), compile(next.json, ["x"])];
      for (const x of [0.5, 1, 2, 3.7]) expect(saved(x)).toBeCloseTo(shown(x), 8);
    }
  });
  it("grows out from its axis, along it, or both ways, as the hands lie", () => {
    // Seen from the front, with the x-axis running across the picture.
    const front = new Sight({ ...CAMERA, azimuth: -90, elevation: 10 }, 1280, 760);
    const pulled = (hands: [Spot, Spot]) => {
      const grip = gatherRevolution(figure, region, front, hands, changing<RevolutionChange>().hold) as Grip;
      grip.stretch!(apart(2));
      grip.drop();
      const { region: { json, low, high }, patch } = last<RevolutionChange>();
      // What is saved is what is drawn.
      for (const x of [0.5, 1, 3]) expect(compile(parse(patch.expression!), ["x"])(x)).toBeCloseTo(compile(json, ["x"])(x), 8);
      return { f: compile(json, ["x"]), low, high };
    };
    const taller = pulled(UPRIGHT);
    expect([taller.f(4), taller.high]).toEqual([expect.closeTo(4, 6), 4]);
    const longer = pulled(LEVEL);
    expect([longer.f(8), longer.high]).toEqual([expect.closeTo(2, 3), 8]);
    const larger = pulled(SLANTED);
    expect([larger.f(8), larger.high]).toEqual([expect.closeTo(4, 2), 8]);
  });
});

describe("solids", () => {
  const solid = (patch: Partial<Solid>): Solid => ({ ...figureDefinitions.solid.create(), ...patch });
  const handlesOf = (s: Solid) => solidHandles(s, sight, changing<SolidChange>().hold);

  it.each<[Solid["shape"], string, keyof Solid]>([["sphere", "Radius", "radius"], ["cylinder", "Radius", "radius"], ["cylinder", "Height", "height"], ["cone", "Height", "height"], ["cuboid", "Height", "height"]])("resizes a %s by its %s", (shape, label, key) => {
    const s = solid({ shape });
    const handle = named(handlesOf(s), label);
    // Away from the middle, along the way it runs.
    const [from, to] = handle.track as [Spot, Spot];
    const long = Math.hypot(to.left - from.left, to.top - from.top);
    carry(handle, ((to.left - from.left) / long) * 40, ((to.top - from.top) / long) * 40);
    expect(last<SolidChange>()[key as keyof SolidChange]).toBeGreaterThan(s[key] as number);
  });
  it("moves its middle across the picture without changing its size", () => {
    carry(named(handlesOf(solid({})), "Centre"), 80, -30);
    const { position, ...rest } = last<SolidChange>();
    expect(rest).toEqual({});
    const [was, is] = [sight.spot([0, 0, 0]), sight.spot(position!)];
    expect(is.left - was.left).toBeCloseTo(80, -1);
    expect(is.top - was.top).toBeCloseTo(-30, -1);
  });
  it("keeps the cut inside the solid", () => {
    const s = solid({ shape: "cylinder", section: 2 });
    carry(named(handlesOf(s), "Cut"), 0, -2000);
    expect(last<SolidChange>().section).toBeLessThanOrEqual(4);
  });
  it("turns angles into directions and back, also where two of them do the same", () => {
    for (const rotation of [[0, 0, 0], [30, -40, 100], [-75, 20, -160], [10, 90, 0], [0, -90, 45], [180, 0, 90]] as Vector[]) {
      const turn = placed([0, 0, 0], rotation);
      const axes = ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as Vector[]).map(turn) as [Vector, Vector, Vector];
      const again = placed([0, 0, 0], anglesOf(axes));
      for (const p of [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 2, 3]] as Vector[]) expect(size(subtract(turn(p), again(p)))).toBeLessThan(1e-6);
    }
  });
  it("measures as the engine does", () => {
    expect(quickSolid(solid({ shape: "sphere", radius: 2 })).volume).toBeCloseTo((32 * Math.PI) / 3, 8);
    expect(quickSolid(solid({ shape: "cone", radius: 3, height: 4 }))).toEqual({ volume: expect.closeTo(12 * Math.PI), surface: expect.closeTo(24 * Math.PI) });
    expect(quickSolid(solid({ shape: "plane" })).volume).toBeNull();
  });
  it("grows with both hands, whatever its shape, and can still be drawn", () => {
    for (const shape of ["cube", "cuboid", "sphere", "cylinder", "cone", "plane"] as const) {
      const s = solid({ shape });
      const grip = gatherSolid(s, sight, SLANTED, changing<SolidChange>().hold) as Grip;
      grip.stretch!(apart(1.5));
      grip.drop();
      expect(solidScene({ ...s, ...last<SolidChange>() }).bounds.radius).toBeGreaterThan(solidScene(s).bounds.radius * 1.05);
    }
  });
  it("is drawn out only the way both hands lie", () => {
    const keysOf = (s: Solid, hands: [Spot, Spot]) => {
      const grip = gatherSolid(s, sight, hands, changing<SolidChange>().hold) as Grip;
      grip.stretch!(apart(1.5));
      grip.drop();
      return Object.keys(last<SolidChange>());
    };
    expect(keysOf(solid({ shape: "cylinder" }), UPRIGHT)).toEqual(["height"]);
    expect(keysOf(solid({ shape: "cylinder" }), LEVEL)).toEqual(["radius"]);
    expect(keysOf(solid({ shape: "cuboid" }), UPRIGHT)).toEqual(["height"]);
    // Turned on its side, the same cylinder is as long as the hands across the picture are apart.
    expect(keysOf(solid({ shape: "cylinder", rotation: anglesOf([[0, 0, -1], [0, 1, 0], sight.right]) }), LEVEL)).toEqual(["height"]);
  });
});

describe("surfaces", () => {
  const EXAMPLES = [L`x^2+y^2`, L`\sin\left(x\right)\cos\left(y\right)`, L`x^2-y^2+3`, L`2x-y+1`, L`e^{-x^2-y^2}`, L`\frac{xy}{4}`, L`3\sin\left(x-1\right)-2`, L`5`, L`x^2+y^2+2e^{-\frac{\left(x-1\right)^2+y^2}{0.25}}`];
  const PLACES = [[0.3, 1.2], [-1.7, 0.4], [2.2, -2.9], [0, 0]] as const;

  it.each(EXAMPLES)("says the same after being taken apart: %s", (latex) => {
    const json = parse(latex);
    const again = surfaceJson(readSurfaceForm(json));
    for (const [x, y] of PLACES) expect(xy(again)(x, y)).toBeCloseTo(xy(json)(x, y), 8);
  });
  it("knows a flat surface, a moved one and a pulled one", () => {
    expect(readSurfaceForm(parse(L`2x-y+1`))).toMatchObject({ plane: { p: 2, q: -1 }, c: 1 });
    const pulled = readSurfaceForm(parse(L`x^2+y^2+2e^{-\frac{\left(x-1\right)^2+y^2}{0.25}}`));
    expect(pulled.bumps).toEqual([{ x: 1, y: 0, height: 2, spread: 0.5 }]);
    const again = readSurfaceForm(surfaceJson({ ...pulled, h: 1, k: -2, a: 3 }));
    expect(again).toMatchObject({ h: 1, k: -2, a: 3 });
    expect(again.bumps).toHaveLength(1);
  });
  it("finds the plane through three places", () => {
    const { p, q, c } = planeThrough([[0, 0, 1], [1, 0, 3], [0, 1, 0]])!;
    expect([p, q, c]).toEqual([2, -1, 1]);
    expect(planeThrough([[0, 0, 0], [1, 1, 1], [2, 2, 5]])).toBeNull();
  });

  const surface = (expression: string, patch: Partial<Surface> = {}): Surface => ({ ...figureDefinitions.surface.create(), expression, ...patch });
  function held(figure: Surface): { handles: Handle[]; own: Sight; stretch: number; seenAt: (at: Spot) => Vector } {
    const json = parse(figure.expression);
    const { scene, facts } = surfaceScene(figure, xy(json))!;
    const own = new Sight(homeCamera(scene.bounds, 1280 / 760), 1280, 760);
    const seenAt = (at: Spot): Vector => { const [x, y, z] = own.hit(scene.bodies[0]!.mesh, at)!; return [x, y, z / facts.stretch]; };
    return { own, seenAt, stretch: facts.stretch, handles: surfaceHandles(figure, { json, stretch: facts.stretch, mesh: scene.bodies[0]!.mesh }, own, changing<SurfaceChange>().hold) };
  }
  it("saves the very surface it draws, whatever is moved", () => {
    for (const latex of EXAMPLES) {
      for (const handle of held(surface(latex)).handles.filter((h) => h.spot)) {
        commits = [];
        carry(handle as Handle & { spot: Spot }, 12, -25);
        if (commits.length === 0) continue;
        const { patch, json } = last<SurfaceChange>();
        if (!patch.expression) continue;
        const saved = xy(parse(patch.expression));
        for (const [x, y] of PLACES) expect(saved(x, y), `${latex}: ${handle.label}`).toBeCloseTo(xy(json)(x, y), 7);
      }
    }
  });
  it("moves the vertex of a paraboloid to where it is taken", () => {
    const { handles, own } = held(surface(L`x^2+y^2`));
    const [from, to] = [own.spot([0, 0, 0]), own.spot([1, -1, 0])];
    carry(named(handles, "Move"), to.left - from.left, to.top - from.top);
    const { json } = last<SurfaceChange>();
    expect(xy(json)(1, -1)).toBeCloseTo(0, 1);
  });
  it("pulls the surface up where it is pinched, and nowhere far from it", () => {
    const { handles, own, seenAt, stretch } = held(surface(L`x^2-y^2`));
    const body = handles.find((h) => h.id === "surface:body")!;
    const at = own.spot([1, 1, 0]);
    const [px, py] = seenAt(at);
    const grip = body.grab(at)!;
    grip.move(offset(at, 0, -80));
    grip.drop();
    const after = xy(last<SurfaceChange>().json);
    const before = xy(parse(L`x^2-y^2`));
    const rise = (x: number, y: number) => after(x, y) - before(x, y);
    expect(rise(px, py)).toBeGreaterThan(0.5);
    // The place that was pinched has gone where the hand has.
    expect(own.spot([px, py, after(px, py) * stretch]).top).toBeCloseTo(at.top - 80, -1);
    expect(Math.abs(rise(px > 0 ? -2.5 : 2.5, py))).toBeLessThan(0.01);
  });
  it("tilts a plane by a corner and keeps the opposite edge where it was", () => {
    const { handles } = held(surface(L`2x-y+1`));
    carry(named(handles, "Corner"), 0, -40);
    const after = xy(last<SurfaceChange>().json);
    expect(readSurfaceForm(last<SurfaceChange>().json).plane).not.toBeNull();
    const kept = [[-3, -3], [3, -3], [-3, 3], [3, 3]].filter(([x, y]) => Math.abs(after(x!, y!) - (2 * x! - y! + 1)) < 0.02);
    expect(kept.length).toBeGreaterThanOrEqual(2);
  });
  it("cuts where the slice is, and nowhere else", () => {
    const figure = surface(L`x^2+y^2`, { slice: { axis: "z", at: 4 } });
    const { scene } = surfaceScene(figure, xy(parse(figure.expression)))!;
    const stretch = surfaceScene(figure, xy(parse(figure.expression)))!.facts.stretch;
    const cut = scene.lines.filter((line) => line.onTop);
    expect(cut).toHaveLength(1);
    // A circle of radius 2.
    for (const [x, y, z] of cut[0]!.points) {
      expect(Math.hypot(x, y)).toBeCloseTo(2, 1);
      expect(z).toBeCloseTo(4 * stretch, 9);
    }
  });
  it("moves a slice no further than the surface goes", () => {
    const { handles } = held(surface(L`x^2+y^2`, { slice: { axis: "x", at: 0 } }));
    carry(named(handles, "Slice"), 3000, 0);
    expect(Math.abs(last<SurfaceChange>().patch.slice!.at)).toBe(3);
  });
  it("grows with both hands", () => {
    const figure = surface(L`x^2+y^2`);
    const pulled = (hands: [Spot, Spot], by: number) => {
      const grip = gatherSurface(figure, { json: parse(figure.expression), stretch: 1 }, sight, hands, changing<SurfaceChange>().hold) as Grip;
      grip.stretch!(apart(by));
      grip.drop();
      return last<SurfaceChange>();
    };
    expect(xy(pulled(UPRIGHT, 0.5).json)(2, 0)).toBeCloseTo(2, 9);
    // Across both x and y at once, it gets wider with the same heights at its edges.
    const wider = pulled(LEVEL, 2);
    expect(wider.patch).toMatchObject({ xRange: [-6, 6], yRange: [-6, 6] });
    expect(xy(wider.json)(4, 2)).toBeCloseTo(5, 9);
  });
});

describe("the area under a curve", () => {
  const view = { xMin: -1, xMax: 3, yMin: -1, yMax: 5 };
  const box = { width: 800, height: 600 };
  const region = { json: parse("x^2"), variable: "x", low: 0, high: 2 };

  it("adds up as the integral does, and finds where the curve meets the axis", () => {
    expect(regionNow(region).signed).toBeCloseTo(8 / 3, 7);
    expect(regionNow({ ...region, low: 2, high: 0 }).signed).toBeCloseTo(-8 / 3, 7);
    const wave = regionNow({ json: parse(L`\cos\left(x\right)`), variable: "x", low: 0, high: 6 });
    expect(wave.crossings.map((c) => c.value)).toEqual([expect.closeTo(Math.PI / 2), expect.closeTo((3 * Math.PI) / 2)]);
    expect(regionNow({ json: parse(L`\frac{1}{x}`), variable: "x", low: -1, high: 2 }).crossings).toEqual([]);
  });
  it("moves the limits, and refuses to take one across a pole", () => {
    carry(named(areaHandles("x^2", region, view, box, changing<AreaChange>().hold), "Upper limit"), 100, 0);
    expect(last<AreaChange>()).toMatchObject({ patch: { to: "2.5" }, region: { high: 2.5 } });
    commits = [];
    const pole = { json: parse(L`\frac{1}{x}`), variable: "x", low: 0.5, high: 2 };
    carry(named(areaHandles(L`\frac{1}{x}`, pole, view, box, changing<AreaChange>().hold), "Lower limit"), -200, 0);
    for (const [, change] of commits) expect((change as AreaChange).region.low).toBeGreaterThan(0);
  });
  it("keeps the name of the function when the curve is moved", () => {
    const handle = named(areaHandles(L`f(x)=x^2`, region, view, box, changing<AreaChange>().hold), "Vertex");
    carry(handle, 0, -100);
    expect(last<AreaChange>().patch.expression).toMatch(/^f\(x\)=/);
    expect(compile(last<AreaChange>().region.json, ["x"])(0)).toBeCloseTo(1, 6);
  });
  it("makes the curve taller with both hands", () => {
    const grip = gatherArea("x^2", region, changing<AreaChange>().hold) as Grip;
    grip.stretch!(apart(3));
    grip.drop();
    expect(compile(last<AreaChange>().region.json, ["x"])(1)).toBeCloseTo(3, 9);
  });
});

describe("drawn shapes", () => {
  const form = (patch: Partial<Form>): Form => ({ ...figureDefinitions.form.create(), ...patch });
  const CIRCLE = L`\left(3+\cos\left(t\right),\sin\left(t\right)\right),0\le t\le 2\pi`;
  function held(figure: Form) {
    const result = readPaths({ latex: figure.paths });
    if (result.status !== "done") throw new Error(result.issue.message);
    const { scene, built } = formScene(figure, result.value);
    const own = new Sight(homeCamera(scene.bounds, 1280 / 760), 1280, 760);
    return { paths: result.value, handles: formHandles(figure, result.value, built.mesh, own, changing<FormChange>().hold) };
  }
  it("saves the very path it draws, whatever is moved", () => {
    const helix = figureDefinitions.form.create().paths[0]!;
    for (const figure of [form({}), form({ made: "curve", paths: [helix] }), form({ made: "extrude", paths: [CIRCLE] }), form({ made: "revolve", paths: [CIRCLE], angle: 200 }), form({ made: "revolve", paths: [L`\left(1+0.3t^2,t\right),-1\le t\le 2`] })]) {
      for (const handle of held(figure).handles.filter((h) => h.spot)) {
        commits = [];
        carry(handle as Handle & { spot: Spot }, 15, -20);
        if (commits.length === 0) continue;
        const { patch, paths } = last<FormChange>();
        if (!patch.paths) continue;
        const saved = readPaths({ latex: patch.paths });
        if (saved.status !== "done") throw new Error(`${figure.made} ${handle.label}: ${saved.issue.message}`);
        saved.value.forEach((path, i) => {
          for (const share of [0, 0.23, 0.6, 1]) path.parts.forEach((part, k) => expect(compile(part, [path.parameter])(path.from + (path.to - path.from) * share)).toBeCloseTo(compile(paths[i]!.parts[k]!, [paths[i]!.parameter])(paths[i]!.from + (paths[i]!.to - paths[i]!.from) * share), 6));
        });
      }
    }
  });
  it("changes the height, the radius and the turn", () => {
    carry(named(held(form({ made: "extrude", paths: [CIRCLE] })).handles, "Height"), 0, -50);
    expect(last<FormChange>().patch.height).toBeGreaterThan(2);
    carry(named(held(form({})).handles, "Radius"), 30, 0);
    expect(last<FormChange>().patch.radius).not.toBe(0.2);
    carry(named(held(form({ made: "revolve", paths: [CIRCLE], angle: 180 })).handles, "Turn"), 0, 60);
    const { angle } = last<FormChange>().patch;
    expect(angle).not.toBe(180);
    expect(angle).toBeGreaterThan(0);
    expect(angle).toBeLessThanOrEqual(360);
  });
  it("grows with both hands", () => {
    const figure = form({ made: "extrude", paths: [CIRCLE] });
    const pulled = (hands: [Spot, Spot]) => {
      const grip = gatherForm(figure, held(figure).paths, sight, hands, changing<FormChange>().hold) as Grip;
      grip.stretch!(apart(2));
      grip.drop();
      return last<FormChange>();
    };
    expect(pulled(UPRIGHT).patch).toEqual({ height: 4 });
    expect(pulled(LEVEL).patch.height).toBeUndefined();
    // Towards the right and up is the way that y goes from here.
    const [before, after] = [held(figure).paths[0]!, pulled(SLANTED).paths[0]!].map((path) => path.parts.map((part) => compile(part, [path.parameter])));
    expect(after![0]!(0.5)).toBeCloseTo(before![0]!(0.5), 8);
    expect(after![1]!(0.5)).toBeCloseTo(2 * before![1]!(0.5), 8);
  });
});

describe("a region the engine has no time for", () => {
  const curve = { json: parse(L`x^2+1`), variable: "x", parameters: [], latex: "x^2+1" };
  const late = (code: "too-long" | "unsupported", json = curve.json) => ({ status: "issue" as const, issue: { code, message: "" }, curve: { ...curve, json } });
  it("is drawn from numbers all the same", () => expect(regionWithoutArea(late("too-long"), "-1", "2.5")).toMatchObject({ variable: "x", low: -1, high: 2.5 }));
  it("isn’t made up when something is wrong with it", () => {
    expect(regionWithoutArea(late("unsupported"), "0", "1")).toBeNull();
    expect(regionWithoutArea(late("too-long"), "", "1")).toBeNull();
    expect(regionWithoutArea(late("too-long"), "0", L`\pi`)).toBeNull();
    expect(regionWithoutArea(late("too-long", parse(L`\frac{1}{x}`)), "-1", "2")).toBeNull();
    expect(regionWithoutArea(null, "0", "1")).toBeNull();
  });
});

describe("where a function has a value", () => {
  it.each<[string, (x: number) => number, number, number, boolean]>([
    ["a pole it changes sign at", (x) => 1 / x, -0.1, 2, false],
    ["a pole it doesn’t change sign at", (x) => 1 / (x - 0.7013) ** 2, -1, 2, false],
    ["tan past π/2", Math.tan, 0, 2, false],
    ["tan before π/2", Math.tan, 0, 1.5, true],
    ["a logarithm from below 0", Math.log, -0.01, 2, false],
    ["a sine", (x) => Math.sin(40 * x), 0, 5, true],
    ["a step", (x) => (x < 1 ? -1 : 2), 0, 3, true],
    ["1/x from right to left", (x) => 1 / x, 2, 0.1, true],
  ])("%s", (_, f, a, b, isIt) => {
    expect(isBounded(f, a, b, 1e9)).toBe(isIt);
  });
});

describe("quick integrals", () => {
  it.each<[string, (x: number) => number, number, number, number]>([["√x", Math.sqrt, 0, 4, 16 / 3], ["sin", Math.sin, 0, Math.PI, 2], ["backwards", (x) => x, 2, 0, -2], ["a half circle", (x) => Math.sqrt(1 - x * x), -1, 1, Math.PI / 2]])("%s", (_, f, a, b, value) => {
    expect(integrate(f, a, b)).toBeCloseTo(value, 5);
  });
});
