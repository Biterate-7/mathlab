import type { Measured, RevolutionValue } from "@/lib/math/area";
import { approximate } from "@/lib/math/riemann";
import type { MathIssue, MathOperation, MathRequests } from "@/lib/math/types";
import { equationOf } from "@/lib/math/solids";
import { sumLatex } from "@/lib/notebook/figure-definitions";
import type { Figure } from "@/lib/notebook/figures";
import { sliceAt, surfaceScene, type SpaceScene } from "@/lib/space/space-scene";
import { unsuitedTo } from "@/lib/form/read";
import { equationOf as shapeEquation, onlyNames, pathName } from "@/lib/form/equation";
import { formScene } from "@/lib/space/form-scene";
import { functionOf } from "./area-layers";
import { readSurface, regionScene, spaceOf, staticArea, staticSpace, staticSum } from "./figure-scenes";
import { label, type Scene } from "./scene";
import { placementNote } from "./whole";

/**
 * A figure with its mathematics worked out, apart from any interface. Earlier
 * versions and documents draw from it.
 */
export interface FigureFact {
  name: string;
  latex: string;
}
/** Turns a figure with depth into a flat picture. */
export type DrawSpace = typeof staticSpace;
export interface WorkedFigure {
  /** Null when there is nothing that can be drawn. */
  draw: ((width: number, height: number, drawSpace?: DrawSpace) => Scene[]) | null;
  /** For figures with depth: what a 3D engine can draw. */
  space: SpaceScene | null;
  facts: FigureFact[];
  /** Sentences with maths between $ signs. */
  notes: string[];
  issue: MathIssue | null;
}
export type Calculate = <K extends MathOperation>(operation: K, input: MathRequests[K]["input"]) => Promise<MathRequests[K]["output"]>;

const NOTHING: WorkedFigure = { draw: null, space: null, facts: [], notes: [], issue: null };
const failed = (issue: MathIssue, draw: WorkedFigure["draw"] = null): WorkedFigure => ({ ...NOTHING, issue, draw });
const written = (m: Pick<Measured, "latex" | "exact" | "decimal">, before: string) =>
  `${before}${m.exact ? "=" : "\\approx "}${m.latex}${m.decimal ? `\\approx ${m.decimal}` : ""}`;
const noted = (note: string | null) => (note === null ? [] : [note]);
const given = (parameters: { symbol: string; value: number }[]) => parameters.map(({ symbol, value }) => ({ symbol, value }));

