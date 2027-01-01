import { argsOf, headOf, RELATIONS } from "@/lib/math/mathjson";
import type { FunctionAspect, OperationValue, StatisticsMeasure } from "@/lib/math/operation-types";
import type { MathJson } from "@/lib/math/types";
import { formulaOf, readIntegral } from "@/lib/notebook/figure-definitions";
import type { Origin } from "@/lib/notebook/origin";
import type { Calculate } from "@/lib/visualisation/worked";
import { curvesOn, resolveTarget, sourceOf, type Scene } from "./context";
import { dataOn } from "./data";
import { asCurve } from "./drawings";
import { isMark } from "./on-graph";
import { applyEdit, flatten, type Edit } from "./edits";
import { isRelation, variablesIn, type Reading } from "./grammar";
import type { Action, Part, SideOperation, Target } from "./interpret";
import { isAboutGraph, planGraphChange, planLimits, planMark, planPresent, planTableChange } from "./plan-changes";
import { planFigure, planFigureChange, planMeasure } from "./plan-figures";
import { graphWith, narrowed, sameCurve, planComplex, planCount, planData, planExtreme, planMoment, planMove as planCurveMove, planPolynomial, planProbability, planStatistics, planVector } from "./plan-maths";
import { planBetween, planComparison, planGraph, planMatrix, planSteps, planTable, planTangent } from "./plan-results";
import {
  PlanIssue, already, answered, answeredFor, attempt, byEngine, calledIn, compact, fail, fromOf, givenOf, hasRelation, located, operate, rawOf, requireReadable, subjectsOf, write, type Option, type Plan, type PlanContext, type Step, type Subject,
} from "./planning";

/**
 * Works out what an instruction would put on the page, without putting it
 * there. The mathematics is done by MathLab's own engine. Where the words
 * could mean several things, each becomes an option with its own result.
 */

// -------------------------------------------------------------- expressions

/**
 * Something to write down. When it can be read in several ways, what came
 * before may settle it: after x² + 5x + 6 = 0, "x plus two times x plus three"
 * is (x + 2)(x + 3).
 */
export async function planExpression(readings: Reading[], context: PlanContext): Promise<Plan> {
  const { math, scene } = context;
  const weights = readings.map((r) => r.weight);
  const before = scene.current === null ? undefined : scene.entries[scene.current];
  if (readings.length > 1 && before) {
    const candidates = readings.map((r) => r.latex);
    let same = await math("equivalent", { latex: before.operand, candidates });
    const left = /^([^=]+)=[^=]+$/.exec(before.operand)?.[1];
    if (!same.includes(true) && left) same = await math("equivalent", { latex: left, candidates });
    const k = same.filter(Boolean).length;
    if (k > 0 && k < readings.length) same.forEach((is, i) => (weights[i] = is ? 0.95 / k : 0.05 / (readings.length - k)));
  }
  const options = await attempt(readings.map((reading, i) => ({ reading, weight: weights[i]! })), async ({ reading, weight }) => {
    await requireReadable(reading.latex, math);
    // Numbers multiplied together are written with what they come to: 5 × 4 = 20.
    if (isProduct(reading.json)) {
      const option = await evaluate({ latex: reading.latex, entry: null, weight, choices: reading.choices }, context).catch(ignored);
      if (option && !option.latex?.endsWith(`=${reading.latex}`)) return [option];
    }
    return [{ latex: reading.latex, label: null, note: null, weight, choices: reading.choices, step: { kind: "equation", latex: reading.latex, origin: null, from: [] } }];
  });
  return { summary: "Add this", options };
}

/** Whether it is a sum with nothing but numbers in it, and something in it is multiplied. */
function isProduct(json: MathJson): boolean {
  const parts = argsOf(json);
  const isArithmetic = (node: MathJson): boolean => typeof node === "number" || (SUMS.has(headOf(node) ?? "") && argsOf(node).every(isArithmetic));
  return isArithmetic(json) && (["Multiply", "InvisibleOperator"].includes(headOf(json) ?? "") || parts.some(isProduct));
}
const SUMS = new Set(["Add", "Negate", "Multiply", "InvisibleOperator", "Divide", "Power", "Sqrt", "Delimiter"]);
/** What can't be worked out is still worth writing down. */
function ignored(error: unknown): null {
  if (error instanceof PlanIssue) return null;
  throw error;
}

// ------------------------------------------------------------- instructions

const entryOf = (target: Target, scene: Scene): Subject[] => subjectsOf(target.ref === "math" ? { ref: "current" } : target, scene);
export const INTO = { simplified: "Simplify", expanded: "Expand", factorised: "Factorise", "completed-square": "Complete the square" } as const;
const UNCHANGED = { simplified: "This is already as simple as MathLab can make it.", expanded: "There’s nothing to expand here.", factorised: "MathLab can’t factorise this any further.", "completed-square": "Its square is already complete." } as const;

