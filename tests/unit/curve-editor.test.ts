import { describe, expect, it, vi } from "vitest";
import { CurveEditor, type EditableCurve } from "@/lib/graph/curve-editor";
import { crossings, distanceToPlot } from "@/lib/graph/near";
import type { Handle } from "@/lib/hands/handles";
import type { Spot } from "@/lib/hands/types";
import { parseExpression } from "@/lib/math/evaluate";
import { createPlot, type Plot } from "@/lib/math/plot";
import { shapeLatex } from "@/lib/shape";
import { Pad } from "@/lib/sketch/pad";
import { readDrawing, sameCurve } from "@/lib/sketch/propose";
import type { Candidate } from "@/lib/sketch/reconstruct";
import { drawn, graphOf } from "../hands/drawing";

const VIEW = { xMin: -8, xMax: 8, yMin: -5, yMax: 5 };
const SIZE = { width: 640, height: 400 };
const L = String.raw;
const place = (x: number, y: number): Spot => ({ left: (x + 8) * 40, top: (5 - y) * 40 });
const jsonOf = (latex: string) => {
  const read = parseExpression({ latex });
  if (read.status !== "parsed") throw new Error(latex);
  return read.json;
};
const plotOf = (latex: string): Plot => {
  const made = createPlot(jsonOf(latex));
  if (made.status !== "plot") throw new Error(latex);
  return made.plot;
};

/** A page with an editor on it: a new equation is read a moment after it is written, as by the maths worker. */
function page(...latex: string[]) {
  let curves: EditableCurve[] = latex.map((text, i) => ({ id: `e${i}`, color: "#c00", latex: text, json: jsonOf(text) }));
  const commit = vi.fn((id: string, next: string) => {
    curves = curves.map((c) => (c.id === id ? { ...c, latex: next, json: null } : c));
    editor.update(curves);
  });
  const editor = new CurveEditor(commit);
  editor.update(curves);
  return {
    editor, commit,
    handles: () => editor.handles(VIEW, SIZE),
    handle(label: string): Handle {
      const found = editor.handles(VIEW, SIZE).find((h) => h.label === label);
      if (!found) throw new Error(`No ${label}`);
      return found;
    },
    read: () => editor.update((curves = curves.map((c) => ({ ...c, json: jsonOf(c.latex) })))),
    latex: () => curves.map((c) => c.latex),
    /** Drags in steps, from a little off the handle, as a hand does. */
    drag(label: string, to: Spot, off = { left: 6, top: -4 }) {
      const handle = this.handle(label);
      const from = { left: handle.spot!.left + off.left, top: handle.spot!.top + off.top };
      const grip = handle.grab(from)!;
      for (let i = 1; i <= 5; i += 1) grip.move({ left: from.left + ((to.left + off.left - from.left) * i) / 5, top: from.top + ((to.top + off.top - from.top) * i) / 5 });
      return grip;
    },
  };
}

