import { describe, expect, it } from "vitest";
import { areaOf, areaOfPieces, circlesMeet, convexPieces, crossing, distance, insideAngles, intersect, isSimple, lineMeetsCircle, onEllipse, ellipseAt, ring, roundEllipse, triangulated, without, type Pt } from "@/lib/diagram/geometry";
import { Draft, copied, grouped, layered, locked, movedBy, nextName, pointMoved, regularFrom, related, removed, sideMoved, turnedBy, ungrouped, withAngle, withGroups, withLength, withRadius } from "@/lib/diagram/edit";
import { diagramObjectSchema, diagramSchema, newDiagram, sideRef, type Parts } from "@/lib/diagram/model";
import { resolve } from "@/lib/diagram/resolve";
import { at, corners, measured, none, shownIn } from "./kit";

const triangle = (points: [Pt, Pt, Pt] = [[0, 0], [4, 0], [0, 3]]) => {
  const draft = new Draft(none);
  const id = draft.polygon(points);
  return { parts: draft.parts, id, ids: draft.objects.slice(0, 3).map((o) => o.id) as [string, string, string] };
};
const close = (a: Pt, b: Pt, digits = 6) => {
  expect(a[0]).toBeCloseTo(b[0], digits);
  expect(a[1]).toBeCloseTo(b[1], digits);
};

describe("plane geometry", () => {
  it("finds where lines and circles meet", () => {
    expect(crossing([0, 0], [2, 2], [0, 2], [2, 0])).toMatchObject({ t: 0.5, u: 0.5 });
    expect(crossing([0, 0], [1, 0], [0, 1], [1, 1])).toBeNull();
    expect(lineMeetsCircle([-5, 0], [5, 0], [0, 0], 3)).toHaveLength(2);
    expect(lineMeetsCircle([-5, 3], [5, 3], [0, 0], 3)).toHaveLength(1);
    expect(lineMeetsCircle([-5, 4], [5, 4], [0, 0], 3)).toHaveLength(0);
    const [left] = circlesMeet([0, 0], 5, [6, 0], 5) as [Pt];
    close(left, [3, 4]);
    expect(circlesMeet([0, 0], 1, [5, 0], 1)).toEqual([]);
  });

  it("measures polygons whichever way round they go, and where they go inwards", () => {
    const dart: Pt[] = [[0, 0], [4, 0], [1, 1], [0, 4]];
    expect(areaOf(dart)).toBeCloseTo(4);
    expect(areaOf(dart.toReversed())).toBeCloseTo(4);
    const sum = (points: Pt[]) => insideAngles(points).reduce((s, a) => s + a, 0);
    expect(sum(dart)).toBeCloseTo(2 * Math.PI);
    expect(sum(dart.toReversed())).toBeCloseTo(2 * Math.PI);
    expect(insideAngles(dart)[2]).toBeGreaterThan(Math.PI);
    expect(isSimple([[0, 0], [2, 2], [2, 0], [0, 2]])).toBe(false);
  });

  it("cuts shapes into pieces that keep their area", () => {
    const star: Pt[] = Array.from({ length: 10 }, (_, i) => [Math.cos((i * Math.PI) / 5) * (i % 2 ? 1 : 3), Math.sin((i * Math.PI) / 5) * (i % 2 ? 1 : 3)]);
    expect(areaOfPieces(convexPieces(star))).toBeCloseTo(areaOf(star), 8);
    expect(triangulated(star)).toHaveLength(8);
    const [a, b] = [convexPieces([[0, 0], [4, 0], [4, 4], [0, 4]]), convexPieces([[2, 2], [6, 2], [6, 6], [2, 6]])];
    expect(areaOfPieces(intersect(a, b))).toBeCloseTo(4);
    expect(areaOfPieces(without(a, b))).toBeCloseTo(12);
    expect(areaOfPieces(without(convexPieces(star), a)) + areaOfPieces(intersect(convexPieces(star), a))).toBeCloseTo(areaOf(star), 8);
  });

  it("goes round an ellipse", () => {
    expect(roundEllipse(3, 3)).toBeCloseTo(6 * Math.PI, 10);
    // Against adding up a very fine polygon.
    const fine = ring([0, 0], 5, 1, 0, 200_000);
    expect(roundEllipse(5, 1)).toBeCloseTo(fine.reduce((s, p, i) => s + distance(p, fine[(i + 1) % fine.length]!), 0), 5);
    for (const p of [[6, 1], [0.5, 0.2], [-3, -4], [0, 2]] as Pt[]) {
      const found = distance(p, ellipseAt(onEllipse(p, [0, 0], 4, 2, 0.3), [0, 0], 4, 2, 0.3));
      const least = Math.min(...ring([0, 0], 4, 2, 0.3, 20_000).map((q) => distance(p, q)));
      expect(found).toBeCloseTo(least, 4);
    }
  });
});

