import { fitGraph } from "@/lib/graph/fit";
import { MAX_SPAN, MIN_SPAN, panViewport, sameViewport, viewFrom, viewportOf, zoomViewport } from "@/lib/graph/viewport";
import { COLOR_NAMES } from "@/lib/grapher/project/colors";
import { GRAPH_HEIGHT, isConcealed, newExpression, type Expression } from "@/lib/grapher/project/model";
import type { MathJson } from "@/lib/math/types";
import type { NumberStyle } from "@/lib/math/operation-types";
import { formulaOf, readIntegral } from "@/lib/notebook/figure-definitions";
import type { BlockOf, Viewport } from "@/lib/notebook/model";
import { originOf } from "@/lib/notebook/origin";
import { curvesOn, type Entry } from "./context";
import { heightFor, regraphed, shownOn, type Curve, type GraphEdit } from "./drawings";
import type { Action, GraphChange, Interest, TableChange, Target } from "./interpret";
import { isMark } from "./on-graph";
import { numberOf } from "./phrases";
import { planFigureChange } from "./plan-figures";
import { graphWith, listed, sameCurve, tableIn } from "./plan-maths";
import { planTable, rowsOf } from "./plan-results";
import { already, attempt, byEngine, combinations, compact, drawnFrom, fail, fromOf, operate, subjectsOf, write, type Option, type Plan, type PlanContext, type Step, type Subject } from "./planning";

/** Changes to what is already on the page: graphs, tables, the way numbers are written, and the ends of integrals. */

type Asked<K extends Action["do"]> = Extract<Action, { do: K }>;
type Graph = BlockOf<"graph">;

const graphsIn = ({ blocks }: PlanContext): Graph[] => blocks.filter((b): b is Graph => b.type === "graph");

/** The graphs a change could be meant for: the one selected, the only one, or that of what is being worked on. Otherwise any of them. */
function graphsFor(context: PlanContext): Graph[] {
  const graphs = graphsIn(context);
  if (graphs.length === 0) {
    const isFigure = context.blocks.some((b) => b.type === "visualisation");
    return fail(isFigure ? "MathLab can only do that to flat graphs. Turn a figure by dragging it, and scroll over it to look closer." : "There’s no graph on this page yet.", isFigure ? [] : context.scene.current === null ? ["Plot x squared"] : ["Plot this"]);
  }
  const chosen = graphs.find((b) => b.id === context.selected?.id) ?? (graphs.length === 1 ? graphs[0] : undefined);
  if (chosen) return [chosen];
  const now = context.scene.current === null ? undefined : context.scene.entries[context.scene.current];
  const about = now ? graphs.filter((g) => g.links.some((l) => l.blockId === now.id) || curvesOn(g).some((e) => sameCurve(e.latex, now.operand))) : [];
  return about.length === 1 ? about : graphs.slice(-4);
}
const nameOf = (graph: Graph): string => {
  const curves = curvesOn(graph).map((e) => `$${e.latex}$`);
  return curves.length === 0 ? "The empty graph" : `The graph of ${listed(curves.slice(0, 3))}${curves.length > 3 ? " and more" : ""}`;
};

// ------------------------------------------------------ points of interest

const WANTED: Record<Interest, string> = { roots: "roots", intercepts: "intercepts", "y-intercept": "y-intercept", stationary_points: "turning points", maximum: "highest point", minimum: "lowest point", inflections: "points of inflection", meeting: "points where they meet", point: "point" };

interface Found {
  points: string[];
  /** Worth saying, such as that they go on repeating. */
  notes: string[];
}

