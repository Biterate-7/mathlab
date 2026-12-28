import { describe, expect, it } from "vitest";
import { build, sideOf, type FormSizes } from "@/lib/form/build";
import { equationJson, equationOf, onlyNames } from "@/lib/form/equation";
import { makingsFrom, pathFrom, pathLatex, spaceMakingsFrom } from "@/lib/form/from-drawing";
import { crossesItself, signedArea, triangulated, type Corner } from "@/lib/form/polygon";
import { pointsOf, readPaths, unsuitedTo, type FormPath } from "@/lib/form/read";
import { heldPath } from "@/lib/form/shape";
import { compile } from "@/lib/math/compile";
import { latexOf } from "@/lib/math/formula";
import { parseExpression } from "@/lib/math/evaluate";
import { tupleOf } from "@/lib/math/plot";
import { figureSchema, type Form } from "@/lib/notebook/figures";
import { readDrawing } from "@/lib/sketch/propose";
import type { Candidate } from "@/lib/sketch/reconstruct";
import type { Stroke } from "@/lib/sketch/stroke";
import { areaOf, creases, enclosed } from "@/lib/space/geometry";
import { operations } from "@/lib/math/dispatch";
import { newVisualisation } from "@/lib/notebook/figure-definitions";
import { formScene } from "@/lib/space/form-scene";
import { workOut, type Calculate } from "@/lib/visualisation/worked";
import { UNIT, drawn, graphOf } from "../hands/drawing";

const L = String.raw;
const read = (...latex: string[]): FormPath[] => {
  const result = readPaths({ latex });
  if (result.status !== "done") throw new Error(result.issue.message);
  return result.value;
};
const sizes = (made: Form["made"], more: Partial<FormSizes> = {}): FormSizes => ({ made, height: 2, radius: 0.2, axis: "y", angle: 360, ...more });
const measure = (s: FormSizes, paths: FormPath[], name: string) => build(s, paths).measures.find((m) => m.name === name)?.value;

const CIRCLE = L`\left(\cos\left(t\right),\sin\left(t\right)\right),0\le t\le 2\pi`;
const SQUARE = L`\left(\begin{cases}1-2t & 0\le t<1\\ -1 & 1\le t<2\\ -1+2\left(t-2\right) & 2\le t<3\\ 1 & 3\le t\le 4\end{cases},\begin{cases}1 & 0\le t<1\\ 1-2\left(t-1\right) & 1\le t<2\\ -1 & 2\le t<3\\ -1+2\left(t-3\right) & 3\le t\le 4\end{cases}\right),0\le t\le 4`;
const RING = L`\left(3+\cos\left(t\right),\sin\left(t\right)\right),0\le t\le 2\pi`;
const HELIX = L`\left(2\cos\left(t\right),2\sin\left(t\right),0.2t\right),0\le t\le 6\pi`;

describe("outlines", () => {
  const L_SHAPE: Corner[] = [[0, 0], [2, 0], [2, 1], [1, 1], [1, 2], [0, 2]];
  const area = (outline: Corner[], triangles: [number, number, number][]) => triangles.reduce((sum, t) => sum + Math.abs(signedArea(t.map((i) => outline[i]!))), 0);

  it("fills an outline that isn’t convex, whichever way it runs", () => {
    for (const outline of [L_SHAPE, L_SHAPE.toReversed()]) expect(area(outline, triangulated(outline)!)).toBeCloseTo(3, 10);
  });
  it("fills a star and a comb without covering anything twice", () => {
    const star = Array.from({ length: 24 }, (_, i): Corner => { const r = i % 2 === 0 ? 2 : 0.6; return [r * Math.cos((i * Math.PI) / 12), r * Math.sin((i * Math.PI) / 12)]; });
    const comb: Corner[] = [[0, 0], [9, 0], [9, 3], [8, 0.5], [6, 3], [5, 0.5], [3, 3], [2, 0.5], [0, 3]];
    for (const outline of [star, comb]) expect(area(outline, triangulated(outline)!)).toBeCloseTo(Math.abs(signedArea(outline)), 9);
  });
  it("knows when an outline crosses itself", () => {
    expect(crossesItself([[0, 0], [2, 2], [2, 0], [0, 2]])).toBe(true);
    expect(crossesItself(L_SHAPE)).toBe(false);
  });
});

