import { answer, pointLatex } from "./answer";
import { stop, toLatex } from "./engine";
import { derivativeOf, domainOf, only, setLatex, singularitiesOf, valueAt, type Interval } from "./functions";
import { headOf, someNode } from "./mathjson";
import { numeric, verified } from "./numeric";
import type { OperationValue } from "./operation-types";
import type { Subject } from "./subject";
import { realZeros, turns, type Point } from "./zeros";

/** How a curve bends, and whether it is in one piece. */

const SEARCHED = "The search was numerical and covered −1000 to 1000, so it isn’t a proof that none were missed.";
const list = (parts: { latex: string }[]) => parts.map((p) => p.latex).join(",\\quad ");

/** Points where the curve changes from bending one way to bending the other. */
export function inflections(subject: Subject, variable: string): OperationValue {
  const { body } = subject;
  only(body, variable);
  const bend = derivativeOf(body, variable, 2);
  const zeros = realZeros(bend, variable);
  if (zeros.everywhere) return answer("\\text{No points of inflection}", verified("The second derivative is zero throughout."), { notes: ["The graph is a straight line, so it never bends."] });
  const [f, bendAt] = [numeric(body, [variable]), numeric(bend, [variable])];
  const places = [...zeros.points, ...singularitiesOf(bend, variable).filter((p) => Number.isFinite(f(p.value)))]
    .filter((p, i, all) => all.findIndex((other) => Math.abs(other.value - p.value) < 1e-9) === i)
    .sort((a, b) => a.value - b.value);
  const slope = derivativeOf(body, variable);
  const slopeAt = numeric(slope, [variable]);
  const found = places.filter((x, i) => {
    if (!Number.isFinite(f(x.value))) return false;
    const gaps = [places[i - 1], places[i + 1]].flatMap((other) => (other ? [Math.abs(other.value - x.value)] : []));
    const h = Math.min(0.01 * (1 + Math.abs(x.value)), ...gaps.map((gap) => gap / 4));
    const [before, after] = [bendAt(x.value - h), bendAt(x.value + h)];
    return before * after < 0;
  });
  const notes: string[] = [];
  if (zeros.period && found.length > 0) notes.push(`These repeat every $${toLatex(zeros.period.expr)}$.`);
  else if (zeros.coverage === "searched") notes.push(SEARCHED);
  if (found.length === 0) return answer("\\text{No points of inflection}", verified("The second derivative never changes sign."), { notes });
  const parts = found.map((x) => {
    const y = valueAt(body, variable, x);
    const isFlat = Math.abs(slopeAt(x.value)) < 1e-9;
    return { point: { x, y }, latex: pointLatex(x.latex, y.latex), label: isFlat ? "stationary point of inflection" : "point of inflection" };
  });
  return answer(list(parts), verified("The second derivative changes sign at each one."), {
    parts: parts.map(({ latex, label }) => ({ latex, label })), notes, exact: parts.every(({ point }) => point.x.exact && point.y.exact), operand: parts.length === 1 ? parts[0]!.latex : null,
  });
}

/** Where the curve is concave up and where it is concave down. */
export function concavity(subject: Subject, variable: string): OperationValue {
  const { body } = subject;
  only(body, variable);
  const domain = domainOf(subject, variable);
  const bend = derivativeOf(body, variable, 2);
  const zeros = realZeros(bend, variable);
  if (domain.repeating || zeros.period) stop("unsupported", "MathLab can’t describe concavity that repeats yet. Ask for the points of inflection instead.");
  if (zeros.everywhere) return answer("\\text{Never bends}", verified("The second derivative is zero throughout."), { notes: ["The graph is a straight line."] });
  const bendAt = numeric(bend, [variable]);
  const cuts: Point[] = [...zeros.points, ...singularitiesOf(bend, variable)].sort((a, b) => a.value - b.value);
  const pieces: { interval: Interval; isUp: boolean }[] = [];
  for (const { low, high } of domain.intervals) {
    const inside = cuts.filter((c) => (low === null || c.value > low.value + 1e-9) && (high === null || c.value < high.value - 1e-9)).filter((c, i, all) => i === 0 || c.value - all[i - 1]!.value > 1e-9);
    const ends = [low, ...inside, high];
    for (let i = 0; i + 1 < ends.length; i += 1) {
      const [a, b] = [ends[i]!, ends[i + 1]!];
      const [from, to] = [a?.value ?? (b?.value ?? 0) - 40, b?.value ?? (a?.value ?? 0) + 40];
      const signs = [0.07, 0.31, 0.5, 0.72, 0.93].map((t) => Math.sign(bendAt(from + (to - from) * t))).filter((s) => s !== 0 && !Number.isNaN(s));
      if (signs.length === 0) continue;
      if (signs.some((s) => s !== signs[0])) stop("unsupported", "MathLab’s answer for this failed its own check, so it isn’t shown.");
      const isUp = signs[0]! > 0;
      const last = pieces.at(-1);
      // It only counts as a change if the bend really turns over.
      if (last && last.isUp === isUp && last.interval.high && a && last.interval.high.value === a.value && i > 0) last.interval = { ...last.interval, high: b };
      else pieces.push({ interval: { low: a, high: b, lowClosed: false, highClosed: false }, isUp });
    }
  }
  const parts = pieces.map(({ interval, isUp }) => ({ latex: `${variable}\\in ${setLatex([interval])}`, label: isUp ? "concave up" : "concave down" }));
  return answer(parts.map((p) => `\\text{${p.label} on }${p.latex.replace(/^.*?\\in /, "")}`).join(",\\quad "), verified("The second derivative was measured inside each interval."), {
    parts, notes: zeros.coverage === "searched" ? [SEARCHED] : [],
  });
}

/** Operations whose graph can jump even where they are defined. */
const JUMPING = new Set(["Sign", "Floor", "Ceil", "Round", "Which", "Piecewise", "Mod"]);

/** Everything built from powers, roots, exponentials, logarithms and trigonometry is continuous wherever it is defined. */
export function continuity(subject: Subject, variable: string): OperationValue {
  only(subject.body, variable);
  if (someNode(subject.raw, (node) => JUMPING.has(headOf(node) ?? ""))) stop("unsupported", "MathLab can’t decide continuity for a function given in pieces yet. Try the limit from each side.");
  const domain = domainOf(subject, variable);
  const check = verified("It is built only from functions that are continuous wherever they are defined, and the domain was tried at 400 values.");
  if (domain.repeating) {
    const breaks = domain.repeating.points.map((p) => `${variable}\\neq ${p.latex === "0" ? "" : `${p.latex}+`}${turns(domain.repeating!.period)}`);
    return answer(`\\text{Continuous for }${breaks.join(",\\quad ")}`, check, { notes: ["Here $n$ is any integer. It isn’t defined at the values left out, so it isn’t continuous there."] });
  }
  const isWhole = domain.intervals.length === 1 && !domain.intervals[0]!.low && !domain.intervals[0]!.high;
  const breaks = domain.intervals.slice(1).flatMap((next, i) => (next.low && domain.intervals[i]!.high && next.low.value === domain.intervals[i]!.high!.value ? [next.low] : []));
  const notes = isWhole ? ["It is continuous everywhere: the graph can be drawn without a break."]
    : breaks.length > 0 ? [`It breaks at $${breaks.map((p) => `${variable}=${p.latex}`).join(",\\ ")}$, where it isn’t defined.`] : ["It is continuous wherever it is defined."];
  return answer(`\\text{Continuous for }${variable}\\in ${setLatex(domain.intervals)}`, check, { notes });
}
