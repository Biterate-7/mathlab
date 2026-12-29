import { answer } from "./answer";
import { ce, OperationError, read, stop, type Expr } from "./engine";
import { covers, domainOf, setLatex, type Domain, type Interval } from "./functions";
import { argsOf, headOf, someNode } from "./mathjson";
import { numeric, verified, type RealFunction } from "./numeric";
import type { OperationValue } from "./operation-types";
import { boxRaw } from "./subject";
import type { MathJson } from "./types";
import { realZeros, type Point } from "./zeros";

/**
 * Inequalities in one letter. The line is cut wherever a side can change over:
 * where both sides are equal, and where either stops being defined. Between two
 * cuts the answer can't change, so trying it there settles that whole stretch.
 */
const INEQUALITIES = new Set(["Less", "LessEqual", "Greater", "GreaterEqual", "NotEqual"]);
export const isInequality = (json: MathJson): boolean =>
  INEQUALITIES.has(headOf(json) ?? "") || (["And", "Or"].includes(headOf(json) ?? "") && argsOf(json).length > 0 && argsOf(json).every(isInequality));

interface Condition {
  relation: string;
  /** Left minus right. */
  difference: Expr;
  gap: RealFunction;
  domain: Domain;
}

const holds = (relation: string, gap: number): boolean => {
  if (Number.isNaN(gap)) return false;
  switch (relation) {
    case "Less": return gap < 0;
    case "Greater": return gap > 0;
    case "LessEqual": return gap <= 0;
    case "GreaterEqual": return gap >= 0;
    default: return gap !== 0;
  }
};

