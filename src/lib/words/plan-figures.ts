import { describeFigure, figureDefinitions, figureLabel, formulaOf, integralLatex, readIntegral, readSum, sumLatex } from "@/lib/notebook/figure-definitions";
import type { Figure, FigureKind, FigureOf, Shape } from "@/lib/notebook/figures";
import type { BlockOf } from "@/lib/notebook/model";
import { trackOf } from "@/lib/visualisation/playback";
import { workOut } from "@/lib/visualisation/worked";
import type { Check } from "@/lib/math/operation-types";
import type { MathJson } from "@/lib/math/types";
import { alike, edited, newSolid, settled, suits, whatIn, type FigureEdit } from "./figure-edits";
import type { FigureAction } from "./figure-words";
import type { Action, Target } from "./interpret";
import { numberOf } from "./phrases";
import { attempt, drawnFrom, fail, subjectsOf, write, type Drawn, type Option, type Plan, type PlanContext, type Subject } from "./planning";

/** Works out the pictures asked for in words, and the changes to those on the page. */

type Asked<K extends FigureAction["do"]> = Extract<FigureAction, { do: K }>;
type Shown = BlockOf<"visualisation">;

/** A figure in a few words, with its mathematics set as such. */
export function sketchOf(figure: Figure): { latex: string | null; label: string | null } {
  switch (figure.kind) {
    case "summation": return { latex: sumLatex(figure), label: `${figure.to - figure.from + 1} terms, as ${{ terms: "bars", "partial-sums": "a running total", geometric: "shapes" }[figure.view]}` };
    case "area": return { latex: integralLatex(figure), label: figure.method === "none" ? null : `${figure.strips} ${{ left: "left rectangles", right: "right rectangles", midpoint: "midpoint rectangles", trapezium: "trapeziums" }[figure.method]}` };
    case "revolution": return { latex: formulaOf(figure.expression), label: `From $${figure.from}$ to $${figure.to}$, turned ${figure.angle < 360 ? `${figure.angle}° ` : ""}about the ${figure.axis}-axis` };
    case "surface": return { latex: formulaOf(figure.expression), label: "As a surface" };
    case "solid": case "form": { const words = describeFigure(figure); return { latex: null, label: words[0]!.toUpperCase() + words.slice(1) }; }
  }
}

const optionFor = (figure: Figure, drawn: Drawn | null, weight: number, choices: Option["choices"], note: string | null = null): Option =>
  ({ ...sketchOf(figure), note, weight, choices, step: { kind: "figure", figure, drawn } });

const shownIn = ({ blocks }: PlanContext): Shown[] => blocks.filter((b): b is Shown => b.type === "visualisation");
const selectedIn = (context: PlanContext): Shown | undefined => shownIn(context).find((b) => b.id === context.selected?.id);

// ----------------------------------------------------------------- limits

/** Where a region starts and stops when nobody has said: where the curve meets the axis, or somewhere it can be drawn. */
async function limitsFor(latex: string, make: (from: string, to: string) => Figure, { math }: PlanContext): Promise<Figure> {
  const tried: [string, string][] = [["0", "2"], ["1", "3"]];
  const found = await math("operate", { op: "analyse", expression: latex, variable: null, aspect: "intercepts" });
  if (found.status === "done") {
    const at = found.value.parts.filter((p) => p.label !== "y-intercept").map((p) => /^\\left\((.+),0\\right\)$/.exec(p.latex)?.[1]).filter((x) => x !== undefined);
    if (at.length > 1) tried.unshift([at[0]!, at.at(-1)!]);
  }
  let message: string | null = null;
  for (const [from, to] of tried) {
    const figure = make(from, to);
    const { issue } = await workOut(figure, math);
    if (!issue) return figure;
    message ??= issue.message;
  }
  return fail(message!);
}
const CHOSEN = (figure: { from: string; to: string }) => `MathLab chose to go from $${figure.from}$ to $${figure.to}$. To change that, write something like “make it from 1 to 3”.`;

/** A region under a curve, given by an integral, or by a function with limits or without. */
async function regionPlan<K extends "area" | "revolution">(
  summary: string, target: Target, limits: { from: MathJson | null; to: MathJson | null }, make: (region: { expression: string; from: string; to: string }) => FigureOf<K>, context: PlanContext,
): Promise<Plan> {
  if ((limits.from === null) !== (limits.to === null)) fail("Say where it starts and where it stops, such as “from 0 to 2”.");
  const given = limits.from === null ? null : { from: write(limits.from), to: write(limits.to!) };
  let isTold = false;
  const options = await attempt(sourcesFor(target, context), async (s) => {
    const integral = readIntegral(s.entry?.latex ?? s.latex) ?? readIntegral(s.latex);
    const expression = integral?.expression ?? s.latex;
    const known = given ?? integral;
    const figure = known ? await settled(make({ expression, from: known.from, to: known.to }), context.math) : await limitsFor(expression, (from, to) => make({ expression, from, to }), context);
    isTold ||= !known;
    return [optionFor(figure, { latex: s.latex, from: s.entry?.id ?? null }, s.weight, s.choices, known ? null : CHOSEN(figure as FigureOf<"area">))];
  });
  return { summary, options, isTold };
}

