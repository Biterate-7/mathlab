import { complexNumber } from "@/lib/math/argand";
import { compile } from "@/lib/math/compile";
import { add, canWrite, latexOf, significant, times } from "@/lib/math/formula";
import { RELATIONS, argsOf, headOf, someNode } from "@/lib/math/mathjson";
import { definedParameter, pathOf, tupleOf } from "@/lib/math/plot";
import type { MathJson } from "@/lib/math/types";
import { roundJson } from "@/lib/sketch/paths";
import { leastSquares } from "@/lib/sketch/solve";
import { functionShape, type FunctionShape } from "./families";
import { pathJson, pathShape, type PathShape } from "./paths";
import { piecewiseShape } from "./pieces";
import { constantOf, moved } from "./read";
import { slackOf, snapX, snapY, type Control, type Shape, type Window } from "./types";

export type { Control, Place, Shape, Window } from "./types";
export { niceStep, snap } from "./types";

const uses = (json: MathJson, name: string) => someNode(json, (node) => node === name);

/**
 * How a plotted expression can be changed by hand, or null if there is no way
 * that would leave a true equation behind.
 */
export function shapeOf(json: MathJson, window: Window): Shape | null {
  try {
    const shape = read(json, window);
    // Nothing is offered that couldn’t then be written down.
    return shape && canWrite(shape.json) ? shape : null;
  } catch {
    return null;
  }
}

function read(json: MathJson, window: Window): Shape | null {
  const path = pathOf(json);
  if (path) {
    if (path.parts.length !== 2) return null;
    const range = path.range ?? null;
    const [from, to] = range ? range.map((end) => constantOf(end, path.parameter) ?? NaN) as [number, number] : [-10, 10];
    return planePath(pathShape(path.parts, path.parameter, from, to, [window.right - window.left, window.top - window.bottom]), path.parameter, range, from, to);
  }
  const point = pointAt(json);
  if (point) return point;
  const number = complexNumber(json);
  if (number) return complexAt(number.name, ...number.at);
  if (!RELATIONS.has(headOf(json) ?? "")) return uses(json, "y") ? null : functionOf(json, "x", (right) => right);
  if (headOf(json) !== "Equal") return null;
  const [left, right] = argsOf(json) as [MathJson, MathJson];
  const parameter = definedParameter(left);
  if (parameter) return functionOf(right, parameter, (r) => ["Equal", left, r]);
  for (const [name, other] of [[left, right], [right, left]] as const) {
    if (name === "y" && !uses(other, "y")) return functionOf(other, "x", (r) => ["Equal", "y", r]);
    if (name === "x" && !uses(other, "x")) return sideways(functionOf(other, "y", (r) => ["Equal", "x", r]));
  }
  return roundOf(left, right) ?? relation(json);
}

/** The right-hand side of an equation, back in its place. */
function functionOf(right: MathJson, variable: string, placed: (right: MathJson) => MathJson): Shape {
  const wrap = (shape: FunctionShape): Shape => ({
    name: shape.name,
    json: placed(shape.json(variable)),
    controls: (w) => shape.controls(w).filter((c) => Number.isFinite(c.x) && Number.isFinite(c.y)),
    drag(id, to, w) { const next = shape.drag(id, to, w); return next === shape ? this : wrap(next); },
    shift: (dx, dy, w) => wrap(shape.shift(dx, dy, w)),
  });
  return wrap(piecewiseShape(right, variable) ?? functionShape(right, variable));
}

const turned = (w: Window): Window => ({ left: w.bottom, right: w.top, bottom: w.left, top: w.right });
/** x = f(y) is y = f(x) with the axes exchanged. */
function sideways(shape: Shape): Shape {
  return {
    name: shape.name,
    json: shape.json,
    controls: (w) => shape.controls(turned(w)).map((c): Control => ({ ...c, x: c.y, y: c.x, moves: c.moves === "x" ? "y" : c.moves === "y" ? "x" : "both" })),
    drag(id, to, w) { const next = shape.drag(id, { x: to.y, y: to.x }, turned(w)); return next === shape ? this : sideways(next); },
    shift: (dx, dy, w) => sideways(shape.shift(dy, dx, turned(w))),
  };
}

/** A point stays named if it had a name. */
function pointAt(json: MathJson): Shape | null {
  const [left, right] = argsOf(json);
  const isNamed = headOf(json) === "Equal" && typeof left === "string" && right !== undefined;
  const parts = tupleOf(isNamed ? right : json);
  if (parts?.length !== 2) return null;
  const [x, y] = parts.map((part) => constantOf(part)) as [number | null, number | null];
  if (x === null || y === null) return null;
  const make = (px: number, py: number): Shape => ({
    name: "Point",
    json: isNamed ? ["Equal", left, ["Tuple", px, py]] : ["Tuple", px, py],
    controls: () => [{ id: "point", label: typeof left === "string" && isNamed ? left : "Point", x: px, y: py, moves: "both" }],
    drag: (_, to, w) => make(snapX(to.x, w), snapY(to.y, w)),
    shift: (dx, dy, w) => make(snapX(px + dx, w), snapY(py + dy, w)),
  });
  return make(x, y);
}

/** A complex number, which stays one when it is moved onto an axis: 3 + 0i is still a point, and 3 would be a line. */
function complexAt(name: string | null, re: number, im: number): Shape {
  const imaginary: MathJson = im === 0 ? ["Multiply", 0, "i"] : times(im, "i");
  const number = im === 0 ? ["Add", re, imaginary] : add(re, imaginary);
  return {
    name: "Complex number",
    json: name === null ? number : ["Equal", name, number],
    controls: () => [{ id: "point", label: name ?? "Complex number", x: re, y: im, moves: "both" }],
    drag: (_, to, w) => complexAt(name, snapX(to.x, w), snapY(to.y, w)),
    shift: (dx, dy, w) => complexAt(name, snapX(re + dx, w), snapY(im + dy, w)),
  };
}

