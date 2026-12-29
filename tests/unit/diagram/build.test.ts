import { describe, expect, it } from "vitest";
import { anyTriangle, freePlace, irregular, isosceles, quadrilateral, regular, rightTriangle, triangleWith, type Built } from "@/lib/diagram/build";
import { areaOf, degrees, distance, insideAngles, isSimple, signedArea } from "@/lib/diagram/geometry";

const sides = ({ points }: Built) => points.map((p, i) => Number(distance(p, points[(i + 1) % points.length]!).toFixed(6)));
const angles = ({ points }: Built) => insideAngles(points).map((a) => Number(degrees(a).toFixed(4)));
const built = (made: Built | { problem: string }): Built => {
  if ("problem" in made) throw new Error(made.problem);
  return made;
};
const none = [null, null, null];

describe("triangles from what is known of them", () => {
  it("takes three sides", () => expect(sides(built(anyTriangle({ sides: [3, 4, 5] }, 5)))).toEqual([3, 4, 5]));
  it("takes two sides and the angle between them", () => {
    const made = built(triangleWith({ sides: [5, 4, null], angles: [null, 60, null] }, 5));
    expect(sides(made).slice(0, 2)).toEqual([5, 4]);
    expect(angles(made)[1]).toBe(60);
  });
  it.each([[0, 0], [1, 1], [2, 2]])("takes two sides and an angle that isn’t between them, whichever is missing (%i)", (turn) => {
    // Sides 7 and 5, with 30° across from the 5.
    const s = [7, null, 5] as (number | null)[];
    const a = [null, null, null] as (number | null)[];
    const round = <T,>(list: T[]) => list.map((_, i) => list[(i + 3 - turn) % 3]!);
    a[1] = 30;
    const made = built(triangleWith({ sides: round(s), angles: round(a) }, 5));
    expect(sides(made)[turn]).toBe(7);
    expect(sides(made)[(turn + 2) % 3]).toBe(5);
    expect(angles(made)[(turn + 1) % 3]).toBe(30);
    expect(made.note).toMatch(/larger one/);
  });
  it("takes a side and two angles", () => {
    const made = built(triangleWith({ sides: [6, null, null], angles: [50, 60, null] }, 5));
    expect(sides(made)[0]).toBe(6);
    expect(angles(made)).toEqual([50, 60, 70]);
  });
  it.each([
    [{ sides: [1, 2, 9], angles: none }, /don’t meet/],
    [{ sides: none, angles: [100, 90, null] }, /180°/],
    [{ sides: none, angles: [60, 60, 70] }, /180°/],
    [{ sides: [3, 4, 5], angles: [20, null, null] }, /don’t go together/],
    [{ sides: [9, null, 2], angles: [null, 80, null] }, /No triangle/],
  ])("says why there is no triangle like %j", (known, why) => expect((triangleWith(known, 5) as { problem: string }).problem).toMatch(why));
  it("gives an ordinary shape to one that nothing is known of", () => {
    const made = built(anyTriangle({}, 5));
    expect(new Set(sides(made)).size).toBe(3);
    expect(angles(made).every((a) => Math.abs(a - 90) > 5)).toBe(true);
  });
  it("takes a base and a height", () => expect(areaOf(built(anyTriangle({ width: 6, height: 4 }, 5)).points)).toBeCloseTo(12));
});

describe("right-angled triangles", () => {
  it.each([
    [{ width: 4, height: 3 }, [4, 3, 5]], [{ sides: [3, 4, 5] }, [3, 4, 5]], [{ sides: [5, 12] }, [5, 12, 13]], [{ hypotenuse: 10, width: 6 }, [6, 8, 10]], [{ hypotenuse: 10, height: 6 }, [8, 6, 10]], [{ hypotenuse: 13, sides: [5] }, [5, 12, 13]],
  ])("takes %j", (given, expected) => {
    const made = built(rightTriangle(given, 5));
    expect(sides(made)).toEqual(expected);
    expect(angles(made)[1]).toBe(90);
  });
  it("takes an angle", () => expect(angles(built(rightTriangle({ angles: [30], width: 4 }, 5)))).toEqual([30, 90, 60]));
  it("refuses sides that don’t make a right angle", () => expect(rightTriangle({ sides: [3, 4, 6] }, 5)).toEqual({ problem: expect.stringContaining("3² + 4² isn’t 6²") }));
  it("refuses a hypotenuse that is shorter", () => expect(rightTriangle({ hypotenuse: 3, width: 6 }, 5)).toHaveProperty("problem"));
});

describe("other shapes", () => {
  it("makes isosceles triangles", () => {
    expect(sides(built(isosceles({ sides: [5, 5, 6] }, 5)))).toEqual([6, 5, 5]);
    expect(sides(built(isosceles({ sides: [5], width: 6 }, 5)))).toEqual([6, 5, 5]);
    expect(angles(built(isosceles({ angles: [40] }, 5)))[2]).toBe(40);
    expect(isosceles({ sides: [3, 4, 5] }, 5)).toHaveProperty("problem");
  });
  it.each(["square", "rectangle", "rhombus", "parallelogram", "trapezium", "kite", "quadrilateral"] as const)("makes a %s that goes anticlockwise and doesn’t cross itself", (kind) => {
    const { points } = built(quadrilateral(kind, {}, 5));
    expect(isSimple(points)).toBe(true);
    expect(signedArea(points)).toBeGreaterThan(0);
  });
  it("gives them their sizes", () => {
    expect(sides(built(quadrilateral("rectangle", { width: 4, height: 6 }, 5)))).toEqual([4, 6, 4, 6]);
    expect(areaOf(built(quadrilateral("parallelogram", { width: 6, height: 4 }, 5)).points)).toBeCloseTo(24);
    expect(sides(built(quadrilateral("kite", { sides: [3, 5] }, 5)))).toEqual([5, 5, 3, 3]);
    expect(sides(built(quadrilateral("trapezium", { sides: [4, 8], height: 3 }, 5)))).toEqual(expect.arrayContaining([8, 4]));
    expect(quadrilateral("square", { width: 4, height: 6 }, 5)).toHaveProperty("problem");
  });
  it("makes regular ones with a side at the bottom", () => {
    const made = built(regular(6, { sides: [2] }, 5));
    expect(sides(made)).toEqual([2, 2, 2, 2, 2, 2]);
    expect(made.points[0]![1]).toBeCloseTo(made.points[1]![1]);
  });
  it.each([5, 6, 8, 10])("makes an irregular one with %i sides", (count) => {
    const made = irregular(count, 5);
    expect(isSimple(made.points)).toBe(true);
    expect(new Set(sides(made)).size).toBeGreaterThan(2);
  });
});

describe("finding room", () => {
  const view = { left: -10, right: 10, bottom: -6, top: 6 };
  const box = { left: 0, right: 4, bottom: 0, top: 3 };
  it("uses the middle when it is empty", () => expect(freePlace(box, [], view, 1, 0.5)).toEqual([-2, -1]));
  it("goes beside what is there", () => {
    const taken = { left: -3, right: 3, bottom: -3, top: 3 };
    const [x, y] = freePlace(box, [taken], view, 0.5, 0.5);
    expect(x + 4 < -3 || x > 3 || y + 3 < -3 || y > 3).toBe(true);
    expect(Math.abs(x)).toBeLessThan(10);
  });
  it("goes past everything when the view is full", () => expect(freePlace(box, [{ left: -10, right: 10, bottom: -6, top: 6 }], view, 1, 0.5)[0]).toBeGreaterThan(10));
});
