import { z } from "zod";
import { CLEAR, type Reading } from "../grammar";
import type { Action, Interpretation, Target } from "../interpret";
import { numberOf } from "../phrases";
import { INTENTS, type Group } from "./intents";

/**
 * What the language layer hands to the planner: a list of operations, each of
 * which says what is wanted, of what, with what details, and what it waits for.
 * Nothing reaches an engine or the page until the whole list has been checked.
 */

const GROUPS = ["algebra", "functions", "calculus", "statistics", "geometry", "further", "workspace", "unsupported", "writing"] as const;
const targetSchema = z.discriminatedUnion("kind", [
  /** Written out in the words. Several when it can be read in several ways. */
  z.strictObject({ kind: z.literal("expression"), readings: z.array(z.string().min(1)).min(1) }),
  /** Something on the page, to be found when the operation's turn comes. */
  z.strictObject({ kind: z.literal("object"), which: z.enum(["current", "previous", "last", "all", "original", "modified", "nth", "named"]), as: z.enum(["derivative", "source"]).nullable(), n: z.number().int().min(1).nullable(), name: z.string().nullable() }),
]);
const parameterSchema = z.union([z.string(), z.number(), z.boolean(), z.array(z.string()), z.null()]);

export const operationSchema = z.strictObject({
  id: z.string().regex(/^op\d+$/),
  intent: z.string().min(1),
  group: z.enum(GROUPS),
  /** The words it came from. */
  words: z.string(),
  targets: z.array(targetSchema),
  variables: z.array(z.string().regex(/^[a-zA-Z]+$/)),
  parameters: z.record(z.string(), parameterSchema),
  /** Conditions the answer is limited to, such as an interval. */
  constraints: z.array(z.strictObject({ kind: z.enum(["from", "to", "at"]), value: z.string() })),
  dependsOn: z.array(z.string().regex(/^op\d+$/)),
  output: z.enum(["line", "text", "graph", "table", "figure", "change", "none"]),
  visualisation: z.enum(["graph", "table", "figure"]).nullable(),
  format: z.strictObject({ as: z.enum(["decimal", "fraction", "percent", "exact"]), places: z.number().int().min(0).max(15).nullable(), figures: z.number().int().min(1).max(15).nullable() }).nullable(),
  confidence: z.number().min(0).max(1),
  /** Set when it can't be carried out until the person has said which they meant. */
  clarification: z.strictObject({ question: z.string().min(1), options: z.array(z.string().min(1)).min(2) }).nullable(),
});
export type OperationRecord = z.infer<typeof operationSchema>;

export interface Operation {
  record: OperationRecord;
  /** The same thing as the planner takes it. */
  meaning: Interpretation;
}

const MOST_OPERATIONS = 10;

const describeTarget = (target: Target): z.infer<typeof targetSchema> => {
  if (target.ref === "math") return { kind: "expression", readings: target.readings.map((r) => r.latex || "?") };
  return { kind: "object", which: target.ref, as: target.ref === "current" ? (target.as ?? null) : null, n: target.ref === "nth" ? target.n : null, name: target.ref === "named" ? target.name : null };
};
export function targetsIn(action: Action): Target[] {
  return [..."target" in action && action.target ? [action.target] : [], ..."targets" in action ? action.targets : [], ..."others" in action ? action.others : []];
}

const OUTPUT: Partial<Record<Action["do"], OperationRecord["output"]>> = {
  graph: "graph", mark: "graph", "change-graph": "change", "change-table": "change", "change-figure": "change", "change-limits": "change", present: "change", table: "table", solid: "figure", area: "figure", revolve: "figure", surface: "figure", picture: "figure", steps: "text",
  data: "text", name: "change", remove: "change", select: "none", play: "none", "same-variable": "none", unsupported: "none", incomplete: "none",
};
const GROUP_OF: Partial<Record<Action["do"], Group>> = {
  measure: "geometry", moment: "statistics",
  transform: "algebra", solve: "algebra", substitute: "algebra", evaluate: "algebra", "both-sides": "algebra", move: "algebra", polynomial: "algebra", analyse: "functions", graph: "functions", compare: "functions", "move-curve": "functions", extreme: "functions",
  differentiate: "calculus", integrate: "calculus", limit: "calculus", tangent: "calculus", between: "calculus", steps: "calculus", area: "calculus", revolve: "calculus", statistics: "statistics", data: "statistics", probability: "statistics", count: "statistics", matrix: "further", complex: "further", vector: "geometry", solid: "geometry", surface: "geometry",
  unsupported: "unsupported",
};

/** The details of an action that aren't what it acts on. */
function parametersOf(action: Action): OperationRecord["parameters"] {
  const found: OperationRecord["parameters"] = {};
  const put = (key: string, value: unknown): void => {
    if (value === undefined || ["do", "target", "targets", "others", "ways", "instead"].includes(key)) return;
    if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") found[key] = value;
    else if (Array.isArray(value) && value.every((v) => typeof v === "object" && v !== null && "latex" in v)) found[key] = value.map((v) => (v as Reading).latex);
    else found[key] = JSON.stringify(value, (k, v: unknown) => (k === "choices" || k === "weight" ? undefined : v));
  };
  for (const [key, value] of Object.entries(action)) put(key, value);
  return found;
}
const constraintsOf = (action: Action): OperationRecord["constraints"] => {
  const found: OperationRecord["constraints"] = [];
  for (const kind of ["from", "to"] as const) {
    const value = kind in action ? (action as Record<string, unknown>)[kind] : null;
    if (value !== null && value !== undefined && action.do !== "substitute" && action.do !== "count") found.push({ kind, value: JSON.stringify(value) });
  }
  if ("at" in action && action.at) found.push({ kind: "at", value: action.at[0]?.latex ?? "" });
  return found;
};
const formatOf = (action: Action): OperationRecord["format"] => {
  if (action.do !== "present") return null;
  if (typeof action.style === "string") return action.style === "exact" ? { as: "exact", places: null, figures: null } : { as: "decimal", places: null, figures: null };
  return { as: action.style.as, places: action.style.places, figures: action.style.figures ?? null };
};

