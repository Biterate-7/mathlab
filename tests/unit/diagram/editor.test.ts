import { describe, expect, it } from "vitest";
import { seenIn } from "@/lib/diagram/describe";
import { distance, type Pt } from "@/lib/diagram/geometry";
import { TOOLS, type ToolId } from "@/lib/diagram/tools";
import { resolve } from "@/lib/diagram/resolve";
import { at, corners, drawing, measured, round, shownIn } from "./kit";

const close = (a: Pt, b: Pt, digits = 6) => {
  expect(a[0]).toBeCloseTo(b[0], digits);
  expect(a[1]).toBeCloseTo(b[1], digits);
};
/** A triangle with corners at (0, 0), (6, 0) and (0, 4), or wherever is said. */
function withTriangle(points: Pt[] = [[0, 0], [6, 0], [0, 4]]) {
  const d = drawing();
  d.editor.use("triangle");
  for (const p of points) d.click(p);
  return d;
}

describe("choosing and moving", () => {
  it("chooses a whole shape, then a side of it, then nothing", () => {
    const d = withTriangle();
    const { id } = d.last("polygon");
    expect(d.editor.selection).toEqual([id]);
    d.click([-3, -3]);
    expect(d.editor.selection).toEqual([]);
    d.click([1, 1]);
    expect(d.editor.selection).toEqual([id]);
    d.click([3, 0]);
    expect(d.editor.selection).toEqual([`${id}#0`]);
  });

  it("drags a corner, and undoes and redoes it", () => {
    const d = withTriangle();
    const { id } = d.last("polygon");
    d.drag([0, 4], [2, 5]);
    expect(corners(d.diagram, id)).toEqual([[0, 0], [6, 0], [2, 5]]);
    d.editor.undo();
    expect(corners(d.diagram, id)[2]).toEqual([0, 4]);
    d.editor.redo();
    expect(corners(d.diagram, id)[2]).toEqual([2, 5]);
  });

  it("drags the inside to move all of it, and it catches on the grid", () => {
    const d = withTriangle();
    const { id } = d.last("polygon");
    d.drag([1, 1], [3.04, 2.03]);
    expect(corners(d.diagram, id)).toEqual([[2, 1], [8, 1], [2, 5]]);
    // With Ctrl held it goes exactly where the pointer does. It is chosen first, since Ctrl also adds to a choice.
    d.editor.select([]);
    d.drag([4, 2], [4.33, 2], { isShift: false });
    expect(corners(d.diagram, id)[0]![1]).toBe(1);
  });

  it("drags a side of a chosen shape by itself", () => {
    const d = withTriangle();
    const { id } = d.last("polygon");
    d.drag([3, 0], [3, -2]);
    expect(corners(d.diagram, id)).toEqual([[0, -2], [6, -2], [0, 4]]);
  });

  it("leaves no step behind when nothing moved, and forgets a drag that is cancelled", () => {
    const d = withTriangle();
    const { length } = d.labels;
    d.click([1, 1]);
    d.editor.down(d.press([1, 1]));
    d.editor.move(d.press([4, 4]));
    expect(d.editor.state.draft).not.toBeNull();
    d.editor.key({ key: "Escape", isCtrl: false, isShift: false });
    d.editor.up(d.press([4, 4]));
    expect(d.editor.state.draft).toBeNull();
    expect(d.labels).toHaveLength(length);
  });

  it("chooses what a box goes round, with Shift adding to it", () => {
    const d = withTriangle();
    d.editor.use("square");
    d.click([8, 0]);
    d.click([10, 2]);
    d.editor.select([]);
    d.drag([-1, -1], [7, 5]);
    expect(d.editor.selection).toHaveLength(1);
    d.drag([7.5, -1], [11, 3], { isShift: true });
    expect(d.editor.selection).toHaveLength(2);
    d.editor.key({ key: "g", isCtrl: true, isShift: false });
    d.editor.select([]);
    d.click([1, 1]);
    expect(d.editor.selection).toHaveLength(2);
  });

  it("stretches by a corner of the frame and turns by its knob", () => {
    const d = drawing();
    d.editor.setSettings({ isSnapping: false });
    d.editor.use("triangle");
    for (const p of [[0, 0], [6, 0], [0, 4]] as Pt[]) d.click(p);
    const { id } = d.last("polygon");
    const knob = (name: string): Pt => {
      const [x, y] = d.editor.handles().find((h) => h.name === name)!.at;
      return [x / 40, -y / 40];
    };
    const from = knob("ne");
    d.drag(from, [from[0] + 6, from[1] + 4]);
    close(corners(d.diagram, id)[1]!, [12, 0]);
    close(corners(d.diagram, id)[2]!, [0, 8]);
    const top = knob("turn");
    // A quarter turn about the middle of the frame, which is (6, 4).
    d.drag(top, [6 - (top[1] - 4), 4]);
    expect(measured(d.diagram, id, "area")).toBeCloseTo(48, 4);
    close(corners(d.diagram, id)[0]!, [10, -2], 2);
  });

  it("nudges, duplicates, copies, deletes and orders from the keyboard", () => {
    const d = withTriangle();
    const { id } = d.last("polygon");
    const press = (key: string, isCtrl = false, isShift = false) => d.editor.key({ key, isCtrl, isShift });
    press("ArrowRight");
    const [step] = corners(d.diagram, id)[0]!;
    expect(step).toBeGreaterThan(0);
    press("d", true);
    expect(d.kinds).toEqual(["polygon", "polygon"]);
    expect(d.editor.selection).not.toEqual([id]);
    press("c", true);
    press("v", true);
    expect(d.kinds).toHaveLength(3);
    press("Delete");
    expect(d.kinds).toHaveLength(2);
    press("a", true);
    press("Backspace");
    expect(d.diagram.objects).toEqual([]);
    press("z", true);
    expect(d.kinds).toHaveLength(2);
    expect(press("c", true)).toBe(false);
    expect(press("q")).toBe(false);
    press("p");
    expect(d.editor.state.mode).toBe("pen");
  });

  it("won't move or delete what is locked", () => {
    const d = withTriangle();
    const { id } = d.last("polygon");
    d.editor.lock(true);
    d.drag([1, 1], [3, 3]);
    expect(corners(d.diagram, id)[0]).toEqual([0, 0]);
    d.editor.remove();
    expect(d.kinds).toEqual(["polygon"]);
    expect(d.editor.state.problem).toMatch(/locked/);
  });
});

