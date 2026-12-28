import type { AreaValue, FunctionValue, RevolutionValue } from "@/lib/math/area";
import { letterSymbols } from "@/lib/math/area";
import { CompileError, compile } from "@/lib/math/compile";
import { approximate } from "@/lib/math/riemann";
import type { SeriesValue } from "@/lib/math/series";
import type { MathIssue, MathJson, ParseResult } from "@/lib/math/types";
import { substituted } from "@/lib/shape/read";
import type { FigureOf, Parameter, Surface } from "@/lib/notebook/figures";
import { homeCamera } from "@/lib/space/camera";
import { flatten } from "@/lib/space/flatten";
import { revolutionScene, solidScene, surfaceScene, type SpaceScene } from "@/lib/space/space-scene";
import { curvesOf, functionOf, regionBetween, stripRegions, viewOf } from "./area-layers";
import { plotScene } from "./plot-scene";
import { PALETTE, type Scene } from "./scene";
import { sumScene } from "./sum-scene";

/** Figures drawn once, with no controls: for earlier versions and for documents. */

export const staticSum = (figure: FigureOf<"summation">, value: SeriesValue, width: number, height: number): Scene =>
  sumScene({ value, view: figure.view, index: figure.index, shown: figure.shown ?? value.terms.length, width, height });

export function staticArea(figure: FigureOf<"area">, curve: FunctionValue, value: AreaValue | null, width: number, height: number): Scene {
  const f = functionOf(curve);
  const strips = value && figure.method !== "none" ? approximate(f, value.low, value.high, figure.strips, figure.method).strips : [];
  return plotScene({
    curves: curvesOf(f, value),
    regions: value ? [...regionBetween(f, value, strips.length > 0), ...stripRegions(strips)] : [],
    viewport: figure.viewport ?? (value ? viewOf(f, value.low, value.high) : { xMin: -10, xMax: 10, yMin: -7, yMax: 7 }),
    display: { showAxes: true, showGrid: figure.showGrid, showLabels: true, equalScale: false },
    width, height, label: "Region between a curve and the axis",
  });
}

/** The flat region that is turned to make a solid, with one slice marked. */
export function regionScene(value: RevolutionValue, slice: number | null, width: number, height: number): Scene {
  const f = functionOf(value);
  const view = viewOf(f, value.low, value.high);
  const scene = plotScene({
    curves: [{ id: "curve", color: PALETTE.green, plot: { kind: "y-of-x", f } }],
    regions: regionBetween(f, { ...value, crossings: [] }, false).map((r) => ({ ...r, color: PALETTE.green })),
    viewport: view,
    display: { showAxes: true, showGrid: true, showLabels: true, equalScale: false },
    width, height, label: "The flat region that is turned",
  });
  if (slice === null) return scene;
  const y = f(slice);
  const px = ((slice - view.xMin) / (view.xMax - view.xMin)) * width;
  const py = (v: number) => ((view.yMax - v) / (view.yMax - view.yMin)) * height;
  return Number.isFinite(y) ? { ...scene, items: [...scene.items, { kind: "path", lines: [[[px, py(0)], [px, py(y)]]], stroke: PALETTE.ochre, strokeWidth: 3 }] } : scene;
}

/** A function of x and y ready to be plotted, or why it can't be. */
export function readSurface(parsed: ParseResult, parameters: Parameter[]): { status: "done"; f: (x: number, y: number) => number; parameters: string[]; /** The right-hand side, with a value for every other letter. */ json: MathJson } | { status: "issue"; issue: MathIssue } {
  if (parsed.status === "empty") return { status: "issue", issue: { code: "incomplete", message: "Write a function of $x$ and $y$, such as $x^2-y^2$." } };
  if (parsed.status === "issue") return parsed;
  let { json } = parsed;
  // z = … and f(x, y) = … both mean the right-hand side.
  if (Array.isArray(json) && json[0] === "Equal" && json.length === 3) {
    const [, left, right] = json;
    if (left !== "z" && !(Array.isArray(left) && JSON.stringify(left).includes('"x"') && JSON.stringify(left).includes('"y"') && !JSON.stringify(left).includes("Add"))) {
      return { status: "issue", issue: { code: "unsupported", message: "Only surfaces written as $z=$ a function of $x$ and $y$ can be drawn." } };
    }
    json = right!;
  }
  try {
    const names = letterSymbols(json).filter((name) => name !== "x" && name !== "y");
    if (names.includes("z")) return { status: "issue", issue: { code: "unsupported", message: "Only surfaces written as $z=$ a function of $x$ and $y$ can be drawn." } };
    const f = compile(json, ["x", "y", ...names]);
    const values = names.map((name) => parameters.find((p) => p.symbol === name)?.value ?? 1);
    return { status: "done", parameters: names, f: (x, y) => f(x, y, ...values), json: names.reduce((body, name, i) => substituted(body, name, values[i]!), json) };
  } catch (error) {
    if (error instanceof CompileError) return { status: "issue", issue: error.issue };
    throw error;
  }
}

export function spaceOf(figure: FigureOf<"solid"> | FigureOf<"revolution"> | Surface, value: RevolutionValue | ((x: number, y: number) => number) | null): SpaceScene | null {
  if (figure.kind === "solid") return solidScene(figure);
  if (figure.kind === "surface") return typeof value === "function" ? (surfaceScene(figure, value)?.scene ?? null) : null;
  return value && typeof value !== "function" ? revolutionScene(figure, value) : null;
}
export const cameraFor = (figure: { camera: FigureOf<"solid">["camera"] }, space: SpaceScene, width: number, height: number) =>
  figure.camera ?? homeCamera(space.bounds, width / height);
export const staticSpace = (figure: { camera: FigureOf<"solid">["camera"] }, space: SpaceScene, width: number, height: number, label: string): Scene =>
  flatten(space, cameraFor(figure, space, width, height), width, height, label);
