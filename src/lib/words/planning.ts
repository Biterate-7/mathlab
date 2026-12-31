import type { Check, Operation, OperationValue } from "@/lib/math/operation-types";
import type { MathJson } from "@/lib/math/types";
import { UnwritableError, writeLatex } from "@/lib/math/write-latex";
import type { Figure } from "@/lib/notebook/figures";
import type { AngleUnit, Block, BlockContent } from "@/lib/notebook/model";
import type { Origin } from "@/lib/notebook/origin";
import type { Calculate } from "@/lib/visualisation/worked";
import { isFact, pairIn, resolveTarget, type Entry, type Scene } from "./context";
import type { DiagramAsk } from "./diagram-words";
import type { GraphEdit } from "./drawings";
import type { FigureEdit } from "./figure-edits";
import { CLEAR, type Reading } from "./grammar";
import type { Target } from "./interpret";
import { compact } from "./on-graph";

/** What a plan is made of, and what every kind of plan needs. */

/** Something to draw, and the block it comes from, which may be edited before it is drawn. */
export interface Drawn {
  latex: string;
  from: string | null;
}

export type Step =
  /** `before` is text to go above it, in light Markdown. */
  | { kind: "equation"; latex: string; origin: Omit<Origin, "fingerprint"> | null; from: string[]; before?: string }
  | { kind: "text"; markdown: string }
  /** `marks` are points to pick out, with their coordinates beside them, and `sliders` letters to have one. */
  | { kind: "graph"; drawn: Drawn[]; range: [number, number] | null; marks?: string[]; sliders?: string[] }
  /** Draws more on a graph that is already there, or shows another part of it. */
  | { kind: "redraw"; id: string; drawn: Drawn[]; range: [number, number] | null; marks?: string[] }
  /** Changes how a graph is shown, or which of its curves are. */
  | { kind: "regraph"; id: string; change: GraphEdit; label: string }
  /** Gives letters on a graph a slider each. */
  | { kind: "slide"; id: string; names: string[]; range: [number, number] | null }
  /** Works a table out again, over other values. */
  | { kind: "retable"; id: string; content: BlockContent<"table">; check: Check; given: string[] }
  /** Writes an answer again in place, still as MathLab's own work. */
  | { kind: "restate"; id: string; latex: string; origin: Omit<Origin, "fingerprint"> }
  | { kind: "table"; content: BlockContent<"table">; check: Check; from: string[]; given: string[] }
  | { kind: "figure"; figure: Figure; drawn: Drawn | null }
  | { kind: "refigure"; id: string; change: FigureEdit }
  | { kind: "play"; id: string; isPlaying: boolean }
  | { kind: "change"; id: string; latex: string }
  | { kind: "remove"; id: string }
  | { kind: "name"; id: string; name: string }
  | { kind: "select"; id: string }
  /** Draws on a diagram, or on a new one when `id` is null. `chosen` is what was chosen on it when this was asked. */
  | { kind: "diagram"; id: string | null; asks: DiagramAsk[]; chosen: { selection: string[]; recent: string[] } | null };

export interface Option {
  /** The mathematics to show for it. */
  latex: string | null;
  /** Tells it apart from the others, when the mathematics alone doesn't. */
  label: string | null;
  /** Something to know before relying on it. May contain maths between dollar signs. */
  note: string | null;
  /** How likely it is what was meant, from 0 to 1. */
  weight: number;
  choices: Reading["choices"];
  step: Step;
  /** Done along with it, and undone along with it. `MADE` stands for what the first step makes. */
  also?: Step[];
}
export const MADE = "$made";

/** What would happen, in a few words, with the likeliest option first. */
export interface Plan {
  summary: string;
  options: Option[];
  /** Whether the note is worth saying once it is on the page, as when MathLab had to choose something. */
  isTold?: boolean;
}

/** Why something can't be done, worded for the person. */
export class PlanIssue extends Error {
  /** `instead` is what could be written in its place. */
  constructor(message: string, readonly instead: string[] = []) {
    super(message);
    this.name = "PlanIssue";
  }
}
/** It could mean several things on a diagram. Each is offered, as the instruction with that one named. */
export class Unsure extends PlanIssue {
  constructor(message: string, readonly ways: { label: string; asks: DiagramAsk[] }[]) {
    super(message);
  }
}
/** It is already as it was asked to be. Nothing has gone wrong, and what comes next can go on. */
export class NothingToDo extends PlanIssue {}
export const already = (message: string): never => {
  throw new NothingToDo(message);
};
export const fail = (message: string, instead: string[] = []): never => {
  throw new PlanIssue(message, instead);
};