describe("snapping", () => {
  it("goes to points first, then to lines, then to the grid", () => {
    const d = withTriangle([[0, 0], [6, 0], [0.31, 4.17]]);
    d.editor.use("segment");
    d.click([0.36, 4.1]);
    d.click([3.1, 0.05]);
    const line = d.last("line");
    const ends = line.course.by === "points" ? line.course.of : [];
    expect(ends[0]).toBe(d.last("polygon").points[2]);
    // The second went to the middle of the side and stays there.
    d.editor.use("select");
    expect(d.diagram.objects.find((o) => o.id === ends[1])).toMatchObject({ at: { by: "midpoint" } });
    d.drag([6, 0], [10, 0]);
    close(at(d.diagram, ends[1]!), [5, 0]);
  });

  it("keeps lines level with Shift", () => {
    const d = drawing();
    d.editor.use("segment");
    d.click([0, 0]);
    d.click([5, 0.3], { isShift: true });
    expect(measured(d.diagram, d.last("line").id, "gradient")).toBeCloseTo(0);
  });
});

describe("every tool", () => {
  const inside: Pt = [1, 0.6];
  // Each is given two triangles, a circle, a line across them and an enlargement to work on.
  const ready = () => {
    const d = withTriangle();
    d.editor.use("circle");
    d.click([12, 2]);
    d.click([15, 2]);
    d.editor.use("segment");
    d.click([-2, 1]);
    d.click([8, 3]);
    d.editor.use("enlarge");
    d.click(inside);
    d.click([0, 0]);
    d.editor.use("equilateral");
    d.click([20, 0]);
    d.click([24, 0]);
    d.editor.select([]);
    return d;
  };
  const clicks: Record<ToolId, Pt[]> = {
    point: [[3, 7]], midpoint: [[3, 0]], intersection: [[4.5, 1], [6, 2.6]], centre: [inside],
    segment: [[0, 7], [4, 8]], line: [[0, 7], [4, 8]], ray: [[0, 7], [4, 8]], vector: [[0, 7], [4, 8]], "fixed-segment": [[0, 7], [4, 8]],
    parallel: [[3, 0], [1, 7]], perpendicular: [[3, 0], [1, 7]], bisector: [[6, 0], [0, 0], [0, 4]], "perpendicular-bisector": [[3, 0]],
    tangent: [[12, 5], [18, 2]], secant: [[12, 5], [12, -1]],
    triangle: [[0, 7], [4, 7], [2, 9]], "right-triangle": [[0, 7], [4, 9]], equilateral: [[0, 7], [4, 7]], rectangle: [[0, 7], [4, 9]], square: [[0, 7], [4, 9]], parallelogram: [[0, 7], [4, 7], [5, 9]],
    polygon: [[0, 7], [4, 7], [5, 9], [2, 11], [0, 7]], "regular-polygon": [[0, 9], [2, 9]],
    circle: [[0, 9], [2, 9]], "circle-radius": [[0, 9]], ellipse: [[0, 7], [4, 9]], arc: [[0, 7], [3, 7], [0, 10]], sector: [[0, 7], [3, 7], [0, 10]], circumcircle: [inside], incircle: [inside],
    angle: [[6, 0], [0, 0], [0, 4]], "reflex-angle": [[6, 0], [0, 0], [0, 4]], "angle-size": [[4, 7], [0, 7]], "right-angle": [[0, 0], [6, 0], [0, 4]],
    length: [[3, 0]], gradient: [[3, 2]], area: [inside], perimeter: [inside], coordinates: [[6, 0]],
    equal: [[3, 0], [0, 2.5]], "make-parallel": [[3, 0], [4, 2.2]], "make-perpendicular": [[3, 0], [4, 2.2]], horizontal: [[4, 2.2]], vertical: [[4, 2.2]], "fix-length": [[3, 0]], "fix-angle": [[6, 0], [0, 0], [0, 4]],
    translate: [inside], rotate: [inside, [0, 0]], reflect: [inside, [4, 2.2]], enlarge: [inside, [0, 0]], symmetry: [[21, 1]], compare: [inside, [21, 1]],
    shade: [inside], divide: [inside], cut: [inside, [-1, 1.2]],
  };
  it.each(Object.keys(TOOLS) as ToolId[])("%s makes something from what it asks for", (id) => {
    const d = ready();
    const before = d.diagram;
    d.editor.use(id);
    for (const p of clicks[id]) d.click(p);
    expect(d.editor.state.problem).toBeNull();
    // Comparing only says something, and leaves the drawing as it is.
    if (id === "compare") {
      expect(d.editor.state.note).toMatch(/neither congruent nor similar/i);
      return;
    }
    expect(d.diagram).not.toBe(before);
    expect(d.editor.state.picks).toEqual([]);
    // Everything that was made can be drawn, and all the relations hold.
    const resolved = resolve(d.diagram.objects);
    for (const object of d.diagram.objects) expect(resolved.get(object.id), `${object.kind} ${object.id}`).not.toBeNull();
    d.editor.undo();
    expect(d.diagram).toBe(before);
  });

  it("previews without keeping anything", () => {
    const d = drawing();
    d.editor.use("circle");
    d.click([0, 0]);
    d.editor.move(d.press([3, 0]));
    expect(d.editor.state.draft?.objects.some((o) => o.kind === "circle")).toBe(true);
    expect(d.diagram.objects).toEqual([]);
    d.editor.key({ key: "Escape", isCtrl: false, isShift: false });
    expect(d.editor.state.draft).toBeNull();
    expect(d.diagram.objects).toEqual([]);
  });

  it("draws by dragging as well as by clicking", () => {
    const d = drawing();
    d.editor.use("rectangle");
    d.drag([0, 0], [4, 2]);
    expect(measured(d.diagram, d.last("polygon").id, "area")).toBeCloseTo(8);
    expect(d.editor.state.mode).toBe("select");
  });

  it("starts with what is chosen", () => {
    const d = withTriangle();
    const { id } = d.last("polygon");
    d.editor.select([`${id}#0`]);
    d.editor.use("midpoint");
    expect(d.last("point").at).toMatchObject({ by: "midpoint" });
    d.editor.select([id]);
    d.editor.use("reflect");
    expect(d.editor.state.picks).toHaveLength(1);
    expect(d.editor.isReady).toBe(false);
    d.editor.setOption("line", "y-axis");
    // It is shown but not kept until that is said.
    expect(d.editor.isReady).toBe(true);
    expect(d.editor.state.ghosts.size).toBe(1);
    expect(d.kinds).toEqual(["polygon"]);
    d.editor.confirm();
    expect(d.kinds).toEqual(["polygon", "image"]);
  });

  it("takes coordinates that are typed", () => {
    const d = drawing();
    d.editor.use("triangle");
    d.editor.placeAt([0, 0]);
    d.editor.placeAt([3.25, 0]);
    d.editor.placeAt([0, 4]);
    expect(measured(d.diagram, d.last("polygon").id, "area")).toBeCloseTo(6.5);
  });

  it("says what is wrong and asks again", () => {
    const d = ready();
    d.editor.use("parallel");
    d.click([20, 20]);
    expect(d.editor.state.problem).toMatch(/line/i);
    d.editor.use("tangent");
    d.click([12, 5]);
    d.click([12.4, 2.4]);
    expect(d.editor.state.problem).toMatch(/inside the circle/);
    expect(d.editor.state.picks).toHaveLength(1);
  });
});

