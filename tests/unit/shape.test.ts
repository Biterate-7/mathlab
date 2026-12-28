import { describe, expect, it } from "vitest";
import { parseExpression } from "@/lib/math/evaluate";
import { createPlot, type Plot } from "@/lib/math/plot";
import type { MathJson } from "@/lib/math/types";
import { shapeLatex, shapeOf, snap, type Shape, type Window } from "@/lib/shape";

const VIEW: Window = { left: -10, right: 10, bottom: -7.5, top: 7.5 };
const L = String.raw;

const parse = (latex: string): MathJson => {
  const result = parseExpression({ latex });
  if (result.status !== "parsed") throw new Error(`${latex}: ${JSON.stringify(result)}`);
  return result.json;
};
const plotOf = (json: MathJson): Plot => {
  const result = createPlot(json);
  if (result.status !== "plot") throw new Error(result.issue.message);
  return result.plot;
};
const shape = (latex: string): Shape => {
  const found = shapeOf(parse(latex), VIEW);
  if (!found) throw new Error(`No shape for ${latex}`);
  return found;
};
/** How far a place is from a plot, in units of the graph. */
function away(plot: Plot, x: number, y: number): number {
  switch (plot.kind) {
    case "y-of-x": return Math.abs(plot.f(x) - y);
    case "x-of-y": return Math.abs(plot.f(y) - x);
    case "implicit": return Math.abs(plot.f(x, y));
    case "point": return Math.hypot(plot.x - x, plot.y - y);
    case "parametric": {
      let least = Infinity;
      for (let i = 0; i <= 4000; i += 1) { const t = plot.from + ((plot.to - plot.from) * i) / 4000; least = Math.min(least, Math.hypot(plot.x(t) - x, plot.y(t) - y)); }
      return least;
    }
  }
}
/** What is drawn and what the equation says are the same curve. */
function expectSame(s: Shape) {
  const [drawn, written] = [plotOf(s.json), plotOf(parse(shapeLatex(s)))];
  expect(written.kind).toBe(drawn.kind);
  for (let i = -20; i <= 20; i += 1) {
    const v = i * 0.47 + 0.013;
    const pairs: [number, number][] =
      drawn.kind === "parametric" && written.kind === "parametric" ? [[drawn.x((v + 10) / 20), written.x((v + 10) / 20)], [drawn.y((v + 10) / 20), written.y((v + 10) / 20)], [drawn.to, written.to]]
      : drawn.kind === "implicit" && written.kind === "implicit" ? [[drawn.f(v, v / 2), written.f(v, v / 2)]]
      : drawn.kind === "point" && written.kind === "point" ? [[drawn.x, written.x], [drawn.y, written.y]]
      : "f" in drawn && "f" in written ? [[(drawn.f as (x: number) => number)(v), (written.f as (x: number) => number)(v)]] : [];
    for (const [a, b] of pairs) if (Number.isNaN(a)) expect(b).toBeNaN(); else if (Number.isFinite(a)) expect(Math.abs(a - b)).toBeLessThanOrEqual(1e-6 * Math.max(1, Math.abs(a)));
  }
}

