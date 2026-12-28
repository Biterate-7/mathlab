import type { Measured, RevolutionValue } from "@/lib/math/area";
import { SUM_METHODS, approximate } from "@/lib/math/riemann";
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
 * A figure with its mathematics worked out, apart from any interface. Commands
 * report from it, and earlier versions and documents draw from it.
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
  /** The same findings in full, for commands. */
  data: Record<string, unknown>;
}
export type Calculate = <K extends MathOperation>(operation: K, input: MathRequests[K]["input"]) => Promise<MathRequests[K]["output"]>;

const NOTHING: WorkedFigure = { draw: null, space: null, facts: [], notes: [], issue: null, data: {} };
const failed = (issue: MathIssue, draw: WorkedFigure["draw"] = null): WorkedFigure => ({ ...NOTHING, issue, draw, data: { problem: issue.message } });
const written = (m: Pick<Measured, "latex" | "exact" | "decimal">, before: string) =>
  `${before}${m.exact ? "=" : "\\approx "}${m.latex}${m.decimal ? `\\approx ${m.decimal}` : ""}`;
const noted = (note: string | null) => (note === null ? [] : [note]);
const told = (m: Measured) => ({ latex: m.latex, value: m.value, exact: m.exact, check: `${m.check.status}: ${m.check.how}` });
const given = (parameters: { symbol: string; value: number }[]) => parameters.map(({ symbol, value }) => ({ symbol, value }));

export async function workOut(figure: Figure, calculate: Calculate): Promise<WorkedFigure> {
  switch (figure.kind) {
    case "summation": {
      const { term, index, from, to, infinite } = figure;
      const result = await calculate("series", { term, index, from, to, infinite });
      if (result.status === "issue") return failed(result.issue);
      const { value } = result;
      const { terms, partial, total, closedForm, convergence, arrangement } = value;
      const shown = Math.min(figure.shown ?? terms.length, terms.length);
      const last = terms.at(-1)!.k;
      const facts: FigureFact[] = [{ name: infinite ? "Sum of the terms drawn" : "Total", latex: written(total, sumLatex(figure, last)) }];
      if (shown < terms.length) facts.push({ name: "Added so far", latex: shown === 0 ? "0" : written({ ...partial[shown - 1]!, decimal: null }, sumLatex(figure, terms[shown - 1]!.k)) });
      if (closedForm && !infinite) facts.push({ name: "For any upper limit", latex: `${sumLatex(figure, closedForm.letter)}=${closedForm.latex}` });
      if (convergence?.limit) facts.push({ name: "Sum of the series", latex: `${sumLatex(figure)}=${convergence.limit.latex}\\approx ${Number(convergence.limit.value.toPrecision(8))}` });
      const verdict = convergence && { converges: "The series converges.", diverges: "The series diverges.", oscillates: "The series oscillates.", unknown: "Whether the series converges isn’t settled here." }[convergence.verdict];
      const sample = terms.length > 12 ? [...terms.keys()].filter((i) => i < 8 || i >= terms.length - 3) : [...terms.keys()];
      return {
        ...NOTHING, facts,
        draw: (w, h) => [staticSum(figure, value, w, h)],
        notes: convergence ? [`${verdict} ${convergence.reason}`] : [],
        data: {
          terms: sample.map((i) => ({ [index]: terms[i]!.k, term: terms[i]!.latex, partial_sum: partial[i]!.latex })),
          number_of_terms: terms.length, terms_added_so_far: shown,
          [infinite ? "sum_of_the_terms_drawn_only" : "total"]: total.latex,
          total_is_exact: total.exact,
          ...(closedForm ? { formula_for_any_upper_limit: `${closedForm.latex} (letter ${closedForm.letter}, proved)` } : {}),
          ...(convergence ? { convergence: { verdict: convergence.verdict, settled_by: convergence.test, reason: convergence.reason, sum_of_the_series: convergence.limit?.latex ?? null } } : {}),
          shapes_available: arrangement !== null,
        },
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
      const f = functionOf(value);
      const facts: FigureFact[] = [{ name: "Integral", latex: written(value.signed, value.integral) }];
      const differ = Math.abs(value.signed.value - value.geometric.value) > 1e-9 * (1 + value.geometric.value);
      if (differ) facts.push({ name: "Total area", latex: written(value.geometric, "A") });
      const sums = SUM_METHODS.map((method) => ({ method, ...approximate(f, value.low, value.high, figure.strips, method) }));
      const chosen = sums.find((s) => s.method === figure.method);
      if (chosen) {
        const name = { left: "left rectangles", right: "right rectangles", midpoint: "midpoint rectangles", trapezium: "trapeziums" }[chosen.method];
        const off = label(Math.abs(chosen.sum - value.signed.value), 3).replace("−", "-");
        facts.push({ name: `${figure.strips} ${name}`, latex: chosen.gap === null ? `\\approx ${Number(chosen.sum.toPrecision(8))}\\quad\\text{(off by ${off})}` : "\\text{undefined}" });
      }
      return {
        ...NOTHING, facts,
        draw: (w, h) => [staticArea(figure, value, value, w, h)],
        notes: [...(differ ? ["The integral counts area below the axis as negative. The total area counts all of it as positive."] : []), ...value.notes],
        data: {
          integral: value.integral, signed_area: told(value.signed), geometric_area: told(value.geometric),
          meets_axis_at: value.crossings.map((c) => c.latex),
          approximations: { strips: figure.strips, sums: Object.fromEntries(sums.map((s) => [s.method, s.gap === null ? { sum: s.sum, error: s.sum - value.signed.value } : `undefined at ${s.gap}`])) },
          // Twice as many strips, so that how fast each closes in can be read off.
          with_twice_the_strips: Object.fromEntries(SUM_METHODS.map((m) => {
            const s = approximate(f, value.low, value.high, figure.strips * 2, m);
            return [m, s.gap === null ? { sum: s.sum, error: s.sum - value.signed.value } : "undefined"];
          })),
          ...(value.notes.length > 0 ? { notes: value.notes } : {}),
        },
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
        data: {
          ...Object.fromEntries(measurements.map((m) => [m.name.toLowerCase().replace(" ", "_"), { formula: m.formula, ...told(m) }])),
          ...(equation ? { equation } : {}),
          ...(cut ? { cross_section: { shape: cut.shape, height_above_base: cut.height, area_formula: cut.formula, area: cut.latex } } : {}),
        },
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
        data: { volume: told(value.volume), integral: value.integral, region_area: told(value.region), method: value.method },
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
        data: { lowest_height_sampled: low, highest_height_sampled: high, note: "Sampled on a grid, so not the exact extremes." },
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
        data: { equation: equation.latex, ...Object.fromEntries(built.measures.map((m) => [m.name.toLowerCase().replace(" ", "_"), { value: m.value, exact: false }])) },
      };
    }
  }
}

/** The flat region and the solid it makes, side by side. */
function revolutionScenes(value: RevolutionValue, slice: number | null, width: number, height: number, solid: (w: number, h: number) => Scene): Scene[] {
  const flat = Math.round(width * 0.4);
  return [regionScene(value, slice, flat, height), solid(width - flat, height)];
}