export interface PlanContext {
  math: Calculate;
  scene: Scene;
  /** Everything on the page. */
  blocks: Block[];
  angleUnit: AngleUnit;
  /** The block the person has selected, whatever is in it. */
  selected: { id: string; preview: string } | null;
  /** The letter work is in, once "use the same variable" has been asked for. */
  variable: string | null;
}

/** What the person can put right before it is added: one expression, or some text. Null when there is no such thing. */
export function draftOf({ step, latex }: Option): string | null {
  switch (step.kind) {
    case "text": return step.markdown;
    case "change": return latex;
    case "equation": return step.before ? null : latex;
    case "graph": case "redraw": return step.drawn.length === 1 && !step.marks?.length ? latex : null;
    case "figure": return step.drawn?.latex ?? null;
    default: return null;
  }
}

export const isClear = (options: Option[]): boolean => options.length === 1 || (options[0]?.weight ?? 0) >= CLEAR;
const MOST_OPTIONS = 4;

export function ranked(options: Option[]): Option[] {
  const seen = new Map<string, Option>();
  for (const option of options) {
    const key = `${option.step.kind}:${"id" in option.step ? option.step.id : ""}:${option.latex ?? option.label}${option.step.kind === "graph" || option.step.kind === "redraw" ? (option.step.marks ?? []).join() : ""}`;
    const same = seen.get(key);
    if (same) same.weight += option.weight;
    else seen.set(key, { ...option });
  }
  return [...seen.values()].sort((a, b) => b.weight - a.weight).slice(0, MOST_OPTIONS);
}

/** Tries each way of taking the words. Those that come to nothing drop out, unless all do. */
export async function attempt<T>(ways: T[], run: (way: T) => Promise<Option[]>): Promise<Option[]> {
  const options: Option[] = [];
  let issue: PlanIssue | null = null;
  for (const way of ways) {
    try {
      options.push(...(await run(way)));
    } catch (error) {
      if (!(error instanceof PlanIssue)) throw error;
      issue ??= error;
    }
  }
  if (options.length === 0) throw issue ?? new PlanIssue("MathLab couldn’t work this out.");
  return ranked(options);
}

export const write = (json: MathJson): string => {
  try {
    return writeLatex(json);
  } catch (error) {
    if (error instanceof UnwritableError) return fail("MathLab can’t write that down yet.");
    throw error;
  }
};

export async function rawOf(latex: string, math: Calculate): Promise<MathJson> {
  const parsed = await math("read", { latex });
  return parsed.status === "parsed" ? parsed.json : fail(parsed.status === "issue" ? parsed.issue.message : "The expression is empty.");
}
/** Anything put on the page has to be readable by the engine, or at least well formed. */
export async function requireReadable(latex: string, math: Calculate): Promise<void> {
  const parsed = await math("read", { latex });
  if (parsed.status === "issue" && !["unsupported", "too-long", "unavailable"].includes(parsed.issue.code)) fail(parsed.issue.message);
}

export async function operate(operation: Operation, math: Calculate): Promise<OperationValue> {
  const result = await math("operate", operation);
  return result.status === "done" ? result.value : fail(result.issue.message);
}

export const byEngine = ({ check, operand }: OperationValue, operation: string, given?: string[]): Omit<Origin, "fingerprint"> => ({ author: "engine", operation, check, operand, ...(given ? { given } : {}) });
export const answered = (value: OperationValue, operation: string, from: string[], weight: number, choices: Reading["choices"] = []): Option => ({
  latex: value.latex, label: null, note: value.notes[0] ?? null, weight, choices,
  step: { kind: "equation", latex: value.latex, origin: byEngine(value, operation), from },
});
/** An answer about one expression, which is remembered when it isn't on the page itself. */
export const answeredFor = (subject: Subject, value: OperationValue, operation: string, weight = subject.weight, choices = subject.choices): Option => ({
  latex: value.latex, label: null, note: value.notes[0] ?? null, weight, choices,
  step: { kind: "equation", latex: value.latex, origin: byEngine(value, operation, givenOf(subject)), from: fromOf(subject) },
});

/** Remembers where on a curve an answer is about, so that "there" can mean it. */
export const located = (option: Option, at: string | null): Option =>
  at !== null && option.step.kind === "equation" && option.step.origin ? { ...option, step: { ...option.step, origin: { ...option.step.origin, at } } } : option;