/** Works out where something of interest is, on one curve or between two. */
async function pointsOf(interest: Interest, curves: string[], { math, variable }: PlanContext): Promise<Found> {
  const said = (notes: string[]) => notes.filter((note) => /repeat|numerical/.test(note));
  if (interest === "meeting") {
    if (curves.length < 2) return fail("That needs two curves, and there is only one here.", ["Add another curve, such as “add y equals x to the graph”"]);
    const pairs = curves.flatMap((a, i) => curves.slice(i + 1).map((b) => [a, b] as const));
    const found = await Promise.all(pairs.map(([first, second]) => operate({ op: "compare", first, second, variable }, math)));
    return { points: found.flatMap((v) => v.parts.filter((p) => p.label === "intersection").map((p) => p.latex)), notes: found.flatMap((v) => said(v.notes)) };
  }
  const aspect = interest === "inflections" ? "inflections" : ["roots", "intercepts", "y-intercept"].includes(interest) ? "intercepts" : "stationary_points";
  const found = await Promise.all(curves.map((expression) => operate({ op: "analyse", expression, variable: null, aspect }, math)));
  const isWanted = (label: string | null, latex: string): boolean => {
    switch (interest) {
      case "roots": return label !== "y-intercept";
      case "y-intercept": return label === "y-intercept" || /^\\left\(0,/.test(latex);
      case "maximum": case "minimum": return label === `local ${interest}`;
      default: return true;
    }
  };
  return { points: found.flatMap((v) => v.parts.filter((p) => isWanted(p.label, p.latex)).map((p) => p.latex)), notes: interest === "y-intercept" ? [] : found.flatMap((v) => said(v.notes)) };
}

async function interesting(what: Interest[], curves: string[], context: PlanContext): Promise<Found> {
  const all = await Promise.all(what.map((w) => pointsOf(w, curves, context)));
  const points = [...new Set(all.flatMap((a) => a.points))];
  if (points.length === 0) fail(what.length === 1 && what[0] === "meeting" ? "These don’t meet, so there’s nothing to mark." : `There ${what.length === 1 && what[0] === "y-intercept" ? "is no" : "are no"} ${listed(what.map((w) => WANTED[w]))} here.`);
  return { points, notes: [...new Set(all.flatMap((a) => a.notes))] };
}

/** What a request about "this graph" is about, when no curve is named: every curve on it, if there are several. */
function subjectsOnGraph(target: Target, context: PlanContext): Subject[][] {
  const { scene } = context;
  const isLoose = target.ref === "all" || (target.ref === "current" && target.as === undefined && (scene.isOnGraph || scene.current === null) && scene.drawn.length > 1);
  if (isLoose && scene.drawn.length > 1) return [scene.drawn.map((entry) => ({ latex: entry.operand, entry, weight: 1, choices: [] }))];
  return target.ref === "all" ? combinations([target], scene) : subjectsOf(target, scene).map((s) => [s]);
}

export async function planMark({ what, target, others }: Asked<"mark">, context: PlanContext): Promise<Plan> {
  const ways = others.length > 0 ? combinations([target, ...others], context.scene) : subjectsOnGraph(target, context);
  let isTold = false;
  const options = await attempt(ways, async (way) => {
    const curves = way.map((s) => s.latex);
    const { points, notes } = await interesting(what, curves, context);
    const graph = graphWith(curves, context) ?? (graphsIn(context).length === 1 && context.scene.drawn.length === 0 ? graphsIn(context)[0] : undefined);
    const there = new Set(graph?.content.items.filter(isMark).map((e) => (e as Expression).latex));
    const marks = points.filter((p) => !there.has(p));
    if (graph && marks.length === 0) return already(points.length === 1 ? "That point is already marked." : "Those points are already marked.");
    isTold ||= notes.length > 0;
    const missing = graph ? way.filter((s) => !curvesOn(graph).some((e) => sameCurve(e.latex, s.latex))) : way;
    const step: Step = graph ? { kind: "redraw", id: graph.id, drawn: missing.map(drawnFrom), range: null, marks } : { kind: "graph", drawn: way.map(drawnFrom), range: null, marks };
    return [{ latex: points.join(",\\quad "), label: null, note: notes[0] ?? null, weight: way.reduce((p, s) => p * s.weight, 1), choices: way.flatMap((s) => s.choices), step }];
  });
  return { summary: `Mark the ${listed(what.map((w) => WANTED[w]))}`, options, isTold };
}

// ----------------------------------------------------------------- graphs

const spanOf = (values: number[]): [number, number] => [Math.min(...values), Math.max(...values)];
/** A graph is about this many times as wide as a height of 1 would make it. */
const WIDTH = 720;

/** A view with the points in the middle of it, and room around them. */
function viewAround(points: { x: number; y: number }[], v: Viewport, zoom: number, height: number, isEqual: boolean): Viewport {
  const [[left, right], [low, high]] = [spanOf(points.map((p) => p.x)), spanOf(points.map((p) => p.y))];
  const [width, tall] = [v.xMax - v.xMin, v.yMax - v.yMin];
  let [w, h] = [Math.max(width / zoom, (right - left) * 1.6), Math.max(tall / zoom, (high - low) * 1.6)];
  // With equal scales the height follows from the width.
  if (isEqual) [w, h] = [Math.max(w, ((high - low) * 1.6 * WIDTH) / height), Math.max(h, (w * height) / WIDTH)];
  const [x, y] = [(left + right) / 2, (low + high) / 2];
  return { xMin: x - w / 2, xMax: x + w / 2, yMin: y - h / 2, yMax: y + h / 2 };
}
const isUsable = (v: Viewport) => [v.xMax - v.xMin, v.yMax - v.yMin].every((span) => span >= MIN_SPAN && span <= MAX_SPAN) && Object.values(v).every(Number.isFinite);

const value = (json: MathJson): number => numberOf(json) ?? fail("That has to be a number.");
const heightAt = (curves: Curve[], x: number): number | null => {
  for (const plot of curves.flatMap((c) => c.plots)) if (plot.kind === "y-of-x" && Number.isFinite(plot.f(x))) return plot.f(x);
  return null;
};

type Which = NonNullable<GraphChange["curve"]>["which"];
function curvesFor(which: Which, graph: Graph): Expression[] {
  const curves = curvesOn(graph);
  if (curves.length === 0) return fail("There are no curves on this graph.");
  if (which === "others") return curves.length > 1 ? curves.slice(1) : fail("There is only one curve on this graph.");
  if (which === "last") return [curves.at(-1)!];
  if (typeof which === "number") return curves[which - 1] ? [curves[which - 1]!] : fail(curves.length === 1 ? "There is only one curve on this graph." : `There are only ${curves.length} curves on this graph.`);
  const found = curves.find((c) => which.readings.some((r) => sameCurve(c.latex, r.latex)));
  return found ? [found] : fail(`$${which.readings[0]!.latex}$ isn’t on this graph.`);
}

const onOff = (parts: [string, boolean | undefined][]): string => {
  const asked = parts.filter((p): p is [string, boolean] => p[1] !== undefined);
  return `${asked[0]?.[1] ? "Show" : "Hide"} the ${listed(asked.map(([name]) => name))}`;
};

/** Works out one change to one graph, with a few words to say what it is. */
async function changeTo(graph: Graph, change: GraphChange, context: PlanContext): Promise<{ edit: GraphEdit; summary: string; label: string | null; note: string | null }> {
  const { content } = graph;
  const { settings, height } = content;
  const v = viewportOf(content.view);
  const told = (edit: GraphEdit, summary: string, label: string | null = null, note: string | null = null) => ({ edit, summary, label, note });

  if (change.curve) {
    const { which, change: how } = change.curve;
    // Something that was hidden can only be counted among everything there is.
    const chosen = curvesFor(which, graph);
    const label = listed(chosen.map((c) => `$${c.latex}$`));
    if (how === "remove") {
      if (chosen.length === curvesOn(graph).length) fail("That is the only curve on this graph. To take the whole graph away, write “remove the graph”.");
      const lost = content.items.some(isMark);
      return told({ curves: { ids: chosen.map((c) => c.id), change: how }, ...(lost ? { isUnmarked: true } : {}) }, "Take it off the graph", label, lost ? "The marked points were taken off too, since they may have been on it." : null);
    }
    if (typeof how === "object") {
      const name = COLOR_NAMES[how.color].toLowerCase();
      if (chosen.every((c) => c.color === how.color)) already(`It’s already ${name}.`);
      return told({ curves: { ids: chosen.map((c) => c.id), change: how } }, `Make it ${name}`, label);
    }
    if (chosen.every((c) => c.isHidden === (how === "hide"))) already(how === "show" ? "It’s already showing." : "It’s already hidden.");
    return told({ curves: { ids: chosen.map((c) => c.id), change: how } }, how === "show" ? "Show the curve" : "Hide the curve", label);
  }
  if (change.isUnmarked) return content.items.some(isMark) ? told({ isUnmarked: true }, "Take off the marked points") : fail("No points are marked on this graph.");

  const edit: GraphEdit = {};
  const put = (next: Partial<Graph["content"]["settings"]>) => (edit.settings = { ...edit.settings, ...next });
  const said: string[] = [];
  let note: string | null = null;
  let seen = null as Viewport | null;
  const look = (viewport: Viewport) => (seen = viewport);
  if (change.show) {
    const { grid, axes, labels } = change.show;
    put({ ...(grid === undefined ? {} : { grid: !grid ? "none" : settings.grid === "none" ? "all" : settings.grid }), ...(axes === undefined ? {} : { hasAxes: axes }), ...(labels === undefined ? {} : { hasNumbers: labels }) });
    if (!change.isFitted) said.push(onOff([["grid", grid], ["axes", axes], ["numbers", labels]]));
  }
  if (change.size !== undefined) {
    const next = heightFor(height, change.size);
    if (next === height && !change.isFitted) fail(change.size > 1 ? `The graph is already as big as it goes, at ${GRAPH_HEIGHT.max} pixels tall.` : `The graph is already as small as it goes, at ${GRAPH_HEIGHT.min} pixels tall.`);
    edit.height = next;
    if (!change.isFitted) said.push(change.size > 1 ? "Make the graph bigger" : "Make the graph smaller");
  }
  if (change.isEqual) { put({ isLocked: true }); said.push("Use equal scales"); }
  if (change.isFitted) {
    const { viewport, equalScale } = fitGraph((await shownOn(content)).flatMap((c) => c.plots), null);
    // Two curves are easier to read where they do something.
    look(viewport);
    put({ isLocked: equalScale });
    said.push(change.show ? "Make the graph clearer" : "Fit the graph to its curves");
  }
  if (change.across || change.upwards) {
    const [across, upwards] = [change.across, change.upwards].map((ends) => ends?.map(value) as [number, number] | undefined);
    if ([across, upwards].some((ends) => ends && ends[0] >= ends[1])) fail("An axis has to run from a smaller value to a larger one.");
    const fitted = across && !upwards ? fitGraph((await shownOn(content)).flatMap((c) => c.plots), across) : null;
    look({ ...(fitted?.viewport ?? v), ...(across ? { xMin: across[0], xMax: across[1] } : {}), ...(upwards ? { yMin: upwards[0], yMax: upwards[1] } : {}) });
    put({ isLocked: fitted?.equalScale ?? false });
    said.push(across ? `Show x from ${across[0]} to ${across[1]}` : `Show y from ${upwards![0]} to ${upwards![1]}`);
  }
  if (change.pan) { look(panViewport(v, ...change.pan)); said.push("Move the view"); }
  if (change.zoom !== undefined) {
    const { zoom, around } = change;
    if (around === undefined) look(zoomViewport(v, 1 / zoom));
    else if (around === "origin") look(viewAround([{ x: 0, y: 0 }], v, zoom, height, settings.isLocked));
    else if (typeof around === "object") {
      const x = value(around.x);
      const y = around.y === null ? (heightAt(await shownOn(content), x) ?? (v.yMin + v.yMax) / 2) : value(around.y);
      look(viewAround([{ x, y }], v, zoom, height, settings.isLocked));
    } else {
      const found = await interesting([around], curvesOn(graph).filter((e) => !isConcealed(content.items, e)).map((e) => e.latex), context);
      const points = (await shownOn({ ...content, items: found.points.map((latex) => newExpression({ latex })) })).flatMap((c) => c.plots).flatMap((plot) => (plot.kind === "point" ? [{ x: plot.x, y: plot.y }] : []));
      if (points.length === 0) fail("MathLab couldn’t place that on the graph.");
      look(viewAround(points, v, zoom, height, settings.isLocked));
      note = found.notes[0] ?? null;
    }
    said.push(`Zoom ${zoom > 1 ? "in" : "out"}${typeof around === "string" ? ` around the ${around === "origin" ? "origin" : WANTED[around]}` : ""}`);
  }
  if (seen && !isUsable(seen)) fail("The graph can’t go any further that way.");
  if (seen) edit.view = viewFrom(seen);
  const isSame = (!seen || sameViewport(seen, v)) && (edit.height ?? height) === height && Object.entries(edit.settings ?? {}).every(([key, to]) => settings[key as keyof typeof settings] === to);
  if (isSame) already(change.show && !change.isFitted ? `${said[0]!.startsWith("Hide") ? "That is already hidden." : "That is already showing."}` : "The graph is already like that.");
  return told(edit, said.join(", then ") || "Change the graph", null, note);
}

export async function planGraphChange(change: GraphChange, context: PlanContext): Promise<Plan> {
  const graphs = graphsFor(context);
  if (change.sliders) {
    const { names, range } = change.sliders;
    const ends = range && ([value(range[0]), value(range[1])] as [number, number]);
    if (ends && ends[0] >= ends[1]) fail("A slider has to run from a smaller number to a larger one.");
    if (names.length === 0 && ends) fail("Say which letter the slider is for, such as “add a slider for a from 0 to 5”.");
    return { summary: names.length === 1 ? "Add a slider" : "Add sliders", options: graphs.map((graph) => ({ latex: names.join(",\\,"), label: graphs.length > 1 ? nameOf(graph) : null, note: null, weight: 1 / graphs.length, choices: [], step: { kind: "slide", id: graph.id, names, range: ends } })) };
  }
  let summary = "Change the graph";
  const options = await attempt(graphs, async (graph) => {
    const { edit, summary: said, label, note } = await changeTo(graph, change, context);
    // Making sure of it now means it can't come to nothing later.
    if (Object.keys(regraphed(graph.content, edit)).length === 0) already("The graph is already like that.");
    summary = said;
    return [{ latex: null, label: graphs.length > 1 ? nameOf(graph) : label, note, weight: 1 / graphs.length, choices: [], step: { kind: "regraph", id: graph.id, change: edit, label: "Graph changed" } }];
  });
  return { summary, options, isTold: options[0]!.note !== null };
}

/** Whether "make it bigger" can only be about a graph: one is selected, or there is one and nothing else with a size. */
export const isAboutGraph = (context: PlanContext): boolean =>
  context.blocks.some((b) => b.id === context.selected?.id && b.type === "graph") || (graphsIn(context).length > 0 && !context.blocks.some((b) => b.type === "visualisation"));

// ----------------------------------------------------------------- tables

/** Works a table out again over other values, from the functions it was made from. */
export async function planTableChange(change: TableChange, context: PlanContext): Promise<Plan> {
  // "Make it go up to 5" is about the limits of the integral being worked on.
  const line = context.scene.line === null ? undefined : context.scene.entries[context.scene.line];
  if (line && readIntegral(line.latex) !== null && !context.blocks.some((b) => b.type === "table") && change.step === undefined && change.rows === undefined) return planLimits({ do: "change-limits", from: change.from ?? null, to: change.to ?? null }, context);
  // "Table up to 10" makes one where there is none.
  const ends = [change.from ?? 0, change.to].map((v) => (v === undefined ? null : numberOf(v)));
  if (!context.blocks.some((b) => b.type === "table") && context.scene.current !== null && ends[0] != null && ends[1] != null && ends[0] < ends[1]) {
    return planTable({ do: "table", targets: [{ ref: "current" }], variable: null, range: [ends[0], ends[1]], step: null, rows: null }, context);
  }
  const table = tableIn(context);
  const origin = originOf(table);
  const sources = table.links.flatMap((l) => context.scene.entries.filter((e) => e.id === l.blockId).map((e) => e.operand));
  const given = origin?.given?.length ? origin.given : sources;
  if (given.length === 0) fail("This table wasn’t worked out from a function, so it can’t be continued.");
  const { columns, rows } = table.content;
  const across = rows.map((row) => Number(row[0]!.replace(/\{,\}|\\,/g, "")));
  if (across.length < 2 || !across.every(Number.isFinite)) fail("MathLab can’t tell which values this table goes through.");
  const [first, last] = [across[0]!, across.at(-1)!];
  const gap = Number(((last - first) / (across.length - 1)).toPrecision(12));
  const [from, to] = [change.from === undefined ? first : value(change.from), change.to === undefined ? last : value(change.to)];
  const isMoved = from !== first || to !== last;
  const step = change.step === "finer" ? gap / 2 : change.step === "coarser" ? gap * 2 : change.step === undefined ? null : value(change.step);
  let next: { to: number; rows: number };
  if (change.rows !== undefined) next = rowsOf([from, to], null, change.rows);
  else if (step !== null) next = rowsOf([from, to], step, null);
  else {
    const fits = (to - from) / gap;
    // It goes on in the same steps, unless there would be too many of them.
    next = fits >= 1 && fits <= 49 ? rowsOf([from, to], gap, null) : rowsOf([from, to], null, null);
  }
  if (!isMoved && next.rows === rows.length && next.to === last) already("The table is already like that.");
  const variable = /^[a-zA-Z]$/.test(columns[0]!) ? columns[0]! : null;
  const result = await operate({ op: "table", expressions: given, variable, from, to: next.to, rows: next.rows }, context.math);
  return {
    summary: "Change the table",
    options: [{ latex: null, label: `From ${from} to ${Number(next.to.toPrecision(6))}, in ${next.rows} rows`, note: null, weight: 1, choices: [], step: { kind: "retable", id: table.id, content: result.table!, check: result.check, given } }],
  };
}

// ---------------------------------------------------------------- numbers

const placesIn = (latex: string): number => Math.max(0, ...[...latex.matchAll(/\d\.(\d+)/g)].map((m) => m[1]!.length));
const MOST_PLACES = 15;

/** Writes an answer's numbers another way. The answer it was first given as is kept, so nothing is lost by rounding it. */
export async function planPresent({ style, target }: Asked<"present">, context: PlanContext): Promise<Plan> {
  const { math, scene, selected, blocks } = context;
  const summary = typeof style === "string" ? { exact: "Give the exact value", more: "Show more decimal places", fewer: "Show fewer decimal places" }[style] : style.as === "fraction" ? "Write as a fraction" : style.places !== null ? `Write to ${style.places} decimal place${style.places === 1 ? "" : "s"}` : style.figures ? `Write to ${style.figures} significant figure${style.figures === 1 ? "" : "s"}` : `Write as a ${style.as === "percent" ? "percentage" : "decimal"}`;
  const table = target.ref === "current" ? blocks.find((b): b is BlockOf<"table"> => b.id === selected?.id && b.type === "table") : undefined;
  if (table) return { summary, options: [await roundedTable(table, style, context)] };

  const line = target.ref === "current" && target.as === undefined && scene.line !== null ? scene.entries[scene.line] : undefined;
  const subjects: Subject[] = line ? [{ latex: line.latex, entry: line, weight: 1, choices: [] }] : subjectsOf(target, scene);
  return {
    summary,
    options: await attempt(subjects, async (s): Promise<Option[]> => {
      const { entry } = s;
      const shown = entry?.latex ?? s.latex;
      const first = entry?.origin?.first ?? shown;
      const isAnswer = entry !== null && entry !== undefined && !entry.isPending && !entry.isApart && entry.origin?.author === "engine";
      if (style === "exact") {
        if (compact(first) === compact(shown)) {
          if (/\\approx/.test(shown)) return fail("This was found numerically, so there is no exact value to give.");
          return already("This is already exact.");
        }
        return [{ latex: first, label: null, note: null, weight: s.weight, choices: s.choices, step: restated(entry!, first) }];
      }
      // What was rounded only to be read is still known exactly.
      const isKnown = compact(first) !== compact(shown) && !/\\approx|\d\.\d|\\(?:sqrt|pi|ln|log|sin|cos|tan|exp)|(?<![a-z\\])e(?![a-z])/.test(first);
      if (typeof style === "object" && style.as === "fraction" && isKnown) return [{ latex: first, label: null, note: null, weight: s.weight, choices: s.choices, step: restated(entry!, first) }];
      const now = placesIn(shown);
      const wanted: NumberStyle = style === "more" ? { as: "decimal", places: Math.min(MOST_PLACES, now === 0 ? 6 : now + 4) } : style === "fewer" ? { as: "decimal", places: now > 4 ? Math.ceil(now / 2) : now > 0 ? now - 1 : fail("There are no decimal places here to take off.") } : style;
      if (style === "more" && now >= MOST_PLACES) return fail(`MathLab shows up to ${MOST_PLACES} decimal places, and this has them all.`);
      // A number on its own has to stay beside what it was, as in 3/8 = 0.375.
      const from = /=|\\approx|<|>|\\[lg]e|\\ne|\\in/.test(first) ? first : `${first}=${first}`;
      const value = await operate({ op: "present", lines: [from], style: wanted }, math);
      const { latex } = value.parts[0]!;
      if (isAnswer) return [{ latex, label: null, note: null, weight: s.weight, choices: s.choices, step: { ...restated(entry, latex), origin: { ...originFor(entry), first } } }];
      const origin = { ...byEngine({ ...value, operand: /=/.test(shown) ? latex : s.latex }, "present"), first: from };
      return [{ latex, label: null, note: null, weight: s.weight, choices: s.choices, step: { kind: "equation", latex, origin, from: fromOf(s) } }];
    }),
  };
}
const originFor = (entry: Entry) => { const { fingerprint: _, ...origin } = entry.origin!; return origin; };
const restated = (entry: Entry, latex: string): Extract<Step, { kind: "restate" }> => ({ kind: "restate", id: entry.id, latex, origin: { ...originFor(entry), first: undefined } });

async function roundedTable(table: BlockOf<"table">, style: Asked<"present">["style"], { math }: PlanContext): Promise<Option> {
  const { columns, rows } = table.content;
  const now = Math.max(...rows.flat().map(placesIn));
  if (style === "exact" || style === "more" || (typeof style === "object" && style.as === "fraction")) return fail("A table’s values are worked out as decimals, to seven significant figures. They can be rounded, but not made longer.");
  const wanted: NumberStyle = style === "fewer" ? { as: "decimal", places: Math.max(0, now > 4 ? Math.ceil(now / 2) : now - 1) } : style;
  const cells = rows.flat();
  const isNumber = (cell: string) => /^-?\d+\.\d+$/.test(cell);
  const numbers = cells.filter(isNumber);
  if (numbers.length === 0) return fail("Its numbers are already written like that.");
  const { parts } = await operate({ op: "present", lines: numbers, style: wanted }, math);
  let used = 0;
  const next = cells.map((cell) => (isNumber(cell) ? parts[used++]!.latex : cell));
  const content = { columns, rows: rows.map((row, i) => next.slice(i * row.length, (i + 1) * row.length)) };
  const origin = originOf(table);
  return { latex: null, label: "The table’s values", note: null, weight: 1, choices: [], step: { kind: "retable", id: table.id, content, check: origin?.check ?? { status: "computed", how: "The same numbers, rounded." }, given: origin?.given ?? [] } };
}

// ------------------------------------------------------------- the ends

/** Works an integral out again between other ends, along with any picture of it. */
export async function planLimits({ from, to }: Asked<"change-limits">, context: PlanContext): Promise<Plan> {
  const { scene, math, blocks, selected } = context;
  const change = { ...(from === null ? {} : { from }), ...(to === null ? {} : { to }) };
  const figures = blocks.filter((b): b is BlockOf<"visualisation"> => b.type === "visualisation" && (b.content.figure.kind === "area" || b.content.figure.kind === "revolution"));
  const isFigure = figures.some((b) => b.id === selected?.id);
  const isIntegral = (e: Entry | undefined): e is Entry => e !== undefined && !e.isPending && !e.isApart && (readIntegral(e.latex) !== null || /^\\int\s*(?![_^\\]|\\limits)/.test(e.latex));
  const line = scene.line === null ? undefined : scene.entries[scene.line];
  const picked = figures.find((b) => b.id === selected?.id)?.content.figure;
  // The picture that is selected and the integral it shows are changed together.
  const shows = (e: Entry) => { const integral = readIntegral(e.latex); return integral !== null && picked !== undefined && "expression" in picked && "from" in picked && sameCurve(formulaOf(picked.expression), formulaOf(integral.expression)) && compact(picked.from) === compact(integral.from) && compact(picked.to) === compact(integral.to); };
  const written = scene.entries.filter((e) => readIntegral(e.latex) !== null && isIntegral(e));
  const entry = isFigure ? written.findLast(shows) : isIntegral(line) ? line : written.at(-1);
  // With no integral about, the ends can only be those of the graph or the table.
  if (!entry && figures.length === 0 && (from !== null || to !== null)) {
    if (blocks.some((b) => b.id === selected?.id && b.type === "table") || (graphsIn(context).length === 0 && blocks.some((b) => b.type === "table"))) return planTableChange(change, context);
    const [low, high] = [from === null ? null : numberOf(from), to === null ? null : numberOf(to)];
    if (low !== null && high !== null && isAboutGraph(context)) return planGraphChange({ across: [low, high] }, context);
  }
  if (!entry) return figures.length > 0 ? planFigureChange(change, context) : fail("There’s no integral on this page to change the limits of yet.", ["Integrate x squared from 0 to 3"]);
  const old = readIntegral(entry.latex) ?? fail("That integral has no limits. Write “integrate this from 0 to 3” to give it some.", ["Integrate this from 0 to 3"]);
  const [low, high] = [from === null ? old.from : write(from), to === null ? old.to : write(to)];
  const value = await operate({ op: "integrate", expression: old.expression, variable: null, from: low, to: high }, math);
  if (compact(value.latex) === compact(entry.latex)) already("Those are its limits already.");
  const same = figures.filter(({ content: { figure } }) => (figure.kind === "area" || figure.kind === "revolution") && sameCurve(formulaOf(figure.expression), formulaOf(old.expression)) && compact(figure.from) === compact(old.from) && compact(figure.to) === compact(old.to));
  const origin = byEngine(value, "integrate", entry.origin?.given ?? (entry.from.length === 0 ? [old.expression] : undefined));
  return {
    summary: "Change the limits",
    options: [{ latex: value.latex, label: null, note: value.notes[0] ?? null, weight: 1, choices: [], step: { kind: "restate", id: entry.id, latex: value.latex, origin }, also: same.map(({ id }): Step => ({ kind: "refigure", id, change })) }],
  };
}