describe("reading paths", () => {
  it("reads flat paths and paths in space, with their ranges", () => {
    const [circle, helix] = read(CIRCLE, HELIX);
    expect(circle).toMatchObject({ parameter: "t", from: 0 });
    expect(circle!.to).toBeCloseTo(2 * Math.PI, 12);
    expect(pointsOf(helix!)(Math.PI)).toEqual([expect.closeTo(-2), expect.closeTo(0), expect.closeTo(0.2 * Math.PI)]);
  });
  it.each([["y=x^2"], [L`\left(\ln\left(t\right),t\right),-1\le t\le 1`], [L`\left(t,kt\right),0\le t\le 1`], [L`\left(t,t\right),2\le t\le 1`]])("says what is wrong with %s", (latex) => {
    const result = readPaths({ latex: [latex] });
    expect(result.status).toBe("issue");
  });
  it("won’t raise or turn a path that leaves the plane", () => {
    expect(unsuitedTo("extrude", read(HELIX))).not.toBeNull();
    expect(unsuitedTo("tube", read(HELIX))).toBeNull();
  });
});

describe("what is made of paths", () => {
  // Volumes known from elsewhere.
  it.each<[string, FormSizes, string[], number]>([
    ["a raised circle is a cylinder", sizes("extrude"), [CIRCLE], 2 * Math.PI],
    ["a raised square is a box", sizes("extrude", { height: 3 }), [SQUARE], 12],
    ["a circle turned about an axis beside it is a ring, 2π²Rr²", sizes("revolve"), [RING], 2 * Math.PI ** 2 * 3],
    ["half a ring", sizes("revolve", { angle: 180 }), [RING], Math.PI ** 2 * 3],
    ["a sloping line turned about y is a cone", sizes("revolve"), [L`\left(t,2t\right),0\le t\le 1`], (Math.PI * 2) / 3],
    ["the same about x", sizes("revolve", { axis: "x" }), [L`\left(t,2t\right),0\le t\le 1`], (Math.PI * 4) / 3],
    ["half a circle turned about y is a ball", sizes("revolve"), [L`\left(\cos\left(t\right),\sin\left(t\right)\right),-\frac{\pi}{2}\le t\le\frac{\pi}{2}`], (4 * Math.PI) / 3],
    ["a circle narrowing to a smaller one is a cut-off cone", sizes("blend", { height: 3 }), [CIRCLE, L`\left(0.5\cos\left(t\right),0.5\sin\left(t\right)\right),0\le t\le 2\pi`], Math.PI * (1 + 0.5 + 0.25)],
    ["a tube round a helix, πr²L", sizes("tube"), [HELIX], Math.PI * 0.04 * 6 * Math.PI * Math.hypot(2, 0.2)],
  ])("%s", (_, s, latex, volume) => {
    const paths = read(...latex);
    const { mesh, measures } = build(s, paths);
    expect(measures.find((m) => m.name === "Volume")!.value).toBeCloseTo(volume, 3);
    // The shape that is drawn holds as much, but for being made of flat pieces, and faces outwards.
    expect(enclosed(mesh!) / volume).toBeGreaterThan(0.95);
    expect(enclosed(mesh!) / volume).toBeLessThan(1.002);
  });

  it("closes every solid, so that each edge has a face on both sides", () => {
    for (const [s, latex] of [[sizes("extrude"), [SQUARE]], [sizes("revolve", { angle: 120 }), [RING]], [sizes("revolve"), [L`\left(t,2t\right),0\le t\le 1`]], [sizes("blend"), [CIRCLE, SQUARE]], [sizes("tube"), [HELIX]]] as const) {
      const { mesh } = build(s, read(...latex));
      const sides = new Map<string, number>();
      for (const [a, b, c] of mesh!.triangles) for (const [i, j] of [[a, b], [b, c], [c, a]] as const) sides.set(`${Math.min(i, j)},${Math.max(i, j)}`, (sides.get(`${Math.min(i, j)},${Math.max(i, j)}`) ?? 0) + 1);
      expect([...sides.values()].filter((n) => n % 2 !== 0), s.made).toEqual([]);
    }
  });
  it("keeps the corners of what it raises", () => {
    expect(creases(build(sizes("extrude"), read(SQUARE)).mesh!).length).toBeGreaterThan(8);
    expect(areaOf(build(sizes("extrude"), read(SQUARE)).mesh!)).toBeCloseTo(8 + 16, 6);
  });
  it("gives no volume where there isn’t one, and says why", () => {
    const cases: [FormSizes, string[], RegExp][] = [
      [sizes("extrude"), [L`\left(t,t^2\right),0\le t\le 1`], /open/],
      [sizes("extrude"), [L`\left(\sin\left(2t\right),\sin\left(t\right)\right),0\le t\le 2\pi`], /crosses itself/],
      [sizes("revolve"), [CIRCLE], /across the y-axis/],
      [sizes("tube", { radius: 1.5 }), [L`\left(\cos\left(t\right),\sin\left(t\right),0\right),0\le t\le 2\pi`], /tightly/],
      [sizes("blend"), [CIRCLE, L`\left(t,t\right),0\le t\le 1`], /Closed outlines/],
    ];
    for (const [s, latex, why] of cases) {
      const built = build(s, read(...latex));
      expect(built.measures.filter((m) => m.name === "Volume"), String(why)).toEqual([]);
      expect(built.note).toMatch(why);
    }
  });
  it("doesn’t take the rounding of a spline for a sharp bend", () => {
    const curves = readDrawing({ strokes: [drawn((t) => [t, 1.6 * Math.sin(1.3 * t), 0], -4, 4, {}, [0.02, 0.02, 0.02])], unit: [0.02, 0.02, 0.02] });
    if (curves.status !== "read") throw new Error("unread");
    expect(measure(sizes("tube", { radius: 0.15 }), [pathFrom(curves.curves[0]![0]!)!], "Volume")).toBeGreaterThan(0);
  });
  it("blends outlines without a twist, however each is gone round", () => {
    const plain = build(sizes("blend"), read(CIRCLE, SQUARE));
    const turned = build(sizes("blend"), read(L`\left(\cos\left(-t+2\right),\sin\left(-t+2\right)\right),0\le t\le 2\pi`, SQUARE));
    expect(turned.measures[0]!.value).toBeCloseTo(plain.measures[0]!.value, 3);
    expect(plain.measures[0]!.value).toBeGreaterThan(2 * Math.PI);
    expect(plain.measures[0]!.value).toBeLessThan(8);
  });
  it("knows which side of an axis a profile is on", () => {
    expect(sideOf(read(RING)[0]!, "y")).toBe(1);
    expect(sideOf(read(RING)[0]!, "x")).toBe(0);
  });
});