// --------------------------------------------------------------- subjects

/** An expression to act on, from the page or from the words themselves. */
export interface Subject {
  latex: string;
  entry: Entry | null;
  weight: number;
  choices: Reading["choices"];
}

export function subjectsOf(target: Target, scene: Scene): Subject[] {
  if (target.ref === "math") return target.readings.map((r) => ({ latex: r.latex, entry: definedBy(r.latex, scene), weight: r.weight, choices: r.choices })).map((s) => (s.entry ? { ...s, latex: s.entry.operand } : s));
  const resolved = resolveTarget(target, scene);
  if ("missing" in resolved) return fail(resolved.missing);
  const { found, isUnsure } = resolved;
  return found.map((entry) => ({ latex: entry.operand, entry, weight: isUnsure ? 1 / found.length : 1, choices: [] }));
}
const CALL = /^([a-zA-Z])(?:\\left)?\((.+?)(?:\\right)?\)$/;
const DEFINITION = /^\s*([a-zA-Z])\s*(?:\\left)?\(\s*([a-zA-Z])\s*(?:\\right)?\)\s*=(?!.*=)/;
/** The line that says what f(x) is, for "differentiate f(x)" and "plot f(x)". */
function definedBy(latex: string, scene: Scene): Entry | null {
  const call = CALL.exec(latex.trim());
  if (!call) return null;
  return scene.entries.findLast((e) => { const is = DEFINITION.exec(e.latex); return is !== null && !e.isPending && is[1] === call[1] && is[2] === call[2]!.trim(); }) ?? null;
}
/** What f is, and what goes into it, for f(3) when a line says what f(x) is. */
export function calledIn(latex: string, scene: Scene): { entry: Entry; symbol: string; value: string } | null {
  const call = CALL.exec(latex.trim());
  if (!call || call[2]!.includes("(")) return null;
  const entry = scene.entries.findLast((e) => DEFINITION.exec(e.latex)?.[1] === call[1]);
  return entry ? { entry, symbol: DEFINITION.exec(entry.latex)![2]!, value: call[2]!.trim() } : null;
}
/**
 * The ways of taking several things at once, likeliest first. "These two" are
 * the last two there are.
 */
export function combinations(targets: Target[], scene: Scene): Subject[][] {
  if (targets.length === 1 && targets[0]!.ref === "all") {
    const compared = pairIn(scene);
    if (compared) return [compared.map((entry) => ({ latex: entry.operand, entry, weight: 1, choices: [] }))];
    // Two curves on the graph being looked at are "these two" before anything written elsewhere.
    const isLooking = scene.drawn.length === 2 && (scene.isOnGraph || scene.entries.filter((e) => !isFact(e) && !e.isDrawn).length < 2);
    const pair = isLooking ? scene.drawn : scene.entries.filter((e) => !isFact(e) && !e.isDrawn).slice(-2);
    if (pair.length < 2) fail("That needs two things, and there is only one on this page. Say what the other is, or write it down first.");
    return [pair.map((entry) => ({ latex: entry.operand, entry, weight: 1, choices: [] }))];
  }
  let ways: Subject[][] = [[]];
  for (const target of targets) ways = ways.flatMap((way) => subjectsOf(target, scene).map((s) => [...way, s]));
  // Nothing is compared with itself, unless that is all there is.
  const apart = ways.filter((way) => new Set(way.map((s) => s.entry?.id ?? s)).size === way.length);
  const weight = (way: Subject[]) => way.reduce((product, s) => product * s.weight, 1);
  return (apart.length > 0 ? apart : ways).sort((a, b) => weight(b) - weight(a)).slice(0, MOST_OPTIONS);
}
export const drawnFrom = (subject: Subject): Drawn => ({ latex: subject.latex, from: subject.entry && !subject.entry.isApart ? subject.entry.id : null });
export const fromOf = (subject: Subject) => (subject.entry && !subject.entry.isApart ? [subject.entry.id] : []);
/** What to keep of something that has no line of its own to go back to. */
export const givenOf = (subject: Subject): string[] | undefined => (subject.entry && !subject.entry.isApart ? undefined : [subject.latex]);
export const hasRelation = (latex: string) => /=|<|>|\\(?:le|ge|ne|lt|gt)(?:q|)\b/.test(latex);

export { compact };