/** "This" can be the region that is already drawn, or else an expression. */
function sourcesFor(target: Target, context: PlanContext): Subject[] {
  const figure = target.ref === "current" ? selectedIn(context)?.content.figure : undefined;
  if (figure && (figure.kind === "area" || figure.kind === "revolution")) return [{ latex: integralLatex(figure), entry: null, weight: 1, choices: [] }];
  return subjectsOf(target, context.scene);
}

// ----------------------------------------------------------------- making

const base = <K extends FigureKind>(kind: K) => figureDefinitions[kind].create() as FigureOf<K>;

export async function surfacePlan(subjects: Subject[], { math }: PlanContext): Promise<Plan> {
  return {
    summary: "Draw the surface",
    options: await attempt(subjects, async (s) => [optionFor(await settled({ ...base("surface"), expression: formulaOf(s.latex) }, math), drawnFrom(s), s.weight, s.choices)]),
  };
}

async function planArea({ from, to, method, strips, target }: Asked<"area">, context: PlanContext): Promise<Plan> {
  const start = { ...base("area"), method };
  if (strips !== null && !(Number.isInteger(strips) && strips >= 1 && strips <= 1000)) fail("There can be from 1 to 1000 strips.");
  return regionPlan<"area">(method === "none" ? "Show the area" : "Show the area in strips", target, { from, to }, (region) => ({ ...start, ...region, strips: strips ?? start.strips }), context);
}

async function planRevolution(action: Asked<"revolve">, context: PlanContext): Promise<Plan> {
  const { axis, degrees, from, to, target } = action;
  if (degrees !== null && (degrees <= 0 || degrees > 360) && from !== null) fail("It can turn by up to 360 degrees.");
  const selected = target.ref === "current" ? selectedIn(context) : undefined;
  const onlyFigure = target.ref === "current" && context.scene.entries.length === 0 ? shownIn(context).at(-1) : undefined;
  const block = selected ?? onlyFigure;
  const figure = block?.content.figure;
  if (figure?.kind === "solid") {
    if (axis === null && degrees === null) fail("Say how far, such as “turn it 45 degrees about the z axis”.");
    return refigure([block!], { turn: { axis: axis ?? "z", degrees: degrees ?? 90 } }, context);
  }
  if (axis === "z") return fail("A region under a curve is flat, so it turns about the x-axis or the y-axis.");
  if (figure?.kind === "revolution" || figure?.kind === "form") {
    return refigure([block!], { ...(axis ? { axis } : {}), ...(degrees !== null ? { angle: degrees } : {}), ...(from !== null && to !== null ? { from, to } : {}) }, context);
  }
  const start = { ...base("revolution"), axis: axis ?? "x", angle: degrees ?? 360 } as const;
  if (start.angle <= 0 || start.angle > 360) fail("It can turn by up to 360 degrees.");
  return regionPlan<"revolution">(`Turn it about the ${start.axis}-axis`, target, { from, to }, (region) => ({ ...start, ...region }), context);
}

async function planPicture({ view, target }: Asked<"picture">, context: PlanContext, draw: (action: Extract<Action, { do: "graph" }>) => Promise<Plan>): Promise<Plan> {
  const subjects = subjectsOf(target, context.scene);
  const sumIn = (s: Subject) => readSum(s.entry?.latex ?? s.latex) ?? readSum(s.latex);
  if (subjects.some(sumIn)) {
    return {
      summary: "Show the sum",
      options: await attempt(subjects.filter(sumIn), async (s) => {
        const sum = sumIn(s)!;
        const figure = await settled({ ...base("summation"), ...sum, view: view ?? (sum.infinite ? "partial-sums" : "terms") }, context.math);
        return [optionFor(figure, drawnFrom(s), s.weight, s.choices)];
      }),
    };
  }
  if (view) fail("Only a sum with limits can be shown like that, such as “the sum of k squared from 1 to 10”.");
  if (subjects.some((s) => readIntegral(s.entry?.latex ?? s.latex))) return planArea({ do: "area", from: null, to: null, method: "none", strips: null, target }, context);
  return draw({ do: "graph", target, others: [], range: null, isAdded: false });
}

