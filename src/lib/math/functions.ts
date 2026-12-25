import { asFraction, compile } from "./compile";
import { box, ce, stop, toLatex, type Expr } from "./engine";
import { argsOf, headOf, numberValue, someNode } from "./mathjson";
import { numeric, sameEverywhere, slopeOf, type RealFunction } from "./numeric";
import { boxRaw, jsonOf, type Subject } from "./subject";
import type { MathJson } from "./types";
import { condensed, periodOf, pointAt, realZeros, roundedLatex, turns, type Period, type Point, type Zeros } from "./zeros";

/** Analysis of real functions of one variable. Everything here is exact where the engine allows. */

type Relation = "nonzero" | "nonnegative" | "positive";
interface Constraint {
  expr: Expr;
  relation: Relation;
}

export interface Interval {
  /** Null for no bound. */
  low: Point | null;
  high: Point | null;
  lowClosed: boolean;
  highClosed: boolean;
}

export interface Domain {
  intervals: Interval[];
  /** Isolated values left out over and over, as with tan x. `intervals` is then empty. */
  repeating: { points: Point[]; period: Period } | null;
  /** A boundary was looked for numerically, so one far from 0 might be missed. */
  searched: boolean;
}

export const only = (expr: Expr, variable: string): void => {
  const others = expr.unknowns.filter((name) => name !== variable);
  if (others.length > 0) stop("undefined-symbol", `${others.join(" and ")} has no value, so this can’t be analysed as a function of ${variable}.`);
};

const ALWAYS_DEFINED: ReadonlySet<string> = new Set([
  "Add", "Subtract", "Multiply", "Negate", "InvisibleOperator", "Delimiter", "Rational", "Square",
  "Abs", "Exp", "Sin", "Cos", "Arctan", "Arccot", "Sinh", "Cosh", "Tanh", "Sech", "Arsinh", "Sign", "Max", "Min",
]);

/** What must hold for an expression to have a real value, read from how it was written. */
function constraintsOf(raw: MathJson, variable: string): Constraint[] {
  const found: Constraint[] = [];
  const need = (json: MathJson, relation: Relation, build: (e: Expr) => Expr = (e) => e) => {
    if (someNode(json, (n) => n === variable)) found.push({ expr: build(boxRaw(json)), relation });
  };
  const visit = (json: MathJson): void => {
    const head = headOf(json);
    const args = argsOf(json);
    if (head === null) return;
    args.forEach(visit);
    if (ALWAYS_DEFINED.has(head)) return;
    const [first, second] = args as [MathJson, MathJson | undefined];
    switch (head) {
      case "Divide":
        return need(second!, "nonzero");
      case "Sqrt":
        return need(first, "nonnegative");
      case "Root": {
        const degree = numberValue(second ?? 2);
        if (degree === null || !Number.isInteger(degree)) break;
        return degree % 2 === 0 ? need(first, "nonnegative") : undefined;
      }
      case "Power": {
        const fraction = asFraction(second!);
        const plain = headOf(second!) === "Negate" ? -(numberValue(argsOf(second!)[0]!) ?? NaN) : numberValue(second!);
        const [p, q] = fraction ?? [plain ?? NaN, 1];
        if (Number.isInteger(p)) {
          if (q % 2 === 0) return need(first, p < 0 ? "positive" : "nonnegative");
          return p < 0 ? need(first, "nonzero") : undefined;
        }
        if (someNode(first, (n) => n === variable)) return need(first, "positive");
        const base = boxRaw(first).N();
        if (base.re > 0 && base.im === 0) return;
        break;
      }
      case "Ln":
      case "Lb":
      case "Lg":
      case "Log":
        if (second !== undefined && someNode(second, (n) => n === variable)) break;
        return need(first, "positive");
      case "Tan":
      case "Sec":
        return need(first, "nonzero", (u) => ce.function("Cos", [u]));
      case "Cot":
      case "Csc":
        return need(first, "nonzero", (u) => ce.function("Sin", [u]));
      case "Arcsin":
      case "Arccos":
        return need(first, "nonnegative", (u) => ce.function("Subtract", [1, ce.function("Power", [u, 2])]));
      case "Arcosh":
        return need(first, "nonnegative", (u) => ce.function("Subtract", [u, 1]));
      case "Artanh":
        return need(first, "positive", (u) => ce.function("Subtract", [1, ce.function("Power", [u, 2])]));
    }
    stop("unsupported", "MathLab can’t find the domain of a function that uses this operation.");
  };
  visit(raw);
  return found;
}