describe("constructions made with the tools", () => {
  it("go on being true when what they are built on moves", () => {
    const d = withTriangle();
    d.editor.use("circumcircle");
    d.click([1, 0.6]);
    d.drag([6, 0], [9, 2]);
    const circle = shownIn(d.diagram, d.last("circle").id);
    if (circle.kind !== "circle") throw new Error();
    for (const p of corners(d.diagram, d.last("polygon").id)) expect(distance(p, circle.c)).toBeCloseTo(circle.r, 9);
  });

  it("keep an image in step with its original", () => {
    const d = withTriangle([[1, 0], [6, 0], [1, 4]]);
    d.editor.use("reflect");
    d.editor.setOption("line", "y-axis");
    d.editor.confirm();
    const image = d.last("image").id;
    expect(corners(d.diagram, image)[1]).toEqual([-6, 0]);
    d.editor.select([]);
    d.drag([6, 0], [8, 1]);
    close(corners(d.diagram, image)[1]!, [-8, 1]);
  });
});

describe("shading", () => {
  it("fills a shape, and only the overlap when that is where the pointer is", () => {
    const d = drawing();
    for (const [c, p] of [[[0, 0], [3, 0]], [[4, 0], [7, 0]]] as [Pt, Pt][]) {
      d.editor.use("circle");
      d.click(c);
      d.click(p);
    }
    d.editor.use("shade");
    d.click([2, 0]);
    const lens = d.last("region");
    expect(lens.inside).toHaveLength(2);
    // Two circles of radius 3 whose centres are 4 apart.
    expect(measured(d.diagram, lens.id, "area")).toBeCloseTo(2 * 9 * Math.acos(2 / 3) - 2 * Math.sqrt(36 - 16), 1);
    d.click([-2, 0]);
    const rest = d.last("region");
    expect(rest).toMatchObject({ inside: [expect.any(String)], outside: [expect.any(String)] });
  });

  it("shades the parts of a divided shape one at a time", () => {
    const d = drawing();
    d.editor.use("rectangle");
    d.drag([0, 0], [8, 2]);
    d.editor.use("divide");
    d.click([1, 1]);
    d.editor.use("shade");
    d.click([1, 1]);
    d.click([3, 1]);
    d.click([5, 1]);
    const id = d.last("partition").id;
    expect(measured(d.diagram, id, "shaded")).toBeCloseTo(0.75);
    d.click([5, 1]);
    expect(measured(d.diagram, id, "shaded")).toBeCloseTo(0.5);
  });
});

