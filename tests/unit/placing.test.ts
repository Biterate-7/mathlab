import { Mesh as ThreeMesh, Quaternion, Vector3, BufferAttribute, BufferGeometry } from "three";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { handleAt, type Grip, type Spot } from "@/lib/editing/handles";
import { parseExpression } from "@/lib/math/evaluate";
import { figureDefinitions } from "@/lib/notebook/figure-definitions";
import { figureSchema, type Camera, type Placement, type Solid, type Vector } from "@/lib/notebook/figures";
import { placed, revolved, size, solidMesh, subtract, upright } from "@/lib/space/geometry";
import { cornersOf } from "@/lib/space/normals";
import { IN_PLACE, UNTURNED, about, axisOf, fromAngles, isInPlace, joined, placer, returner, toAngles, turnedBy, undone, type Turn } from "@/lib/space/placement";
import { Placing, centreOf, type Thing } from "@/lib/space/placing";
import { Sight } from "@/lib/space/sight";
import { settled, solidScene } from "@/lib/space/space-scene";
import { placementNote, turnWords, wholeRevolution, wholeSolid } from "@/lib/visualisation/whole";

const L = String.raw;
const parse = (latex: string) => {
  const result = parseExpression({ latex });
  if (result.status !== "parsed") throw new Error(`${latex}: ${JSON.stringify(result)}`);
  return result.json;
};
const CAMERA: Camera = { azimuth: -55, elevation: 25, distance: 18, target: [0, 0, 0] };
const sight = new Sight(CAMERA, 1280, 760);
const near = (a: readonly number[], b: readonly number[], digits = 8) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, digits));
const PLACES: Vector[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1.3, -2.1, 0.7]];

describe("a turn", () => {
  it("does what three.js does with the same four numbers, so that the pointer and the picture agree", () => {
    const [a, b] = [about([1, 2, -1], 70), about([0, 1, 3], -130)];
    const both = new Quaternion(...a).multiply(new Quaternion(...b));
    near(joined(a, b), both.toArray());
    for (const p of PLACES) near(turnedBy(a, p), new Vector3(...p).applyQuaternion(new Quaternion(...a)).toArray());
  });
  it("means the same as the angles that solids are saved with, and comes back to them", () => {
    for (const angles of [[0, 0, 0], [30, 0, 0], [0, -45, 0], [10, 20, 30], [-170, 60, 100], [90, 0, 90], [25, 90, 0], [0, -90, 40]] as Vector[]) {
      const turn = fromAngles(angles);
      for (const p of PLACES) near(turnedBy(turn, p), placed([0, 0, 0], angles)(p));
      // Other angles can mean the same turn, so it is the turn that is compared.
      const again = fromAngles(toAngles(turn));
      for (const p of PLACES) near(turnedBy(again, p), turnedBy(turn, p), 2);
    }
  });
  it("is undone by its opposite, and stays a turn however often it is joined", () => {
    let turn: Turn = UNTURNED;
    for (let i = 0; i < 20_000; i += 1) turn = joined(about([Math.sin(i), Math.cos(i * 1.7), 0.3], 3.1), turn);
    expect(Math.hypot(...turn)).toBeCloseTo(1, 12);
    near(turnedBy(undone(turn), turnedBy(turn, [1, 2, 3])), [1, 2, 3]);
  });
  it("has no way of lying at which it gets stuck", () => {
    // A quarter turn about y is where angles about x and z would become one and the same.
    let turn = about([0, 1, 0], 90);
    for (const axis of [[1, 0, 0], [0, 0, 1], [0, 1, 0]] as Vector[]) {
      const before = turnedBy(turn, [1, 2, 3]);
      const next = joined(about(axis, 1), turn);
      const moved = size(subtract(turnedBy(next, [1, 2, 3]), before));
      const out = Math.hypot(...subtract(before, axis.map((v) => v * before.reduce((sum, b, i) => sum + b * axis[i]!, 0)) as Vector));
      expect(moved).toBeCloseTo(out * (Math.PI / 180), 3);
      turn = next;
    }
  });
  it("is put into words", () => {
    expect(turnWords(UNTURNED)).toBe("0°");
    expect(turnWords(about([0, 0, 1], -40))).toBe("−40° about the z-axis");
    expect(axisOf(about([0, 1, 0], 200)).degrees).toBeCloseTo(160);
    expect(placementNote(null)).toBeNull();
    expect(placementNote({ position: [1, 0, 0], turn: UNTURNED })).toContain("moved by (1, 0, 0)");
  });
  it("is put into words on the axes that are drawn, where y goes upwards", () => {
    const axes = { isTurnedUp: true };
    // What a solid of revolution calls y is up in the scene, whatever the scene calls it.
    for (const [drawn, words] of [[[2, 0, 0], "(2, 0, 0)"], [[0, 3, 0], "(0, 3, 0)"], [[0, 0, 4], "(0, 0, 4)"]] as const) {
      expect(placementNote({ position: upright([...drawn]), turn: UNTURNED }, axes)).toContain(`moved by ${words}`);
    }
    expect(turnWords(about(upright([0, 1, 0]), 30), axes)).toBe("30° about the y-axis");
    expect(turnWords(about(upright([0, 0, 1]), 30), axes)).toBe("30° about the z-axis");
  });
  it("places things and takes them back", () => {
    const lying: Placement = { position: [1, -2, 3], turn: about([1, 1, 0], 50) };
    for (const p of PLACES) near(returner(lying)(placer(lying)(p)), p);
    // An object seen in its own coordinates is seen at the same spots.
    const within = sight.within(lying);
    for (const p of PLACES) {
      const [own, world] = [within.spot(p), sight.spot(placer(lying)(p))];
      expect(own.left).toBeCloseTo(world.left, 6);
      expect(own.top).toBeCloseTo(world.top, 6);
    }
  });
});