describe("the equation of a shape", () => {
  const cases: [string, FormSizes, string][] = [
    ["raised", sizes("extrude"), SQUARE], ["turned about y", sizes("revolve"), RING], ["turned about x", sizes("revolve", { axis: "x" }), L`\left(t,1+t^2\right),0\le t\le 1`], ["a curve", sizes("curve"), HELIX],
  ];
  it.each(cases)("is true of every place on the shape: %s", (_, s, latex) => {
    const path = read(latex)[0]!;
    // Written in full, read back as if it had been typed, and compared with what is drawn.
    const full = equationJson({ ...s }, { ...path, parts: path.parts }, "s")!;
    const parsed = parseExpression({ latex: latexOf(full).replaceAll(L`x\left(t\right)`, latexOf(path.parts[0]!)).replaceAll(L`y\left(t\right)`, latexOf(path.parts[1]!)) });
    if (parsed.status !== "parsed") throw new Error(JSON.stringify(parsed));
    const at = tupleOf(parsed.json)!.map((part) => compile(part, ["t", "s"]));
    const { mesh, lines } = build(s, [path]);
    const places = mesh?.points ?? lines[0]!;
    const [low, high] = s.made === "extrude" ? [0, s.height] : [0, 2 * Math.PI];
    for (let i = 0; i <= 6; i += 1) {
      for (let j = 0; j <= 6; j += 1) {
        const [x, y, z] = at.map((f) => f(path.from + ((path.to - path.from) * i) / 6, low + ((high - low) * j) / 6)) as [number, number, number];
        // Turned shapes are shown with y upwards.
        const seen = s.made === "revolve" ? [x, -z, y] : [x, y, z];
        const nearest = Math.min(...places.map((p) => Math.hypot(p[0] - seen[0]!, p[1] - seen[1]!, p[2] - seen[2]!)));
        expect(s.made === "extrude" ? Math.min(nearest, 0.05) : nearest).toBeLessThan(0.16);
      }
    }
  });
  it("names long coordinates instead of writing them out", () => {
    expect(equationOf(sizes("extrude"), read(SQUARE)).latex).toContain(L`x\left(t\right)`);
    expect(equationOf(sizes("revolve"), read(RING)).latex).toContain(L`0\le s\le 2\pi`);
    expect(equationOf(sizes("revolve", { angle: 90 }), read(RING)).latex).toContain(L`90^{\circ}`);
  });
});