describe("constructions", () => {
  it("follow what they are built on", () => {
    const { parts, ids: [a, b, c], id } = triangle();
    const draft = new Draft(parts);
    const m = draft.add({ kind: "point", at: { by: "midpoint", of: [a, b] }, isDot: true });
    const line = draft.add({ kind: "line", extent: "line", course: { by: "perpendicular", point: c, to: sideRef(id, 0) } });
    const foot = draft.add({ kind: "point", at: { by: "foot", from: c, to: sideRef(id, 0) }, isDot: true });
    const moved = pointMoved(draft.parts, b, [4, 4])!;
    close(at(moved, m), [2, 2]);
    close(at(moved, foot), [1.5, 1.5]);
    const shown = shownIn(moved, line);
    if (shown.kind !== "line") throw new Error();
    expect((shown.b[0] - shown.a[0]) * 1 + (shown.b[1] - shown.a[1]) * 1).toBeCloseTo(0);
  });

  it("keep points on a circle, tangents touching it and crossings where they are", () => {
    const draft = new Draft(none);
    const centre = draft.point([0, 0]);
    const circle = draft.add({ kind: "circle", centre, radius: { by: "length", value: 3 } });
    const p = draft.point([5, 0]);
    const tangent = draft.add({ kind: "line", extent: "line", course: { by: "tangent", point: p, to: circle, n: 0 } });
    const touch = draft.add({ kind: "point", at: { by: "meet", of: [tangent, circle], n: 0 }, isDot: true });
    close(at(draft.parts, touch), [1.8, 2.4]);
    const on = draft.add({ kind: "point", at: { by: "on", of: circle, t: 0 }, isDot: true });
    const next = pointMoved(draft.parts, on, [0, 10])!;
    close(at(next, on), [0, 3]);
    // From inside the circle there is no tangent, so there is nothing to show, and it comes back.
    const inside = pointMoved(next, p, [1, 0])!;
    expect(resolve(inside.objects).get(tangent)).toBeNull();
    expect(resolve(inside.objects).get(touch)).toBeNull();
    expect(resolve(pointMoved(inside, p, [5, 0])!.objects).get(tangent)).not.toBeNull();
  });

  it("find the centres of a triangle", () => {
    const { parts, id } = triangle();
    const draft = new Draft(parts);
    const centre = (which: "centroid" | "circumcentre" | "incentre" | "orthocentre") => draft.add({ kind: "point", at: { by: "centre", of: id, which }, isDot: true });
    const ids = [centre("centroid"), centre("circumcentre"), centre("incentre"), centre("orthocentre")];
    close(at(draft.parts, ids[0]!), [4 / 3, 1]);
    close(at(draft.parts, ids[1]!), [2, 1.5]);
    close(at(draft.parts, ids[2]!), [1, 1]);
    close(at(draft.parts, ids[3]!), [0, 0]);
  });

  it("work out again only what has changed", () => {
    const { parts, ids: [a], id } = triangle();
    const draft = new Draft(parts);
    const other = draft.polygon([[10, 10], [12, 10], [10, 12]]);
    const before = resolve(draft.objects);
    const after = resolve(pointMoved(draft.parts, a, [-1, 0])!.objects, before);
    expect(after.get(other)).toBe(before.get(other));
    expect(after.get(id)).not.toBe(before.get(id));
  });

  it("survive a file in which something stands on itself", () => {
    const objects = [diagramObjectSchema.parse({ id: "n1", kind: "point", name: "A", labels: {}, isDot: true, at: { by: "midpoint", of: ["n1", "n2"] } })];
    expect(resolve(objects).get("n1")).toBeNull();
  });
});