// ----------------------------------------------------------- with the pointer

let settles: [Placement, string][] = [];
beforeEach(() => { settles = []; });
const solid = (patch: Partial<Solid> = {}): Solid => ({ ...figureDefinitions.solid.create(), ...patch });
const BOX = solid({ shape: "cuboid", width: 3, length: 4, height: 2 });
const thingOf = (figure: Solid = BOX): Thing => ({
  placement: { position: figure.position, turn: fromAngles(figure.rotation) }, mesh: solidMesh(figure), settle: (lying, label) => settles.push([lying, label]),
});
const offset = (spot: Spot, left: number, top: number): Spot => ({ left: spot.left + left, top: spot.top + top });
const MIDDLE: Spot = { left: 640, top: 380 };
const take = (placing: Placing, activity: "grab" | "rotate", thing: Thing, at: Spot): Grip => placing.handles(activity, thing, sight)[0]!.grab(at)!;
const now = (placing: Placing): Placement => placing.store.getState().now!;
/** Where a place of the object is seen. */
const seen = (lying: Placement, own: Vector) => sight.spot(placer(lying)(own));

describe("grabbing an object", () => {
  it("can be done anywhere on it, and not beside it", () => {
    const handles = new Placing().handles("grab", thingOf(), sight);
    expect(handleAt(handles, MIDDLE)?.id).toBe("object");
    expect(handleAt(handles, offset(MIDDLE, 60, 20))?.id).toBe("object");
    expect(handleAt(handles, { left: 80, top: 80 })).toBeNull();
  });
  it("doesn’t move it by itself", () => {
    const placing = new Placing();
    const at = offset(MIDDLE, 70, -20);
    const grip = take(placing, "grab", thingOf(), at);
    expect(placing.store.getState().now).toBeNull();
    grip.move(at);
    near(now(placing).position, [0, 0, 0], 9);
    grip.drop();
    expect(settles).toEqual([]);
    expect(placing.store.getState()).toEqual({ now: null, isHeld: false });
  });
  it("keeps the very place that was taken hold of under the pointer, near or far", () => {
    const placing = new Placing();
    const thing = thingOf(solid({ ...BOX, position: [1, -1, 0.5], rotation: [20, -35, 60] }));
    const at = sight.spot(centreOf(thing));
    const place = returner(thing.placement)(sight.within(thing.placement).hit(thing.mesh, at) ? placer(thing.placement)(sight.within(thing.placement).hit(thing.mesh, at)!) : [0, 0, 0]);
    const grip = take(placing, "grab", thing, at);
    for (const [dx, dy, nearer] of [[5, 3, 0], [200, -140, 0.2], [-300, 90, -0.5], [10, 10, 0.4]] as const) {
      grip.move(offset(at, dx, dy), nearer);
      const spot = seen(now(placing), place);
      expect(spot.left).toBeCloseTo(at.left + dx, 5);
      expect(spot.top).toBeCloseTo(at.top + dy, 5);
      expect(now(placing).turn).toEqual(thing.placement.turn);
    }
  });
  it("moves it along all three axes at once", () => {
    const placing = new Placing();
    const grip = take(placing, "grab", thingOf(), MIDDLE);
    grip.move(offset(MIDDLE, 160, -120), 0.3);
    now(placing).position.forEach((v) => expect(Math.abs(v)).toBeGreaterThan(0.2));
    // Nearer to the eye than it was.
    expect(sight.depthOf(now(placing).position)).toBeLessThan(sight.depthOf([0, 0, 0]) * 0.7);
    grip.move(MIDDLE, -8);
    // However far the wheel is turned, it stays in sight.
    expect(sight.depthOf(now(placing).position)).toBeLessThanOrEqual(CAMERA.distance * 12.5);
  });
  it("is left where it is seen, to half a pixel, and taken up again from there", () => {
    const placing = new Placing();
    let thing = thingOf();
    for (const [dx, dy] of [[83, -41], [-150, 60], [31, 90]] as const) {
      const at = sight.spot(centreOf(thing));
      const before = thing.placement;
      const grip = take(placing, "grab", thing, at);
      grip.move(at);
      near(now(placing).position, before.position, 9);
      grip.move(offset(at, dx, dy));
      const last = seen(now(placing), [0, 0, 0]);
      grip.drop();
      const [lying, label] = settles.at(-1)!;
      expect(label).toBe("Object moved");
      const left = seen(lying, [0, 0, 0]);
      expect(Math.hypot(left.left - last.left, left.top - last.top)).toBeLessThan(0.75);
      // Few enough digits to read.
      lying.position.forEach((v) => expect(String(Math.abs(v)).length).toBeLessThan(7));
      // It stays there until what was saved has been drawn.
      expect(now(placing)).toEqual(lying);
      placing.settled();
      expect(placing.store.getState().now).toBeNull();
      thing = { ...thing, placement: { position: lying.position, turn: lying.turn } };
    }
  });
  it("isn’t let go by a drawing that is finished meanwhile", () => {
    const placing = new Placing();
    const grip = take(placing, "grab", thingOf(), MIDDLE);
    grip.move(offset(MIDDLE, 50, 0));
    placing.settled();
    expect(now(placing).position).not.toEqual([0, 0, 0]);
  });
  it("stops what is playing, once", () => {
    const begin = vi.fn();
    const grip = take(new Placing(begin), "grab", thingOf(), MIDDLE);
    expect(begin).not.toHaveBeenCalled();
    grip.move(offset(MIDDLE, 5, 0));
    grip.move(offset(MIDDLE, 9, 0));
    expect(begin).toHaveBeenCalledOnce();
  });
});

