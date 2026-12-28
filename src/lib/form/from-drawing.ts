import { latexOf, significant } from "@/lib/math/formula";
import { argsOf, headOf } from "@/lib/math/mathjson";
import { pathOf } from "@/lib/math/plot";
import type { MathJson } from "@/lib/math/types";
import { figureDefinitions } from "@/lib/notebook/figure-definitions";
import type { Figure, Form } from "@/lib/notebook/figures";
import { niceStep } from "@/lib/shape";
import { pathJson } from "@/lib/shape/paths";
import { rulesOf } from "@/lib/shape/pieces";
import { substituted } from "@/lib/shape/read";
import type { Candidate } from "@/lib/sketch/reconstruct";
import { sideOf } from "./build";
import { isLoop, placesAlong, pointsOf, type FormPath } from "./read";

/** Something with depth that can be made from what was drawn. */
export interface Making {
  id: string;
  name: string;
  hint: string;
  figure: Figure;
}

export const pathLatex = ({ parts, parameter, from, to }: FormPath): string => latexOf(pathJson(parts, parameter, [endOf(from), endOf(to)]));
/** An end of a range, as a share of π if it is one. */
function endOf(v: number): MathJson {
  for (const below of [1, 2, 3, 4, 6]) {
    const share = (Math.abs(v) * below) / Math.PI;
    const top = Math.round(share);
    if (top === 0 || Math.abs(share - top) > 1e-9) continue;
    const above: MathJson = top === 1 ? "Pi" : ["Multiply", top, "Pi"];
    const whole: MathJson = below === 1 ? above : ["Divide", above, below];
    return v < 0 ? ["Negate", whole] : whole;
  }
  return v;
}

/** What was drawn as a path, as far as it was drawn. Null for something with gaps in it, which no path goes through. */
export function pathFrom({ json, drawn, outline }: Pick<Candidate, "json" | "drawn" | "outline">): FormPath | null {
  if (outline?.kind === "round") {
    const { center: [h, k], radii: [a, b] } = outline;
    const wave = (middle: number, r: number, name: string): MathJson => { const w: MathJson = ["Multiply", r, [name, "t"]]; return middle === 0 ? w : ["Add", middle, w]; };
    return { parts: [wave(h, a, "Cos"), wave(k, b, "Sin")], parameter: "t", from: 0, to: 2 * Math.PI };
  }
  const path = pathOf(json);
  if (path) {
    const [from, to] = (path.range ?? [0, 1]).map((end) => (typeof end === "number" ? end : 2 * Math.PI)) as [number, number];
    return { parts: path.parts, parameter: path.parameter, from, to };
  }
  const line = lineFrom({ json, drawn });
  if (!line) return null;
  const { letter, low, high, value } = line;
  const part = substituted(value, letter, "t");
  return { parts: letter === "x" ? ["t", part] : [part, "t"], parameter: "t", from: low, to: high };
}

/** y = f(x) or x = f(y), with where it begins and ends. */
function lineFrom({ json, drawn }: Pick<Candidate, "json" | "drawn">): { letter: "x" | "y"; low: number; high: number; value: MathJson; isOne: boolean } | null {
  const source = drawn?.json ?? json;
  const [left, right] = argsOf(source);
  if (headOf(source) !== "Equal" || (left !== "x" && left !== "y") || right === undefined) return null;
  const letter = left === "y" ? "x" : "y";
  const rules = rulesOf(right, letter);
  if (!rules || rules.some((rule, i) => i > 0 && rule.low !== rules[i - 1]!.high)) return null;
  const [low, high] = [rules[0]!.low, rules.at(-1)!.high];
  if (!Number.isFinite(low) || !Number.isFinite(high)) return null;
  return { letter, low, high, value: rules.length === 1 ? rules[0]!.value : right, isOne: rules.length === 1 };
}

const form = (made: Form["made"], paths: FormPath[], more: Partial<Form> = {}): Form => ({ ...figureDefinitions.form.create(), made, paths: paths.map(pathLatex), ...more });
const MOST_PATHS = 6;