export async function workOut(figure: Figure, calculate: Calculate): Promise<WorkedFigure> {
  switch (figure.kind) {
    case "summation": {
      const { term, index, from, to, infinite } = figure;
      const result = await calculate("series", { term, index, from, to, infinite });
      if (result.status === "issue") return failed(result.issue);
      const { value } = result;
      const { terms, partial, total, closedForm, convergence } = value;
      const shown = Math.min(figure.shown ?? terms.length, terms.length);
      const last = terms.at(-1)!.k;
      const facts: FigureFact[] = [{ name: infinite ? "Sum of the terms drawn" : "Total", latex: written(total, sumLatex(figure, last)) }];
      if (shown < terms.length) facts.push({ name: "Added so far", latex: shown === 0 ? "0" : written({ ...partial[shown - 1]!, decimal: null }, sumLatex(figure, terms[shown - 1]!.k)) });
      if (closedForm && !infinite) facts.push({ name: "For any upper limit", latex: `${sumLatex(figure, closedForm.letter)}=${closedForm.latex}` });
      if (convergence?.limit) facts.push({ name: "Sum of the series", latex: `${sumLatex(figure)}=${convergence.limit.latex}\\approx ${Number(convergence.limit.value.toPrecision(8))}` });
      const verdict = convergence && { converges: "The series converges.", diverges: "The series diverges.", oscillates: "The series oscillates.", unknown: "Whether the series converges isn’t settled here." }[convergence.verdict];
      return {
        ...NOTHING, facts,
        draw: (w, h) => [staticSum(figure, value, w, h)],
        notes: convergence ? [`${verdict} ${convergence.reason}`] : [],
      };
    }
    case "area": {
      const { expression, from, to } = figure;
      const result = await calculate("area", { expression, from, to, parameters: given(figure.parameters) });
      if (result.status === "issue") {
        const { curve } = result;
        return failed(result.issue, curve && ((w, h) => [staticArea(figure, curve, null, w, h)]));
      }
      const { value } = result;
      const facts: FigureFact[] = [{ name: "Integral", latex: written(value.signed, value.integral) }];
      const differ = Math.abs(value.signed.value - value.geometric.value) > 1e-9 * (1 + value.geometric.value);
      if (differ) facts.push({ name: "Total area", latex: written(value.geometric, "A") });
      if (figure.method !== "none") {
        const chosen = approximate(functionOf(value), value.low, value.high, figure.strips, figure.method);
        const name = { left: "left rectangles", right: "right rectangles", midpoint: "midpoint rectangles", trapezium: "trapeziums" }[figure.method];
        const off = label(Math.abs(chosen.sum - value.signed.value), 3).replace("−", "-");
        facts.push({ name: `${figure.strips} ${name}`, latex: chosen.gap === null ? `\\approx ${Number(chosen.sum.toPrecision(8))}\\quad\\text{(off by ${off})}` : "\\text{undefined}" });
      }
      return {
        ...NOTHING, facts,
        draw: (w, h) => [staticArea(figure, value, value, w, h)],
        notes: [...(differ ? ["The integral counts area below the axis as negative. The total area counts all of it as positive."] : []), ...value.notes],
      };
    }
    case "solid": {
      const { shape, radius, height, width, length, section } = figure;
      const result = await calculate("solid", { shape, radius, height, width, length, section });
      if (result.status === "issue") return failed(result.issue);
      const { measurements, section: cut } = result.value;
      const space = spaceOf(figure, null)!;
      const equation = equationOf(figure);
      return {
        ...NOTHING, space,
        draw: (w, h, drawSpace = staticSpace) => [drawSpace(figure, space, w, h, `A ${shape}`)],
        facts: [
          ...measurements.map((m) => ({ name: m.name, latex: written(m, `${m.symbol}=${m.formula}`) })),
          ...(equation ? [{ name: "Equation", latex: equation }] : []),
          ...(cut ? [{ name: `${cut.shape} cut ${label(cut.height)} above the base`, latex: written(cut, `A=${cut.formula}`) }] : []),
        ],
      };
    }
    case "revolution": {
      const { expression, from, to, axis } = figure;
      const result = await calculate("revolution", { expression, from, to, axis, parameters: given(figure.parameters) });
      if (result.status === "issue") return failed(result.issue);
      const { value } = result;
      const space = spaceOf(figure, value)!;
      return {
        ...NOTHING, space,
        draw: (w, h, drawSpace = staticSpace) => revolutionScenes(value, sliceAt(figure, value.low, value.high), w, h, (width, height) => drawSpace(figure, space, width, height, `Solid made by turning a region about the ${axis}-axis`)),
        facts: [{ name: "Volume", latex: written(value.volume, `V=${value.integral}`) }, { name: "Area of the region", latex: written(value.region, "A") }],
        notes: [value.method, ...noted(placementNote(figure.placement, { isTurnedUp: true })), ...(figure.angle < 360 ? [`The volume is for the whole turn. ${Math.round(figure.angle)}° of it is drawn.`] : [])],
      };
    }
    case "surface": {
      const read = readSurface(await calculate("parse", { latex: figure.expression }), figure.parameters);
      if (read.status === "issue") return failed(read.issue);
      const drawn = surfaceScene(figure, read.f);
      if (!drawn) return failed({ code: "undefined-value", message: "The function has no values in this range." });
      const { low, high, stretch, cropped } = drawn.facts;
      return {
        ...NOTHING, space: drawn.scene,
        draw: (w, h, drawSpace = staticSpace) => [drawSpace(figure, drawn.scene, w, h, "A surface")],
        notes: [
          ...noted(placementNote(figure.placement, { stretch })),
          `Heights sampled here run from ${label(low)} to ${label(high)}.`,
          ...(cropped ? ["Much taller parts are cut off."] : []),
          ...(stretch === 1 ? [] : [`Heights are drawn at ${label(stretch)} times their size.`]),
        ],
      };
    }
    case "form": {
      const result = await calculate("paths", { latex: figure.paths });
      if (result.status === "issue") return failed(result.issue);
      const unsuited = unsuitedTo(figure.made, result.value);
      if (unsuited) return failed(unsuited);
      const { scene, built } = formScene(figure, result.value);
      const equation = shapeEquation(figure, result.value);
      return {
        ...NOTHING, space: scene,
        draw: (w, h, drawSpace = staticSpace) => [drawSpace(figure, scene, w, h, "A drawn shape")],
        facts: [{ name: "Equation", latex: equation.latex }, ...(onlyNames(figure, result.value) ? figure.paths.map((latex, i) => ({ name: pathName(figure.made, i, figure.paths.length), latex })) : []), ...built.measures.map((m) => ({ name: m.name, latex: `${m.symbol}\\approx ${Number(m.value.toPrecision(6))}` }))],
        notes: [...noted(placementNote(figure.placement, { isTurnedUp: figure.made === "revolve" })), ...(equation.where ? [equation.where] : []), ...(built.note ? [built.note] : [])],
      };
    }
  }
}

/** The flat region and the solid it makes, side by side. */
function revolutionScenes(value: RevolutionValue, slice: number | null, width: number, height: number, solid: (w: number, h: number) => Scene): Scene[] {
  const flat = Math.round(width * 0.4);
  return [regionScene(value, slice, flat, height), solid(width - flat, height)];
}