describe("turning an object", () => {
  const turnedFrom = (moves: readonly (readonly [number, number])[], thing = thingOf()) => {
    const placing = new Placing();
    const grip = take(placing, "rotate", thing, MIDDLE);
    let at = MIDDLE;
    for (const [dx, dy] of moves) {
      at = offset(at, dx, dy);
      grip.move(at);
    }
    return { lying: now(placing), grip, placing };
  };
  it("takes no aim", () => expect(handleAt(new Placing().handles("rotate", thingOf(), sight), { left: 20, top: 20 })?.id).toBe("object"));
  it.each([
    ["sideways, about the line up the picture", [80, 0], () => sight.up],
    ["up and down, about the line across it", [0, 80], () => sight.right],
  ] as const)("turns %s", (_, move, axisSeen) => {
    const { axis, degrees } = axisOf(turnedFrom([move]).lying.turn);
    near(axis, axisSeen());
    expect(degrees).toBeGreaterThan(20);
    expect(degrees).toBeLessThan(60);
  });
  it("follows the near side of the object, the way a finger on it would push it", () => {
    const { lying } = turnedFrom([[30, 0]]);
    // The place nearest to the viewer moves to the right with the pointer.
    const front = sight.back.map((v) => v * 1.5) as Vector;
    expect(seen(lying, front).left).toBeGreaterThan(sight.spot(front).left + 3);
    const over = turnedFrom([[0, 30]]).lying;
    expect(seen(over, front).top).toBeGreaterThan(sight.spot(front).top + 3);
  });
  it("can go all the way round, and on, whichever way", () => {
    for (const step of [[7, 0], [0, 7], [5, -5], [4, 3]] as const) {
      const placing = new Placing();
      const grip = take(placing, "rotate", thingOf(), MIDDLE);
      let before: Turn = UNTURNED;
      let [at, whole] = [MIDDLE, 0];
      let least = Infinity;
      let most = 0;
      for (let i = 0; i < 400; i += 1) {
        at = offset(at, step[0], step[1]);
        grip.move(at);
        const by = axisOf(joined(now(placing).turn, undone(before))).degrees;
        [least, most, whole] = [Math.min(least, by), Math.max(most, by), whole + by];
        before = now(placing).turn;
      }
      expect(whole).toBeGreaterThan(720);
      // The same movement always turns it by the same amount. Nothing catches, and nothing jumps.
      expect(most - least).toBeLessThan(1e-6);
    }
  });
  it("turns about its own middle, wherever it is", () => {
    const thing = thingOf(solid({ ...BOX, position: [3, -2, 1] }));
    const { lying } = turnedFrom([[90, 40]], thing);
    near(centreOf(thing, lying), [3, -2, 1]);
    // A solid of revolution has its middle away from its origin.
    const mesh = revolved((x) => Math.sqrt(x), 0, 4, "x", 360);
    const other: Thing = { ...thingOf(), placement: IN_PLACE, mesh };
    near(centreOf(other, turnedFrom([[90, 40]], other).lying), centreOf(other));
  });
  it("saves the turn it shows", () => {
    const { lying, grip } = turnedFrom([[90, 40], [-20, 70]]);
    grip.drop();
    const [left, label] = settles[0]!;
    expect(label).toBe("Object turned");
    near(left.turn, lying.turn, 6);
    // Solids keep angles, to a tenth of a degree.
    const saved = { ...BOX, ...wholeSolid(left) };
    for (const p of PLACES) expect(size(subtract(turnedBy(fromAngles(saved.rotation), p), turnedBy(lying.turn, p)))).toBeLessThan(0.01);
  });
});