const holds = (value: number, relation: Relation, tolerance: number): boolean => {
  if (Number.isNaN(value)) return false;
  if (relation === "nonzero") return Math.abs(value) > tolerance;
  return relation === "positive" ? value > tolerance : value >= -tolerance;
};

export function domainOf(subject: Subject, variable: string): Domain {
  only(subject.body, variable);
  const constraints = constraintsOf(subject.raw, variable);
  const breaks: Point[] = [];
  let searched = false;
  let repeating: Domain["repeating"] = null;
  for (const { expr, relation } of constraints) {
    const zeros = realZeros(expr, variable);
    if (zeros.everywhere && relation !== "nonnegative") return { intervals: [], repeating: null, searched: false };
    if (zeros.period) {
      if (relation !== "nonzero" || constraints.length > 1) {
        return stop("unsupported", "MathLab can’t describe a domain that repeats in this way yet.");
      }
      if (zeros.points.length > 0) repeating = condensed(zeros.points, zeros.period);
      continue;
    }
    if (zeros.coverage === "searched") searched = true;
    for (const point of zeros.points) {
      if (!breaks.some((other) => Math.abs(other.value - point.value) < 1e-9)) breaks.push(point);
    }
  }
  if (repeating) return { intervals: [], repeating, searched };

  breaks.sort((a, b) => a.value - b.value);
  const tests = constraints.map((c) => ({ f: numeric(c.expr, [variable]), relation: c.relation }));
  const allowed = (x: number, tolerance: number) => tests.every(({ f, relation }) => holds(f(x), relation, tolerance));
  const intervals: Interval[] = [];
  let open: Interval | null = null;
  for (let i = 0; i <= breaks.length; i += 1) {
    const [low, high] = [breaks[i - 1] ?? null, breaks[i] ?? null];
    const inside = low && high ? (low.value + high.value) / 2 : low ? low.value + 1 : high ? high.value - 1 : 0.5;
    if (allowed(inside, 0)) {
      open ??= { low, high: null, lowClosed: false, highClosed: false };
      if (!high) intervals.push(open);
    }
    if (!high) break;
    const here = allowed(high.value, 1e-9);
    const next = breaks[i + 1];
    const beyond = allowed(next ? (high.value + next.value) / 2 : high.value + 1, 0);
    if (open && !(here && beyond)) {
      intervals.push({ ...open, high, highClosed: here });
      open = null;
    }
    if (!open && here && !(intervals.at(-1)?.high === high)) {
      // An end that belongs to what follows, or a lone point.
      if (beyond) open = { low: high, high: null, lowClosed: true, highClosed: false };
      else intervals.push({ low: high, high, lowClosed: true, highClosed: true });
    }
  }
  confirmDomain(subject.raw, variable, intervals, breaks);
  return { intervals, repeating: null, searched };
}

export const covers = (x: number, domain: Domain): boolean =>
  domain.intervals.some(({ low, high, lowClosed, highClosed }) =>
    (low === null || x > low.value || (lowClosed && x === low.value)) && (high === null || x < high.value || (highClosed && x === high.value)));

const within = (x: number, { low, high }: Interval) => (low === null || x > low.value) && (high === null || x < high.value);

