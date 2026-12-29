import { describe, expect, it } from "vitest";
import { distance, type Pt } from "@/lib/diagram/geometry";
import { readStroke } from "@/lib/diagram/recognise";
import { corners, drawing, measured, round, shaky } from "./kit";

const read = (path: Pt[]) => readStroke(path.map(([x, y]) => [x, y, 0.5]), 1 / 40).map((option) => option.name);

describe("reading a drawing", () => {
  it("knows lines, triangles, four-sided shapes and polygons, drawn by an unsteady hand", () => {
    expect(read(shaky([[0, 0], [5, 1]]))[0]).toBe("Segment");
    expect(read(shaky([[0, 0], [5, 0.2], [2, 4], [0.1, 0.1]]))[0]).toBe("Triangle");
    expect(read(shaky([[0, 0], [5, 0.1], [5.1, 3], [0, 3.1], [0.05, 0.1]]))[0]).toBe("Rectangle");
    expect(read(shaky([[0, 0], [3, 0.1], [3.05, 3], [0, 3], [0.05, 0.1]]))[0]).toBe("Square");
    expect(read(shaky([[0, 0], [5, 0], [7, 3], [1, 4], [0, 0]]))[0]).toBe("Quadrilateral");
    const five: Pt[] = Array.from({ length: 6 }, (_, i) => [3 * Math.cos((i * 2 * Math.PI) / 5), 3 * Math.sin((i * 2 * Math.PI) / 5)]);
    expect(read(shaky(five))[0]).toMatch(/pentagon/i);
  });

  it("knows circles, ellipses and arcs", () => {
    expect(read(round([2, 2], 2.4))[0]).toBe("Circle");
    expect(read(shaky(round([2, 2], 2.4, 2.45, 0.4, 6.1, 40), 0.03))[0]).toBe("Circle");
    expect(read(round([0, 0], 4, 2))[0]).toBe("Ellipse");
    expect(read(round([0, 0], 3, 3, 0.2, 2))[0]).toBe("Arc");
  });

  it("knows an arrow by its head", () => {
    expect(read(shaky([[0, 0], [5, 0], [4.3, 0.6], [5, 0], [4.35, -0.55]], 0.01, 0.06))[0]).toBe("Arrow");
  });

  it("offers a stricter shape but doesn't assume it", () => {
    const options = read(shaky([[0, 0], [4, 0.1], [0.1, 3], [0, 0]], 0.02));
    expect(options[0]).toBe("Triangle");
    expect(options).toContain("Right-angled");
  });

  it("leaves writing and dots alone", () => {
    expect(read([[0, 0], [0.02, 0.01]])).toEqual([]);
    expect(read(Array.from({ length: 80 }, (_, i): Pt => [i * 0.05, Math.sin(i * 0.9) * 0.8 + Math.sin(i * 0.37)]))).toEqual([]);
  });
});

describe("putting a shape in place of a drawing", () => {
  it("joins nearly closed corners, and can be taken back or changed", () => {
    const d = drawing();
    d.ink(shaky([[0, 0], [6, 0.1], [3, 4], [0.25, 0.3]], 0.03));
    expect(d.kinds).toEqual(["polygon"]);
    expect(d.diagram.objects.filter((o) => o.kind === "point")).toHaveLength(3);
    // The drawing itself is one step back.
    d.editor.undo();
    expect(d.kinds).toEqual(["stroke"]);
    d.editor.undo();
    expect(d.kinds).toEqual([]);
  });

  it("puts the drawing back when asked", () => {
    const d = drawing();
    d.ink(shaky([[0, 0], [6, 0.1], [3, 4], [0.25, 0.3]], 0.03));
    expect(d.editor.state.chip?.chosen).toBe(0);
    d.editor.correct(null);
    expect(d.kinds).toEqual(["stroke"]);
    d.editor.correct(0);
    expect(d.kinds).toEqual(["polygon"]);
  });

  it("only makes a corner right when that is what was chosen", () => {
    const d = drawing();
    d.ink(shaky([[0, 0], [6, 0.3], [0.2, 4], [0, 0]], 0.02));
    expect(d.diagram.constraints).toEqual([]);
    const at = d.editor.state.chip!.options.findIndex((o) => o.name === "Right-angled");
    d.editor.correct(at);
    expect(d.diagram.constraints.map((c) => c.kind)).toEqual(["angle"]);
    const id = d.last("polygon").id;
    expect([0, 1, 2].some((n) => Math.abs(measured(d.diagram, id, `angle:${n}`) - 90) < 1e-4)).toBe(true);
  });

  it("joins a new line to a point that is near its end", () => {
    const d = drawing();
    d.ink(shaky([[0, 0], [6, 0]], 0.02));
    const { objects } = d.diagram;
    d.ink(shaky([[6.15, 0.12], [6.2, 5]], 0.02));
    expect(d.kinds).toEqual(["line", "line"]);
    // Three points and not four.
    expect(d.diagram.objects.filter((o) => o.kind === "point")).toHaveLength(objects.filter((o) => o.kind === "point").length + 1);
  });

  it("keeps the ink as it was with correcting turned off", () => {
    const d = drawing();
    d.editor.setSettings({ isCorrecting: false });
    d.ink(shaky([[0, 0], [6, 0.1], [3, 4], [0, 0]], 0.03));
    expect(d.kinds).toEqual(["stroke"]);
    expect(d.editor.state.chip).toBeNull();
  });
});

describe("the eraser", () => {
  it("cuts a drawing where it passes and leaves the rest", () => {
    const d = drawing();
    d.editor.setSettings({ isCorrecting: false });
    d.ink(shaky([[0, 0], [8, 0]], 0));
    d.editor.use("eraser");
    d.drag([4, 1], [4, -1]);
    expect(d.kinds).toEqual(["stroke", "stroke"]);
    const [left, right] = d.diagram.objects.map((o) => (o.kind === "stroke" ? o.dots : []));
    expect(left!.at(-1)![0]).toBeCloseTo(4 - 9 / 40, 1);
    expect(right![0]![0]).toBeCloseTo(4 + 9 / 40, 1);
    d.editor.undo();
    expect(d.kinds).toEqual(["stroke"]);
  });

  it("takes a shape away by its edge, unless it is only for drawings", () => {
    const d = drawing();
    d.editor.use("triangle");
    for (const p of [[0, 0], [6, 0], [0, 6]] as Pt[]) d.click(p);
    d.editor.use("eraser");
    d.editor.setOption("what", "drawing");
    d.drag([3, 1], [3, -1]);
    expect(d.kinds).toEqual(["polygon"]);
    d.editor.setOption("what", "everything");
    d.drag([3, 1], [3, -1]);
    expect(d.kinds).toEqual([]);
  });
});

it("keeps a corrected shape close to what was drawn", () => {
  const d = drawing();
  d.editor.setSettings({ isSnapping: false });
  const path: Pt[] = [[0.3, 0.2], [5.7, 0.9], [2.2, 4.4]];
  d.ink(shaky([...path, path[0]!], 0.03));
  const found = corners(d.diagram, d.last("polygon").id);
  for (const p of path) expect(Math.min(...found.map((q) => distance(p, q)))).toBeLessThan(0.15);
});