/** Circles and upright ellipses, whichever way their equation is written. */
function roundOf(left: MathJson, right: MathJson): Shape | null {
  const [l, r] = [compile(left, ["x", "y"]), compile(right, ["x", "y"])];
  const f = (x: number, y: number) => l(x, y) - r(x, y);
  const places = [[0.31, 0.72], [-1.13, 0.44], [0.87, -1.21], [-0.58, -0.93], [1.64, 1.17], [-1.71, 1.53], [0.12, 1.94], [1.38, -0.27]] as const;
  // A x² + B y² + C x + D y + E, found from its values and then checked against others.
  const found = leastSquares([places.map(([x]) => x * x), places.map(([, y]) => y * y), places.map(([x]) => x), places.map(([, y]) => y), places.map(() => 1)], places.map(([x, y]) => f(x, y)), places.map(() => 1));
  if (!found) return null;
  const [a, b, c, d, e] = found as [number, number, number, number, number];
  const size = Math.max(...found.map(Math.abs));
  for (const [x, y] of [[2.3, -1.9], [-2.7, 3.1], [4.1, 0.6], [0.05, -3.7], ...places] as const) {
    if (!(Math.abs(a * x * x + b * y * y + c * x + d * y + e - f(x, y)) < size * 1e-7)) return null;
  }
  if (!(a * b > size * size * 1e-12)) return null;
  const [h, k] = [-c / (2 * a), -d / (2 * b)];
  const level = a * h * h + b * k * k - e;
  if (!(level / a > 0)) return null;
  const nice = (v: number) => { const n = significant(v, 10); return Math.abs(n) < 1e-9 ? 0 : n; };
  return round(nice(h), nice(k), nice(Math.sqrt(level / a)), nice(Math.sqrt(level / b)), Math.abs(a - b) < size * 1e-9);
}
function round(h: number, k: number, rx: number, ry: number, isCircle: boolean): Shape {
  return {
    name: isCircle ? "Circle" : "Ellipse",
    json: roundJson({ center: [h, k], radii: isCircle ? [rx, rx] : [rx, ry] }),
    controls: () => [
      { id: "centre", label: "Centre", x: h, y: k, moves: "both" },
      { id: "right", label: isCircle ? "Radius" : "Width", x: h + rx, y: k, moves: "x" },
      ...(isCircle ? [] : [{ id: "top", label: "Height", x: h, y: k + ry, moves: "y" as const }]),
    ],
    drag(id, to, w) {
      if (id === "centre") return round(snapX(to.x, w), snapY(to.y, w), rx, ry, isCircle);
      const least = slackOf(w) * 100;
      if (id === "right") { const r = significant(Math.max(least, Math.abs(snapX(to.x, w) - h)), 10); return round(h, k, r, isCircle ? r : ry, isCircle); }
      return round(h, k, rx, significant(Math.max(least, Math.abs(snapY(to.y, w) - k)), 10), isCircle);
    },
    shift: (dx, dy, w) => round(snapX(h + dx, w), snapY(k + dy, w), rx, ry, isCircle),
  };
}

/** Any other equation in x and y can only be moved as a whole, by taking the movement away from x and y wherever they are. */
function relation(json: MathJson, x = 0, y = 0): Shape {
  return {
    name: "Curve",
    json: moved(moved(json, "x", x), "y", y),
    controls: () => [],
    drag() { return this; },
    shift: (dx, dy, w) => relation(json, snapX(x + dx, w), snapY(y + dy, w)),
  };
}

function planePath(path: PathShape, parameter: string, range: [MathJson, MathJson] | null, from: number, to: number): Shape {
  const spans = (w: Window) => [w.right - w.left, w.top - w.bottom];
  const wrap = (next: PathShape) => planePath(next, parameter, range, from, to);
  const samples = () => Array.from({ length: 121 }, (_, i) => path.at(from + ((to - from) * i) / 120)).filter((p) => p.every(Number.isFinite));
  const box = () => {
    const all = samples();
    const [xs, ys] = [all.map((p) => p[0]!), all.map((p) => p[1]!)];
    return { left: Math.min(...xs), right: Math.max(...xs), bottom: Math.min(...ys), top: Math.max(...ys) };
  };
  return {
    name: path.name,
    json: pathJson(path.parts, parameter, range),
    controls() {
      const b = box();
      const corner: Control = { id: "size", label: "Size", x: b.right, y: b.top, moves: "both" };
      return [...path.points.map((p): Control => ({ id: p.id, label: p.label, x: p.at[0]!, y: p.at[1]!, moves: p.axis === undefined ? "both" : p.axis === 0 ? "x" : "y" })), corner];
    },
    drag(id, to2, w) {
      if (id !== "size") { const next = path.drag(id, [to2.x, to2.y], spans(w)); return next === path ? this : wrap(next); }
      const b = box();
      const [cx, cy] = [(b.left + b.right) / 2, (b.bottom + b.top) / 2];
      const [px, py] = spans(w) as [number, number];
      const reach = (x: number, y: number) => Math.hypot((x - cx) / px, (y - cy) / py);
      const by = reach(to2.x, to2.y) / reach(b.right, b.top);
      return by > 0.02 && Number.isFinite(by) ? wrap(path.scale(by)) : this;
    },
    shift: (dx, dy, w) => wrap(path.shift([dx, dy], spans(w))),
  };
}

/** The LaTeX of a shape. It always reads back as the curve that is drawn. */
export const shapeLatex = (shape: Shape): string => latexOf(shape.json);