/** Everything that can be made of what was drawn, the most likely first. */
export function makingsFrom(curves: Candidate[]): Making[] {
  const paths = curves.map(pathFrom);
  if (paths.length === 0 || paths.some((p) => p === null || p.parts.length !== 2)) return [];
  const all = paths as FormPath[];
  const dots = all.map((path) => placesAlong(path, 120).map(pointsOf(path)));
  const spanOf = (axis: number) => Math.max(...dots.flat().map((p) => p[axis]!)) - Math.min(...dots.flat().map((p) => p[axis]!));
  const reach = Math.max(spanOf(0), spanOf(1));
  const tall = significant(reach * 0.6, 1);
  const thin = niceStep(reach * 0.03);

  if (all.length > 1) {
    const [areRound, areOpen] = [dots.every(isLoop), !dots.some(isLoop)];
    if ((!areRound && !areOpen) || all.length > MOST_PATHS) return [];
    return [{
      id: "blend", name: areRound ? "Blend into a solid" : "Blend into a surface", hint: areRound ? "Stack the outlines, and go from each to the next" : "Set the curves one above the other, with a surface through them",
      figure: form("blend", all, { height: significant(tall * (all.length - 1), 1) }),
    }];
  }

  const [path, [curve]] = [all[0]!, curves as [Candidate]];
  const outline = curve.outline;
  const isRound = isLoop(dots[0]!);
  const solid = figureDefinitions.solid.create();
  const makings: Making[] = [];
  const turns = (["y", "x"] as const).filter((axis) => sideOf(path, axis) !== 0).map((axis): Making => ({
    id: `revolve-${axis}`, name: `Turn about ${axis}`, hint: isRound ? `Turn the outline about the ${axis}-axis, which leaves a hole` : `Turn the curve about the ${axis}-axis into a solid`, figure: form("revolve", [path], { axis }),
  }));

  if (outline?.kind === "round" && outline.radii[0] === outline.radii[1]) {
    const { center: [h, k], radii: [radius] } = outline;
    const height = significant(radius * 2, 2);
    makings.push(
      { id: "cylinder", name: "Cylinder", hint: "Raise the circle into a cylinder", figure: { ...solid, shape: "cylinder", radius, height, position: [h, k, height / 2] } },
      { id: "sphere", name: "Sphere", hint: "A sphere with this radius", figure: { ...solid, shape: "sphere", radius, position: [h, k, 0] } },
      { id: "cone", name: "Cone", hint: "Raise the circle to a point", figure: { ...solid, shape: "cone", radius, height, position: [h, k, height / 2] } },
    );
  } else if (outline?.kind === "rectangle") {
    const { center: [h, k], width, height: depth, tilt } = outline;
    const height = significant(Math.max(width, depth) * 0.6, 1);
    makings.push({ id: "cuboid", name: "Cuboid", hint: "Raise the rectangle into a box", figure: { ...solid, shape: "cuboid", length: width, width: depth, height, position: [h, k, height / 2], rotation: [0, 0, tilt] } });
  } else if (isRound) {
    makings.push({ id: "extrude", name: "Raise into a solid", hint: "Carry the outline straight up", figure: form("extrude", [path], { height: tall }) });
  }

  const line = lineFrom(curve);
  if (line?.letter === "x" && line.isOne && curve.form === "formula") {
    // The figure for this has slices and an exact volume, which a drawn shape hasn't.
    const { value, low, high } = line;
    makings.push({ id: "revolution", name: "Turn about x", hint: "Turn the region under the curve about the x-axis", figure: { ...figureDefinitions.revolution.create(), expression: latexOf(value), from: latexOf(low), to: latexOf(high) } });
    makings.push(...turns.filter((t) => t.id === "revolve-y"));
  } else makings.push(...turns);
  if (!isRound) makings.push({ id: "extrude", name: "Raise into a surface", hint: "Carry the curve straight up", figure: form("extrude", [path], { height: tall }) });
  makings.push({ id: "tube", name: "Tube", hint: "A round tube along the curve", figure: form("tube", [path], { radius: thin }) });
  return makings;
}

/** A curve drawn in space, as a curve or as a tube. */
export function spaceMakingsFrom(curves: Candidate[]): Making[] {
  const path = curves.length === 1 ? pathFrom(curves[0]!) : null;
  if (!path || path.parts.length !== 3) return [];
  const dots = placesAlong(path, 120).map(pointsOf(path));
  const reach = Math.max(...[0, 1, 2].map((axis) => { const c = dots.map((p) => p[axis]!); return Math.max(...c) - Math.min(...c); }));
  return [
    { id: "curve", name: "Keep as a curve", hint: "A curve in space, as a figure of its own", figure: form("curve", [path]) },
    { id: "tube", name: "Tube", hint: "A round tube along the curve", figure: form("tube", [path], { radius: significant(niceStep(reach * 0.03), 2) }) },
  ];
}