describe("making something of a drawing", () => {
  const curvesOf = (...strokes: Stroke[]): Candidate[] => {
    const result = readDrawing({ strokes, unit: UNIT });
    if (result.status !== "read") throw new Error(result.issue.message);
    return result.curves.map((found) => found[0]!);
  };
  const loop = (cx: number, cy: number, rx: number, ry: number) => (t: number) => [cx + rx * Math.cos(t), cy + ry * Math.sin(t)];

  it("offers a cylinder, a sphere and a cone for a circle, of the size and in the place it was drawn", () => {
    const makings = makingsFrom(curvesOf(drawn(loop(4, 1, 2, 2), 0, 6.2)));
    expect(makings.map((m) => m.id)).toEqual(["cylinder", "sphere", "cone", "revolve-y", "tube"]);
    const { figure } = makings[0]!;
    if (figure.kind !== "solid") throw new Error("not a solid");
    expect(figure.radius).toBeCloseTo(2, 1);
    expect(figure.position[0]).toBeCloseTo(4, 1);
    // It stands on the ground.
    expect(figure.position[2]).toBeCloseTo(figure.height / 2, 9);
  });
  it("sends a function to the figure that has slices, with the limits it was drawn between", () => {
    const makings = makingsFrom(curvesOf(drawn(graphOf((x) => 0.3 * (x - 2) ** 2 + 1), 0, 5)));
    const { figure } = makings.find((m) => m.id === "revolution")!;
    if (figure.kind !== "revolution") throw new Error("not a revolution");
    expect(Number(figure.from)).toBeCloseTo(0, 0);
    expect(Number(figure.to)).toBeCloseTo(5, 0);
    const parsed = parseExpression({ latex: figure.expression });
    expect(parsed.status === "parsed" && compile(parsed.json, ["x"])(2)).toBeCloseTo(1, 0);
  });
  it("turns a profile about the axis it stands beside, and not one it goes across", () => {
    const makings = makingsFrom(curvesOf(drawn((t) => [2 + 0.7 * Math.sin(t), t], -3, 3)));
    expect(makings.map((m) => m.id)).toContain("revolve-y");
    expect(makings.map((m) => m.id)).not.toContain("revolve-x");
  });
  it("blends closed outlines, and offers nothing for ones that don’t go together", () => {
    const [outer, inner] = [drawn(loop(0, 0, 4, 3), 0, 6.2), drawn(loop(0, 0, 1.5, 1.5), 0, 6.2, { seed: 3 })];
    const [blend] = makingsFrom(curvesOf(outer, inner));
    expect(blend).toMatchObject({ id: "blend", figure: { kind: "form", made: "blend" } });
    expect(makingsFrom(curvesOf(outer, drawn((t) => [t, 5 + Math.sin(3 * t), 0].slice(0, 2), -4, 4)))).toEqual([]);
  });
  it("makes a curve or a tube of a line drawn in the air", () => {
    const unit = [0.02, 0.02, 0.02];
    const result = readDrawing({ strokes: [drawn((t) => [2 * Math.cos(t), 2 * Math.sin(t), 0.4 * t], 0, 5, {}, unit)], unit });
    if (result.status !== "read") throw new Error("unread");
    const makings = spaceMakingsFrom([result.curves[0]![0]!]);
    expect(makings.map((m) => m.id)).toEqual(["curve", "tube"]);
    const { figure } = makings[0]!;
    if (figure.kind !== "form") throw new Error("not a form");
    const at = pointsOf(read(...figure.paths)[0]!);
    expect(Math.hypot(...at(0).map((v, i) => v - [2, 0, 0][i]!))).toBeLessThan(0.15);
  });
  it("makes only figures that are kept as they are, and can be drawn", () => {
    const drawings = [curvesOf(drawn(loop(4, 1, 2, 2), 0, 6.2)), curvesOf(drawn(loop(4, 1, 3, 1), 0, 6.2)), curvesOf(drawn(graphOf((x) => Math.sin(x) + 2), 0, 6)), curvesOf(drawn(loop(0, 0, 4, 3), 0, 6.2), drawn(loop(0, 0, 1.5, 1.5), 0, 6.2))];
    for (const { figure } of drawings.flatMap(makingsFrom)) {
      expect(figureSchema.parse(figure)).toEqual(figure);
      if (figure.kind !== "form") continue;
      const paths = read(...figure.paths);
      expect(unsuitedTo(figure.made, paths)).toBeNull();
      const { scene } = formScene(figure, paths);
      expect(scene.bodies[0]!.mesh.points.flat().every(Number.isFinite)).toBe(true);
    }
  });
});

