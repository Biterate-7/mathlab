import type { Check, Operation, OperationValue } from "@/lib/math/operation-types";
import type { MathJson } from "@/lib/math/types";
import { UnwritableError, writeLatex } from "@/lib/math/write-latex";
import type { Figure } from "@/lib/notebook/figures";
import type { AngleUnit, Block, BlockContent } from "@/lib/notebook/model";
import type { Origin } from "@/lib/notebook/origin";
import type { Calculate } from "@/lib/visualisation/worked";
import { isFact, resolveTarget, type Entry, type Scene } from "./context";
import type { FigureEdit } from "./figure-edits";
import { CLEAR, type Reading } from "./grammar";
import type { Target } from "./interpret";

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
  | { kind: "graph"; drawn: Drawn[]; range: [number, number] | null }
  /** Draws more on a graph that is already there, or shows another part of it. */
  | { kind: "redraw"; id: string; drawn: Drawn[]; range: [number, number] | null }
  | { kind: "table"; content: BlockContent<"table">; check: Check; from: string[] }
  | { kind: "figure"; figure: Figure; drawn: Drawn | null }
  | { kind: "refigure"; id: string; change: FigureEdit }
  | { kind: "play"; id: string; isPlaying: boolean }
  | { kind: "change"; id: string; latex: string }
  | { kind: "remove"; id: string }
  | { kind: "name"; id: string; name: string }
  | { kind: "select"; id: string };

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
}

/** What would happen, in a few words, with the likeliest option first. */
export interface Plan {
  summary: string;
  options: Option[];
  /** Whether the note is worth saying once it is on the page, as when MathLab had to choose something. */
  isTold?: boolean;
}

/** Why something can't be done, worded for the person. */
export class PlanIssue extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PlanIssue";
  }
}
export const fail = (message: string): never => {
  throw new PlanIssue(message);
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
    case "graph": case "redraw": return step.drawn.length === 1 ? latex : null;
    case "figure": return step.drawn?.latex ?? null;
    default: return null;
  }
}

export const isClear = (options: Option[]): boolean => options.length === 1 || (options[0]?.weight ?? 0) >= CLEAR;
const MOST_OPTIONS = 4;

export function ranked(options: Option[]): Option[] {
  const seen = new Map<string, Option>();
  for (const option of options) {
    const key = `${option.step.kind}:${"id" in option.step ? option.step.id : ""}:${option.latex ?? option.label}`;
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

export const byEngine = ({ check, operand }: OperationValue, operation: string) => ({ author: "engine", operation, check, operand }) as const;
export const answered = (value: OperationValue, operation: string, from: string[], weight: number, choices: Reading["choices"] = []): Option => ({
  latex: value.latex, label: null, note: value.notes[0] ?? null, weight, choices,
  step: { kind: "equation", latex: value.latex, origin: byEngine(value, operation), from },
});

// --------------------------------------------------------------- subjects

/** An expression to act on, from the page or from the words themselves. */
export interface Subject {
  latex: string;
  entry: Entry | null;
  weight: number;
  choices: Reading["choices"];
}

export function subjectsOf(target: Target, scene: Scene): Subject[] {
  if (target.ref === "math") return target.readings.map((r) => ({ latex: r.latex, entry: null, weight: r.weight, choices: r.choices }));
  const resolved = resolveTarget(target, scene);
  if ("missing" in resolved) return fail(resolved.missing);
  const { found, isUnsure } = resolved;
  return found.map((entry) => ({ latex: entry.operand, entry, weight: isUnsure ? 1 / found.length : 1, choices: [] }));
}
/**
 * The ways of taking several things at once, likeliest first. "These two" are
 * the last two there are.
 */
export function combinations(targets: Target[], scene: Scene): Subject[][] {
  if (targets.length === 1 && targets[0]!.ref === "all") {
    const pair = scene.entries.filter((e) => !isFact(e) && !e.isDrawn).slice(-2);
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
export const drawnFrom = (subject: Subject): Drawn => ({ latex: subject.latex, from: subject.entry?.id ?? null });
export const fromOf = (subject: Subject) => (subject.entry ? [subject.entry.id] : []);
export const hasRelation = (latex: string) => /=|<|>|\\(?:le|ge|ne|lt|gt)(?:q|)\b/.test(latex);

export const compact = (latex: string) => latex.replace(/\\(?:left|right|cdot|,)|\s/g, "");