/** Tries the formula itself on both sides of the answer. */
function confirmDomain(raw: MathJson, variable: string, intervals: Interval[], breaks: Point[]): void {
  let f: RealFunction;
  try {
    f = compile(raw, [variable]);
  } catch {
    return;
  }
  for (let i = 0; i < 400; i += 1) {
    const x = -40 + i * 0.2003;
    if (breaks.some((b) => Math.abs(b.value - x) < 1e-3)) continue;
    if (!Number.isNaN(f(x)) !== intervals.some((interval) => within(x, interval))) {
      stop("unsupported", "MathLab’s answer for this domain failed its own check, so it isn’t shown.");
    }
  }
}

const bound = (interval: Interval) => {
  const { low, high, lowClosed, highClosed } = interval;
  if (low && high && low.value === high.value) return `\\left\\{${low.latex}\\right\\}`;
  return `\\left${lowClosed ? "[" : "("}${low?.latex ?? "-\\infty"},${high?.latex ?? "\\infty"}\\right${highClosed ? "]" : ")"}`;
};

export const setLatex = (intervals: Interval[]): string => {
  if (intervals.length === 0) return "\\varnothing";
  const [first] = intervals;
  if (intervals.length === 1 && !first!.low && !first!.high) return "\\mathbb{R}";
  return intervals.map(bound).join("\\cup");
};

// ------------------------------------------------------------- derivatives

export const derivativeOf = (body: Expr, variable: string, order = 1): Expr => {
  const result = box(["D", jsonOf(body), ...Array.from({ length: order }, () => variable)]).evaluate().simplify();
  if (someNode(jsonOf(result), (n) => ["D", "Derivative", "Apply"].includes(headOf(n) ?? ""))) {
    return stop("unsupported", "MathLab can’t differentiate this.");
  }
  return result;
};

export type StationaryKind = "local maximum" | "local minimum" | "stationary point of inflection";
export interface StationaryPoint {
  x: Point;
  y: Point;
  kind: StationaryKind;
}
export interface Stationary {
  points: StationaryPoint[];
  /** Values where the graph has a corner or a vertical tangent. */
  corners: Point[];
  period: Period | null;
  coverage: Zeros["coverage"];
  /** The derivative is zero throughout. */
  constant: boolean;
}

export function stationaryPoints(body: Expr, variable: string): Stationary {
  only(body, variable);
  const slope = derivativeOf(body, variable);
  const zeros = realZeros(slope, variable);
  if (zeros.everywhere) return { points: [], corners: [], period: null, coverage: "all", constant: true };
  const f = numeric(body, [variable]);
  const slopeAt = numeric(slope, [variable]);
  const points: StationaryPoint[] = [];
  const corners: Point[] = [];
  const all = zeros.points;

  all.forEach((x, i) => {
    if (!Number.isFinite(f(x.value))) return;
    const gaps = [all[i - 1], all[i + 1]].flatMap((other) => (other ? [Math.abs(other.value - x.value)] : []));
    const h = Math.min(0.01 * (1 + Math.abs(x.value)), ...gaps.map((gap) => gap / 4));
    const [before, after] = [slopeAt(x.value - h), slopeAt(x.value + h)];
    const tiny = h / 1000;
    const jump = Math.abs(slopeAt(x.value + tiny) - slopeAt(x.value - tiny));
    if (jump > 0.5 * Math.max(Math.abs(before), Math.abs(after)) && jump > 1e-3) {
      corners.push(x);
      return;
    }
    if (Number.isNaN(before) || Number.isNaN(after)) return;
    const kind = before > 0 && after < 0 ? "local maximum" : before < 0 && after > 0 ? "local minimum" : "stationary point of inflection";
    points.push({ x, y: valueAt(body, variable, x), kind });
  });

  // Where the slope blows up or breaks while the function itself carries on.
  for (const c of singularitiesOf(slope, variable)) {
    if (Number.isFinite(f(c.value)) && !corners.some((other) => Math.abs(other.value - c.value) < 1e-9)) corners.push(c);
  }
  return { points, corners: corners.sort((a, b) => a.value - b.value), period: zeros.period, coverage: zeros.coverage, constant: false };
}