/** 2 < x + 1 < 5 is two conditions, both of which have to hold. */
function conditionsOf(json: MathJson, variable: string): Condition[] {
  if (headOf(json) === "And") return argsOf(json).flatMap((part) => conditionsOf(part, variable));
  const sides = argsOf(json);
  return sides.slice(1).map((right, i) => {
    const left = sides[i]!;
    const difference = ce.function("Subtract", [boxRaw(left), boxRaw(right)]);
    const raw: MathJson = ["Subtract", left, right];
    const domain = domainOf({ body: difference, raw, kind: "expression", name: null, variable, sides: null }, variable);
    if (domain.repeating) stop("unsupported", "MathLab can’t solve an inequality whose solutions repeat forever yet.");
    return { relation: headOf(json)!, difference, gap: numeric(boxRaw(raw), [variable]), domain };
  });
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-9 * (1 + Math.abs(a));

/** Where every condition holds, as separate stretches of the number line. */
function solutionsOf(conditions: Condition[], variable: string): { intervals: Interval[]; searched: boolean } {
  let searched = false;
  const cuts: { point: Point; zeroOf: Condition[] }[] = [];
  const cut = (point: Point, condition: Condition | null) => {
    const known = cuts.find((c) => near(c.point.value, point.value));
    if (!known) cuts.push({ point, zeroOf: condition ? [condition] : [] });
    else if (condition) known.zeroOf.push(condition);
  };
  for (const condition of conditions) {
    const zeros = realZeros(condition.difference, variable);
    if (zeros.period) stop("unsupported", "MathLab can’t solve an inequality whose solutions repeat forever yet.");
    if (!zeros.everywhere) for (const point of zeros.points) cut(point, condition);
    if (zeros.coverage === "searched" || condition.domain.searched) searched = true;
    for (const { low, high } of condition.domain.intervals) for (const end of [low, high]) if (end) cut(end, null);
  }
  cuts.sort((a, b) => a.point.value - b.point.value);

  const isTrueAt = (x: number, zeroOf: Condition[] = []) =>
    conditions.every((c) => covers(x, c.domain) && holds(c.relation, zeroOf.includes(c) ? 0 : c.gap(x)));
  /** The answer on a whole stretch, tried at several places that all have to agree. */
  const isTrueBetween = (low: number | null, high: number | null): boolean => {
    const [from, to] = [low ?? (high ?? 0) - 40, high ?? (low ?? 0) + 40];
    const tries = [0.03, 0.21, 0.5, 0.77, 0.96].map((part) => isTrueAt(from + (to - from) * part));
    if (tries.some((t) => t !== tries[0])) stop("unsupported", "MathLab’s answer for this inequality failed its own check, so it isn’t shown.");
    return tries[0]!;
  };

  const intervals: Interval[] = [];
  let open: Interval | null = null;
  for (let i = 0; i <= cuts.length; i += 1) {
    const [before, here] = [cuts[i - 1]?.point ?? null, cuts[i]];
    if (isTrueBetween(before?.value ?? null, here?.point.value ?? null)) open ??= { low: before, high: null, lowClosed: false, highClosed: false };
    else if (open) {
      // The stretch ended at the cut before this one, which belongs to it.
      intervals.push({ ...open, high: before, highClosed: true });
      open = null;
    }
    if (!here) break;
    if (isTrueAt(here.point.value, here.zeroOf)) open ??= { low: here.point, high: null, lowClosed: true, highClosed: false };
    else if (open) {
      intervals.push({ ...open, high: here.point, highClosed: false });
      open = null;
    }
  }
  if (open) intervals.push(open);
  return { intervals, searched };
}

/** x < 1, 1 ≤ x < 3 or x = 2. */
const written = ({ low, high, lowClosed, highClosed }: Interval, variable: string): string => {
  if (low && high && low.value === high.value) return `${variable}=${low.latex}`;
  if (low && high) return `${low.latex}${lowClosed ? "\\le " : "<"}${variable}${highClosed ? "\\le " : "<"}${high.latex}`;
  if (low) return `${variable}${lowClosed ? "\\ge " : ">"}${low.latex}`;
  return high ? `${variable}${highClosed ? "\\le " : "<"}${high.latex}` : `${variable}\\in\\mathbb{R}`;
};

/** Everything apart from a few points, as in x ≠ 1. */
function exceptions(intervals: Interval[]): Point[] | null {
  if (intervals.length < 2 || intervals[0]!.low || intervals.at(-1)!.high) return null;
  const gaps = intervals.slice(1).map((next, i) => (next.low && intervals[i]!.high && next.low.value === intervals[i]!.high!.value ? next.low : null));
  return gaps.every((point) => point !== null) ? (gaps as Point[]) : null;
}

/** Null when what was written isn't an inequality. */
export function solveInequality(latex: string, asked: string | null): OperationValue | null {
  const parsed = read(latex);
  if (parsed.status !== "parsed" || !isInequality(parsed.json)) return null;
  const { json } = parsed;
  if (someNode(json, (node) => headOf(node) === "Or")) stop("unsupported", "Solve one inequality at a time.");
  const letters = [...boxRaw(json).unknowns];
  const variable = asked ?? letters[0] ?? "x";
  if (letters.length > 1) stop("unsupported", `This has several letters (${letters.join(", ")}). MathLab solves inequalities in one letter.`);
  if (letters.length === 1 && letters[0] !== variable) stop("undefined-symbol", `${variable} doesn’t appear in this inequality.`);

  const conditions = conditionsOf(json, variable);
  const { intervals, searched } = solutionsOf(conditions, variable);
  confirm(json, variable, intervals);
  const check = verified("The inequality was tried at 600 values, and holds exactly where the answer says.");
  const notes = searched ? ["The search for where the sides are equal was numerical and covered −1000 to 1000, so it isn’t a proof that nothing was missed."] : [];
  if (intervals.length === 0) return answer("\\text{No real solutions}", check, { notes });
  const missing = exceptions(intervals);
  const parts = missing
    ? missing.map((point) => ({ latex: `${variable}\\ne ${point.latex}`, label: null }))
    : intervals.map((interval) => ({ latex: written(interval, variable), label: null }));
  const ends = intervals.flatMap((i) => [i.low, i.high]).filter((p) => p !== null);
  return answer(parts.map((p) => p.latex).join(missing ? ",\\quad " : "\\quad\\text{or}\\quad "), check, {
    parts, notes: [`In interval notation, $${variable}\\in ${setLatex(intervals)}$.`, ...notes], exact: ends.every((p) => p.exact), operand: parts.length === 1 ? parts[0]!.latex : null,
  });
}

/** Tries what was written, as it was written, on both sides of every end of the answer. */
function confirm(json: MathJson, variable: string, intervals: Interval[]): void {
  const test = (node: MathJson): ((x: number) => boolean) => {
    if (headOf(node) === "And") {
      const parts = argsOf(node).map(test);
      return (x) => parts.every((part) => part(x));
    }
    const sides = argsOf(node).map((side) => numeric(boxRaw(side), [variable]));
    return (x) => {
      const values = sides.map((side) => side(x));
      return values.slice(1).every((right, i) => !Number.isNaN(values[i]!) && holds(headOf(node)!, values[i]! - right));
    };
  };
  let isTrue: (x: number) => boolean;
  try {
    isTrue = test(json);
  } catch (error) {
    if (error instanceof OperationError) return;
    throw error;
  }
  const ends = intervals.flatMap((i) => [i.low?.value, i.high?.value]).filter((x) => x !== undefined);
  const tries = [...Array.from({ length: 600 }, (_, i) => -60 + i * 0.2003), ...ends.flatMap((x) => [x - 1e-3 * (1 + Math.abs(x)), x + 1e-3 * (1 + Math.abs(x))])];
  for (const x of tries) {
    if (ends.some((end) => Math.abs(end - x) < 1e-5)) continue;
    const isInside = intervals.some(({ low, high }) => (low === null || x > low.value) && (high === null || x < high.value));
    if (isTrue(x) !== isInside) stop("unsupported", "MathLab’s answer for this inequality failed its own check, so it isn’t shown.");
  }
}