/** What has to be asked before anything is done: which request it is, or which expression. */
function clarificationOf(meaning: Interpretation): OperationRecord["clarification"] {
  if ("action" in meaning && meaning.action.do === "either") return { question: "Which did you mean?", options: meaning.action.ways.map((w) => w.label) };
  const said = meaning.intent === "expression" ? [meaning.readings] : "action" in meaning ? targetsIn(meaning.action).flatMap((t) => (t.ref === "math" ? [t.readings] : [])) : [];
  const unclear = said.find((readings) => readings.length > 1 && readings[0]!.weight < CLEAR);
  return unclear ? { question: "Which expression did you mean?", options: unclear.map((r) => r.latex || "?") } : null;
}

/** Writes out in full what one interpretation asks for. */
export function recordOf(meaning: Interpretation, words: string, index: number, intent: string | null, dependsOn: string[]): OperationRecord {
  const action = "action" in meaning ? meaning.action : null;
  const output = action ? (OUTPUT[action.do] ?? "line") : meaning.intent === "expression" ? "line" : meaning.intent === "correction" ? "change" : meaning.intent === "explanation" ? "text" : "none";
  const known = INTENTS.find((i) => i.id === intent);
  return {
    id: `op${index + 1}`, intent: intent ?? (action ? action.do : meaning.intent), group: known?.group ?? (action ? (GROUP_OF[action.do] ?? "workspace") : "writing"), words,
    targets: action ? targetsIn(action).map(describeTarget) : meaning.intent === "expression" ? [{ kind: "expression", readings: meaning.readings.map((r) => r.latex || "?") }] : [],
    variables: action ? ["variables" in action ? action.variables : "variable" in action && action.variable ? [action.variable] : []].flat() : [],
    parameters: action ? parametersOf(action) : {}, constraints: action ? constraintsOf(action) : [], dependsOn, output,
    visualisation: output === "graph" || output === "table" || output === "figure" ? output : null, format: action ? formatOf(action) : null, confidence: Math.max(0, Math.min(1, meaning.confidence)),
    clarification: clarificationOf(meaning),
  };
}

/** What is wrong with a plan, in words for the person. Null when it can be carried out. */
export function problemWith(operations: readonly Operation[]): string | null {
  if (operations.length === 0) return "There’s nothing to do.";
  if (operations.length > MOST_OPERATIONS) return `That is ${operations.length} things at once. MathLab does up to ${MOST_OPERATIONS} at a time.`;
  const seen = new Set<string>();
  for (const { record, meaning } of operations) {
    const parsed = operationSchema.safeParse(record);
    if (!parsed.success) return "MathLab couldn’t make a sound plan of that. Try putting it another way.";
    if (record.dependsOn.some((id) => !seen.has(id))) return "Part of that waits for something that comes after it.";
    if (seen.has(record.id)) return "MathLab couldn’t make a sound plan of that. Try putting it another way.";
    seen.add(record.id);
    const issue = "action" in meaning ? problemWithAction(meaning.action) : null;
    if (issue) return issue;
  }
  return null;
}

/** Details that could never be right, whatever is on the page. */
function problemWithAction(action: Action): string | null {
  switch (action.do) {
    case "differentiate": return Number.isInteger(action.order) && action.order >= 1 && action.order <= 10 ? null : "MathLab differentiates from once to ten times.";
    case "integrate": case "extreme": case "change-limits": {
      const [from, to] = [numberOf(action.from), numberOf(action.to)];
      return action.do === "extreme" && from !== null && to !== null && from >= to ? "The first end has to be the smaller one." : null;
    }
    case "graph": return action.range && action.range[0] >= action.range[1] ? "A graph has to run from a smaller value to a larger one." : null;
    case "table": return action.range && action.range[0] >= action.range[1] ? "A table has to run from a smaller value to a larger one." : action.step !== null && action.step <= 0 ? "The step has to be more than 0." : null;
    case "change-graph": {
      const { zoom, size, across, upwards } = action.change;
      if ((zoom !== undefined && !(zoom > 0)) || (size !== undefined && !(size > 0))) return "That size has to be more than 0.";
      for (const ends of [across, upwards]) {
        const [low, high] = ends ? ends.map((e) => numberOf(e)) : [0, 1];
        if (low == null || high == null) return "The ends of an axis have to be numbers.";
        if (low >= high) return "An axis has to run from a smaller value to a larger one.";
      }
      return null;
    }
    case "change-table": {
      const { step, rows } = action.change;
      if (step !== undefined && typeof step !== "string" && !((numberOf(step) ?? 0) > 0)) return "The step has to be more than 0.";
      return rows !== undefined && !(Number.isInteger(rows) && rows >= 2) ? "A table needs at least 2 rows." : null;
    }
    default: return null;
  }
}
