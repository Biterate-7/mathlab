import { answer } from "./answer";
import { stop } from "./engine";
import { domainOf, only, stationaryPoints, valueAt } from "./functions";
import { numeric, verified } from "./numeric";
import type { OperationValue } from "./operation-types";
import { nameLatex, readSubject, readValue, variableOf } from "./subject";
import { pointAt, type Point } from "./zeros";

/** The largest or smallest value a function takes between two ends, which may be at an end. */
const SAMPLES = 2000;

export function extreme(latex: string, asked: string | null, wants: "maximum" | "minimum", from: string, to: string): OperationValue {
  const subject = readSubject(latex);
  if (subject.kind === "equation") stop("unsupported", "This is an equation. Only a function of one variable has a largest value.");
  const variable = variableOf(subject, asked);
  only(subject.body, variable);
  const [low, high] = [from, to].map((end) => pointAt(readValue(end))) as [Point, Point];
  if (![low.value, high.value].every(Number.isFinite)) stop("undefined-symbol", "Each end has to be a number.");
  if (low.value >= high.value) stop("syntax", "The first end has to be the smaller one.");
  const { body } = subject;
  const f = numeric(body, [variable]);
  const heights = Array.from({ length: SAMPLES + 1 }, (_, i) => f(low.value + ((high.value - low.value) * i) / SAMPLES));
  const domain = domainOf(subject, variable);
  const isWithin = !domain.repeating && domain.intervals.some((i) => (i.low?.value ?? -Infinity) <= low.value && (i.high?.value ?? Infinity) >= high.value);
  if (!heights.every(Number.isFinite) || (!isWithin && !domain.repeating)) stop("undefined-value", `The function isn’t defined all the way from $${low.latex}$ to $${high.latex}$, so it may have no ${wants} there.`);

  const { points, corners, period } = stationaryPoints(body, variable);
  const repeated = (point: Point): Point[] => {
    if (!period) return [point];
    const first = Math.ceil((low.value - point.value) / period.value);
    const last = Math.floor((high.value - point.value) / period.value);
    if (last - first > 200) return stop("unsupported", "It turns too many times between these ends.");
    return Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => pointAt(point.expr.add(period.expr.mul(first + i)).simplify()));
  };
  const candidates = [low, high, ...[...points.map((p) => p.x), ...corners].flatMap(repeated)]
    .filter((x) => x.value >= low.value - 1e-12 && x.value <= high.value + 1e-12)
    .map((x) => ({ x, y: valueAt(body, variable, x) }));
  const sign = wants === "maximum" ? 1 : -1;
  const best = candidates.reduce((a, b) => (sign * (b.y.value - a.y.value) > 1e-12 * (1 + Math.abs(a.y.value)) ? b : a));
  const measured = heights.reduce((a, b) => (sign * (b - a) > 0 ? b : a));
  if (sign * (measured - best.y.value) > 1e-9 * (1 + Math.abs(measured))) stop("unsupported", "MathLab worked out an answer, but it failed a numerical check, so it isn’t shown.");
  const places = candidates.filter((c) => Math.abs(c.y.value - best.y.value) <= 1e-9 * (1 + Math.abs(best.y.value))).sort((a, b) => a.x.value - b.x.value).filter((c, i, all) => i === 0 || Math.abs(c.x.value - all[i - 1]!.x.value) > 1e-9);
  const at = places.map((p) => `${variable}=${p.x.latex}`).join("\\text{ or }");
  const isEnd = places.some((p) => p.x.value === low.value || p.x.value === high.value);
  return answer(`${nameLatex(subject.name, variable) ?? "y"}_{\\text{${wants === "maximum" ? "max" : "min"}}}${best.y.exact ? "=" : "\\approx "}${best.y.latex}\\text{ at }${at}`, verified(`None of ${SAMPLES.toLocaleString("en")} values in between is ${wants === "maximum" ? "larger" : "smaller"}.`), {
    operand: best.y.latex, exact: best.y.exact, parts: places.map((p) => ({ latex: `\\left(${p.x.latex},${p.y.latex}\\right)`, label: wants })),
    notes: isEnd ? [`This is at an end of the interval from $${low.latex}$ to $${high.latex}$, rather than where the curve turns.`] : [],
  });
}
