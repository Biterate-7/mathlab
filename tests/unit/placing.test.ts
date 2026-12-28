import { Mesh as ThreeMesh, Quaternion, Vector3, BufferAttribute, BufferGeometry } from "three";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { handleAt, type Grip } from "@/lib/hands/handles";
import type { Spot } from "@/lib/hands/types";
import { compile } from "@/lib/math/compile";
import { parseExpression } from "@/lib/math/evaluate";
import { latexOf } from "@/lib/math/formula";
import type { MathJson } from "@/lib/math/types";
import { figureDefinitions } from "@/lib/notebook/figure-definitions";
import { figureSchema, type Camera, type Solid, type Vector } from "@/lib/notebook/figures";
import { readPaths } from "@/lib/form/read";
import { enlarged, spread } from "@/lib/shape/grow";
import { placed, revolved, size, solidMesh, subtract, upright } from "@/lib/space/geometry";
import { cornersOf } from "@/lib/space/normals";
import { IN_PLACE, UNTURNED, about, axisOf, fromAngles, isInPlace, joined, placer, returner, toAngles, turnedBy, undone, type Lying, type Turn } from "@/lib/space/placement";
import { Placing, centreOf, type Thing } from "@/lib/space/placing";
import { Sight } from "@/lib/space/sight";
import { revolutionScene, settled, solidScene } from "@/lib/space/space-scene";
import { grownForm, stretchedPaths, stretchedRevolution, stretchedSurface } from "@/lib/visualisation/stretch";
import { placementNote, turnWords, wholeRevolution, wholeSolid } from "@/lib/visualisation/whole";

const L = String.raw;
const parse = (latex: string): MathJson => {
  const result = parseExpression({ latex });
  if (result.status !== "parsed") throw new Error(`${latex}: ${JSON.stringify(result)}`);
  return result.json;
};
const CAMERA: Camera = { azimuth: -55, elevation: 25, distance: 18, target: [0, 0, 0] };
const sight = new Sight(CAMERA, 1280, 760);
const near = (a: readonly number[], b: readonly number[], digits = 8) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, digits));
const PLACES: Vector[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [1.3, -2.1, 0.7]];

describe("a turn", () => {
  it("does what three.js does with the same four numbers, so that the hand and the picture agree", () => {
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
    const lying: Lying = { position: [1, -2, 3], turn: about([1, 1, 0], 50), scale: 1.4 };
    for (const p of PLACES) near(returner(lying)(placer(lying)(p)), p);
    // An object seen in its own coordinates is seen at the same spots.
    const within = sight.within(lying);
    for (const p of PLACES) {
      const [own, world] = [within.spot(p), sight.spot(placer({ ...lying, scale: 1 })(p))];
      expect(own.left).toBeCloseTo(world.left, 6);
      expect(own.top).toBeCloseTo(world.top, 6);
    }
  });
});

// --------------------------------------------------------------- with hands

let settles: [Lying, string][] = [];
beforeEach(() => { settles = []; });
const solid = (patch: Partial<Solid> = {}): Solid => ({ ...figureDefinitions.solid.create(), ...patch });
const BOX = solid({ shape: "cuboid", width: 3, length: 4, height: 2 });
const thingOf = (figure: Solid = BOX): Thing => ({
  placement: { position: figure.position, turn: fromAngles(figure.rotation) }, mesh: solidMesh(figure), grows: true, settle: (lying, label) => settles.push([lying, label]),
});
const offset = (spot: Spot, left: number, top: number): Spot => ({ left: spot.left + left, top: spot.top + top });
const MIDDLE: Spot = { left: 640, top: 380 };
const take = (placing: Placing, activity: "grab" | "rotate", thing: Thing, at: Spot): Grip => placing.handles(activity, thing, sight)[0]!.grab(at)!;
const now = (placing: Placing): Lying => placing.store.getState().now!;
/** Where a place of the object is seen. */
const seen = (lying: Lying, own: Vector) => sight.spot(placer(lying)(own));