/** An equation about a derivative: dy/dx = y, or y'' + y = 0. */
const DIFFERENTIAL = /\\frac\{d(?:\^\{?\d\}?)?[a-zA-Z]\}\{d[a-zA-Z](?:\^\{?\d\}?)?\}|[a-zA-Z](?:'|\^\{?\\prime)(?!\s*(?:\\left)?\()/;

export const ASPECT: Record<FunctionAspect, string> = {
  domain: "Find the domain", range: "Find the range", intercepts: "Find where it crosses the axes", stationary_points: "Find the stationary points", monotonicity: "Find where it goes up and down", asymptotes: "Find the asymptotes", symmetry: "Find its symmetry",
  inflections: "Find the points of inflection", concavity: "Find which way it bends", continuity: "Check whether it is continuous",
};
/** Finding the roots of x² − 4 is solving x² − 4 = 0, but nobody would call it that. */
export const solving = ({ variables, isRoots }: Extract<Action, { do: "solve" }>): string => (isRoots ? "Find the roots" : variables.length > 0 ? `Solve for ${variables.join(" and ")}` : "Solve");
export const ONLY: Record<Part, string> = {
  x: "Find where it crosses the x-axis", y: "Find where it crosses the y-axis", maximum: "Find the highest point", minimum: "Find the lowest point", increasing: "Find where it goes up", decreasing: "Find where it goes down", vertical: "Find the vertical asymptotes", horizontal: "Find the horizontal asymptotes",
};

/** What a question about a function asks when it is put to a list of numbers. */
const MEASURE_OF: Partial<Record<FunctionAspect | Part, StatisticsMeasure>> = { range: "range", maximum: "maximum", minimum: "minimum" };

/** "x² = 9" and "x + 1 > 4", where "y = x²" gives a function instead. */
const limitsOneLetter = async (latex: string | undefined, math: PlanContext["math"]): Promise<boolean> =>
  latex !== undefined && hasRelation(latex) && variablesIn(await rawOf(latex, math)).length === 1;

/** "Make r the subject" means R, where that is how the page has it. */
function asOnPage(action: Action, scene: Scene): Action {
  if (!(action.do === "solve" || action.do === "substitute" || action.do === "differentiate" || action.do === "integrate") || action.target.ref === "math") return action;
  const resolved = resolveTarget(action.target, scene);
  if (!("found" in resolved)) return action;
  const there = new Set(resolved.found.flatMap((e) => e.operand.replace(/\\[a-zA-Z]+/g, " ").match(/[a-zA-Z]/g) ?? []));
  const cased = (name: string) => (name.length === 1 && !there.has(name) && there.has(name.toUpperCase()) ? name.toUpperCase() : name);
  if (action.do === "solve") return { ...action, variables: action.variables.map(cased) };
  if (action.do === "substitute") return { ...action, symbol: action.symbol === null ? null : cased(action.symbol) };
  return { ...action, variable: action.variable === null ? null : cased(action.variable) };
}

export async function planAction(asked: Action, context: PlanContext): Promise<Plan> {
  const { math, scene } = context;
  const action = asOnPage(asked, scene);
  switch (action.do) {
    case "transform":
      return {
        summary: INTO[action.into],
        options: await attempt(subjectsOf(action.target, scene), async (s) => {
          const value = await operate({ op: "transform", expression: s.latex, into: action.into }, math);
          if (compact(value.latex) === compact(s.latex)) already(UNCHANGED[action.into]);
          return [answeredFor(s, value, "transform_expression")];
        }),
      };

    case "differentiate": {
      const isGiven = action.target.ref === "math";
      if (action.isImplicit && !isGiven) {
        // After making y the subject, it is the equation itself that is differentiated.
        const linking = await Promise.all(scene.entries.filter((e) => !e.isPending && hasRelation(e.latex) && !e.latex.includes("\\quad") && !/^\s*[a-zA-Z](?:\\left)?(?:\(\s*[a-zA-Z]\s*(?:\\right)?\))?\s*=/.test(e.latex)).map(async (e) => ({ e, letters: variablesIn(await rawOf(e.latex, math)) })));
        const entry = linking.findLast(({ e, letters }) => letters.length === 2 && e.origin?.operation !== "differentiate")?.e;
        if (!entry) fail("Implicit differentiation needs an equation that links two letters, such as $x^2+y^2=9$.", ["Find dy by dx for x squared plus y squared equals 9"]);
        const s: Subject = { latex: entry!.latex, entry: entry!, weight: 1, choices: [] };
        return { summary: "Differentiate both sides", options: [answeredFor(s, await operate({ op: "differentiate", expression: s.latex, variable: action.variable ?? context.variable, order: action.order, at: action.at?.[0]?.latex ?? null }, math), "differentiate")] };
      }
      return {
        summary: action.order === 2 ? "Differentiate twice" : action.order > 2 ? `Differentiate ${action.order} times` : "Differentiate",
        options: await attempt(subjectsOf(action.target, scene), async (s) => {
          const [latex, order] = higherDerivative(s, action.order, scene);
          const at = action.at?.[0]?.latex ?? null;
          const value = await operate({ op: "differentiate", expression: latex, variable: action.variable ?? context.variable, order, at }, math);
          const answer = located(answeredFor(s, value, "differentiate", s.weight * (isGiven ? 0.85 : 1)), at);
          const asked = value.latex.split("=")[0]!;
          // Someone writing may only want the notation.
          return isGiven && at === null && /^\\frac\{d/.test(asked)
            ? [answer, { ...answer, latex: asked, label: "Without the answer", note: null, weight: s.weight * 0.15, step: { kind: "equation", latex: asked, origin: null, from: [] } }]
            : [answer];
        }),
      };
    }

    case "integrate": {
      if ((action.from === null) !== (action.to === null)) fail("A definite integral needs both limits.");
      const [from, to] = [action.from, action.to].map((x) => (x === null ? null : write(x))) as [string | null, string | null];
      return {
        summary: "Integrate",
        options: await attempt(subjectsOf(action.target, scene), async (s) => [
          answeredFor(s, await operate({ op: "integrate", expression: s.latex, variable: action.variable ?? context.variable, from, to }, math), "integrate"),
        ]),
      };
    }

    case "limit":
      return {
        summary: "Find the limit",
        options: await attempt(subjectsOf(action.target, scene), async (s) => [
          answeredFor(s, await operate({ op: "limit", expression: s.latex, variable: action.variable, approaches: write(action.approaches), side: "both" }, math), "find_limit"),
        ]),
      };

    case "solve": {
      const subjects = subjectsOf(action.target, scene);
      const variables = action.variables.length > 0 ? action.variables : context.variable ? [context.variable] : [];
      const value = action.equals == null ? null : write(action.equals);
      const solve = async (equations: string[], from: string[], weight: number, choices: Reading["choices"], given?: string[]): Promise<Option[]> => {
        const latex = equations.map((e) => (value !== null ? `${formulaOf(e)}${action.relation ?? "="}${value}` : hasRelation(e) ? e : `${e}=0`));
        const solved = await operate({ op: "solve", equations: latex, variables }, math);
        return [{ latex: solved.latex, label: null, note: solved.notes[0] ?? null, weight, choices, step: { kind: "equation", latex: solved.latex, origin: byEngine(solved, "solve", given), from } }];
      };
      if (subjects.some((s) => DIFFERENTIAL.test(s.latex))) fail("MathLab can’t solve differential equations yet.", ["Integrate x squared", "Differentiate x squared"]);
      const summary = solving(action);
      // "x + y = 5 and x − y = 1" is a pair of equations, however it was written.
      const [written] = action.target.ref === "math" ? action.target.readings : [];
      if (written && headOf(written.json) === "And" && argsOf(written.json).every(isRelation)) {
        return { summary, options: await solve(argsOf(written.json).map(write), [], 1, written.choices, argsOf(written.json).map(write)) };
      }
      if (action.target.ref === "all") return { summary, options: await solve(subjects.map((s) => s.latex), subjects.flatMap(fromOf), 1, []) };
      return { summary, options: await attempt(subjects, (s) => solve([s.latex], fromOf(s), s.weight, s.choices, givenOf(s))) };
    }

    case "substitute": return planSubstitution(action, context);
    case "both-sides": {
      // "Divide by x minus 1" is said of a polynomial as well as of an equation.
      const [about] = subjectsOf(action.target, scene);
      const isAlone = action.operation === "divide" && action.value !== null && about !== undefined && action.value.some((v) => variablesIn(v.json).length > 0) && !isRelation(await rawOf(about.latex, context.math));
      if (isAlone) return planPolynomial({ do: "polynomial", operation: "divide", by: action.value!, term: null, part: null, variable: null, target: action.target }, context);
      return planBothSides(action.operation, action.value, action.target, context);
    }
    case "move": return planMove(action.term, action.target, context);

    case "evaluate":
      return { summary: "Evaluate", options: await attempt(subjectsOf(action.target, scene), async (s) => [await evaluate(s, context)]) };

    case "analyse": {
      // "What is the range" after some numbers were written down is about them, not about a function.
      const measure = action.target.ref === "current" ? MEASURE_OF[action.only ?? action.aspect] : undefined;
      if (measure && dataOn(context.blocks, context.selected?.id ?? null)?.isCurrent) return planStatistics({ do: "statistics", measure, data: null }, context);
      // The values x can have, where an equation or an inequality is what limits them, are its solutions.
      if (action.aspect === "domain" && action.target.ref === "current" && (await limitsOneLetter(subjectsOf(action.target, scene)[0]?.latex, math))) {
        return planAction({ do: "solve", variables: [], target: action.target }, context);
      }
      return {
        summary: action.only ? ONLY[action.only] : ASPECT[action.aspect],
        options: await attempt(subjectsOf(action.target, scene).map((s) => curveBehind(s, action.aspect, scene)), async (s) => {
          const value = await operate({ op: "analyse", expression: s.latex, variable: action.target.ref === "math" ? null : context.variable, aspect: action.aspect }, math);
          return [answeredFor(s, action.only ? narrowed(value, action.only) : action.aspect === "stationary_points" ? kinds(value) : value, "analyse_function")];
        }),
        // "These repeat every π" is half of the answer.
        isTold: true,
      };
    }

    case "graph": {
      // "Show the graph from 0 to 10" looks at another part of a graph that is there already.
      const shown = action.range && action.target.ref === "current" && action.others.length === 0 && !action.isAdded ? subjectsOf(action.target, scene) : [];
      const drawn = shown.length === 1 ? graphWith([shown[0]!.latex], context) : undefined;
      return drawn ? planGraphChange({ across: action.range! }, { ...context, selected: { id: drawn.id, preview: "" } }) : planGraph(action, context);
    }
    case "table": return planTable(action, context);
    case "steps": return planSteps(action, context);
    case "compare": return planComparison(action, context);
    case "matrix": return planMatrix(action, context);
    case "tangent": return planTangent(action, context);
    case "between": {
      // The area of a solid is that of its surface.
      const picture = context.blocks.find((b) => b.id === context.selected?.id);
      if (action.targets.length === 1 && action.targets[0]!.ref === "current" && action.from === null && picture?.type === "visualisation" && picture.content.figure.kind === "solid") return planMeasure({ do: "measure", of: ["surface"], shape: null }, context);
      return planBetween(action, context);
    }
    case "polynomial": return planPolynomial(action, context);
    case "statistics": return planStatistics(action, context);
    case "data": return planData(action);
    case "probability": return planProbability(action, context);
    case "count": return planCount(action, context);
    case "moment": return planMoment(action, context);
    case "vector": return planVector(action, context);
    case "complex": return planComplex(action, context);
    case "move-curve": return planCurveMove(action, context);
    case "extreme": return planExtreme(action, context);
    case "mark": return planMark(action, context);
    case "change-graph": return planGraphChange(action.change, context);
    case "change-table": return planTableChange(action.change, context);
    case "present": return planPresent(action, context);
    case "change-limits": return planLimits(action, context);
    case "write": return planExpression(action.readings, context);
    case "either": return planEither(action.ways, context);
    case "unsupported": case "incomplete": return fail(action.message, action.instead);
    case "change-figure": {
      const { scale, sizes, from, to } = action.change;
      const kept = Object.keys(action.change);
      const on = context.blocks.find((b) => b.id === context.selected?.id)?.type;
      const hasFigure = context.blocks.some((b) => b.type === "visualisation");
      // "Make it taller" and "make it go from 0 to 20" are said of graphs and tables too.
      if (kept.every((k) => k === "from" || k === "to") && kept.length > 0 && on !== "visualisation") {
        if (on === "table" || (!hasFigure && on !== "graph" && context.blocks.some((b) => b.type === "table"))) return planTableChange({ ...(from === undefined ? {} : { from }), ...(to === undefined ? {} : { to }) }, context);
        const line = scene.line === null ? undefined : scene.entries[scene.line];
        if (line && on !== "graph" && readIntegral(line.latex)) return planLimits({ do: "change-limits", from: from ?? null, to: to ?? null }, context);
        if (from !== undefined && to !== undefined && isAboutGraph(context)) return planGraphChange({ across: [from, to] }, context);
      }
      const height = kept.length === 1 && sizes && Object.keys(sizes).length === 1 ? sizes.height : undefined;
      if (height && typeof height === "object" && "times" in height && isAboutGraph(context)) return planGraphChange({ size: height.times }, context);
      if (scale !== undefined && Object.keys(action.change).length === 1 && isAboutGraph(context)) return planGraphChange({ size: scale }, context);
      // With no picture to change, "make it twice as tall" can only be about the function.
      if (height && typeof height === "object" && "times" in height && !hasFigure && scene.current !== null) return planCurveMove({ do: "move-curve", move: { stretchUp: String(height.times) }, target: { ref: "current" } }, context);
      // "Change the function to x cubed" is about the line being worked on, unless that is a picture.
      const { expression, ...others } = action.change;
      const isPicture = context.blocks.some((b) => b.id === context.selected?.id && b.type === "visualisation");
      if (expression === undefined || Object.keys(others).length > 0 || isPicture || scene.current === null) return planFigureChange(action.change, context);
      return planCorrection([{ kind: "similar", to: expression }], [{ json: expression, latex: write(expression), weight: 1, choices: [] }], context);
    }
    case "area": {
      // "Show the area", once an integral has been worked out, is the area it measures.
      const line = scene.line === null || action.target.ref !== "current" || action.from !== null || action.to !== null ? undefined : scene.entries[scene.line];
      const integral = line ? readIntegral(line.latex) : null;
      const ends = integral ? { from: await rawOf(integral.from, math), to: await rawOf(integral.to, math) } : {};
      return planFigure({ ...action, ...ends }, context, (graph) => planGraph(graph, context));
    }
    case "measure": return planMeasure(action, context);
    case "solid": case "revolve": case "surface": case "picture": case "play": return planFigure(action, context, (graph) => planGraph(graph, context));

    case "name":
      return { summary: `Call this (${action.name})`, options: about(entryOf(action.target, scene), (id) => ({ kind: "name", id, name: action.name })) };
    case "remove": {
      const curve = action.target.ref === "nth" && scene.drawn.length >= 2 && action.target.of === "curve" ? action.target.n : null;
      if (curve !== null) return planGraphChange({ curve: { which: curve, change: "remove" } }, context);
      // "The second line" is a curve where nothing is written but there is a graph.
      if (action.target.ref === "nth" && scene.entries.every((e) => e.isApart) && isAboutGraph(context)) return planGraphChange({ curve: { which: action.target.n, change: "remove" } }, context);
      if (action.target.ref === "current" && context.selected && !scene.entries.some((e) => e.id === context.selected!.id)) {
        const { id, preview } = context.selected;
        return { summary: "Remove this", options: [{ latex: null, label: preview, note: null, weight: 1, choices: [], step: { kind: "remove", id } }] };
      }
      return { summary: "Remove this", options: about(entryOf(action.target, scene), (id) => ({ kind: "remove", id })) };
    }
    case "select":
      return { summary: "Work on this", options: about(entryOf(action.target, scene), (id) => ({ kind: "select", id })) };
    case "same-variable": return fail("Say what to do next, and the same variable will be used.");
  }
}

/** Each way of taking it is worked out, and the person says which they meant. */
async function planEither(ways: { label: string; action: Action }[], context: PlanContext): Promise<Plan> {
  const options = await attempt(ways, async ({ label, action }) => {
    const [best] = (await planAction(action, context)).options;
    return [{ ...best!, label: best!.label ? `${label}: ${best!.label}` : label, weight: 1 / ways.length }];
  });
  return { summary: "Choose what to do", options, isTold: true };
}

const about = (subjects: Subject[], step: (id: string) => Step): Option[] =>
  subjects.filter((s) => s.entry && !s.entry.isApart).map((s) => ({ latex: s.entry!.latex, label: null, note: null, weight: s.weight, choices: [], step: step(s.entry!.id) }));

/** After d/dx(x³) = 3x², "the second derivative" is that of x³, not of 3x². */
function higherDerivative(subject: Subject, order: number, scene: Scene): [string, number] {
  const { entry } = subject;
  if (order < 2 || entry?.origin?.operation !== "differentiate") return [subject.latex, order];
  const source = sourceOf(entry, scene);
  return source && !source.isApart ? [source.operand, order] : [subject.latex, order - 1];
}

/** A straight line has no turning points, so after a tangent they are those of the curve it touches. */
function curveBehind(s: Subject, aspect: FunctionAspect, scene: Scene): Subject {
  const isLine = s.entry?.origin?.operation === "tangent" || s.entry?.origin?.operation === "normal";
  const curve = isLine && ["stationary_points", "inflections", "concavity", "asymptotes", "monotonicity"].includes(aspect) ? sourceOf(s.entry!, scene) : null;
  return curve ? { ...s, latex: curve.operand, entry: curve } : s;
}

/** Says which of the points are the highest and which the lowest. */
function kinds(value: OperationValue): OperationValue {
  const named = value.parts.map(({ latex, label }) => ({ latex, kind: /^local (maximum|minimum)$/.exec(label ?? "")?.[1] ?? (label && /inflection/.test(label) ? "point of inflection" : null) }));
  if (named.length === 0 || named.some((p) => p.kind === null) || !named.every((p) => value.latex.includes(p.latex))) return value;
  return { ...value, latex: named.map((p) => `\\text{${p.kind} }${p.latex}`).join(",\\quad ") };
}

async function evaluate(s: Subject, { math, angleUnit, scene }: PlanContext): Promise<Option> {
  const call = s.entry === null ? calledIn(s.latex, scene) : null;
  if (call) {
    const about: Subject = { latex: call.entry.latex, entry: call.entry, weight: s.weight, choices: s.choices };
    return located(answeredFor(about, await operate({ op: "substitute", expression: about.latex, values: [{ symbol: call.symbol, value: call.value }] }, math), "substitute"), call.value);
  }
  if (!hasRelation(s.latex)) {
    const result = await math("evaluate", { latex: s.latex, angleUnit });
    if (result.status === "value") {
      const { exact, decimal, note } = result.value;
      const shown = exact ?? decimal?.latex ?? "";
      const latex = `${s.latex}${exact === null && decimal?.relation === "≈" ? "\\approx " : "="}${shown}`;
      const origin = { author: "engine", operation: "evaluate", check: { status: "computed", how: "Worked out by the maths engine." }, operand: shown, given: givenOf(s) } as const;
      return { latex, label: null, note, weight: s.weight, choices: s.choices, step: { kind: "equation", latex, origin, from: fromOf(s) } };
    }
    if (result.status === "issue" && result.issue.code !== "undefined-symbol") fail(result.issue.message);
  }
  // With letters in it there is no one value, but it may still come down to something shorter.
  const value = await operate({ op: "transform", expression: s.latex, into: "simplified" }, math);
  if (compact(value.latex) === compact(s.latex)) fail("Its letters have no values yet, so there’s nothing to work out. Say what to substitute.");
  return answeredFor(s, value, "transform_expression");
}

async function planSubstitution(action: Extract<Action, { do: "substitute" }>, context: PlanContext): Promise<Plan> {
  const { math, scene } = context;
  let given: { latex: string; symbol: string | null; from: string[]; weight: number; choices: Reading["choices"] }[];
  let avoid: string | null = null;
  if (action.from) {
    const source = entryOf(action.from, scene)[0]!;
    avoid = source.entry!.id;
    const parts = /^([a-zA-Z](?:_\{?\w+\}?)?)=([^=]+)$/.exec(compact(source.latex) === source.latex.replace(/\s/g, "") ? source.latex : source.latex.trim());
    if (!parts) return fail("To substitute an equation, it has to give one letter, such as $y=2x$. Solve it for a letter first.");
    given = [{ latex: parts[2]!, symbol: parts[1]!, from: [avoid], weight: 1, choices: [] }];
  } else {
    given = action.value.map((r) => ({ latex: r.latex, symbol: action.symbol, from: [], weight: r.weight, choices: r.choices }));
  }
  const subjects = subjectsOf(action.target, scene).filter((s) => s.entry === null || s.entry.id !== avoid);
  if (subjects.length === 0) {
    // "Substitute this into it" can only mean the one before.
    const index = scene.entries.findIndex((e) => e.id === avoid);
    const before = scene.entries[index - 1] ?? fail("There’s nothing else on this page to substitute it into.");
    subjects.push({ latex: before.operand, entry: before, weight: 1, choices: [] });
  }
  const ways = subjects.flatMap((s) => given.map((g) => ({ s, g })));
  return {
    summary: "Substitute",
    options: await attempt(ways, async ({ s, g }) => {
      const letters = variablesIn(await rawOf(s.latex, math));
      const wanted = g.symbol ?? context.variable;
      if (wanted !== null && !letters.includes(wanted)) fail(`There’s no $${wanted}$ in $${s.latex}$.`);
      const symbols = wanted !== null ? [wanted] : letters;
      if (symbols.length === 0) fail("There’s no letter here to substitute for.");
      return Promise.all(symbols.map(async (symbol) => {
        const value = await operate({ op: "substitute", expression: s.latex, values: [{ symbol, value: g.latex }] }, math);
        return { ...located(answered(value, "substitute", [...fromOf(s), ...g.from], (s.weight * g.weight) / symbols.length, [...s.choices, ...g.choices]), g.latex), label: symbols.length > 1 ? `$${symbol}=${g.latex}$` : null };
      }));
    }),
  };
}

// ------------------------------------------------------------ rearrangement

export const SIDES: Record<SideOperation, string> = {
  add: "Add to both sides", subtract: "Subtract from both sides", multiply: "Multiply both sides", divide: "Divide both sides",
  square: "Square both sides", cube: "Cube both sides", "square root": "Take square roots", ln: "Take logarithms",
};
const FLIPPED: Record<string, string> = { Less: "Greater", Greater: "Less", LessEqual: "GreaterEqual", GreaterEqual: "LessEqual" };

async function equationOf(s: Subject, math: Calculate): Promise<{ head: string; left: MathJson; right: MathJson }> {
  const json = flatten(await rawOf(s.latex, math));
  const [left, right, more] = argsOf(json);
  if (!RELATIONS.has(headOf(json) ?? "") || right === undefined || more !== undefined) return fail(`$${s.latex}$ isn’t an equation with two sides.`);
  return { head: headOf(json)!, left: left!, right };
}

/** The engine tidies equations. Inequalities it can't, so those are left as they come. */
async function tidied(head: string, left: MathJson, right: MathJson, math: Calculate): Promise<{ latex: string; origin: Omit<Origin, "fingerprint"> }> {
  const latex = write([head, left, right]);
  const how = "Done to both sides by MathLab.";
  if (head === "Equal") {
    const result = await math("operate", { op: "transform", expression: latex, into: "simplified" });
    if (result.status === "done") return { latex: result.value.latex, origin: byEngine({ ...result.value, check: { status: "computed", how } }, "both_sides") };
  }
  await requireReadable(latex, math);
  return { latex, origin: { author: "engine", operation: "both_sides", check: { status: "computed", how }, operand: null } };
}

async function planBothSides(operation: SideOperation, values: Reading[] | null, target: Target, { math, scene }: PlanContext): Promise<Plan> {
  const given: (Reading | null)[] = values ?? [null];
  const ways = subjectsOf(target, scene).flatMap((s) => given.map((v) => ({ s, v })));
  return {
    summary: SIDES[operation],
    options: await attempt(ways, async ({ s, v }) => {
      const { head, left, right } = await equationOf(s, math);
      const value = v?.json ?? 0;
      const letters = v ? variablesIn(value) : [];
      const isStrict = head !== "Equal" && head !== "NotEqual";
      let [relation, note]: [string, string | null] = [head, null];
      if (operation === "multiply" || operation === "divide") {
        if (value === 0) fail(operation === "divide" ? "Both sides can’t be divided by 0." : "Multiplying both sides by 0 would lose the equation.");
        if (letters.length > 0) {
          if (isStrict) fail(`Whether the sign turns round depends on $${v!.latex}$, so MathLab can’t do this.`);
          note = `This assumes $${v!.latex}$ isn’t 0.`;
        } else if (isStrict && (headOf(value) === "Negate" || (typeof value === "number" && value < 0))) relation = FLIPPED[head] ?? head;
      } else if (operation === "square") {
        if (isStrict) fail("Squaring both sides of an inequality isn’t always valid, so MathLab won’t do it.");
        note = "Squaring can add solutions, so check them in the original equation.";
      } else if ((operation === "square root" || operation === "ln") && isStrict) fail("MathLab only does this to equations.");
      const apply = (side: MathJson): MathJson => {
        switch (operation) {
          case "add": return ["Add", side, value];
          case "subtract": return ["Add", side, ["Negate", value]];
          case "multiply": return ["Multiply", value, side];
          case "divide": return ["Divide", side, value];
          case "square": return ["Power", side, 2];
          case "cube": return ["Power", side, 3];
          case "square root": return ["Sqrt", side];
          case "ln": return ["Ln", side];
        }
      };
      const { latex, origin } = await tidied(relation, apply(left), apply(right), math);
      return [{ latex, label: null, note, weight: s.weight * (v?.weight ?? 1), choices: [...s.choices, ...(v?.choices ?? [])], step: { kind: "equation", latex, origin, from: fromOf(s) } }];
    }),
  };
}

const text = (json: MathJson) => JSON.stringify(flatten(json));
const negated = (json: MathJson): MathJson => (headOf(json) === "Negate" ? argsOf(json)[0]! : typeof json === "number" ? -json : ["Negate", json]);
const positive = (json: MathJson): MathJson => (headOf(json) === "Negate" ? argsOf(json)[0]! : typeof json === "number" ? Math.abs(json) : json);

/** Moves a term across, changing its sign, or a factor of a whole side, by dividing. */
async function planMove(terms: Reading[], target: Target, { math, scene }: PlanContext): Promise<Plan> {
  const ways = subjectsOf(target, scene).flatMap((s) => terms.map((term) => ({ s, term })));
  return {
    summary: "Move to the other side",
    options: await attempt(ways, async ({ s, term }) => {
      const { head, left, right } = await equationOf(s, math);
      const wanted = text(positive(flatten(term.json)));
      const sides = [left, right] as const;
      const moves = await Promise.all(sides.flatMap((side, i) => {
        const other = sides[1 - i]!;
        const parts = headOf(side) === "Add" ? argsOf(side) : [side];
        return parts.flatMap((part, k) => {
          if (text(positive(part)) !== wanted || part === 0) return [];
          const rest = parts.filter((_, j) => j !== k);
          const kept: MathJson = rest.length === 0 ? 0 : rest.length === 1 ? rest[0]! : ["Add", ...rest];
          const joined: MathJson = ["Add", ...(other === 0 ? [] : headOf(other) === "Add" ? argsOf(other) : [other]), negated(part)];
          const crossed = argsOf(joined).length === 1 ? argsOf(joined)[0]! : joined;
          return [tidied(head, i === 0 ? kept : crossed, i === 0 ? crossed : kept, math)];
        });
      }));
      if (moves.length === 0) {
        const factor = sides.findIndex((side) => headOf(side) === "InvisibleOperator" && argsOf(side).some((f) => text(f) === wanted));
        if (factor < 0) return fail(`$${term.latex}$ isn’t a term of $${s.latex}$.`);
        return (await planBothSides("divide", [term], s.entry ? { ref: "current" } : target, { math, angleUnit: "radians", variable: null, selected: null, blocks: [], scene: s.entry ? { ...scene, current: scene.entries.indexOf(s.entry) } : scene })).options;
      }
      return moves.map(({ latex, origin }) => ({
        latex, label: null, note: null, weight: (s.weight * term.weight) / moves.length, choices: term.choices, step: { kind: "equation", latex, origin, from: fromOf(s) } as const,
      }));
    }),
  };
}

// --------------------------------------------------------------- corrections

const summaryOf = (edit: Edit): string => {
  switch (edit.kind) {
    case "replace": return `Change $${write(edit.from)}$ to $${write(edit.to)}$`;
    case "function": return `Change to ${edit.to === "Ln" ? "ln" : edit.to.toLowerCase()}`;
    case "slot": return `Change the ${edit.slot}`;
    case "sign": return `Change to a ${edit.to} sign`;
    case "similar": return `Change to $${write(edit.to)}$`;
    case "remove": return `Remove $${write(edit.what)}$`;
    case "unbracket": return edit.which === "all" ? "Remove the brackets" : `Remove the ${edit.which} pair of brackets`;
    case "bracket": return `Put brackets around $${write(edit.what)}$`;
  }
};
const missing = (edit: Edit, latex: string): string => {
  switch (edit.kind) {
    case "replace": return `There’s no $${write(edit.from)}$ in $${latex}$.`;
    case "function": return edit.from ? `There’s no ${edit.from.toLowerCase()} in $${latex}$.` : `There’s no function to change in $${latex}$.`;
    case "slot": return `$${latex}$ has no ${edit.slot} to change.`;
    case "remove": return `There’s no $${write(edit.what)}$ to remove from $${latex}$.`;
    case "unbracket": return `There are no brackets in $${latex}$.`;
    case "sign": case "similar": case "bracket": return `It isn’t clear what to change in $${latex}$.`;
  }
};

/** Graphs of a formula follow it when it is changed, if the new one can be drawn. */
async function following(before: string, latex: string, { blocks }: PlanContext): Promise<Step[]> {
  const graphs = blocks.flatMap((b) => (b.type === "graph" ? curvesOn(b).filter((e) => sameCurve(e.latex, before)).map((e) => ({ id: b.id, from: e.latex, hasMarks: b.content.items.some(isMark) })) : []));
  const to = graphs.length > 0 ? await asCurve(latex) : null;
  if (to === null) return [];
  // Points marked on the old curve wouldn't be on the new one.
  return graphs.map(({ id, from, hasMarks }) => ({ kind: "regraph", id, label: "Graph changed", change: { swap: { from, to }, ...(hasMarks ? { isUnmarked: true } : {}) } }));
}

/** Changes only what was named, in what is being worked on. */
/** Whether two expressions multiply out to the same thing. Doubt counts as a difference. */
async function isSameThing(first: string, second: string, math: PlanContext["math"]): Promise<boolean> {
  try {
    const [a, b] = await Promise.all([first, second].map((expression) => operate({ op: "transform", expression, into: "expanded" }, math)));
    return a!.latex === b!.latex;
  } catch {
    return false;
  }
}

export async function planCorrection(edits: Edit[], whole: Reading[] | null, context: PlanContext): Promise<Plan> {
  const { math, scene } = context;
  const [edit] = edits;
  // An integral that has been worked out is worked out again, since only then is its answer right.
  const line = scene.line === null ? undefined : scene.entries[scene.line];
  if (edit?.kind === "slot" && /limit$/.test(edit.slot) && line?.origin?.operation === "integrate" && !line.isPending) {
    return planLimits({ do: "change-limits", from: edit.slot === "lower limit" ? edit.to : null, to: edit.slot === "lower limit" ? null : edit.to }, context);
  }
  // A figure's limits are changed on the figure.
  if (edit?.kind === "slot" && /limit$/.test(edit.slot) && context.blocks.some((b) => b.id === context.selected?.id && b.type === "visualisation")) {
    return planFigureChange(edit.slot === "lower limit" ? { from: edit.to } : { to: edit.to }, context);
  }
  const subjects = entryOf({ ref: "current" }, scene);
  // Taking the brackets off (x + 2)(x − 3) and leaving the rest would make it something else, and nobody means that.
  if (edit?.kind === "unbracket" && edit.which === "all" && subjects.length === 1) {
    const { latex } = subjects[0]!;
    const [bare] = applyEdit(await rawOf(latex, math), edit);
    if (bare && !(await isSameThing(latex, write(bare.json), math))) return planAction({ do: "transform", into: "expanded", target: { ref: "current" } }, context);
  }
  const summary = summaryOf(edits[0]!);
  const options = await attempt(subjects, async (s) => {
    const { id, latex: before } = s.entry!;
    const json = await rawOf(before, math);
    // The engine reads these as d and as decimals, so writing them again would change them.
    if (/\\partial|\\%/.test(before)) fail("MathLab can’t change this one in words without altering its notation. Edit it directly.");
    const found: Option[] = [];
    for (const [k, edit] of edits.entries()) {
      const results = applyEdit(json, edit);
      for (const { json: next, place } of results) {
        const latex = write(next);
        if (compact(latex) === compact(before)) continue;
        await requireReadable(latex, math);
        const also = await following(before, latex, context);
        found.push({
          also, latex, label: place === "everywhere" ? "Everywhere" : null, note: null, weight: s.weight / results.length / edits.length, choices: whole?.[k]?.choices ?? [], step: { kind: "change", id, latex },
        });
      }
    }
    if (found.length > 0) return found;
    // "I meant x cubed" may be the whole of it over again.
    if (whole) return whole.map((r) => ({ latex: r.latex, label: null, note: null, weight: s.weight * r.weight * 0.7, choices: r.choices, step: { kind: "change", id, latex: r.latex } as const }));
    return fail(missing(edits[0]!, before));
  });
  return { summary, options };
}
