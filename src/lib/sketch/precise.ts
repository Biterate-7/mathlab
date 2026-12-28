import { compile } from "@/lib/math/compile";
import { add, between, latexOf, less, power, significant, times } from "@/lib/math/formula";
import { argsOf } from "@/lib/math/mathjson";
import type { MathJson } from "@/lib/math/types";
import { niceStep } from "@/lib/shape/types";
import { cornersOfBox, leaningPath, onLeaning, onSides, type Leaning } from "./closed";
import { FAMILIES } from "./models";
import { cornerPath, roundJson, toStep } from "./paths";
import type { Candidate } from "./reconstruct";
import { apart, sizeOf, type Dot } from "./stroke";

/** Pixels between the places a precise drawing can catch on, at least. */
const GRID = 16;
/** Further from the drawing than this, beside its size, it would no longer be what was drawn. */
const TOO_FAR = 0.07;

/** What a curve becomes on round numbers, with how far that has taken it from the drawing. Null if it has none to be put on. */
export function precisely(found: Candidate, unit: Dot, tidied: (values: number[], errorOf: (values: number[]) => number, spare: number) => number[]): Candidate | null {
  const steps = unit.map((u) => niceStep(u * GRID)) as [number, number];
  const on = (v: number, axis: 0 | 1) => toStep(Math.round(v / steps[axis]) * steps[axis], steps[axis]);
  const size = (v: number, axis: 0 | 1 = 0) => Math.max(steps[axis], on(v, axis));
  const made = (json: MathJson, to: (dot: Dot) => Dot, more: Partial<Candidate> = {}): Candidate | null => {
    const from = found.trace.from;
    const pixels = (dot: Dot) => dot.map((v, axis) => v / unit[axis]!);
    const away = from.map((dot) => apart(pixels(dot), pixels(to(dot))));
    const whole = sizeOf(from.map(pixels));
    const error = Math.sqrt(away.reduce((sum, a) => sum + a * a, 0) / away.length) / whole;
    if (!(error < TOO_FAR)) return null;
    return { ...found, json, latex: latexOf(json), drawn: null, error, worst: Math.max(...away) / whole, deviation: error * whole * unit[1]!, isClose: true, trace: { from, to: from.map(to) }, ...more };
  };
  const value = Object.fromEntries(found.parameters.map((p) => [p.symbol, p.value]));

  switch (found.id) {
    case "line":
    case "constant": {
      const [p, q] = [found.trace.to[0]!, found.trace.to.at(-1)!].map((dot) => [on(dot[0]!, 0), on(dot[1]!, 1)] as const) as [readonly [number, number], readonly [number, number]];
      if (p[0] === q[0] && p[1] === q[1]) return null;
      const isUpright = p[0] === q[0];
      const [a, b] = (isUpright ? p[1] < q[1] : p[0] < q[0]) ? [p, q] : [q, p];
      const [letter, name] = isUpright ? ["y", "x"] : ["x", "y"];
      const [along, up] = isUpright ? [1, 0] as const : [0, 1] as const;
      const right = isUpright ? a[0] : through(a, b);
      const only: MathJson = ["Equal", name, ["Which", between(a[along], letter, b[along]), right]];
      const slope = (b[up] - a[up]) / (b[along] - a[along]);
      const line = (dot: Dot): Dot => { const t = Math.min(b[along], Math.max(a[along], dot[along]!)); const v = a[up] + slope * (t - a[along]); return isUpright ? [v, t] : [t, v]; };
      return made(["Equal", name, right], line, {
        drawn: { json: only, latex: latexOf(only) }, name: isUpright ? "Vertical line" : slope === 0 ? "Horizontal line" : "Straight line",
        parameters: slope === 0 ? [{ symbol: "c", value: a[up] }] : [{ symbol: "m", value: significant(slope, 6) }, { symbol: "c", value: significant(a[1] - slope * a[0], 6) }],
      });
    }
    case "quadratic": {
      const isSideways = argsOf(found.json)[0] === "x";
      const [h, k, a] = [on(value.h!, isSideways ? 1 : 0), on(value.k!, isSideways ? 0 : 1), roundish(value.a!)];
      const [letter, name] = isSideways ? ["y", "x"] : ["x", "y"];
      const f = (t: number) => a * (t - h) ** 2 + k;
      return made(["Equal", name, add(times(a, power(less(letter, h), 2)), k)], ([x, y]) => (isSideways ? [f(y!), y!] : [x!, f(x!)]), { parameters: [{ symbol: "a", value: a }, { symbol: "h", value: h }, { symbol: "k", value: k }] });
    }
    case "circle":
    case "ellipse": {
      const center: [number, number] = [on(value.h!, 0), on(value.k!, 1)];
      const radii: [number, number] = found.id === "circle" ? [size(value.r!), size(value.r!)] : [size(value.a!), size(value.b!, 1)];
      const isCircle = radii[0] === radii[1];
      return made(roundJson({ center, radii }), (dot) => onLeaning(dot, { center, radii, tilt: 0 }), {
        id: isCircle ? "circle" : "ellipse", name: isCircle ? "Circle" : "Ellipse", outline: { kind: "round", center, radii },
        parameters: [{ symbol: "h", value: center[0] }, { symbol: "k", value: center[1] }, ...(isCircle ? [{ symbol: "r", value: radii[0] }] : [{ symbol: "a", value: radii[0] }, { symbol: "b", value: radii[1] }])],
      });
    }
    case "ellipse-leaning": {
      const leaning: Leaning = { center: [on(value.h!, 0), on(value.k!, 1)], radii: [size(value.a!), size(value.b!)], tilt: Math.round(value["θ"]! / 5) * 5 };
      return made(pathOf(leaningPath(leaning, unit)), (dot) => onLeaning(dot, leaning), { parameters: [leaning.center[0], leaning.center[1], ...leaning.radii, leaning.tilt].map((v, i) => ({ symbol: "hkabθ"[i]!, value: v })) });
    }
  }

  if (found.outline?.kind === "rectangle") {
    const { center, width, height, tilt } = found.outline;
    const isSquare = width === height;
    if (tilt === 0) {
      // Its corners go on the grid, and not its middle, which may then lie between.
      const [w, h] = [size(width), size(isSquare ? width : height, isSquare ? 0 : 1)];
      const [x, y] = [on(center[0] - w / 2, 0) + w / 2, on(center[1] - h / 2, 1) + h / 2];
      return boxed({ center: [x, y], width: w, height: h, tilt });
    }
    return boxed({ center: [on(center[0], 0), on(center[1], 1)], width: size(width), height: size(height), tilt: Math.round(tilt / 5) * 5 });
  }
  if (found.form === "path" && ["triangle", "four-sided shape", "corners"].includes(found.id)) {
    const [parts, range] = argsOf(found.json) as [MathJson, MathJson];
    const [x, y] = argsOf(parts).map((part) => compile(part, ["t"])) as [(t: number) => number, (t: number) => number];
    const last = Number(argsOf(range)[2]);
    if (!Number.isInteger(last)) return null;
    const corners = Array.from({ length: last + 1 }, (_, i) => [on(x(i), 0), on(y(i), 1)]);
    // Two corners on one place would make another shape of it.
    return corners.some((c, i) => i > 0 && apart(c, corners[i - 1]!) === 0) ? null : cornered(corners);
  }
  const family = FAMILIES.find((f) => f.id === found.id);
  if (!family || argsOf(found.json)[0] !== "y") return null;
  // The same kind of curve again, with as few digits as will still pass for the drawing.
  const { from, to } = found.trace;
  const curve = family.fit({ xs: Float64Array.from(to, (d) => d[0]!), ys: Float64Array.from(to, (d) => d[1]!), weights: new Float64Array(to.length).fill(1) });
  if (!curve) return null;
  const whole = sizeOf(from.map((dot) => dot.map((v, axis) => v / unit[axis]!)));
  const errorOf = (p: number[]) => { const f = curve.f(p); return Math.sqrt(to.reduce((sum, [x, y]) => sum + ((f(x!) - y!) / unit[1]!) ** 2, 0) / to.length) / whole; };
  const values = tidied(found.parameters.map((p) => p.value), errorOf, 0.02);
  const f = curve.f(values);
  return made(["Equal", "y", curve.json(values, "x")], ([x]) => [x!, f(x!)], { parameters: found.parameters.map((p, i) => ({ ...p, value: values[i]! })), drawn: null });

  function boxed(box: Parameters<typeof cornersOfBox>[0]): Candidate | null {
    const corners = cornersOfBox(box);
    return cornered([...corners, corners[0]!], {
      name: box.width === box.height ? "Square" : "Rectangle", outline: { kind: "rectangle", ...box },
      parameters: [...(box.width === box.height ? [{ symbol: "side", value: box.width }] : [{ symbol: "width", value: box.width }, { symbol: "height", value: box.height }]), ...(box.tilt === 0 ? [] : [{ symbol: "turned", value: box.tilt }])],
    });
  }
  function cornered(corners: Dot[], more: Partial<Candidate> = {}): Candidate | null {
    const path = cornerPath(corners, corners, corners.map((_, i) => i), "", unit);
    const pixels = (dot: Dot) => dot.map((v, axis) => v / unit[axis]!);
    return made(pathOf(path), (dot) => onSides(pixels(dot), corners.slice(0, -1).map(pixels)).map((v, axis) => v * unit[axis]!), more);
  }
}