const EVERYTHING: [latex: string, name: string, controls: string[]][] = [
  ["y=2", "Level line", ["Height"]],
  ["y=0.5x+1", "Line", ["Point 1", "Point 2"]],
  ["y=x^2", "Parabola", ["Vertex", "Width"]],
  ["x^2-4x+3", "Parabola", ["Vertex", "Width"]],
  [L`f(x)=-\frac{1}{2}\left(x-1\right)^2+3`, "Parabola", ["Vertex", "Width"]],
  ["y=x(x-2)", "Parabola", ["Vertex", "Width"]],
  [L`y=\frac{x^3}{4}-2x`, "Cubic", ["Point 1", "Point 2", "Point 3", "Point 4"]],
  ["y=0.05x^4-x^2+1", "Quartic", ["Point 1", "Point 2", "Point 3", "Point 4", "Point 5"]],
  [L`y=2\sin(3x-1)+1`, "Wave", ["Crest", "Period", "Midline"]],
  [L`y=-1.5\cos(x)`, "Wave", ["Crest", "Period", "Midline"]],
  ["y=e^x", "Exponential", ["Point 1", "Point 2", "Asymptote"]],
  ["y=3e^{-0.5x}-2", "Exponential", ["Point 1", "Point 2", "Asymptote"]],
  [L`y=2\ln(x+3)-1`, "Logarithm", ["Point 1", "Point 2", "Asymptote"]],
  [L`y=\left|2x-1\right|-3`, "Absolute value", ["Corner", "Steepness"]],
  [L`y=\sqrt{x+4}`, "Square root", ["Start", "Steepness"]],
  [L`y=\sqrt{4-x}`, "Square root", ["Start", "Steepness"]],
  [L`y=\frac{1}{x}`, "Reciprocal", ["Centre", "Steepness"]],
  [L`y=\frac{2}{x-3}+1`, "Reciprocal", ["Centre", "Steepness"]],
  ["y=4e^{-x^2}", "Bell curve", ["Peak", "Width", "Base"]],
  [L`y=x\sin(x)`, "Curve", ["Move", "Stretch"]],
  [L`y=\frac{x^2-1}{x^2+1}`, "Curve", ["Move", "Stretch"]],
  [L`x=0.5y^2-3`, "Parabola", ["Vertex", "Width"]],
  ["x=2", "Level line", ["Height"]],
  ["x^2+y^2=9", "Circle", ["Centre", "Radius"]],
  [L`\frac{(x-1)^2}{16}+\frac{y^2}{4}=1`, "Ellipse", ["Centre", "Width", "Height"]],
  ["(2, 3)", "Point", ["Point"]],
  ["A=(2, 3)", "Point", ["A"]],
  [L`y=\begin{cases}x^2 & -2\le x\le 2\end{cases}`, "Parabola", ["Vertex", "Width", "Start", "End"]],
  [L`y=\begin{cases}x+3 & -5\le x<-1\\ -x+1 & -1\le x\le 3\end{cases}`, "Straight pieces", ["Start", "Corner", "End"]],
  [L`y=\begin{cases}x^2 & x<1\\ 2 & x\ge 1\end{cases}`, "2 pieces", ["Vertex", "Width", "Boundary", "Height"]],
  [L`\left(3\cos t,\ 2\sin t\right),\ 0\le t\le 2\pi`, "Closed curve", ["Curve point", "Curve point", "Curve point", "Size"]],
  [L`\left(t^2,\ t\right),\ -2\le t\le 2`, "Smooth path", ["Start", "Curve point", "End", "Size"]],
  [L`\left(t\cos t,\ t\sin t\right),\ 0\le t\le 6`, "Path", ["Size in x", "Size in y", "Size"]],
  [L`\left(\begin{cases}2t & 0\le t<1\\ 2 & 1\le t\le 2\end{cases},\ \begin{cases}0 & 0\le t<1\\ 3(t-1) & 1\le t\le 2\end{cases}\right),\ 0\le t\le 2`, "Straight pieces", ["Corner", "Corner", "Corner", "Size"]],
];
/** Handles that stand beside their curve and not on it. */
const BESIDE = new Set(["Asymptote", "Midline", "Centre", "Base", "Size"]);
/** The curve jumps here, so the place itself belongs to the piece on its right. */
const onCurve = (label: string, x: number) => (label === "Boundary" ? x - 1e-9 : x);

describe("what can be moved", () => {
  it.each(EVERYTHING)("%s is a %s", (latex, name, labels) => {
    const s = shape(latex);
    expect(s.name).toBe(name);
    const controls = s.controls(VIEW);
    expect(controls.map((c) => c.label)).toEqual(labels);
    expectSame(s);
    const plot = plotOf(parse(latex));
    for (const c of controls) {
      if (!BESIDE.has(c.label)) expect(away(plot, onCurve(c.label, c.x), c.y), `${c.label} at ${c.x}, ${c.y}`).toBeLessThan(0.02);
      if (!["Asymptote", "Base", "Size"].includes(c.label)) expect(c.x >= VIEW.left && c.x <= VIEW.right).toBe(true);
    }
  });

  it.each(EVERYTHING)("%s goes where it is dragged, and its equation goes with it", (latex) => {
    const start = shape(latex);
    for (const control of start.controls(VIEW)) {
      let isMoved = false;
      for (const [dx, dy] of [[0.6, 0.9], [-0.7, 0.4], [0.3, -0.8]] as const) {
        const to = { x: snap(control.x + (control.moves === "y" ? 0 : dx), 20), y: snap(control.y + (control.moves === "x" ? 0 : dy), 15) };
        const next = start.drag(control.id, to, VIEW);
        // Some places can’t be reached, such as the level a curve only settles towards. Then nothing changes.
        if (next === start) continue;
        isMoved = true;
        expect(next.name).toBe(start.name);
        expectSame(next);
        // The hand still has hold of the same thing, and it is where the hand is.
        const held = next.controls(VIEW).find((c) => c.id === control.id);
        if (BESIDE.has(control.label) && control.label !== "Centre") continue;
        const plot = plotOf(next.json);
        if (plot.kind === "y-of-x" && !Number.isFinite(plot.f(to.x))) continue;
        // A piece stops at its boundary, and the hand went beyond it.
        if (start.name === "2 pieces" && control.x < 1 && to.x >= 1) continue;
        if (control.label !== "Centre" && control.moves === "both") expect(away(plot, to.x, to.y), `${latex}: ${control.label} to ${to.x}, ${to.y} gave ${shapeLatex(next)}`).toBeLessThan(plot.kind === "implicit" ? 0.2 : 0.09);
        if (held && control.label !== "Move") expect(Math.hypot(control.moves === "y" ? 0 : held.x - to.x, control.moves === "x" ? 0 : held.y - to.y), `${latex}: ${control.label}`).toBeLessThan(0.09);
      }
      expect(isMoved, control.label).toBe(true);
    }
  });

  it.each(EVERYTHING)("%s can be moved as a whole", (latex) => {
    const start = shape(latex);
    const [before, next] = [plotOf(start.json), start.shift(1, -2, VIEW)];
    expectSame(next);
    const after = plotOf(next.json);
    expect(after.kind).toBe(before.kind);
    if (before.kind === "y-of-x" && after.kind === "y-of-x") for (const x of [-3.3, -1.2, 0.4, 2.6]) if (Number.isFinite(before.f(x))) expect(Math.abs(after.f(x + 1) - (before.f(x) - 2))).toBeLessThan(0.08);
    if (before.kind === "x-of-y" && after.kind === "x-of-y") for (const y of [-3.3, 0.4]) expect(after.f(y - 2)).toBeCloseTo(before.f(y) + 1, 2);
    if (before.kind === "implicit" && after.kind === "implicit") for (const [x, y] of [[1.2, 0.3], [-2, 1]] as const) expect(Math.sign(after.f(x + 1, y - 2))).toBe(Math.sign(before.f(x, y)));
  });
});