/** Zeros of denominators and insides of sign functions, where an expression may jump. */
export function singularitiesOf(expr: Expr, variable: string): Point[] {
  const found: Point[] = [];
  someNode(jsonOf(expr), (node) => {
    const head = headOf(node);
    const args = argsOf(node);
    const inner =
      head === "Divide" ? args[1]
        : head === "Sign" || head === "Abs" ? args[0]
          : head === "Power" && (boxRaw(args[1]!).N().re < 0) ? args[0] : undefined;
    if (inner !== undefined && someNode(inner, (n) => n === variable)) {
      const zeros = realZeros(box(inner), variable);
      if (!zeros.period) found.push(...zeros.points);
    }
    return false;
  });
  return found;
}

export function valueAt(body: Expr, variable: string, x: Point): Point {
  const value = body.subs({ [variable]: x.expr }).simplify().evaluate();
  const point = pointAt(value);
  return x.exact ? point : { ...point, exact: false, latex: roundedLatex(point.value) };
}

// ------------------------------------------------------------------ limits

export type Side = "left" | "right";

/** A one-sided limit that the engine and the numbers agree on, or null. */
export function limitAt(body: Expr, variable: string, target: Expr, side: Side): Expr | null {
  const f = numeric(body, [variable]);
  const goal = target.N().re;
  const infinite = !Number.isFinite(goal);
  const steps = [1, 2, 3, 4, 5, 6].map((k) =>
    f(infinite ? Math.sign(goal) * 10 ** k : goal + (side === "right" ? 1 : -1) * 10 ** -k),
  );
  const answer = box(["Limit", ["Function", jsonOf(body), variable], jsonOf(target), ...(infinite ? [] : [side === "right" ? 1 : -1])]).evaluate();
  const value = answer.N();
  const isLimit = headOf(jsonOf(answer)) !== "Limit" && Math.abs(value.im || 0) < 1e-12 && !Number.isNaN(value.re);
  if (isLimit && approaches(steps, value.re)) return answer.simplify();

  const usable = steps.filter((y) => !Number.isNaN(y));
  if (usable.length < 5) return null;
  const [previous, last] = usable.slice(-2) as [number, number];
  if (Math.abs(last) > 1e4 && Math.abs(last) > 5 * Math.abs(previous) && last * previous > 0) {
    return box(last > 0 ? "PositiveInfinity" : "NegativeInfinity");
  }
  return null;
}

function approaches(steps: number[], limit: number): boolean {
  const usable = steps.filter((y) => !Number.isNaN(y));
  const last = usable.at(-1);
  if (last === undefined) return false;
  if (!Number.isFinite(limit)) {
    if (!Number.isFinite(last)) return last === limit;
    return Math.sign(last) === Math.sign(limit) && Math.abs(last) >= Math.abs(usable[Math.max(0, usable.length - 4)]!);
  }
  // Rounding error can grow again very close in, so the best step counts rather than the last.
  const distances = usable.map((y) => Math.abs(y - limit));
  const closest = Math.min(...distances);
  return closest < 1e-4 * (1 + Math.abs(limit)) || (closest === distances.at(-1) && closest < distances[0]! / 3);
}

// ------------------------------------------------------------------- range

interface Value {
  point: Point | null;
  /** ±Infinity when there is no point. */
  value: number;
  reached: boolean;
}

const asValue = (expr: Expr, reached: boolean): Value => {
  const value = expr.N().re;
  return Number.isFinite(value) ? { point: pointAt(expr), value, reached } : { point: null, value, reached: false };
};