describe("editing curves on a graph", () => {
  it("changes the equation with the curve, live and then for good", () => {
    const p = page("y=x^2");
    const grip = p.drag("Vertex", place(2, -1));
    expect(p.editor.store.getState().live).toMatchObject({ id: "e0", latex: L`y=\left(x-2\right)^{2}-1`, isHeld: true });
    expect(p.commit).not.toHaveBeenCalled();
    grip.drop();
    expect(p.commit).toHaveBeenCalledExactlyOnceWith("e0", L`y=\left(x-2\right)^{2}-1`, "Vertex moved");
    // Until the page has read it, the curve stays where it was left.
    expect(p.editor.store.getState().live).toMatchObject({ isHeld: false });
    p.read();
    expect(p.editor.store.getState().live).toBeNull();
    expect(p.handle("Vertex").spot).toEqual(place(2, -1));
  });
  it("changes nothing if it is let go where it was", () => {
    const p = page("y=x^2");
    const handle = p.handle("Vertex");
    const grip = handle.grab(handle.spot!)!;
    grip.move({ left: handle.spot!.left + 60, top: handle.spot!.top });
    grip.move(handle.spot!);
    grip.drop();
    expect(p.commit).not.toHaveBeenCalled();
    expect(p.editor.store.getState().live).toBeNull();
  });
  it("takes hold of a curve by itself, and shows the handles of the one taken", () => {
    const p = page("y=x^2", "y=-1");
    expect(p.handles().some((h) => h.label === "Vertex")).toBe(true);
    const line = p.handles().find((h) => h.id === "e1:body")!;
    expect(line.distance!(place(3, -1.1))).toBeCloseTo(4, 0);
    expect(line.distance!(place(3, 2))).toBeGreaterThan(50);
    const grip = line.grab(place(3, -1))!;
    grip.move(place(3, 1));
    grip.drop();
    expect(p.latex()).toEqual(["y=x^2", "y=1"]);
    expect(p.handles().filter((h) => h.look === undefined).map((h) => h.label)).toEqual(["Height"]);
  });
  it("keeps the points that weren’t moved where they are, drag after drag", () => {
    const p = page(L`y=\frac{x^3}{8}-x`);
    const before = p.handle("Point 1").spot!;
    p.drag("Point 2", place(-1, 2)).drop();
    p.read();
    p.drag("Point 3", place(1.2, -2)).drop();
    p.read();
    const after = p.handle("Point 1").spot!;
    expect(Math.hypot(after.left - before.left, after.top - before.top)).toBeLessThan(1.5);
  });
  it("runs a point along a curve without changing it", () => {
    const p = page("y=x^2");
    p.drag("Point on the curve", place(1, 1)).drop();
    expect(p.handle("Point on the curve").value).toMatch(/^\(1, 1\), slope 2$/);
    expect(p.commit).not.toHaveBeenCalled();
  });
  it("makes a circle larger with both hands", () => {
    const p = page("x^2+y^2=4", "y=x");
    p.editor.select("e0");
    const grip = p.editor.gather(VIEW, SIZE)!;
    grip.stretch!({ factor: 1.5, dx: 0, dy: 0, twist: 0 });
    grip.drop();
    expect(p.latex()[0]).toBe("x^{2}+y^{2}=9");
    p.editor.select("e1");
    expect(p.editor.gather(VIEW, SIZE)).toBeNull();
  });
  it("lets go of a curve that has gone, and of one that was changed meanwhile", () => {
    const p = page("y=x^2");
    const grip = p.drag("Vertex", place(2, -1));
    p.editor.update([]);
    expect(p.editor.store.getState().live).toBeNull();
    grip.drop();
    expect(p.commit).not.toHaveBeenCalled();
  });
});

describe("what is near on a graph", () => {
  it.each([["y=x^2", 1, 1], ["x=y^2", 1, 1], ["x^2+y^2=4", 0, 2], [L`\left(\cos t,\sin t\right),\ 0\le t\le 2\pi`, 1, 0], ["(1,2)", 1, 2]] as const)("measures pixels to %s", (latex, x, y) => {
    const plot = plotOf(latex);
    expect(distanceToPlot(plot, place(x, y), VIEW, SIZE)).toBeLessThan(1);
    expect(distanceToPlot(plot, { left: place(x, y).left + 5, top: place(x, y).top - 5 }, VIEW, SIZE)).toBeGreaterThan(1);
    expect(distanceToPlot(plot, place(-7.5, -4.5), VIEW, SIZE)).toBeGreaterThan(20);
  });
  it("finds every place two curves meet, and no others", () => {
    const meet = (...latex: string[]) => crossings(latex.map((text, i) => ({ id: String(i), color: "", plot: plotOf(text) })), VIEW, SIZE).map((p) => [Number(p.x.toFixed(4)), Number(p.y.toFixed(4))]);
    expect(meet("y=x^2", "y=x+2")).toEqual([[-1, 1], [2, 4]]);
    expect(meet("y=x", "x^2+y^2=8")).toEqual([[-2, -2], [2, 2]]);
    expect(meet("y=x^2", "y=x^2+1")).toEqual([]);
    expect(meet(L`y=\sin(x)`, "y=0")).toHaveLength(5);
    expect(meet(L`y=\frac{1}{x}`, "y=0")).toEqual([]);
  });
});