describe("equations stay the ones people know", () => {
  const drag = (latex: string, label: string, x: number, y: number) => {
    const s = shape(latex);
    return shapeLatex(s.drag(s.controls(VIEW).find((c) => c.label === label)!.id, { x, y }, VIEW));
  };
  it("widens, moves and turns over a parabola", () => {
    const s = shape("y=x^2");
    const width = s.controls(VIEW).find((c) => c.label === "Width")!;
    expect(shapeLatex(s.drag("width", { x: width.x, y: width.y / 2 }, VIEW))).toBe("y=0.5x^{2}");
    expect(drag("y=x^2", "Vertex", 2, -1)).toBe("y=\\left(x-2\\right)^{2}-1");
    expect(drag("y=x^2", "Width", 2, -4)).toBe("y=-x^{2}");
  });
  it("keeps names, cosines and brackets as they were written", () => {
    expect(drag("f(x)=x^2", "Vertex", 1, 0)).toBe("f\\left(x\\right)=\\left(x-1\\right)^{2}");
    expect(drag(L`y=\cos(x)`, "Midline", 0, 2)).toBe("y=\\cos\\left(x\\right)+2");
    expect(shapeLatex(shape(L`y=x\sin(x)`).shift(2, 0, VIEW))).toBe("y=\\left(x-2\\right)\\sin\\left(x-2\\right)");
    // Moved again, the same number changes.
    expect(shapeLatex(shape(L`y=\left(x-2\right)\sin\left(x-2\right)`).shift(-1, 3, VIEW))).toBe("y=\\left(x-1\\right)\\sin\\left(x-1\\right)+3");
  });
  it("raises and stretches a wave", () => {
    const s = shape(L`y=\sin(x)`);
    const crest = s.controls(VIEW)[0]!;
    expect(shapeLatex(s.drag("crest", { x: crest.x, y: 3 }, VIEW))).toBe("y=3\\sin\\left(x\\right)");
    const slower = plotOf(s.drag("period", { x: crest.x + 4 * Math.PI, y: 1 }, VIEW).json);
    if (slower.kind !== "y-of-x") throw new Error();
    expect(slower.f(crest.x)).toBeCloseTo(1, 2);
    expect(slower.f(crest.x + 2 * Math.PI)).toBeCloseTo(-1, 2);
  });
  it("changes the radius of a circle", () => {
    expect(drag("x^2+y^2=9", "Radius", 4, 0)).toBe("x^{2}+y^{2}=16");
    expect(drag("x^2+y^2=9", "Centre", 1, 2)).toBe("\\left(x-1\\right)^{2}+\\left(y-2\\right)^{2}=9");
  });
  it("moves the end of a curve along it", () => {
    expect(drag(L`y=\begin{cases}x^2 & -2\le x\le 2\end{cases}`, "End", 1, 5)).toBe("y=\\begin{cases}x^{2} & -2\\le x\\le 1\\end{cases}");
    // A shared boundary moves for both.
    expect(drag(L`y=\begin{cases}x^2 & x<1\\ 2 & x\ge 1\end{cases}`, "Boundary", 0.5, 0)).toBe("y=\\begin{cases}x^{2} & x<0.5\\\\ 2 & x\\ge 0.5\\end{cases}");
  });
});

describe("what can’t be moved honestly isn’t", () => {
  it.each([L`y>x`, L`\left(t,t,t\right)`, "y=1/0"])("%s", (latex) => {
    const result = parseExpression({ latex });
    if (result.status === "parsed") expect(shapeOf(result.json, VIEW)?.controls(VIEW) ?? []).toEqual([]);
  });
  it("won’t take a curve through itself", () => {
    const line = shape("y=x");
    const [a, b] = line.controls(VIEW);
    const next = line.drag(a!.id, { x: b!.x + 5, y: 0 }, VIEW);
    const plot = plotOf(next.json);
    if (plot.kind !== "y-of-x") throw new Error();
    expect(Number.isFinite(plot.f(1))).toBe(true);
    // Growth can’t cross the level it settles towards.
    const growth = shape("y=e^x");
    expect(growth.drag("p0", { x: 0, y: -2 }, VIEW)).toBe(growth);
  });
});