/** The range, from the values at turning points and at the ends of each part of the domain. */
export function rangeOf(subject: Subject, variable: string): { intervals: Interval[]; searched: boolean } {
  const { body } = subject;
  const domain = domainOf(subject, variable);
  const unsupported = () => stop("unsupported", "MathLab can’t establish the range of this function reliably.");
  if (domain.repeating) return unsupported();
  const stationary = stationaryPoints(body, variable);
  const f = numeric(body, [variable]);
  let searched = domain.searched || stationary.coverage === "searched";
  const pieces: Interval[] = [];
  const everywhere = domain.intervals.length === 1 && !domain.intervals[0]!.low && !domain.intervals[0]!.high;

  for (const piece of domain.intervals) {
    if (stationary.constant && domain.intervals.length === 1) {
      const y = pointAt(body.simplify());
      pieces.push({ low: y, high: y, lowClosed: true, highClosed: true });
      continue;
    }
    const inside = [...stationary.points.map((p) => p.x), ...stationary.corners].filter((x) => within(x.value, piece));
    const values: Value[] = inside.map((x) => {
      const y = valueAt(body, variable, x);
      return { point: y, value: y.value, reached: true };
    });
    if (stationary.period || periodOf(body, variable)) {
      if (!everywhere || !stationary.period) return unsupported();
    } else {
      for (const [end, closed, side, infinity] of [
        [piece.low, piece.lowClosed, "right", "NegativeInfinity"],
        [piece.high, piece.highClosed, "left", "PositiveInfinity"],
      ] as const) {
        if (end && closed) {
          const y = valueAt(body, variable, end);
          values.push({ point: y, value: y.value, reached: true });
          continue;
        }
        const limit = limitAt(body, variable, end ? end.expr : box(infinity), side);
        if (!limit) return unsupported();
        values.push(asValue(limit, false));
      }
    }
    if (values.length === 0) return unsupported();
    const extreme = (pick: (...v: number[]) => number): Value => {
      const target = pick(...values.map((v) => v.value));
      const candidates = values.filter((v) => v.value === target || Math.abs(v.value - target) < 1e-9 * (1 + Math.abs(target)));
      return candidates.find((v) => v.reached) ?? candidates[0]!;
    };
    const [low, high] = [extreme(Math.min), extreme(Math.max)];
    pieces.push({ low: low.point, high: high.point, lowClosed: low.reached, highClosed: high.reached });
  }
  const intervals = joined(pieces);
  for (let i = 0; i < 1500; i += 1) {
    const y = f(-30 + i * 0.04003);
    if (!Number.isFinite(y)) continue;
    const slack = 1e-7 * (1 + Math.abs(y));
    if (!intervals.some(({ low, high }) => y >= (low?.value ?? -Infinity) - slack && y <= (high?.value ?? Infinity) + slack)) return unsupported();
  }
  if (domain.intervals.length === 0) searched = false;
  return { intervals, searched };
}

function joined(pieces: Interval[]): Interval[] {
  const low = (i: Interval) => i.low?.value ?? -Infinity;
  const high = (i: Interval) => i.high?.value ?? Infinity;
  const result: Interval[] = [];
  for (const next of [...pieces].sort((a, b) => low(a) - low(b) || Number(b.lowClosed) - Number(a.lowClosed))) {
    const last = result.at(-1);
    const touches = last && (low(next) < high(last) || (low(next) === high(last) && (next.lowClosed || last.highClosed)));
    if (!last || !touches) {
      result.push({ ...next });
    } else if (high(next) > high(last) || (high(next) === high(last) && next.highClosed)) {
      last.high = next.high;
      last.highClosed = next.highClosed;
    }
  }
  return result;
}

// --------------------------------------------------------- other behaviour

export interface Trend {
  interval: Interval;
  direction: "increasing" | "decreasing" | "constant";
}