describe("writing on a drawing", () => {
  it("renames points, writes on sides and won't have two of the same name", () => {
    const d = withTriangle();
    const { id, points } = d.last("polygon");
    d.editor.select([]);
    d.editor.doubleClick(d.press([6, 0]));
    expect(d.editor.state.writing).toEqual({ kind: "name", id: points[1] });
    d.editor.finishWriting("Q");
    expect(d.named("Q").id).toBe(points[1]);
    d.editor.write({ kind: "name", id: points[0]! });
    d.editor.finishWriting("Q");
    expect(d.editor.state.problem).toMatch(/already/);
    d.editor.write({ kind: "label", id, part: "side:0" });
    d.editor.finishWriting("x");
    expect(d.last("polygon").labels["side:0"]).toMatchObject({ text: "x" });
    d.editor.write({ kind: "label", id, part: "side:0" });
    d.editor.finishWriting("");
    expect(d.last("polygon").labels["side:0"]).toBeUndefined();
  });

  it("adds text where it is typed, and none if nothing is", () => {
    const d = drawing();
    d.editor.use("text");
    d.click([2, 2]);
    d.editor.finishWriting("  ");
    expect(d.kinds).toEqual([]);
    d.editor.use("text");
    d.click([2, 2]);
    d.editor.finishWriting("a = b");
    expect(d.last("text")).toMatchObject({ text: "a = b" });
  });

  it("moves a label with the pointer and keeps it by its side", () => {
    const d = withTriangle();
    const { id } = d.last("polygon");
    d.editor.setLabel(id, "side:0", { text: "x" });
    const label = () => d.editor.labels().find((l) => l.part === "side:0")!;
    const before = label();
    const from: Pt = [before.x / 40, -before.y / 40];
    d.drag(from, [from[0] + 0.5, from[1] - 0.5]);
    expect(label().x).toBeCloseTo(before.x + 20, 5);
    expect(label().y).toBeCloseTo(before.y + 20, 5);
  });
});