describe("where an object lies", () => {
  it("is all that moving it changes of a figure, and nothing once it is back", () => {
    const region = { json: parse(L`\sqrt{x}`), variable: "x", low: 0, high: 4 };
    const lying: Placement = { position: [1, 0, 2], turn: about([0, 0, 1], 30) };
    expect(wholeRevolution(region, lying)).toEqual({ patch: { placement: lying }, region });
    expect(wholeRevolution(region, IN_PLACE)).toEqual({ patch: { placement: null }, region });
  });
  it("is kept with the figure, and anything that isn’t a turn is left out", () => {
    const figure = figureDefinitions.surface.create();
    const placement = { position: [1, 2, 3] as Vector, turn: about([1, 2, 3], 40) };
    expect(figureSchema.parse({ ...figure, placement })).toMatchObject({ placement });
    for (const wrong of [undefined, { position: [1, 2, 3], turn: [0, 0, 0, 0] }, { position: ["x"], turn: UNTURNED }]) expect(figureSchema.parse({ ...figure, placement: wrong })).toMatchObject({ placement: null });
  });
  it("changes nothing of what the object is made of", () => {
    const [a, b] = [solidScene(BOX), solidScene({ ...BOX, position: [5, 1, -2], rotation: [10, 20, 30] })];
    // The very same shape, so that nothing has to be built or sent to the graphics card again.
    expect(b.bodies[0]!.mesh).toBe(a.bodies[0]!.mesh);
    expect(b.whole).toBe(a.whole);
    expect(isInPlace(b.placement)).toBe(false);
    near(b.bounds.center, settled(b).bounds.center);
    // The grid reaches as far as the solid has been taken.
    expect(b.bounds.radius).toBeGreaterThan(a.bounds.radius);
  });
});

describe("lighting", () => {
  it.each([["a box", solidMesh(BOX)], ["a cylinder", solidMesh(solid({ shape: "cylinder" }))], ["a cone", solidMesh(solid({ shape: "cone" }))], ["a turned curve", revolved((x) => 1.5 + Math.sin(x), 0, 5, "x", 270)]] as const)("is what three.js works out: %s", (_, mesh) => {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(new Float32Array(mesh.points.flat()), 3));
    geometry.setIndex(mesh.triangles.flat());
    const theirs = toCreasedNormals(geometry, (32 * Math.PI) / 180);
    const ours = cornersOf(mesh, 32);
    const [p, n] = [theirs.getAttribute("position").array, theirs.getAttribute("normal").array];
    expect(ours.positions.length).toBe(p.length);
    let [apart, turned] = [0, 0];
    for (let i = 0; i < p.length; i += 1) apart = Math.max(apart, Math.abs(p[i]! - ours.positions[i]!));
    for (let i = 0; i < n.length; i += 3) turned = Math.max(turned, 1 - (n[i]! * ours.normals[i]! + n[i + 1]! * ours.normals[i + 1]! + n[i + 2]! * ours.normals[i + 2]!));
    expect(apart).toBeLessThan(1e-6);
    expect(turned).toBeLessThan(1e-3);
    expect(new ThreeMesh(theirs)).toBeDefined();
  });
  it("writes into the same memory while the shape keeps its number of triangles", () => {
    const first = cornersOf(revolved((x) => x, 0, 2, "x", 360), 32);
    const again = cornersOf(revolved((x) => 1.2 * x, 0, 2, "x", 360), 32, first);
    expect(again.positions).toBe(first.positions);
    expect(cornersOf(solidMesh(BOX), 32, first).positions).not.toBe(first.positions);
  });
});