describe("taking hold of a path", () => {
  const spans = [10, 10, 10];
  const same = (path: FormPath, other: FormPath) => { for (let i = 0; i <= 20; i += 1) { const t = path.from + ((path.to - path.from) * i) / 20; pointsOf(path)(t).forEach((v, k) => expect(pointsOf(other)(t)[k]).toBeCloseTo(v, 6)); } };

  it("is written so that it reads back as the same path", () => {
    for (const path of read(CIRCLE, SQUARE, HELIX, RING)) same(path, read(pathLatex(path))[0]!);
  });
  it("moves a curve of powers by the points it runs through, and it stays one formula", () => {
    const path = read(L`\left(t,t^2,t^3-t\right),-1\le t\le 2`)[0]!;
    const held = heldPath(path, spans);
    expect(held.points.map((p) => p.label)).toEqual(["Start", "Curve point", "Curve point", "End"]);
    const next = held.drag("p1", [0.5, 1, 1], spans)!;
    expect(pointsOf(next)(0)).toEqual([expect.closeTo(0.5, 3), expect.closeTo(1, 3), expect.closeTo(1, 3)]);
    // The others stay where they are.
    for (const t of [-1, 1, 2]) pointsOf(next)(t).forEach((v, i) => expect(v).toBeCloseTo(pointsOf(path)(t)[i]!, 2));
    same(next, read(pathLatex(next))[0]!);
  });
  it("changes how wide a helix is and how high it climbs", () => {
    const helix = read(HELIX)[0]!;
    const held = heldPath(helix, spans);
    expect(held.points.map((p) => p.label)).toEqual(["Size in x", "Size in y", "Size in z"]);
    const top = held.points[2]!;
    const taller = held.drag(top.id, top.at.with(2, 6), spans)!;
    expect(pointsOf(taller)(6 * Math.PI)[2]).toBeCloseTo(6, 2);
    expect(pointsOf(taller)(0)).toEqual([2, 0, 0]);
  });
  it("keeps writing its range with π", () => {
    for (const [range, written] of [[L`0\le t\le 6\pi`, L`6\pi`], [L`-\frac{\pi}{2}\le t\le\frac{3\pi}{4}`, L`\frac{3\pi}{4}`], [L`0\le t\le 3.14`, "3.14"]] as const) {
      const [path] = read(L`\left(\cos\left(t\right),t\right),${range}`);
      expect(pathLatex(path!)).toContain(written);
      same(path!, read(pathLatex(path!))[0]!);
    }
  });
  it("keeps a closed outline closed when its first corner is moved", () => {
    const square = read(SQUARE)[0]!;
    const held = heldPath(square, spans);
    expect(held.points).toHaveLength(4);
    const next = held.drag("k0", [2, 2], spans)!;
    expect(pointsOf(next)(0)).toEqual(pointsOf(next)(4));
    expect(pointsOf(next)(0)).toEqual([2, 2]);
  });
  it("changes a profile that is a function by its own points, and by its ends", () => {
    const profile = read(L`\left(t,0.5\left(t-2\right)^2+1\right),0\le t\le 4`)[0]!;
    const held = heldPath(profile, spans);
    expect(held.points.map((p) => p.label)).toEqual(expect.arrayContaining(["Vertex", "Start", "End"]));
    const vertex = held.points.find((p) => p.label === "Vertex")!;
    const moved = held.drag(vertex.id, [3, 2], spans)!;
    expect(pointsOf(moved)(3)[1]).toBeCloseTo(2, 6);
    expect(held.drag("end:to", [6, 0], spans)).toMatchObject({ from: 0, to: 6 });
  });
  it("moves a profile and the range it is drawn over together", () => {
    const profile = read(L`\left(t,t^2\right),0\le t\le 2`)[0]!;
    const next = heldPath(profile, spans).shift([1, 3], spans);
    expect([next.from, next.to]).toEqual([1, 3]);
    expect(pointsOf(next)(2)).toEqual([2, 4]);
  });
});