describe("grabbing an object", () => {
  it("can be done anywhere on it, and not beside it", () => {
    const handles = new Placing().handles("grab", thingOf(), sight);
    expect(handleAt(handles, MIDDLE, null)?.id).toBe("object");
    expect(handleAt(handles, offset(MIDDLE, 60, 20), null)?.id).toBe("object");
    expect(handleAt(handles, { left: 80, top: 80 }, null)).toBeNull();
  });
  it("doesn’t move it by itself", () => {
    const placing = new Placing();
    const at = offset(MIDDLE, 70, -20);
    const grip = take(placing, "grab", thingOf(), at);
    expect(placing.store.getState().now).toBeNull();
    grip.move(at, { nearer: 0, twist: 0 });
    near(now(placing).position, [0, 0, 0], 9);
    grip.drop();
    expect(settles).toEqual([]);
    expect(placing.store.getState()).toEqual({ now: null, isHeld: false });
  });
  it("keeps the very place that was taken hold of under the hand, near or far", () => {
    const placing = new Placing();
    const thing = thingOf(solid({ ...BOX, position: [1, -1, 0.5], rotation: [20, -35, 60] }));
    const at = sight.spot(centreOf(thing));
    const place = returner(thing.placement)(sight.within(thing.placement).hit(thing.mesh, at) ? placer(thing.placement)(sight.within(thing.placement).hit(thing.mesh, at)!) : [0, 0, 0]);
    const grip = take(placing, "grab", thing, at);
    for (const [dx, dy, nearer] of [[5, 3, 0], [200, -140, 0.2], [-300, 90, -0.5], [10, 10, 0.4]] as const) {
      grip.move(offset(at, dx, dy), { nearer, twist: 0 });
      const spot = seen(now(placing), place);
      expect(spot.left).toBeCloseTo(at.left + dx, 5);
      expect(spot.top).toBeCloseTo(at.top + dy, 5);
      expect(now(placing).turn).toEqual(thing.placement.turn);
    }
  });
  it("moves it along all three axes at once", () => {
    const placing = new Placing();
    const grip = take(placing, "grab", thingOf(), MIDDLE);
    grip.move(offset(MIDDLE, 160, -120), { nearer: 0.3, twist: 0 });
    now(placing).position.forEach((v) => expect(Math.abs(v)).toBeGreaterThan(0.2));
    // Nearer to the eye than it was.
    expect(sight.depthOf(now(placing).position)).toBeLessThan(sight.depthOf([0, 0, 0]) * 0.7);
    grip.move(offset(MIDDLE, 0, 0), { nearer: -8, twist: 0 });
    // However far the hand goes, it stays in sight.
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
  const turnedFrom = (moves: readonly (readonly [number, number, number])[], thing = thingOf()) => {
    const placing = new Placing();
    const grip = take(placing, "rotate", thing, MIDDLE);
    let at = MIDDLE;
    let twist = 0;
    for (const [dx, dy, by] of moves) {
      at = offset(at, dx, dy);
      twist += by;
      grip.move(at, { nearer: 0, twist });
    }
    return { lying: now(placing), grip, placing };
  };
  it("takes no aim", () => expect(handleAt(new Placing().handles("rotate", thingOf(), sight), { left: 20, top: 20 }, null)?.id).toBe("object"));
  it.each([
    ["sideways, about the line up the picture", [80, 0, 0], () => sight.up, 1],
    ["up and down, about the line across it", [0, 80, 0], () => sight.right, 1],
    ["with the wrist, about the line of sight", [0, 0, 40], () => sight.back, -1],
  ] as const)("turns %s", (_, move, axisSeen, way) => {
    const { axis, degrees } = axisOf(turnedFrom([move]).lying.turn);
    near(axis, axisSeen().map((v) => v * way));
    expect(degrees).toBeGreaterThan(20);
    expect(degrees).toBeLessThan(60);
  });
  it("follows the near side of the object, the way a hand on it would push it", () => {
    const { lying } = turnedFrom([[30, 0, 0]]);
    // The place nearest to the viewer moves to the right with the hand.
    const front = sight.back.map((v) => v * 1.5) as Vector;
    expect(seen(lying, front).left).toBeGreaterThan(sight.spot(front).left + 3);
    const over = turnedFrom([[0, 30, 0]]).lying;
    expect(seen(over, front).top).toBeGreaterThan(sight.spot(front).top + 3);
  });
  it("can go all the way round, and on, about any axis", () => {
    for (const step of [[7, 0, 0], [0, 7, 0], [5, -5, 0], [0, 0, 5], [4, 3, 2]] as const) {
      const placing = new Placing();
      const grip = take(placing, "rotate", thingOf(), MIDDLE);
      let before: Turn = UNTURNED;
      let [at, twist, whole] = [MIDDLE, 0, 0];
      let least = Infinity;
      let most = 0;
      for (let i = 0; i < 400; i += 1) {
        at = offset(at, step[0], step[1]);
        twist += step[2];
        grip.move(at, { nearer: 0, twist });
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
    const { lying } = turnedFrom([[90, 40, 25]], thing);
    near(centreOf(thing, lying), [3, -2, 1]);
    // A solid of revolution has its middle away from its origin.
    const mesh = revolved((x) => Math.sqrt(x), 0, 4, "x", 360);
    const other: Thing = { ...thingOf(), placement: IN_PLACE, mesh };
    near(centreOf(other, turnedFrom([[90, 40, 25]], other).lying), centreOf(other));
  });
  it("saves the turn it shows", () => {
    const { lying, grip } = turnedFrom([[90, 40, 25], [-20, 70, 10]]);
    grip.drop();
    const [left, label] = settles[0]!;
    expect(label).toBe("Object turned");
    near(left.turn, lying.turn, 6);
    // Solids keep angles, to a tenth of a degree.
    const saved = { ...BOX, ...wholeSolid(BOX, left) };
    for (const p of PLACES) expect(size(subtract(turnedBy(fromAngles(saved.rotation), p), turnedBy(lying.turn, p)))).toBeLessThan(0.01);
  });
});

describe("both hands on an object", () => {
  const HANDS: [Spot, Spot] = [{ left: 520, top: 400 }, { left: 760, top: 360 }];
  const pulled = (pull: { factor: number; dx: number; dy: number; twist: number }, thing = thingOf()) => {
    const placing = new Placing();
    const grip = placing.gather(thing, sight, HANDS);
    grip.stretch!(pull);
    return { lying: now(placing), grip, placing };
  };
  it("changes nothing until they move", () => {
    const { lying, grip } = pulled({ factor: 1, dx: 0, dy: 0, twist: 0 });
    near(lying.position, [0, 0, 0]);
    grip.drop();
    expect(settles).toEqual([]);
  });
  it("keeps what is under each hand there while it grows, turns and moves", () => {
    const thing = thingOf(solid({ ...BOX, position: [0.4, -0.3, 0.2], rotation: [10, 40, -20] }));
    // Places level with the middle of the object, one under each hand.
    const depth = sight.depthOf(centreOf(thing));
    const under = HANDS.map((hand) => returner(thing.placement)(sight.atDepth(hand, depth)));
    const pull = { factor: 1.6, dx: 45, dy: -30, twist: 25 };
    const { lying } = pulled(pull, thing);
    const middle = { left: 640, top: 380 };
    const radians = (pull.twist * Math.PI) / 180;
    HANDS.forEach((hand, i) => {
      const [x, y] = [hand.left - middle.left, hand.top - middle.top];
      const to = { left: middle.left + pull.dx + pull.factor * (x * Math.cos(radians) - y * Math.sin(radians)), top: middle.top + pull.dy + pull.factor * (x * Math.sin(radians) + y * Math.cos(radians)) };
      const spot = seen(lying, under[i]!);
      expect(spot.left).toBeCloseTo(to.left, 4);
      expect(spot.top).toBeCloseTo(to.top, 4);
    });
  });
  it("makes the solid itself larger, with the numbers to say so", () => {
    pulled({ factor: 1.5, dx: 0, dy: 0, twist: 0 }).grip.drop();
    const [lying] = settles[0]!;
    expect(lying.scale).toBe(1.5);
    expect(wholeSolid(BOX, lying)).toMatchObject({ width: 4.5, length: 6, height: 3 });
    // The new solid looks just as the old one did between the hands.
    const [grown, held] = [settled(solidScene({ ...BOX, ...wholeSolid(BOX, lying) })), settled(solidScene(BOX), lying)];
    grown.whole.points.forEach((p, i) => near(p, placer(lying)(held.whole.points[i]!), 2));
  });
  it("leaves the size of what can’t be written any larger", () => {
    const { lying } = pulled({ factor: 2, dx: 10, dy: 0, twist: 0 }, { ...thingOf(), grows: false });
    expect(lying.scale).toBe(1);
    expect(size(lying.position)).toBeGreaterThan(0);
  });
  it("can’t be made so small or so large that it is lost", () => {
    expect(pulled({ factor: 1e-9, dx: 0, dy: 0, twist: 0 }).lying.scale).toBeGreaterThan(0.01);
    expect(pulled({ factor: 1e9, dx: 0, dy: 0, twist: 0 }).lying.scale).toBeLessThan(100);
  });
});

// ------------------------------------------------- the mathematics that follows

describe("a curve made larger", () => {
  const CURVES = [L`x^2`, L`\sqrt{x}`, L`\sin\left(x\right)`, L`2\sin\left(3x\right)+1`, L`\left(x-2\right)^2+1`, L`x^3-3x`, L`e^{-x}`, L`\frac{1}{x+1}`, L`x\sin\left(x\right)`, L`\sqrt{4-x^2}`, L`3`, L`\left|x-1\right|`];
  it.each(CURVES)("is k·f(x ÷ k): %s", (latex) => {
    const json = parse(latex);
    const f = compile(json, ["x"]);
    for (const k of [0.4, 1.7, 3]) {
      const next = enlarged(json, "x", k, k, 9);
      // What is written is what is meant.
      const g = compile(parse(latexOf(next)), ["x"]);
      for (const x of [0.1, 0.7, 1.4, 1.9]) expect(g(k * x)).toBeCloseTo(k * f(x), 5);
    }
  });
  it("stays as short as it was, however often it is done", () => {
    let json = parse(L`2\left(x-1\right)^2+3`);
    for (const k of [1.3, 0.8, 1.7, 0.6, 1.2]) json = enlarged(json, "x", k);
    expect(latexOf(json).length).toBeLessThan(40);
    expect(latexOf(enlarged(parse("x^2"), "x", 2))).toBe("0.5x^{2}");
    expect(latexOf(enlarged(parse(L`\sin\left(x\right)`), "x", 2))).toBe(L`2\sin\left(0.5x\right)`);
  });
  it("moves the ends of its pieces with it", () => {
    const pieces: MathJson = ["Which", ["LessEqual", 0, "x", 2], ["Power", "x", 2], ["LessEqual", 2, "x", 3], 4];
    const f = compile(enlarged(pieces, "x", 2), ["x"]);
    expect([f(2), f(4), f(6)]).toEqual([2, 8, 8]);
    expect(f(6.2)).toBeNaN();
  });
  it("spreads the terms of a path about a place", () => {
    const part = parse(L`3+2\cos\left(t\right)-0.5\sin\left(2t\right)`);
    const [f, g] = [compile(part, ["t"]), compile(spread(part, 1.5, (1 - 1.5) * 3), ["t"])];
    for (const t of [0, 0.4, 2, 5]) expect(g(t)).toBeCloseTo(3 + 1.5 * (f(t) - 3), 8);
  });
});

describe("a figure drawn out", () => {
  const revolution = { ...figureDefinitions.revolution.create(), expression: L`\sqrt{4-x^2}`, from: "-2", to: "2" };
  const region = { json: parse(revolution.expression), variable: "x", low: -2, high: 2 };
  it("still has a value at both of its limits", () => {
    for (let k = 0.31; k < 3; k += 0.137) {
      const { region: next, patch } = stretchedRevolution(revolution, region, k, k);
      const g = compile(parse(patch.expression!), ["x"]);
      expect(Number.isFinite(g(next.low)) && Number.isFinite(g(next.high))).toBe(true);
      expect(next.high).toBeCloseTo(2 * k, 2);
      expect(g(0)).toBeCloseTo(2 * k, 2);
    }
  });
  it("is the solid the hands were holding", () => {
    const lying: Lying = { position: [1, 0, 2], turn: about([0, 0, 1], 30), scale: 1.25 };
    const { patch, region: next } = wholeRevolution(revolution, region, lying);
    expect(patch.placement).toEqual({ position: [1, 0, 2], turn: lying.turn });
    const [held, made] = [settled(revolutionScene(revolution, region), lying), settled(revolutionScene({ ...revolution, ...patch }, next))];
    const reach = (points: Vector[]) => [0, 1, 2].flatMap((i) => [Math.min(...points.map((p) => p[i]!)), Math.max(...points.map((p) => p[i]!))]);
    near(reach(made.bodies[0]!.mesh.points), reach(held.bodies[0]!.mesh.points), 1);
  });
  it("draws a surface out each way by itself", () => {
    const figure = { ...figureDefinitions.surface.create(), expression: L`x^2-y`, xRange: [-1, 1] as [number, number], yRange: [-2, 2] as [number, number], slice: { axis: "x" as const, at: 0.5 } };
    for (const latex of [L`x^2-y`, L`\sin\left(x\right)\cos\left(y\right)+2`, L`2x+3y-1`, L`x^2+y^2+2e^{-\frac{\left(x-1\right)^2+y^2}{0.25}}`]) {
      const json = parse(latex);
      const f = compile(json, ["x", "y"]);
      const change = stretchedSurface({ ...figure, expression: latex }, { json, stretch: 1 }, [2, 0.5], 3);
      const g = compile(parse(change.patch.expression!), ["x", "y"]);
      for (const [x, y] of [[0.3, 1.1], [-0.8, -1.4], [0.9, 0.2]] as const) expect(Math.abs(g(2 * x, 0.5 * y) - 3 * f(x, y))).toBeLessThan(0.02);
      expect(change.patch).toMatchObject({ xRange: [-2, 2], yRange: [-1, 1], slice: { axis: "x", at: 1 } });
    }
  });
  it("draws out paths about a place that stays, and the whole of a shape about its origin", () => {
    const read = readPaths({ latex: [L`\left(t,t^2\right),-1\le t\le 2`, L`\left(2+\cos\left(t\right),\sin\left(t\right)\right),0\le t\le 2\pi`] });
    if (read.status !== "done") throw new Error("unread");
    const at = (path: (typeof read.value)[number], t: number) => path.parts.map((part) => compile(part, [path.parameter])(t));
    const [curve, circle] = read.value as [(typeof read.value)[number], (typeof read.value)[number]];
    const [wide, moved] = [stretchedPaths([curve], [2, 1, 1])[0]!, stretchedPaths([circle], [2, 3, 1], [2, 0, 0])[0]!];
    expect([wide.from, wide.to]).toEqual([-2, 4]);
    near(at(wide, 3), [3, 2.25], 3);
    near(at(moved, 0), [4, 0]);
    near(at(moved, Math.PI / 2), [2, 3]);
    const tube = figureDefinitions.form.create();
    const path = readPaths({ latex: tube.paths });
    if (path.status !== "done") throw new Error("unread");
    const grown = grownForm(tube, path.value, 1.5);
    expect(grown.patch.radius).toBe(0.3);
    near(at(grown.paths[0]!, 1), at(path.value[0]!, 1).map((v) => v * 1.5), 6);
  });
});

describe("where an object lies", () => {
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