// -------------------------------------------------------------- measuring

const MEASURE = { volume: "volume", surface: "surface area", section: "area of the cut" } as const;
const EXAMPLE: Record<Shape, string> = { cube: "sides of 3", cuboid: "length 2, width 3 and height 4", sphere: "radius 4", cylinder: "radius 2 and height 5", cone: "radius 3 and height 5", plane: "length 2 and width 3" };
type Size = { symbol: string; formula: string; latex: string; exact: boolean; decimal: string | null; check: Check };

/** How big a solid on the page is, from the same working as is shown beside it. */
export async function planMeasure({ of, shape }: Extract<Action, { do: "measure" }>, context: PlanContext): Promise<Plan> {
  const isSolid = ({ content: { figure } }: Shown) => (shape === null ? ["solid", "revolution", "form"].includes(figure.kind) : figure.kind === "solid" && figure.shape === shape);
  const selected = selectedIn(context);
  const block = selected && isSolid(selected) ? selected : shownIn(context).findLast(isSolid);
  const what = of.map((m) => MEASURE[m]).join(" and ");
  if (!block) return fail(`There’s no ${shape ?? "solid"} on this page to find the ${what} of.`, [`Draw a ${shape ?? "cylinder"} with ${EXAMPLE[shape ?? "cylinder"]}`]);
  const { figure } = block.content;
  const summary = `Find the ${what}`;
  const line = ({ symbol, formula, latex, exact, decimal, check }: Size): Option => {
    const written = `${symbol}=${formula}${exact ? "=" : "\\approx "}${latex}${decimal ? `${isShort(latex, decimal) ? "=" : "\\approx "}${decimal}` : ""}`;
    return { latex: written, label: null, note: null, weight: 1, choices: [], step: { kind: "equation", latex: written, from: [], origin: { author: "engine", operation: "measure", check, operand: latex } } };
  };
  if (figure.kind === "solid") {
    const { radius, height, width, length, section } = figure;
    const result = await context.math("solid", { shape: figure.shape, radius, height, width, length, section });
    if (result.status === "issue") return fail(result.issue.message);
    const { measurements, section: cut } = result.value;
    const sizes = of.map((m): Size => {
      if (m === "section") return cut ? { ...cut, symbol: "A", check: { status: "computed", how: "Worked out from the formula." } } : fail(`The ${figure.shape} isn’t cut anywhere yet.`, ["Cut it in half"]);
      return measurements.find((x) => (m === "volume" ? x.name === "Volume" : x.name !== "Volume")) ?? fail("A plane is flat, so it has no volume.", ["Find the area"]);
    });
    return several(summary, sizes.map(line));
  }
  if (figure.kind === "revolution" && of.join() === "volume") {
    const { expression, from, to, axis, parameters } = figure;
    const result = await context.math("revolution", { expression, from, to, axis, parameters: parameters.map(({ symbol, value }) => ({ symbol, value })) });
    if (result.status === "issue") return fail(result.issue.message);
    const { volume, integral, method } = result.value;
    return several(summary, [line({ ...volume, symbol: "V", formula: integral, check: { status: "computed", how: method } })]);
  }
  // A drawn solid is only measured as it is built.
  const { facts, issue } = await workOut(figure, context.math);
  if (issue) return fail(issue.message);
  const found = of.map((m) => facts.find((f) => f.name === { volume: "Volume", surface: "Surface area", section: "" }[m]) ?? fail(`MathLab can’t work out the ${MEASURE[m]} of this one.`));
  return several(summary, found.map(({ latex }): Option => ({ latex, label: null, note: null, weight: 1, choices: [], step: { kind: "equation", latex, from: [], origin: { author: "engine", operation: "measure", check: { status: "computed", how: "Worked out from the shape as it is drawn." }, operand: null } } })));
}
/** 729/8 is 91.125 exactly, and 15π is only near 47.124. */
const isShort = (latex: string, decimal: string): boolean => {
  const [, top, bottom] = /^\\frac\{(\d+)\}\{(\d+)\}$/.exec(latex) ?? [];
  if (top === undefined || !/^\d+(?:\.\d+)?$/.test(decimal)) return false;
  const [whole, places = ""] = decimal.split(".");
  return BigInt(top) * 10n ** BigInt(places.length) === BigInt(whole! + places) * BigInt(bottom!);
};
/** Volume and surface area together are one line. */
function several(summary: string, options: Option[]): Plan {
  const [first, ...others] = options as [Option, ...Option[]];
  if (others.length === 0) return { summary, options: [first] };
  const latex = options.map((o) => o.latex).join(",\\quad ");
  return { summary, options: [{ ...first, latex, step: { ...(first.step as Extract<Option["step"], { kind: "equation" }>), latex, origin: { ...(first.step as Extract<Option["step"], { kind: "equation" }>).origin!, operand: null } } }] };
}