describe("relations", () => {
  it("keep a rectangle a rectangle, about the corner opposite the one that is pulled", () => {
    const draft = new Draft(none);
    const id = draft.polygon([[0, 0], [4, 0], [4, 2], [0, 2]], "rectangle");
    const [, , c] = draft.objects.map((o) => o.id);
    const next = pointMoved(draft.parts, c!, [6, 5])!;
    expect(corners(next, id).map((p) => p.map((v) => Math.round(v * 1e6) / 1e6))).toEqual([[0, 0], [6, 0], [6, 5], [0, 5]]);
  });

  it("keep a square square and a regular shape regular", () => {
    const draft = new Draft(none);
    const square = draft.polygon([[0, 0], [2, 0], [2, 2], [0, 2]], "square");
    const c = draft.objects[2]!.id;
    const grown = corners(pointMoved(draft.parts, c, [5, 3])!, square);
    close(grown[2]!, [5, 5]);
    const other = new Draft(none);
    const hexagon = other.polygon(regularFrom([0, 0], [1, 0], 6), "regular");
    const next = pointMoved(other.parts, other.objects[0]!.id, [-3, -2])!;
    const sides = corners(next, hexagon).map((p, i, all) => distance(p, all[(i + 1) % 6]!));
    for (const side of sides) expect(side).toBeCloseTo(sides[0]!, 9);
  });

  it("are made true by moving as little as can be, and stay true", () => {
    const { parts, id, ids: [a, b, c] } = triangle([[0, 0], [4, 0], [1, 3]]);
    const right = related(parts, { kind: "angle", of: [a, b, c], value: 90 })!;
    expect(measured(right, id, "angle:1")).toBeCloseTo(90, 6);
    // One point is enough.
    const moved = [a, b, c].filter((p) => distance(at(right, p), at(parts, p)) > 1e-6);
    expect(moved).toHaveLength(1);
    const pulled = pointMoved(right, a, [-3, 2])!;
    expect(measured(pulled, id, "angle:1")).toBeCloseTo(90, 6);
    close(at(pulled, a), [-3, 2]);
  });

  it("can hold together: equal sides, a right angle and a fixed length", () => {
    const { parts, id, ids: [a, b, c] } = triangle([[0, 0], [5, 0], [1, 4]]);
    const equal = related(parts, { kind: "equal", of: [sideRef(id, 0), sideRef(id, 2)] })!;
    const right = related(equal, { kind: "angle", of: [b, a, c], value: 90 })!;
    const fixed = related(right, { kind: "length", of: sideRef(id, 0), value: 3 })!;
    expect(measured(fixed, id, "side:0")).toBeCloseTo(3, 6);
    expect(measured(fixed, id, "side:2")).toBeCloseTo(3, 6);
    expect(measured(fixed, id, "angle:0")).toBeCloseTo(90, 5);
    expect(measured(fixed, id, "side:1")).toBeCloseTo(3 * Math.SQRT2, 6);
    const after = pointMoved(fixed, b, [0, 7])!;
    expect(measured(after, id, "side:0")).toBeCloseTo(3, 6);
    expect(measured(after, id, "area")).toBeCloseTo(4.5, 5);
  });

  it("that can't be true together are refused, and nothing is changed", () => {
    const { parts, ids: [a, b, c] } = triangle();
    const one = related(parts, { kind: "angle", of: [a, b, c], value: 90 })!;
    expect(related(one, { kind: "angle", of: [b, c, a], value: 90 })).toBeNull();
  });

  it("make lines parallel, perpendicular and equal", () => {
    const draft = new Draft(none);
    const one = draft.segment(draft.point([0, 0]), draft.point([4, 1]));
    const other = draft.segment(draft.point([0, 3]), draft.point([5, 6]));
    const slope = (parts: Parts, id: string) => measured(parts, id, "gradient");
    const parallel = related(draft.parts, { kind: "parallel", of: [one, other] })!;
    expect(slope(parallel, other)).toBeCloseTo(0.25, 6);
    const perpendicular = related(draft.parts, { kind: "perpendicular", of: [one, other] })!;
    expect(slope(perpendicular, one) * slope(perpendicular, other)).toBeCloseTo(-1, 6);
    const equal = related(draft.parts, { kind: "equal", of: [one, other] })!;
    expect(measured(equal, one, "length")).toBeCloseTo(measured(equal, other, "length"), 6);
    expect(measured(related(draft.parts, { kind: "horizontal", of: other })!, other, "gradient")).toBeCloseTo(0, 6);
  });
});

