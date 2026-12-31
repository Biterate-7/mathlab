import { isBlockEmpty } from "@/lib/notebook/block-definitions";
import { asCurve } from "./drawings";
import { argsOf, headOf, RELATIONS } from "@/lib/math/mathjson";
import type { OperationValue } from "@/lib/math/operation-types";
import { looksComplex } from "@/lib/math/plot";
import { formulaOf } from "@/lib/notebook/figure-definitions";
import { curvesOn, derivativeIn, isFact, sourceOf, type Entry, type Scene } from "./context";
import { variablesIn } from "./grammar";
import type { Action, Target } from "./interpret";
import {
  answeredFor, attempt, byEngine, combinations, drawnFrom, fail, fromOf, givenOf, located, MADE, operate, ranked, rawOf, subjectsOf, write, type Option, type Plan, type PlanContext, type Step, type Subject,
} from "./planning";
import { surfacePlan } from "./plan-figures";
import { graphWith, sameCurve } from "./plan-maths";

/** Tables, worked steps, comparisons, matrices, tangents, graphs, and areas between curves. */

type Asked<K extends Action["do"]> = Extract<Action, { do: K }>;
const weightOf = (way: Subject[]) => way.reduce((product, s) => product * s.weight, 1);
const choicesOf = (way: Subject[]) => way.flatMap((s) => s.choices);
const listed = (parts: string[]) => (parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`);

// ----------------------------------------------------------------- tables

const USUAL_VALUES: [number, number] = [-5, 5];
const MOST_ROWS = 50;

/** Which values a table goes through: whole numbers where it can, and never too many. */
export function rowsOf([from, to]: [number, number], step: number | null, rows: number | null): { to: number; rows: number } {
  if (from >= to) fail("A table has to run from a smaller value to a larger one.");
  if (step !== null) {
    const count = step > 0 ? Math.floor((to - from) / step + 1e-9) + 1 : 0;
    if (count < 2) fail("That step is too large for these values.");
    if (count > MOST_ROWS) fail(`That would need ${count} rows, and a table can have ${MOST_ROWS}. Use a larger step.`);
    return { to: from + step * (count - 1), rows: count };
  }
  if (rows !== null) return Number.isInteger(rows) && rows >= 2 && rows <= MOST_ROWS ? { to, rows } : fail(`A table can have from 2 to ${MOST_ROWS} rows.`);
  const span = to - from;
  const isWhole = (n: number) => Math.abs(n - Math.round(n)) < 1e-9;
  if (isWhole(from) && isWhole(to) && span >= 2 && span <= 20) return { to, rows: Math.round(span) + 1 };
  const scale = 10 ** Math.floor(Math.log10(span));
  const nice = [0.1, 0.2, 0.25, 0.5, 1].map((n) => n * scale).find((n) => isWhole(span / n) && isWhole(from / n) && span / n <= 12);
  return { to, rows: nice ? Math.round(span / nice) + 1 : 9 };
}

export async function planTable({ targets, variable, range, step, rows }: Asked<"table">, context: PlanContext): Promise<Plan> {
  const values = range ?? USUAL_VALUES;
  const [from] = values;
  const { to, rows: count } = rowsOf(values, step, rows);
  return {
    summary: "Make a table",
    options: await attempt(combinations(targets, context.scene), async (way) => {
      const { table, check, latex } = await operate({ op: "table", expressions: way.map((s) => s.latex), variable: variable ?? context.variable, from, to, rows: count }, context.math);
      return [{
        latex, label: `From ${from} to ${Number(to.toPrecision(6))}, in ${count} rows`, note: null, weight: weightOf(way), choices: choicesOf(way), step: { kind: "table", content: table!, check, from: way.flatMap(fromOf), given: way.map((s) => s.latex) },
      }];
    }),
  };
}

// ------------------------------------------------------------------ steps

/** After d/dx(x³) = 3x², "show the steps" and "the tangent" are about x³. So is "the normal", after a tangent to it. */
const beforeIt = ({ entry }: Subject, scene: Scene): Entry | null => (entry ? sourceOf(entry, scene) : null);
const subjectFrom = (entry: Entry, { weight, choices }: Subject): Subject => ({ latex: entry.operand, entry, weight, choices });

export async function planSteps({ of, variable, target }: Asked<"steps">, context: PlanContext): Promise<Plan> {
  if (of) fail(`MathLab can show worked steps for derivatives only, so far, and not for ${of}.`);
  return {
    summary: "Differentiate, step by step",
    options: await attempt(subjectsOf(target, context.scene), async (s) => {
      const source = beforeIt(s, context.scene);
      const expression = source?.operand ?? s.latex;
      const value = await operate({ op: "derivative_steps", expression, variable: variable ?? context.variable }, context.math);
      const steps = value.steps!.map(({ rule, latex }, i) => `${i + 1}. ${rule}: $${latex}$`).join("\n");
      const markdown = `Differentiating $${expression}$ step by step:\n\n${steps}`;
      const options = { latex: value.latex, label: null, note: value.notes[0] ?? null, weight: s.weight, choices: s.choices };
      // The answer is already there, so only the steps are missing.
      if (source) return [{ ...options, latex: null, step: { kind: "text", markdown } }];
      return [{ ...options, step: { kind: "equation", latex: value.latex, origin: byEngine(value, "differentiate", givenOf(s)), from: fromOf(s), before: markdown } }];
    }),
  };
}

// ------------------------------------------------------------- comparisons

const pointsOf = ({ parts }: OperationValue): string[] => parts.filter((p) => p.label === "intersection").map((p) => p.latex);
const areSame = (value: OperationValue) => !value.latex.includes("\\neq");

/** Two curves that are compared are seen side by side: on the graph that is chosen if it has one of them already, or on one of their own. */
async function drawnTogether(way: Subject[], context: PlanContext): Promise<Step[]> {
  const curves = await Promise.all(way.map((s) => asCurve(s.latex)));
  if (curves.some((c) => c === null) || way.every((s) => !/[a-zA-Z]/.test(s.latex.replace(/\\[a-zA-Z]+/g, "")))) return [];
  if (graphWith(way.map((s) => s.latex), context)) return [];
  const holder = way.map((s) => graphWith([s.latex], context)).find((g) => g !== undefined && g.id === context.selected?.id);
  const drawn = way.map(drawnFrom);
  return [holder ? { kind: "redraw", id: holder.id, drawn, range: null } : { kind: "graph", drawn, range: null }];
}

export async function planComparison({ wants, targets }: Asked<"compare">, context: PlanContext): Promise<Plan> {
  const { math, scene, variable } = context;
  const isAlone = targets.length === 1 && targets[0]!.ref !== "all";
  if (isAlone && targets[0]!.ref !== "current") fail("Say what to compare it with, such as “compare $x^2$ with $x^3$”.");
  if (targets.length > 2) fail("MathLab compares two things at a time.");
  return {
    summary: wants === "meeting" ? "Find where they meet" : "Compare them",
    options: await attempt(combinations(isAlone ? [{ ref: "all" }] : targets, scene), async (way) => {
      const [first, second] = way as [Subject, Subject];
      const value = await operate({ op: "compare", first: first.latex, second: second.latex, variable }, math);
      const [points, names] = [pointsOf(value), `$${first.latex}$ and $${second.latex}$`];
      const notes = value.notes.map((note) => ` ${note}`).join("");
      const shared = { label: null, note: null, weight: weightOf(way), choices: choicesOf(way) };
      const from = way.flatMap(fromOf);
      if (wants === "meeting" && !areSame(value)) {
        if (points.length === 0) return [{ ...shared, latex: null, step: { kind: "text", markdown: `${names}:${notes}` } }];
        const latex = points.join(",\\quad ");
        const origin = byEngine({ ...value, operand: points.length === 1 ? latex : null }, "compare_functions", way.map((s) => s.latex));
        return [{ ...shared, latex, step: { kind: "equation", latex, origin, from, before: `${names} meet at:` } }];
      }
      const found = areSame(value) ? " They are the same." : points.length > 0 ? ` They meet at ${listed(points.map((p) => `$${p}$`))}.` : "";
      const also = areSame(value) ? [] : await drawnTogether(way, context);
      return [{ ...shared, latex: value.latex, ...(also.length > 0 ? { also } : {}), step: { kind: "equation", latex: value.latex, origin: byEngine(value, "compare_functions", way.map((s) => s.latex)), from, before: `Comparing ${names}.${found}${notes}` } }];
    }),
  };
}

// --------------------------------------------------------------- matrices

const IS_MATRIX = /^\s*(?:[a-zA-Z]\s*=\s*)?(?:\\left\s*[([]\s*)?\\begin\{[a-zA-Z]*(?:matrix|array)\}/;
export const MATRIX: Record<Asked<"matrix">["operation"], string> = {
  determinant: "Find the determinant", inverse: "Find the inverse", transpose: "Transpose", multiply: "Multiply the matrices", add: "Add the matrices", eigenvalues: "Find the eigenvalues", trace: "Find the trace", rank: "Find the rank", eigenvectors: "Find the eigenvectors",
};

export async function planMatrix({ operation, targets }: Asked<"matrix">, { math, scene }: PlanContext): Promise<Plan> {
  const isWritten = targets.length > 0 && targets.every((t) => t.ref === "math");
  const entries = scene.entries.filter((e) => IS_MATRIX.test(e.operand));
  if (!isWritten && entries.length === 0) fail("There’s no matrix on this page yet. Write one row after another, such as “matrix 1 2 3 4”.");
  const now = scene.current === null ? -1 : entries.indexOf(scene.entries[scene.current]!);
  const matrices: Scene = { ...scene, entries, current: now >= 0 ? now : entries.length === 1 ? 0 : null };
  return {
    summary: MATRIX[operation],
    options: await attempt(combinations(targets.length > 0 ? targets : [{ ref: "all" }], matrices), async (way) => {
      const value = await operate({ op: "matrix", operation, matrices: way.map((s) => formulaOf(s.latex)) }, math);
      const [only] = way;
      const option = answeredFor(only!, value, "matrix_operation", weightOf(way), choicesOf(way));
      return [way.length === 1 ? option : { ...option, step: { kind: "equation", latex: value.latex, origin: byEngine(value, "matrix_operation"), from: way.flatMap(fromOf) } }];
    }),
  };
}

// ---------------------------------------------------------------- tangents

export async function planTangent({ isNormal, at: asked, target }: Asked<"tangent">, context: PlanContext): Promise<Plan> {
  const { math, scene, variable } = context;
  const name = isNormal ? "normal" : "tangent";
  // After the tangent at x = 2, "the normal" is the one there too.
  const before = scene.line === null ? undefined : scene.entries[scene.line]?.origin?.at;
  const at = asked ?? (before === undefined ? null : [{ json: 0, latex: before, weight: 1, choices: [] }]);
  if (!at) return fail(`Say where, such as “the ${name} at x equals 2”.`);
  const ways = subjectsOf(target, scene).flatMap((s) => at.map((point) => ({ s, point })));
  return {
    summary: `Find the ${name}`,
    isTold: asked === null,
    options: await attempt(ways, async ({ s, point }) => {
      const source = beforeIt(s, scene);
      const about = source ? subjectFrom(source, s) : s;
      const value = await operate({ op: "tangent", expression: about.latex, variable, at: point.latex, isNormal }, math);
      const answer = located(answeredFor(about, value, name, s.weight * point.weight, [...s.choices, ...point.choices]), point.latex);
      const option = asked === null ? { ...answer, note: `This is where $${variable ?? "x"}=${point.latex}$, as before.` } : answer;
      // The line is drawn against the curve it touches, when that is on a graph.
      const graph = graphWith([about.latex], context);
      return [graph && value.operand ? { ...option, also: [{ kind: "redraw", id: graph.id, drawn: [{ latex: value.operand, from: MADE }], range: null }] } : option];
    }),
  };
}

// ------------------------------------------------------------------- areas

/** The first part of a point such as (1, 1). */
const across = (point: string): string => /^\\left\((.+),[^,]+\\right\)$/.exec(point)?.[1] ?? point;

export async function planBetween({ targets, from, to, isDrawn }: Asked<"between">, { math, scene, variable, blocks, selected }: PlanContext): Promise<Plan> {
  if (isDrawn) fail("MathLab can’t shade between two curves yet, but it can work the area out. Start with “find the area between”.");
  if (targets.length > 2) fail("MathLab finds the area between two curves at a time.");
  // "Find that area", with a picture of one selected.
  const [target] = targets;
  const picture = blocks.find((b) => b.id === selected?.id);
  const figure = targets.length === 1 && target!.ref === "current" && picture?.type === "visualisation" && picture.content.figure.kind === "area" ? picture.content.figure : null;
  if (figure && figure.method !== "none") fail("This picture shows an estimate made of strips. Ask for the integral to get the exact area.", ["Integrate this"]);
  const given = from !== null && to !== null ? ([write(from), write(to)] as const) : figure ? ([figure.from, figure.to] as const) : null;
  if (figure) return { summary: "Find the area", options: await attempt([[{ latex: formulaOf(figure.expression), entry: null, weight: 1, choices: [] } as Subject]], areaOf) };
  const options = () => attempt(combinations(targets, scene), areaOf);
  // "Find the enclosed area" may be about the curve being worked on, or about the last two.
  const isEither = given === null && targets.length === 1 && target!.ref === "current";
  return {
    summary: "Find the area",
    options: await (isEither ? options().catch((issue: unknown) => Promise.resolve().then(() => attempt(combinations([{ ref: "all" }], scene), areaOf)).catch(() => { throw issue; })) : options()),
  };

  async function areaOf(way: Subject[]): Promise<Option[]> {
    const [first, second] = way;
    let [low, high] = given ?? [null, null];
    if (low === null || high === null) {
      const points = second ? pointsOf(await meeting(first!, second)) : await crossings(first!);
      if (points.length < 2) return fail(`${second ? "The curves don’t meet twice" : "The curve doesn’t cross the axis twice"}, so say where the area starts and stops, such as “from 0 to 2”.`);
      [low, high] = [across(points[0]!), across(points.at(-1)!)];
    }
    const measure = async (expression: string) => {
      const result = await math("area", { expression, from: low, to: high, parameters: [] });
      if (result.status === "issue") return fail(result.issue.message);
      if (result.value.parameters.length > 0) return fail(`$${result.value.parameters[0]}$ has no value yet, so there’s no area to work out.`);
      return result.value;
    };
    const apart = (a: Subject, b: Subject) => `\\left(${formulaOf(a.latex)}\\right)-\\left(${formulaOf(b.latex)}\\right)`;
    let value = await measure(second ? apart(first!, second) : first!.latex);
    // The upper curve goes first.
    if (second && value.signed.value < 0) value = await measure(apart(second, first!));
    const { geometric, signed } = value;
    const isPlain = Math.abs(geometric.value - signed.value) <= 1e-9 * (1 + geometric.value);
    const latex = `A=${isPlain ? `${value.integral}` : ""}${isPlain ? (geometric.exact ? "=" : "\\approx ") : ""}${geometric.latex}`;
    const note = isPlain ? null : second ? "The curves cross in between, so the areas on each side are added." : "Part of it is below the axis, and is counted as area all the same.";
    return [{
      latex, label: null, note, weight: weightOf(way), choices: choicesOf(way),
      step: { kind: "equation", latex, origin: { author: "engine", operation: "area_between", check: geometric.check, operand: geometric.latex, given: way.map((s) => s.latex) }, from: way.flatMap(fromOf), ...(note ? { before: `The area from $${low}$ to $${high}$. ${note}` } : {}) },
    }];
  }

  async function meeting(a: Subject, b: Subject): Promise<OperationValue> {
    const value = await operate({ op: "compare", first: a.latex, second: b.latex, variable }, math);
    if (areSame(value)) fail("They are the same curve, so there’s no area between them.");
    if (value.notes.some((note) => note.includes("repeat every"))) fail("The curves meet again and again, so say where the area starts and stops, such as “from 0 to pi”.");
    return value;
  }
  async function crossings(s: Subject): Promise<string[]> {
    const { parts, notes } = await operate({ op: "analyse", expression: s.latex, variable, aspect: "intercepts" }, math);
    if (notes.some((note) => note.includes("repeat every"))) fail("The curve crosses the axis again and again, so say where the area starts and stops, such as “from 0 to pi”.");
    return parts.filter((p) => p.label !== "y-intercept").map((p) => p.latex);
  }
}

// ------------------------------------------------------------------ graphs

/** Whether something has a height for every x and y, which a flat graph can't show. */
async function isSurface(latex: string, { math }: PlanContext): Promise<boolean> {
  // z = 3 + 4i is a complex number, and z = x² + y² a surface.
  if (looksComplex(latex)) return false;
  if (/^\s*z\s*=/.test(latex) || /^\s*[a-zA-Z]\s*(?:\\left)?\(\s*x\s*,\s*y\s*(?:\\right)?\)\s*=/.test(latex)) return true;
  const parsed = await math("read", { latex });
  if (parsed.status !== "parsed" || RELATIONS.has(headOf(parsed.json) ?? "") || (headOf(parsed.json) === "Delimiter" && headOf(argsOf(parsed.json)[0] ?? 0) === "Sequence")) return false;
  const letters = variablesIn(await rawOf(latex, math));
  return letters.includes("x") && letters.includes("y");
}

/**
 * "Plot the derivative", when it hasn't been worked out yet. On a graph of
 * several curves with none of them chosen, it could be that of any of them.
 */
async function derivativesOf({ scene, math, variable }: PlanContext): Promise<Subject[][]> {
  const isAny = scene.isOnGraph && scene.current === null;
  const sources = isAny ? scene.drawn.slice(0, 4) : subjectsOf({ ref: "current" }, scene).map((s) => s.entry).filter((e) => e !== null);
  const found = await Promise.allSettled(sources.map(async ({ operand: expression }): Promise<Subject[]> => {
    const { operand, latex } = await operate({ op: "differentiate", expression, variable, order: 1, at: null }, math);
    return [{ latex: operand ?? latex, entry: null, weight: 1 / sources.length, choices: [] }];
  }));
  const ways = found.flatMap((f) => (f.status === "fulfilled" ? [f.value] : []));
  if (ways.length === 0 && found[0]?.status === "rejected") throw found[0].reason;
  return ways;
}

export async function planGraph({ target: asked, others, range, isAdded, sliders = [] }: Asked<"graph">, context: PlanContext): Promise<Plan> {
  // "Plot z" means the number called that. The letter alone is nothing to draw.
  const target: Target = asked.ref === "math" && asked.readings[0]?.json === "z" ? { ref: "named", name: "z" } : asked;
  const { scene } = context;
  const isNew = target.ref === "current" && target.as === "derivative" && others.length === 0 && (scene.current !== null || (scene.isOnGraph && scene.drawn.length > 0)) && !derivativeIn(scene);
  const ways = isNew ? await derivativesOf(context) : combinations([target, ...others], scene);
  if (others.length === 0 && !isAdded && (await isSurface(ways[0]![0]!.latex, context))) return surfacePlan(ways.map((way) => way[0]!), context);
  if (range && range[0] >= range[1]) fail("A graph has to run from a smaller value to a larger one.");
  const graphs = context.blocks.filter((b) => b.type === "graph");
  if (target.ref === "current" && others.length === 0) {
    const [only] = ways.length === 1 ? ways[0]! : [];
    const line = only?.entry;
    // A number that was worked out has nothing to draw, unlike one written down to be drawn as a line.
    if (line && isFact(line) && line.origin?.operation !== "fit_line" && variablesIn(await rawOf(only.latex, context.math)).length === 0 && !/\\left\(|\\text/.test(only.latex)) fail("That is a number rather than a function, so there’s nothing to draw.");
  }
  // The same graph isn't drawn twice over.
  const twin = !isAdded && !range && sliders.length === 0 && ways.length === 1 ? graphs.find((g) => { const curves = curvesOn(g); return curves.length === ways[0]!.length && ways[0]!.every((s, i) => sameCurve(curves[i]!.latex, s.latex)); }) : undefined;
  if (twin) return { summary: "Draw the graph", isTold: true, options: [{ latex: null, label: null, note: "This graph is already on the page.", weight: 1, choices: [], step: { kind: "select", id: twin.id } }] };
  // A slider for a curve that is there already goes with that curve.
  const [only] = ways.length === 1 ? ways[0]! : [];
  const holder = sliders.length > 0 && only && others.length === 0 ? graphWith([only.latex], context) : undefined;
  if (holder) return { summary: "Add a slider", options: [{ latex: only!.latex, label: null, note: null, weight: 1, choices: [], step: { kind: "slide", id: holder.id, names: sliders, range: null } }] };
  const chosen = graphs.find((b) => b.id === context.selected?.id);
  const graph = chosen ?? (graphs.length === 1 ? graphs[0] : undefined);
  if (isAdded && !graph && graphs.length > 1) fail("There are several graphs on this page. Select the one to add it to first.");
  // An empty graph that is selected is waiting for something to be drawn on it, and the slope of its own curve belongs beside that curve.
  const isFilled = chosen !== undefined && (isBlockEmpty(chosen) || (isNew && !range && scene.drawn.length > 0));
  return {
    summary: isAdded && graph ? "Add to the graph" : "Draw the graph",
    options: ranked(ways.map((way) => {
      const drawn = way.map(drawnFrom);
      return {
        latex: drawn.map((d) => d.latex).join(",\\quad "), label: null, note: null, weight: weightOf(way), choices: choicesOf(way),
        step: (isAdded || isFilled) && graph ? { kind: "redraw", id: graph.id, drawn, range } : { kind: "graph", drawn, range, ...(sliders.length > 0 ? { sliders } : {}) },
      };
    })),
  };
}