export function trendsOf(subject: Subject, variable: string): { trends: Trend[]; searched: boolean } {
  const domain = domainOf(subject, variable);
  const stationary = stationaryPoints(subject.body, variable);
  if (domain.repeating || stationary.period) {
    return stop("unsupported", "This function repeats, so its rises and falls can’t be listed. Its stationary points can.");
  }
  const slope = slopeOf(numeric(subject.body, [variable]));
  const turns = [...stationary.points.filter((p) => p.kind !== "stationary point of inflection").map((p) => p.x), ...stationary.corners].sort((a, b) => a.value - b.value);
  const trends: Trend[] = [];
  for (const piece of domain.intervals) {
    if (piece.low && piece.low.value === piece.high?.value) continue;
    const cuts = [piece.low, ...turns.filter((x) => within(x.value, piece)), piece.high];
    for (let i = 0; i + 1 < cuts.length; i += 1) {
      const [low, high] = [cuts[i]!, cuts[i + 1]!];
      const middle = low && high ? (low.value + high.value) / 2 : low ? low.value + 1 : high ? high.value - 1 : 0.5;
      const m = slope(middle);
      const direction = stationary.constant ? "constant" : m > 0 ? "increasing" : "decreasing";
      const last = trends.at(-1);
      // A corner need not be a turn.
      if (last && i > 0 && last.direction === direction) last.interval.high = high;
      else trends.push({ interval: { low, high, lowClosed: false, highClosed: false }, direction });
    }
  }
  return { trends, searched: domain.searched || stationary.coverage === "searched" };
}

export interface Asymptote {
  kind: "vertical" | "horizontal" | "oblique";
  latex: string;
}

export function asymptotesOf(subject: Subject, variable: string, y: string): Asymptote[] {
  const { body } = subject;
  const domain = domainOf(subject, variable);
  if (domain.repeating) {
    return domain.repeating.points.map((p) => ({
      kind: "vertical",
      latex: `${variable}=${p.latex === "0" ? "" : `${p.latex}+`}${turns(domain.repeating!.period)}`,
    }));
  }
  const found: Asymptote[] = [];
  const add = (kind: Asymptote["kind"], latex: string) => {
    if (!found.some((a) => a.latex === latex)) found.push({ kind, latex });
  };
  for (const { low, high, lowClosed, highClosed } of domain.intervals) {
    for (const [end, closed, side] of [[low, lowClosed, "right"], [high, highClosed, "left"]] as const) {
      if (!end || closed) continue;
      const limit = limitAt(body, variable, end.expr, side);
      if (!limit) return stop("unsupported", `MathLab can’t tell how this behaves near ${variable} = ${end.latex}.`);
      if (!Number.isFinite(limit.N().re)) add("vertical", `${variable}=${end.latex}`);
    }
  }
  if (periodOf(body, variable)) return found;
  const x = ce.symbol(variable);
  for (const [end, reaches] of [
    ["PositiveInfinity", domain.intervals.at(-1)?.high === null],
    ["NegativeInfinity", domain.intervals[0]?.low === null],
  ] as const) {
    if (!reaches) continue;
    const level = limitAt(body, variable, box(end), "left");
    if (!level) return stop("unsupported", "MathLab can’t tell how this behaves far from 0.");
    if (Number.isFinite(level.N().re)) {
      add("horizontal", `${y}=${pointAt(level).latex}`);
      continue;
    }
    const slope = limitAt(ce.function("Divide", [body, x]), variable, box(end), "left");
    if (!slope || !Number.isFinite(slope.N().re) || Math.abs(slope.N().re) < 1e-9) continue;
    const line = ce.function("Multiply", [slope, x]);
    const offset = limitAt(ce.function("Subtract", [body, line]).simplify(), variable, box(end), "left");
    if (offset && Number.isFinite(offset.N().re)) add("oblique", `${y}=${toLatex(ce.function("Add", [line, offset]).simplify())}`);
  }
  // A line is not its own asymptote.
  return found.filter((a) => a.kind === "vertical" || a.latex !== `${y}=${toLatex(body.simplify())}`);
}

export function symmetryOf(body: Expr, variable: string): { kind: "even" | "odd" | "neither"; symbolic: boolean } {
  only(body, variable);
  const mirrored = body.subs({ [variable]: ce.symbol(variable).neg() });
  for (const [kind, target] of [["even", body], ["odd", body.neg()]] as const) {
    if (sameEverywhere(mirrored, target, variable) !== "agree") continue;
    const difference = ce.function("Subtract", [mirrored, target]).simplify();
    return { kind, symbolic: difference.isSame(0) };
  }
  return { kind: "neither", symbolic: true };
}