it("stays quick with a great deal drawn", () => {
  const d = drawing();
  const { editor } = d;
  for (let i = 0; i < 100; i += 1) {
    editor.use("triangle");
    for (const p of [[0, 0], [3, 0], [1, 2]] as Pt[]) editor.placeAt([p[0] + (i % 10) * 4, p[1] + Math.floor(i / 10) * 3]);
  }
  editor.setSettings({ isCorrecting: false });
  for (let i = 0; i < 40; i += 1) d.ink(round([i, 40], 2));
  expect(d.diagram.objects.length).toBeGreaterThan(400);
  editor.select([]);
  editor.use("select");
  const start = performance.now();
  d.drag([3, 0], [3.4, 0.6]);
  // Ten movements of the pointer, with the shape worked out again at each.
  expect(performance.now() - start).toBeLessThan(400);
});

describe("copies and instructions", () => {
  it("letters a copy in the order around the shape", () => {
    const d = drawing();
    d.editor.use("rectangle");
    d.click([0, 0]);
    d.click([4, 3]);
    d.editor.duplicate();
    const [first, copy] = d.diagram.objects.filter((o) => o.kind === "polygon") as { points: string[] }[];
    const letters = (points: string[]) => points.map((id) => d.diagram.objects.find((o) => o.id === id)!.name).join("");
    expect([letters(first!.points), letters(copy!.points)]).toEqual(["ABCD", "EFGH"]);
  });
});

describe("hiding", () => {
  it("takes a shape and its corners out of sight, and leaves what is built on it where it was", () => {
    const d = withTriangle();
    const { id } = d.last("polygon");
    d.editor.use("midpoint");
    d.click([3, 0]);
    d.editor.select([id]);
    d.editor.hide();
    expect(seenIn(d.diagram.objects)).toHaveLength(1);
    expect(d.editor.labels().map((label) => label.text)).toEqual(["D"]);
    expect(d.editor.selection).toEqual([]);
    // It can't be picked, and the midpoint is still halfway.
    d.click([1, 1]);
    expect(d.editor.selection).toEqual([]);
    expect(at(d.diagram, seenIn(d.diagram.objects)[0]!.id)).toEqual([3, 0]);
    d.editor.selectAll();
    expect(d.editor.selection).toHaveLength(1);
    d.editor.showHidden();
    expect(seenIn(d.diagram.objects)).toHaveLength(5);
    d.editor.undo();
    expect(seenIn(d.diagram.objects)).toHaveLength(1);
  });
});