describe("numbers typed in", () => {
  it("set a length, an angle or a radius without fixing it", () => {
    const { parts, id, ids: [a, b, c] } = triangle([[0, 0], [4, 0], [1, 3]]);
    const longer = withLength(parts, sideRef(id, 0), 7)!;
    expect(measured(longer, id, "side:0")).toBeCloseTo(7, 6);
    expect(longer.constraints).toEqual([]);
    const turned = withAngle(parts, [a, b, c], 30)!;
    expect(measured(turned, id, "angle:1")).toBeCloseTo(30, 6);
    // Turning a side leaves it as long as it was.
    expect(measured(turned, id, "side:1")).toBeCloseTo(measured(parts, id, "side:1"), 6);
    const draft = new Draft(none);
    const circle = draft.add({ kind: "circle", centre: draft.point([0, 0]), radius: { by: "length", value: 1 } });
    expect(measured(withRadius(draft.parts, circle, 2.5)!, circle, "diameter")).toBeCloseTo(5);
    expect(withLength(parts, sideRef(id, 0), -1)).toBeNull();
  });

  it("resize a rectangle one side at a time and a square evenly", () => {
    const draft = new Draft(none);
    const id = draft.polygon([[0, 0], [4, 0], [4, 2], [0, 2]], "rectangle");
    const wide = withLength(draft.parts, sideRef(id, 0), 9)!;
    expect(measured(wide, id, "side:0")).toBeCloseTo(9, 6);
    expect(measured(wide, id, "side:1")).toBeCloseTo(2, 6);
    const other = new Draft(none);
    const square = other.polygon([[0, 0], [2, 0], [2, 2], [0, 2]], "square");
    expect(measured(withLength(other.parts, sideRef(square, 1), 5)!, square, "area")).toBeCloseTo(25, 5);
  });
});