const pathOf = ({ parts, from, to }: { parts: MathJson[]; from: number; to: MathJson }): MathJson => ["Path", ["Tuple", ...parts], ["LessEqual", from, "t", to]];

/** The line through two places, with a slope such as 2/3 left as a fraction. */
function through(a: readonly [number, number], b: readonly [number, number]): MathJson {
  const [rise, run] = [b[1] - a[1], b[0] - a[0]].map((v) => significant(v, 10)) as [number, number];
  const slope = rise / run;
  const [short, start] = [significant(slope, 3), a[1] - slope * a[0]];
  if (Math.abs(short - slope) < 1e-9) return add(times(short, "x"), significant(start, 10));
  let scale = 1;
  while (scale < 1e6 && !(Number.isInteger(significant(rise * scale, 10)) && Number.isInteger(significant(run * scale, 10)))) scale *= 10;
  const [top, bottom] = [Math.round(rise * scale), Math.round(run * scale)];
  const common = divisor(Math.abs(top), Math.abs(bottom));
  return add(["Multiply", ["Divide", top / common, bottom / common], less("x", a[0])], a[1]);
}
const divisor = (a: number, b: number): number => (b === 0 ? a : divisor(b, a % b));

/** Quarters where that is close enough, and otherwise as few digits as say it. */
function roundish(v: number): number {
  const quarters = Math.round(v * 4) / 4;
  return Math.abs(quarters - v) < Math.abs(v) * 0.16 && quarters !== 0 ? quarters : significant(v, 1);
}
