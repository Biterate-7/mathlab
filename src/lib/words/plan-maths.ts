import { argsOf, headOf } from "@/lib/math/mathjson";
import type { OperationValue, ResultPart } from "@/lib/math/operation-types";
import type { MathJson } from "@/lib/math/types";
import type { BlockOf } from "@/lib/notebook/model";
import { curvesOn, type Scene } from "./context";
import { dataOn, writeData } from "./data";
import type { Reading } from "./grammar";
import type { Action, Part } from "./interpret";
import { numberOf } from "./phrases";
import { answeredFor, attempt, byEngine, combinations, compact, fail, fromOf, MADE, operate, subjectsOf, write, type Option, type Plan, type PlanContext } from "./planning";

/** Polynomials, statistics, chance, vectors, complex numbers, and graphs that are moved: each worked out by the engine. */

type Asked<K extends Action["do"]> = Extract<Action, { do: K }>;
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
export const listed = (parts: string[]): string => (parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`);

// ------------------------------------------------------- part of an answer

const NAMES: Record<Part, string> = { x: "x-intercepts", y: "y-intercept", maximum: "maximum point", minimum: "minimum point", increasing: "increasing", decreasing: "decreasing", vertical: "vertical asymptotes", horizontal: "horizontal asymptotes" };
const isPart = (only: Part, { label, latex }: ResultPart): boolean => {
  switch (only) {
    case "x": return (label?.endsWith("-intercept") ?? false) && (label !== "y-intercept");
    case "y": return label === "y-intercept" || /^\\left\(0,/.test(latex);
    case "maximum": case "minimum": return label === `local ${only}`;
    case "increasing": case "decreasing": return label === only;
    case "vertical": case "horizontal": return label === `${only} asymptote`;
  }
};
/** Notes that are about something that wasn't asked for. */
const isAside = (only: Part, note: string) => (only === "x" ? /y-axis/.test(note) : only === "y" && /x-axis|-axis\.$|These repeat|search was numerical/.test(note) && !/y-axis/.test(note));

/** Keeps what was asked for, as when someone wants the highest point and not the lowest. */
export function narrowed(value: OperationValue, only: Part): OperationValue {
  const parts = value.parts.filter((p) => isPart(only, p));
  const notes = value.notes.filter((note) => !isAside(only, note));
  if (parts.length === 0) {
    if (value.parts.length === 0 && only !== "x" && only !== "y") return value;
    const others = value.parts.filter((p) => /^local /.test(p.label ?? ""));
    const other = only === "maximum" || only === "minimum" ? others.map((p) => `It has a ${p.label} at $${p.latex}$ instead.`) : [];
    const none = only === "increasing" || only === "decreasing" ? `\\text{Never ${only}}` : `\\text{No ${NAMES[only]}}`;
    return { ...value, latex: none, operand: null, parts, notes: [...notes, ...other] };
  }
  const isTrend = only === "increasing" || only === "decreasing";
  const latex = parts.map((p) => (isTrend ? `\\text{${only} on }${p.latex.replace(/^.*?\\in /, "")}` : p.latex)).join(",\\quad ");
  return { ...value, latex, parts, notes, operand: parts.length === 1 && !isTrend ? parts[0]!.latex : null };
}

// ------------------------------------------------------------- polynomials

/** Which power a term such as x² stands for, and of which letter. */
function powerOf(json: MathJson): { power: number; variable: string | null } {
  if (json === 1) return { power: 0, variable: null };
  if (typeof json === "string") return { power: 1, variable: json };
  const [base, power] = argsOf(json);
  if (headOf(json) === "Power" && typeof base === "string" && typeof power === "number" && Number.isInteger(power) && power >= 0) return { power, variable: base };
  return fail("Name a power of one letter, such as “the coefficient of x squared”.");
}
export const DIVIDED = { quotient: "Find the quotient", remainder: "Find the remainder" } as const;

export async function planPolynomial({ operation, by, term, part, variable, target }: Asked<"polynomial">, { math, scene, ...context }: PlanContext): Promise<Plan> {
  const wanted = term && powerOf(term[0]!.json);
  const divisors: (Reading | null)[] = by ?? [null];
  const ways = subjectsOf(target, scene).flatMap((s) => divisors.map((d) => ({ s, d })));
  const letter = wanted?.variable ?? variable ?? context.variable;
  const summary = operation === "divide" ? (part ? DIVIDED[part] : "Divide") : { "partial-fractions": "Split into partial fractions", coefficient: "Find the coefficient", degree: "Find the degree" }[operation];
  return {
    summary, isTold: operation !== "partial-fractions",
    options: await attempt(ways, async ({ s, d }) => {
      const value = await operate({ op: "polynomial", operation, expression: s.latex, by: d?.latex ?? null, power: wanted?.power ?? null, variable: letter }, math);
      const found = part ? value.parts.find((p) => p.label === part) : undefined;
      const shown = found ? { ...value, latex: `\\text{${capital(part!)}}=${found.latex}`, operand: found.latex, notes: [] } : value;
      const name = operation === "coefficient" || operation === "degree" || part === "remainder" ? "describe_polynomial" : operation === "divide" ? "divide_polynomials" : "partial_fractions";
      return [answeredFor(s, shown, name, s.weight * (d?.weight ?? 1), [...s.choices, ...(d?.choices ?? [])])];
    }),
  };
}

// -------------------------------------------------------------- statistics

export const MEASURED: Record<Asked<"statistics">["measure"], string> = {
  mean: "Find the mean", median: "Find the median", mode: "Find the mode", range: "Find the range", variance: "Find the variance", "standard-deviation": "Find the standard deviation", quartiles: "Find the quartiles", "interquartile-range": "Find the interquartile range",
  sum: "Add them up", count: "Count them", maximum: "Find the largest", minimum: "Find the smallest", summary: "Summarise the data", correlation: "Find the correlation", regression: "Find the line of best fit",
};
type Table = BlockOf<"table">;
/** The table being worked on, or the only one there is. */
export function tableIn({ blocks, selected }: PlanContext): Table {
  const tables = blocks.filter((b): b is Table => b.type === "table");
  const chosen = tables.find((b) => b.id === selected?.id) ?? (tables.length === 1 ? tables[0] : undefined);
  return chosen ?? fail(tables.length === 0 ? "There’s no table on this page yet." : "There are several tables on this page. Select the one you mean first.", tables.length === 0 ? ["Make a table of values for x squared"] : []);
}
const MOST_WRITTEN = 40;

export function planData({ lists }: Asked<"data">): Plan {
  const markdown = writeData(lists.map((list) => list.map((r) => r.latex)), "Data:");
  return { summary: "Write these numbers down", options: [{ latex: null, label: null, note: null, weight: 1, choices: [], step: { kind: "text", markdown } }] };
}

export async function planStatistics({ measure, data }: Asked<"statistics">, context: PlanContext): Promise<Plan> {
  const isPaired = measure === "correlation" || measure === "regression";
  const summary = MEASURED[measure];
  const measured = async (lists: string[][], more: Partial<Option>, before: string | null, from: string[]): Promise<Option[]> => {
    if (lists.some((list) => list.some((v) => v.includes("undefined")))) fail("Some values in the table are undefined, so this can’t be worked out from it.");
    const value = await operate({ op: "statistics", measure, data: lists }, context.math);
    const base = { latex: value.latex, label: null, note: value.notes[0] ?? null, weight: 1, choices: [], ...more };
    if (value.table) return [{ ...base, step: { kind: "table", content: value.table, check: value.check, from, given: [] } }];
    return [{ ...base, step: { kind: "equation", latex: value.latex, origin: byEngine(value, measure === "regression" ? "fit_line" : "measure_data"), from, ...(before ? { before } : {}) } }];
  };
  const noted = data === null ? dataOn(context.blocks, context.selected?.id ?? null) : null;
  const at = (id: string | undefined) => context.blocks.findIndex((b) => b.id === id);
  const isTabled = context.blocks.some((b) => b.type === "table" && (b.id === context.selected?.id || at(b.id) > at(noted?.id)));
  if (noted && !isTabled) {
    if (isPaired && noted.lists.length !== 2) fail("That needs two lists of the same length, one for each variable.", ["Correlation of 1, 2, 3 and 2, 4, 5"]);
    if (isPaired || noted.lists.length === 1) return { summary, options: await measured(noted.lists, {}, null, []), isTold: true };
    return { summary, options: await attempt(noted.lists.map((list, i) => ({ list, name: "xy"[i]! })), ({ list, name }) => measured([list], { weight: 0.5, label: `Of $${name}$` }, null, [])), isTold: true };
  }
  if (data === null) {
    const table = context.blocks.some((b) => b.type === "table") ? tableIn(context) : fail("Give the numbers to work with, such as “the mean of 4, 7 and 10”.", ["The mean of 4, 7 and 10"]);
    const { columns, rows } = table.content;
    const column = (i: number) => rows.map((row) => row[i]!);
    if (isPaired) return { summary, options: await attempt([1], () => measured([column(0), column(1)], {}, null, [table.id])), isTold: true };
    // Values of a function are in every column but the first.
    const which = columns.slice(1).map((name, i) => ({ name, i: i + 1 }));
    return { summary, options: await attempt(which, ({ name, i }) => measured([column(i)], { weight: 1 / which.length, label: which.length > 1 ? `Of $${name}$` : null }, null, [table.id])), isTold: true };
  }
  if (isPaired && data.length !== 2) fail("That needs two lists of the same length, one for each variable.", ["Correlation of 1, 2, 3 and 2, 4, 5"]);
  if (!isPaired && data.length > 1) fail("Give one list of numbers at a time.");
  const lists = data.map((list) => list.map((r) => r.latex));
  const count = lists.reduce((n, list) => n + list.length, 0);
  // The numbers aren't on the page yet, and an answer means little without them.
  const before = count > MOST_WRITTEN ? null : writeData(lists, "For");
  return { summary, options: await measured(lists, {}, before, []), isTold: true };
}

// ------------------------------------------------------------------ chance

export async function planProbability({ distribution: d, range }: Asked<"probability">, { math }: PlanContext): Promise<Plan> {
  const model = d.kind === "binomial" ? { kind: d.kind, trials: d.trials.latex, chance: d.chance.latex } : { kind: d.kind, mean: d.mean.latex, deviation: d.deviation.latex };
  const wanted = "between" in range ? { between: [range.between[0].latex, range.between[1].latex] as [string, string] } : { relation: range.relation, value: range.value.latex };
  const value = await operate({ op: "probability", distribution: model, range: wanted }, math);
  return {
    summary: "Find the probability", isTold: value.notes.length > 1,
    options: [{ latex: value.latex, label: null, note: value.notes.slice(1).join(" ") || null, weight: 1, choices: [], step: { kind: "equation", latex: value.latex, origin: byEngine(value, "find_probability"), from: [], before: `With ${value.notes[0]!.replace(/\.$/, "")}:` } }],
  };
}

/** E(X) and Var(X), from the formula for the distribution or by adding up. */
export async function planMoment({ of, distribution: d }: Asked<"moment">, { math }: PlanContext): Promise<Plan> {
  const bracketed = (r: Reading) => (/^\d+(?:\.\d+)?$|^\\frac/.test(r.latex) ? r.latex : `\\left(${r.latex}\\right)`);
  const added = (terms: string[]) => terms.join("+");
  let [formula, sum] = ["", ""];
  if (d.kind === "binomial") {
    const [n, p] = [bracketed(d.trials), bracketed(d.chance)];
    [formula, sum] = of === "mean" ? ["np", `${n}\\times ${p}`] : ["np(1-p)", `${n}\\times ${p}\\times \\left(1-${p}\\right)`];
  } else if (d.kind === "normal") {
    [formula, sum] = of === "mean" ? ["\\mu", d.mean.latex] : ["\\sigma^{2}", `${bracketed(d.deviation)}^{2}`];
  } else {
    if (d.values.length !== d.chances.length) fail(`There are ${d.values.length} values and ${d.chances.length} probabilities. Each value needs its own.`);
    const total = await worked(added(d.chances.map(bracketed)));
    if (total.latex !== "1") fail(`The probabilities add up to $${total.latex}$, and they have to add up to 1.`);
    const mean = added(d.values.map((x, i) => `${bracketed(x)}\\times ${bracketed(d.chances[i]!)}`));
    const squares = added(d.values.map((x, i) => `${bracketed(x)}^{2}\\times ${bracketed(d.chances[i]!)}`));
    [formula, sum] = of === "mean" ? ["\\sum xP(X=x)", mean] : ["\\sum x^{2}P(X=x)-\\mu^{2}", `${squares}-\\left(${(await worked(mean)).latex}\\right)^{2}`];
  }
  if (d.kind === "normal" && of === "standard-deviation") [formula, sum] = ["\\sigma", d.deviation.latex];
  else if (of === "standard-deviation") [formula, sum] = [`\\sqrt{${formula}}`, `\\sqrt{${sum}}`];
  const { latex: found, isRounded } = await worked(sum);
  const name = { mean: "E(X)", variance: "\\operatorname{Var}(X)", "standard-deviation": "\\sigma" }[of];
  const steps = [name, ...(formula === name ? [] : [formula]), ...(sum === found ? [] : [sum])];
  const latex = `${steps.join("=")}${isRounded ? "\\approx " : "="}${found}`;
  return {
    summary: { mean: "Find the expected value", variance: "Find the variance", "standard-deviation": "Find the standard deviation" }[of],
    options: [{ latex, label: null, note: null, weight: 1, choices: [], step: { kind: "equation", latex, from: [], origin: { author: "engine", operation: "moment", check: { status: "computed", how: "Worked out from the formula by the maths engine." }, operand: found } } }],
  };

  async function worked(latex: string): Promise<{ latex: string; isRounded: boolean }> {
    const result = await math("evaluate", { latex, angleUnit: "radians" });
    if (result.status !== "value") return fail("MathLab couldn’t work that out.");
    const { exact, decimal } = result.value;
    // Chances are usually given as decimals, and are answered in them where they end.
    const isEnding = decimal !== null && decimal.relation === "=";
    return isEnding ? { latex: decimal.latex, isRounded: false } : { latex: exact ?? decimal!.latex, isRounded: exact === null };
  }
}

const MOST_COUNTED = 1000;
export async function planCount({ ways, from, taking }: Asked<"count">, { math }: PlanContext): Promise<Plan> {
  const [n, r] = [numberOf(from.json), numberOf(taking.json)];
  if (n === null || r === null || !Number.isInteger(n) || !Number.isInteger(r) || n < 0 || r < 0) return fail("Both have to be whole numbers.");
  if (r > n) fail(`${r} can’t be taken from ${n}.`);
  if (n > MOST_COUNTED) fail(`MathLab counts ways of choosing from up to ${MOST_COUNTED} things.`);
  const isChoice = ways === "combinations";
  const [name, formula] = isChoice ? [`\\binom{${n}}{${r}}`, `\\frac{${n}!}{${r}!\\cdot ${n - r}!}`] : [`{}^{${n}}P_{${r}}`, r === n ? `${n}!` : `\\frac{${n}!}{${n - r}!}`];
  // Worked out both ways: from factorials by the engine, and by multiplying up.
  let product = 1n;
  for (let i = 0; i < r; i += 1) product = (product * BigInt(n - i)) / (isChoice ? BigInt(i + 1) : 1n);
  const result = await math("evaluate", { latex: formula, angleUnit: "radians" });
  const text = product.toString();
  const measured = result.status === "value" ? (result.value.exact ?? result.value.decimal?.latex ?? "").replace(/\\,|\s|\{,\}/g, "") : null;
  const isAgreed = measured === text;
  if (measured !== null && /^\d+$/.test(measured) && !isAgreed) fail("MathLab worked out an answer, but it failed a numerical check, so it isn’t shown.");
  if (text.length > 60) fail("That number is too long to write out.");
  const latex = `${name}=${formula}=${text}`;
  return {
    summary: isChoice ? "Count the choices" : "Count the arrangements",
    options: [{
      latex, label: null, note: isChoice ? "The order doesn’t matter." : "The order matters.", weight: 1, choices: [],
      step: { kind: "equation", latex, from: [], origin: { author: "engine", operation: "count_ways", check: isAgreed ? { status: "verified", how: "Multiplying up gives the same as the factorials." } : { status: "computed", how: "Multiplied up exactly." }, operand: text } },
    }],
  };
}

// ----------------------------------------------------- vectors and complex

const IS_VECTOR = /^\s*(?:(?:\\vec\{?|\\mathbf\{)?[a-zA-Z]\}?\s*=\s*)?(?:\\left\s*)?(?:\(\s*[^=]*,[^=]*\)|\[?\\begin\{|\(\s*\\begin\{)/;
export const VECTOR: Record<Asked<"vector">["operation"], [summary: string, needs: 1 | 2]> = {
  dot: ["Find the dot product", 2], cross: ["Find the cross product", 2], magnitude: ["Find the length", 1], unit: ["Find the unit vector", 1], angle: ["Find the angle between them", 2], distance: ["Find the distance", 2], midpoint: ["Find the midpoint", 2],
};
export async function planVector({ operation, targets }: Asked<"vector">, context: PlanContext): Promise<Plan> {
  const { math, scene } = context;
  const [summary, needs] = VECTOR[operation];
  const isWritten = targets.every((t) => t.ref === "math");
  const entries = scene.entries.filter((e) => IS_VECTOR.test(e.operand));
  // "Magnitude" is said of complex numbers too, and it is what is being worked on that tells.
  const about = scene.current === null ? undefined : scene.entries[scene.current];
  if (operation === "magnitude" && targets[0]!.ref === "current" && about && !IS_VECTOR.test(about.operand) && /(?<![a-zA-Z\\])i(?![a-zA-Z])/.test(about.operand)) return planComplex({ do: "complex", operation: "modulus", target: targets[0]! }, context);
  if (!isWritten && entries.length < (needs === 2 && targets.length === 1 ? 2 : 1)) {
    fail(needs === 2 ? "That needs two of them. Write them in, such as “the distance between (1, 2) and (4, 6)”." : "There’s no vector on this page yet. Write one as (3, 4).", [needs === 2 ? `The ${operation === "angle" ? "angle between" : operation === "distance" ? "distance between" : operation === "midpoint" ? "midpoint of" : `${operation} product of`} (1, 2) and (4, 6)` : "The magnitude of (3, 4)"]);
  }
  const now = scene.current === null ? -1 : entries.indexOf(scene.entries[scene.current]!);
  const vectors: Scene = { ...scene, entries, drawn: [], isOnGraph: false, current: now >= 0 ? now : entries.length === 1 ? 0 : null };
  return {
    summary, isTold: true,
    options: await attempt(combinations(targets, vectors), async (way) => {
      if (way.length !== needs) return fail(needs === 2 ? "That needs two of them, such as (1, 2) and (4, 6)." : "That takes one vector at a time.");
      const value = await operate({ op: "vector", operation, vectors: way.map((s) => s.latex) }, math);
      const weight = way.reduce((product, s) => product * s.weight, 1);
      return [{ ...answeredFor(way[0]!, value, "vector_operation", weight, way.flatMap((s) => s.choices)), step: { kind: "equation", latex: value.latex, origin: byEngine(value, "vector_operation"), from: way.flatMap(fromOf) } }];
    }),
  };
}

export const COMPLEX: Record<Asked<"complex">["operation"], string> = { modulus: "Find the modulus", argument: "Find the argument", conjugate: "Find the conjugate", "real-part": "Find the real part", "imaginary-part": "Find the imaginary part", "polar-form": "Write in polar form" };
export async function planComplex({ operation, target }: Asked<"complex">, { math, scene }: PlanContext): Promise<Plan> {
  // "Mod z" is said of the number being worked on, whatever it is called.
  if (target.ref === "named" && target.name === "z" && !scene.entries.some((e) => e.name === "z" || /^\s*z\s*=/.test(e.latex))) return planComplex({ do: "complex", operation, target: { ref: "current" } }, { math, scene } as PlanContext);
  return {
    summary: COMPLEX[operation], isTold: true,
    options: await attempt(subjectsOf(target, scene), async (s) => [answeredFor(s, await operate({ op: "complex", operation, value: s.latex.replace(/^\s*[a-zA-Z]\s*=/, "") }, math), "complex_operation")]),
  };
}

// ---------------------------------------------------- moves, and extremes

/** The graph a curve is already on. The one that is selected comes first. */
export function graphWith(latex: string[], { blocks, selected }: PlanContext): BlockOf<"graph"> | undefined {
  const graphs = blocks.filter((b): b is BlockOf<"graph"> => b.type === "graph");
  const holds = (graph: BlockOf<"graph">) => { const drawn = curvesOn(graph).map((e) => plain(e.latex)); return latex.every((l) => drawn.includes(plain(l))); };
  return graphs.find((g) => g.id === selected?.id && holds(g)) ?? graphs.findLast(holds);
}
/** The same curve whether or not it is called y. */
const plain = (latex: string) => compact(latex).replace(/^(?:y|[a-zA-Z]\([a-zA-Z]\))=/, "");

export async function planMove({ move, target }: Asked<"move-curve">, context: PlanContext): Promise<Plan> {
  const { math, scene, variable } = context;
  return {
    summary: move.isFlipped || move.isMirrored ? "Reflect it" : move.stretchAcross || move.stretchUp ? "Stretch it" : "Move it", isTold: true,
    options: await attempt(subjectsOf(target, scene), async (s) => {
      const value = await operate({ op: "move_curve", expression: s.latex, variable, move }, math);
      if (plain(value.latex) === plain(s.latex)) fail("Moving it like that leaves the graph as it is.");
      const option = answeredFor(s, value, "move_curve");
      const graph = graphWith([s.latex], context);
      // The new curve goes beside the old one, so that the two can be seen together.
      return [graph ? { ...option, also: [{ kind: "redraw", id: graph.id, drawn: [{ latex: value.operand!, from: MADE }], range: null }] } : option];
    }),
  };
}

export async function planExtreme({ wants, from, to, target }: Asked<"extreme">, { math, scene, variable }: PlanContext): Promise<Plan> {
  return {
    summary: `Find the ${wants}`, isTold: true,
    options: await attempt(subjectsOf(target, scene), async (s) => [answeredFor(s, await operate({ op: "extreme", expression: s.latex, variable, wants, from: write(from), to: write(to) }, math), "find_extreme")]),
  };
}

export const sameCurve = (a: string, b: string): boolean => plain(a) === plain(b);