describe("the drawing pad", () => {
  const read = vi.fn(async (drawing: Parameters<typeof readDrawing>[0]) => readDrawing(drawing));
  const setUp = () => {
    const keep = vi.fn<(curves: Candidate[]) => void>();
    const pad = new Pad(read, keep);
    pad.attach({ place: ({ left, top }) => [left / 40 - 8, 5 - top / 40], unit: () => [1 / 40, 1 / 40] });
    let time = 0;
    const stroke = (f: (x: number) => number, from: number, to: number) => {
      for (const [x, y] of drawn(graphOf(f), from, to)) pad.ink(place(x!, y!), (time += 33));
      pad.lift();
    };
    return { pad, keep, stroke, now: () => time };
  };
  it("reads a drawing, waits for a yes and hands it on", async () => {
    const { pad, keep, stroke } = setUp();
    stroke((x) => 0.5 * x * x - 2, -3, 3);
    expect(pad.state).toBe("inked");
    pad.finish();
    expect(pad.store.getState().phase).toBe("working");
    await vi.waitFor(() => expect(pad.store.getState().phase).toBe("waiting"));
    expect(pad.shown[0]!.name).toBe("Parabola");
    expect(keep).not.toHaveBeenCalled();
    pad.cut(true);
    const [cut] = pad.shown;
    pad.finish();
    expect(keep).toHaveBeenCalledExactlyOnceWith([cut]);
    expect(cut!.latex).toContain("\\begin{cases}");
    expect(pad.state).toBe("none");
  });
  it("leaves off what was drawn as the hand folded away", () => {
    const { pad, now } = setUp();
    for (let i = 0; i < 10; i += 1) pad.ink({ left: i * 10, top: 0 }, i * 33);
    pad.lift(200);
    expect(pad.strokes[0]).toHaveLength(7);
    expect(now()).toBe(0);
  });
  it("throws away an answer that comes after the drawing was cleared", async () => {
    const { pad, keep, stroke } = setUp();
    stroke((x) => x, -3, 3);
    pad.finish();
    pad.clear();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(pad.state).toBe("none");
    expect(keep).not.toHaveBeenCalled();
  });
  it("keeps a drawing it can’t read, and says so", async () => {
    const { pad } = setUp();
    pad.ink({ left: 0, top: 0 }, 0);
    pad.ink({ left: 5, top: 0 }, 33);
    pad.finish();
    await vi.waitFor(() => expect(pad.store.getState().problem).toMatch(/too small/));
    expect(pad.state).toBe("inked");
    pad.back();
    expect(pad.state).toBe("none");
  });
  it("takes several curves drawn over each other as several", async () => {
    const { pad, stroke } = setUp();
    stroke((x) => x, -4, 4);
    stroke((x) => 0.5 * x * x - 3, -3, 3);
    pad.finish();
    await vi.waitFor(() => expect(pad.store.getState().phase).toBe("waiting"));
    expect(pad.shown.map((c) => c.name)).toEqual(["Straight line", "Parabola"]);
    pad.choose(1, 1);
    expect(pad.shown[1]!.name).not.toBe("Parabola");
  });
});

describe("whether an equation says what is drawn", () => {
  it("tells curves apart", () => {
    const pairs: [string, string, boolean][] = [
      ["y=x^2", "x^2", true], ["y=x^2", "y=x^2+0.001", false], ["x=2", "y=2", false], ["(1,2)", "(1,2)", true], ["(1,2)", "(1,3)", false],
      ["x^2+y^2=4", "x^2+y^2-4=0", true], ["x^2+y^2=4", "x^2+y^2=5", false],
      [L`\left(t,t^2\right),\ 0\le t\le 1`, L`\left(t,t^2\right),\ 0\le t\le 1`, true], [L`\left(t,t^2\right),\ 0\le t\le 1`, L`\left(t,t^2\right),\ 0\le t\le 2`, false],
    ];
    for (const [a, b, is] of pairs) expect(sameCurve(jsonOf(a), jsonOf(b)), `${a} and ${b}`).toBe(is);
  });
  it("reads a curve drawn in space as a path with three parts", () => {
    const helix = Array.from({ length: 160 }, (_, i) => { const t = (i / 159) * 4 * Math.PI; return [2 * Math.cos(t), 2 * Math.sin(t), t / 4]; });
    const result = readDrawing({ strokes: [helix], unit: [0.02, 0.02, 0.02] });
    if (result.status !== "read") throw new Error(result.issue.message);
    const [best] = result.curves[0]!;
    expect(best!.form).toBe("path");
    expect(best!.error).toBeLessThan(0.02);
    expect(shapeLatex({ json: best!.json } as Parameters<typeof shapeLatex>[0])).toBe(best!.latex);
  });
});