describe("arranging", () => {
  it("moves and turns whole shapes without bending them", () => {
    const { parts, id } = triangle();
    const moved = movedBy(parts, new Set([id]), [2, -1])!;
    expect(corners(moved, id)).toEqual([[2, -1], [6, -1], [2, 2]]);
    const turned = turnedBy(moved, new Set([id]), [2, -1], Math.PI / 2)!;
    expect(measured(turned, id, "area")).toBeCloseTo(6);
    close(corners(turned, id)[1]!, [2, 3]);
  });

  it("pulls a side", () => {
    const draft = new Draft(none);
    const id = draft.polygon([[0, 0], [4, 0], [4, 2], [0, 2]], "rectangle");
    // Along itself a side of a rectangle can't go.
    expect(corners(sideMoved(draft.parts, id, 1, [2, 5])!, id)).toEqual([[0, 0], [6, 0], [6, 2], [0, 2]]);
    const { parts, id: other } = triangle();
    expect(corners(sideMoved(parts, other, 0, [1, -1])!, other)).toEqual([[1, -1], [5, -1], [0, 3]]);
  });

  it("deletes what can't be without what was deleted, and tidies up after it", () => {
    const { parts, id, ids: [a, b] } = triangle();
    const draft = new Draft(parts);
    const m = draft.add({ kind: "point", at: { by: "midpoint", of: [a, b] }, isDot: true });
    const lone = draft.point([9, 9], { isDot: true });
    draft.bind({ kind: "length", of: sideRef(id, 0), value: 4 });
    const next = removed(draft.parts, new Set([a]));
    expect(next.objects.map((o) => o.id)).toEqual([lone]);
    expect(next.constraints).toEqual([]);
    // The corners stay while something else stands on them.
    expect(removed(draft.parts, new Set([id])).objects.map((o) => o.id)).toEqual([a, b, m, lone]);
  });

  it("takes one corner out of a shape that has more to spare", () => {
    const draft = new Draft(none);
    const id = draft.polygon([[0, 0], [2, 0], [3, 2], [1, 3], [-1, 2]]);
    const next = removed(draft.parts, new Set([draft.objects[3]!.id]));
    expect(corners(next, id)).toHaveLength(4);
  });

  it("copies shapes with their relations and gives the copies names of their own", () => {
    const draft = new Draft(none);
    const id = draft.polygon([[0, 0], [4, 0], [4, 2], [0, 2]], "rectangle");
    const made = copied(draft.parts, new Set([id]), [5, 0]);
    expect(made.ids).toHaveLength(1);
    expect(corners(made.parts, made.ids[0]!)[0]).toEqual([5, 0]);
    expect(corners(made.parts, id)[0]).toEqual([0, 0]);
    expect(made.parts.constraints).toHaveLength(2);
    expect(new Set(made.parts.objects.map((o) => o.name).filter(Boolean)).size).toBe(8);
  });

  it("groups, locks and orders", () => {
    const draft = new Draft(none);
    const [one, two, three] = [0, 5, 10].map((x) => draft.polygon([[x, 0], [x + 2, 0], [x, 2]])) as [string, string, string];
    const together = grouped(draft.parts, new Set([one, two]));
    expect(withGroups(together, [one])).toEqual(new Set([one, two]));
    expect(withGroups(ungrouped(together, new Set([two])), [one])).toEqual(new Set([one]));
    const held = locked(draft.parts, new Set([one]), true);
    expect(movedBy(held, new Set([one]), [1, 1])).toBeNull();
    expect(movedBy(locked(held, new Set([one]), false), new Set([one]), [1, 1])).not.toBeNull();
    const shapes = (parts: Parts) => parts.objects.filter((o) => o.kind === "polygon").map((o) => o.id);
    expect(shapes(layered(draft.parts, new Set([one]), "front"))).toEqual([two, three, one]);
    expect(shapes(layered(draft.parts, new Set([one]), "forward"))).toEqual([two, one, three]);
    expect(shapes(layered(draft.parts, new Set([three]), "backward"))).toEqual([one, three, two]);
    expect(shapes(layered(draft.parts, new Set([three]), "back"))).toEqual([three, one, two]);
  });

  it("goes on naming points after Z", () => {
    const draft = new Draft(none);
    for (let i = 0; i < 27; i += 1) draft.point([i, 0]);
    expect(draft.objects.at(-1)!.name).toBe("A1");
    expect(nextName([])).toBe("A");
  });
});

describe("what is kept", () => {
  it("is read back as it was written", () => {
    const { parts } = triangle();
    const diagram = { ...newDiagram(), ...parts };
    expect(diagramSchema.parse(JSON.parse(JSON.stringify(diagram)))).toEqual(diagram);
  });
});