// --------------------------------------------------------------- changing

async function refigure(blocks: Shown[], change: FigureEdit, { math }: PlanContext): Promise<Plan> {
  return {
    summary: "Change the figure",
    options: await attempt(blocks, async ({ id, content }) => {
      const figure = await settled(edited(content.figure, change), math);
      if (alike(content.figure, figure)) fail("It’s already like that.");
      return [{ ...sketchOf(figure), note: null, weight: 1 / blocks.length, choices: [], step: { kind: "refigure", id, change } }];
    }),
  };
}

/** "Make it from 0 to 5", said of a graph. */
function viewPlan({ from, to, ...others }: FigureEdit, { blocks, selected }: PlanContext): Plan | null {
  const graphs = blocks.filter((b) => b.type === "graph");
  const graph = graphs.find((b) => b.id === selected?.id) ?? (graphs.length === 1 && !blocks.some((b) => b.type === "visualisation") ? graphs[0] : undefined);
  const [low, high] = [numberOf(from ?? null), numberOf(to ?? null)];
  if (!graph || low === null || high === null || Object.keys(others).length > 0) return null;
  if (low >= high) fail("A graph has to run from a smaller value to a larger one.");
  const words = `From ${low} to ${high}`;
  return { summary: "Change the view", options: [{ latex: null, label: words, note: null, weight: 1, choices: [], step: { kind: "redraw", id: graph.id, drawn: [], range: [low, high] } }] };
}

/** The figure being worked on, or else those that can be changed in this way. */
export async function planFigureChange(change: FigureEdit, context: PlanContext): Promise<Plan> {
  const selected = selectedIn(context);
  const all = shownIn(context);
  if (selected && suits(selected.content.figure, change)) return refigure([selected], change, context);
  const view = viewPlan(change, context);
  if (view) return view;
  const fitting = all.filter((b) => suits(b.content.figure, change));
  if (fitting.length > 0) return refigure(fitting.slice(-4), change, context);
  if (selected) edited(selected.content.figure, change);
  return fail(all.length === 0 ? "There’s no figure on this page to change yet. Make one first, such as “draw a sphere with radius 4”." : `No figure on this page has ${whatIn(change)} to change.`);
}

const STILL: Partial<Record<FigureKind, string>> = {
  area: "Only rectangles and trapeziums can be played. Write “use 20 rectangles” first.",
  solid: "Cut the solid first, by writing “cut it in half”. The cut can then sweep through it.",
  surface: "A surface has no animation.",
  form: "This shape has no animation.",
};
function planPlay({ isPlaying }: Asked<"play">, context: PlanContext): Plan {
  const all = shownIn(context);
  const selected = selectedIn(context);
  if (all.length === 0) fail("There’s no figure on this page to play.");
  const moving = all.filter((b) => trackOf(b.content.figure));
  const blocks = selected ? [selected] : moving.length > 0 ? moving : all.slice(-1);
  const [first] = blocks;
  if (isPlaying && blocks.length === 1 && !trackOf(first!.content.figure)) fail(STILL[first!.content.figure.kind] ?? "This figure has no animation.");
  return {
    summary: isPlaying ? "Play this" : "Pause this",
    options: blocks.slice(-4).map(({ id, content: { figure } }) => ({
      ...sketchOf(figure), label: sketchOf(figure).label ?? figureLabel(figure.kind), note: null, weight: 1 / blocks.length, choices: [], step: { kind: "play", id, isPlaying },
    })),
  };
}

export async function planFigure(action: Exclude<FigureAction, { do: "change-figure" }>, context: PlanContext, draw: (action: Extract<Action, { do: "graph" }>) => Promise<Plan>): Promise<Plan> {
  switch (action.do) {
    case "solid": {
      const { figure, note } = newSolid(base("solid"), action.shape, action.sizes, action.cut);
      return { summary: `Draw a ${action.shape}`, options: [optionFor(await settled(figure, context.math), null, 1, [], note)], isTold: note !== null };
    }
    case "area": return planArea(action, context);
    case "revolve": return planRevolution(action, context);
    case "surface": return surfacePlan(subjectsOf(action.target, context.scene), context);
    case "picture": return planPicture(action, context, draw);
    case "play": return planPlay(action, context);
  }
}