describe("a drawn shape in a document", () => {
  const calculate: Calculate = async (operation, input) => (operations[operation] as (i: unknown) => never)(input);
  const worked = (change: Partial<Form>) => workOut({ ...(newVisualisation("form").figure as Form), ...change }, calculate);
  const names = (facts: { name: string }[]) => facts.map((f) => f.name);

  it("gives every curve that its equation only names", async () => {
    const tube = await worked({ made: "tube", paths: [HELIX] });
    expect(names(tube.facts)).toEqual(["Equation", "Curve", "Volume", "Surface area"]);
    expect(tube.facts[1]!.latex).toBe(HELIX);
    const blend = await worked({ made: "blend", paths: [CIRCLE, RING], height: 3 });
    expect(names(blend.facts)).toEqual(["Equation", "Outline 1", "Outline 2", "Volume"]);
    expect(blend.notes[0]).toContain("the second 3 above the first");
    const square = await worked({ made: "extrude", paths: [SQUARE] });
    expect(square.facts[0]!.latex).toContain("x");
    expect(names(square.facts)).toContain("Outline");
  });
  it("doesn’t give a curve twice when the equation has it in full", async () => {
    expect(names((await worked({ made: "curve", paths: [HELIX] })).facts)).toEqual(["Equation", "Length"]);
    expect(names((await worked({ made: "extrude", paths: [CIRCLE] })).facts)).toEqual(["Equation", "Volume", "Surface area"]);
    // A panel over the graph has less room than a page.
    const curve = read(L`\left(1.25t^{3}-2.5t,0.75t^{2}\right),0\le t\le 2`);
    expect([onlyNames({ made: "curve" }, curve), onlyNames({ made: "curve" }, curve, "panel")]).toEqual([false, true]);
  });
  it("draws every kind of shape", async () => {
    for (const change of [{ made: "curve", paths: [HELIX] }, { made: "tube", paths: [HELIX] }, { made: "extrude", paths: [SQUARE] }, { made: "revolve", paths: [RING] }, { made: "blend", paths: [CIRCLE, RING] }] as const) {
      const { draw, issue } = await worked({ ...change, paths: [...change.paths] });
      expect(issue).toBeNull();
      expect(draw!(480, 300)[0]!.items.length, change.made).toBeGreaterThan(20);
    }
  });
});
