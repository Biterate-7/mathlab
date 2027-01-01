import { call, mul, name, num, replace, sub, type Node } from "../language/ast";
import { numberLatex, toLatex } from "../language/latex";
import { compile, compileNumber, definitionsIn, type Env, type Program } from "./compile";
import { integrate, limitFrom, limitOf, tidy } from "./numerics";
import { branch, type Plot, type Range, type StripMethod } from "./plots";
import { NoRule, derivative, simplify } from "./symbolic";
import { MeaningProblem, type Kind, type Pt, type Value } from "./values";

/** A curve that something can be found out about. */
export type Source =
  | { type: "explicit"; axis: "x" | "y"; letter: string; body: Node }
  | { type: "parametric"; letter: string; body: Node }
  | { type: "polar"; body: Node };

export type StudyKind = "tangent" | "normal" | "derivative" | "second" | "area" | "between" | "sum" | "limit" | "accumulate" | "length" | "motion" | "revolve" | "slice" | "meet";

export interface StudyRequest {
  of: Source | null;
  with: Source | null;
  option: string;
  /** What was typed for each number: where, from, to, and how many. */
  nodes: Readonly<Record<string, Node>>;
  env: Env;
  dimension: 2 | 3;
  /** What the lines draw, for studies of surfaces. */
  surfaces: { of: readonly Plot[]; with: readonly Plot[] };
}
export interface StudyResult {
  plots: Plot[];
  marks: Program[];
  readings: { label: string; program: Program | null; latex: (() => string) | null }[];
  note: string | null;
}

const made = (kind: Kind, run: () => Value, list = false): Program => ({ kind, list, fixed: false, params: [], run, restart: () => {} });
const reading = (label: string, run: () => number) => ({ label, program: made("num", () => tidy(run())), latex: null });
const written = (label: string, latex: () => string) => ({ label, program: null, latex });

/** y = mx + c, or x = c for a line straight up. */
export function lineLatex(p: Pt, way: Pt): string {
  const [x, y] = p as [number, number];
  const [dx, dy] = way as [number, number];
  if (![x, y, dx, dy].every(Number.isFinite)) return "\\text{none}";
  if (Math.abs(dx) < 1e-12 * Math.abs(dy)) return `x=${short(x)}`;
  const m = tidy(dy / dx, 1e-9);
  const c = tidy(y - m * x, 1e-9);
  const slope = short(m) === "0" ? "" : short(m) === "1" ? "x" : short(m) === "-1" ? "-x" : `${short(m)}x`;
  const rest = short(Math.abs(c));
  if (!slope) return `y=${short(c)}`;
  return rest === "0" ? `y=${slope}` : `y=${slope}${c < 0 ? "-" : "+"}${rest}`;
}
const short = (v: number): string => numberLatex(Number(v.toPrecision(7)));
const pointLatex = (p: Pt): string => `\\left(${p.map(short).join(",\\ ")}\\right)`;

/** Works out one thing about a curve, such as its tangent at a point or the area below it. */
export function study(kind: StudyKind, request: StudyRequest): StudyResult {
  const { of, env, nodes, option } = request;
  if (kind === "slice" || kind === "meet") return acrossSurfaces(kind, request);
  if (!of) throw new MeaningProblem("Choose the curve this is about.");
  const number = (key: string, or: number): (() => number) => (nodes[key] ? (compileNumber(nodes[key], env, []) as () => number) : () => or);
  const result: StudyResult = { plots: [], marks: [], readings: [], note: null };
  const turn = env.degrees ? 360 : 2 * Math.PI;

  if (kind === "tangent" || kind === "normal" || kind === "motion") {
    const at = number("a", 1);
    const path = pathOf(of, env);
    const [position, velocity, acceleration] = [path(0), path(1), path(2)];
    const p = () => position(at());
    if (kind === "motion") {
      const arrow = (way: (t: number) => Pt) => made("shape", () => ({ s: "vector", a: p(), b: p().map((v, i) => v + way(at())[i]!) }));
      result.marks = [arrow(velocity), ...(option === "both" ? [arrow(acceleration)] : []), made("point", p)];
      result.readings = [
        written("Position", () => pointLatex(p())), written("Velocity", () => pointLatex(velocity(at()))), reading("Speed", () => Math.hypot(...velocity(at()))),
        written("Acceleration", () => pointLatex(acceleration(at()))),
      ];
      return result;
    }
    const way = (): Pt => {
      const v = velocity(at());
      if (v.length === 3 && kind === "normal") throw new MeaningProblem("A curve in space has no single normal.");
      return kind === "tangent" ? v : [-v[1]!, v[0]!];
    };
    const isDefined = () => [...p(), ...way()].every(Number.isFinite) && way().some((v) => v !== 0);
    result.marks = [made("shape", () => (isDefined() ? { s: "line", a: p(), b: p().map((v, i) => v + way()[i]!) } : { s: "polygon", pts: [] })), made(p().length === 3 ? "point3" : "point", p)];
    result.readings = [written("Point", () => pointLatex(p())), reading("Gradient", () => (Math.abs(way()[0]!) < 1e-14 ? NaN : way()[1]! / way()[0]!)), written("Equation", () => (isDefined() ? lineLatex(p(), way()) : "\\text{none}"))];
    return result;
  }

  if (of.type !== "explicit") {
    const letter = of.type === "polar" ? "theta" : of.letter;
    const range: Range = ((a, b) => () => [a(), b()] as const)(number("a", 0), number("b", turn));
    if (kind === "length") {
      const way = pathOf(of, env)(1);
      result.readings = [reading("Length", () => integrate((t) => Math.hypot(...way(t)), ...range()))];
      return result;
    }
    if (kind !== "area") throw new MeaningProblem("This works for curves of the form y = f(x). Choose another curve.");
    const point = compile(asPoint(of), env, [letter]);
    result.plots = [{ p: "sweep", f: point, range, isFromOrigin: of.type === "polar" }];
    if (of.type === "polar") {
      const r = compileNumber(of.body, env, [letter]);
      // An angle in degrees still sweeps out an area as if it were in radians.
      const scale = env.degrees ? Math.PI / 180 : 1;
      result.readings = [reading("Area swept out", () => (scale / 2) * integrate((t) => r(t) ** 2, ...range()))];
    } else {
      const [position, velocity] = [pathOf(of, env)(0), pathOf(of, env)(1)];
      result.readings = [
        reading("Area enclosed", () => Math.abs(integrate((t) => (position(t)[0]! * velocity(t)[1]! - position(t)[1]! * velocity(t)[0]!) / 2, ...range()))),
        reading("∫ y dx", () => integrate((t) => position(t)[1]! * velocity(t)[0]!, ...range())),
      ];
    }
    return result;
  }

  const { letter, body, axis } = of;
  if (axis === "x") throw new MeaningProblem("This works for curves of the form y = f(x). Choose another curve.");
  const program = compile(body, env, [letter]);
  const f = branch(program, 0);
  const [a, b] = [number("a", 0), number("b", 1)];
  const range: Range = () => [a(), b()];
  const drawn = (node: Node, by: string, limits: Range | null = null): Plot => ({ p: "explicit", axis: "y", f: compile(node, env, [by]), range: limits });

  switch (kind) {
    case "derivative": case "second": {
      const order = kind === "derivative" ? 1 : 2;
      result.plots = [drawn({ t: "diff", n: letter, order, body }, letter)];
      try {
        let node = body;
        for (let k = 0; k < order; k += 1) node = simplify(derivative(node, letter, definitionsIn(env), env.degrees));
        result.readings = [written(kind === "derivative" ? "Derivative" : "Second derivative", () => toLatex(node))];
      } catch (error) {
        if (!(error instanceof NoRule)) throw error;
        result.note = "Worked out numerically, since there is no rule for part of this.";
      }
      return result;
    }
    case "area":
      result.plots = [{ p: "band", low: compile(num(0), env, [letter]), high: program, range, isSigned: true }];
      result.readings = [reading("Integral", () => integrate(f, a(), b())), reading("Area", () => Math.abs(integrate((x) => Math.abs(f(x)), a(), b()))), reading("Mean value", () => integrate(f, a(), b()) / (b() - a()))];
      return result;
    case "between": {
      const other = request.with;
      if (other?.type !== "explicit" || other.axis !== "y") throw new MeaningProblem("Choose a second curve of the form y = g(x).");
      const second = compile(replace(other.body, other.letter, name(letter)), env, [letter]);
      const g = branch(second, 0);
      result.plots = [{ p: "band", low: second, high: program, range, isSigned: false }];
      result.readings = [reading("Area between", () => Math.abs(integrate((x) => Math.abs(f(x) - g(x)), a(), b()))), reading("∫ (f − g) dx", () => integrate((x) => f(x) - g(x), a(), b()))];
      return result;
    }
    case "sum": {
      const count = number("n", 6);
      const method = (["left", "right", "middle", "trapezium"].includes(option) ? option : "left") as StripMethod;
      const strips = () => Math.max(1, Math.min(2000, Math.round(count())));
      const total = () => stripSum(f, a(), b(), strips(), method);
      result.plots = [{ p: "strips", f: program, range, count: strips, method }];
      result.readings = [reading("Sum", total), reading("Integral", () => integrate(f, a(), b())), reading("Difference", () => total() - integrate(f, a(), b()))];
      return result;
    }
    case "limit": {
      const [left, right, both] = [() => limitFrom(f, a(), -1), () => limitFrom(f, a(), 1), () => limitOf(f, a(), 0)];
      result.readings = Number.isFinite(a()) ? [reading("From the left", left), reading("From the right", right), reading("Limit", both), reading("Value there", () => f(a()))] : [reading("Limit", () => limitOf(f, a(), 0))];
      result.marks = [made("point", () => [a(), both()])];
      result.note = "Found from values nearer and nearer to the point.";
      return result;
    }
    case "accumulate": {
      const t = "#t";
      result.plots = [drawn({ t: "int", n: t, from: nodes.a ?? num(0), to: name(letter), body: replace(body, letter, name(t)) }, letter)];
      return result;
    }
    case "length": {
      const way = compileNumber({ t: "diff", n: letter, order: 1, body }, env, [letter]);
      result.plots = [drawn(body, letter, range)];
      result.readings = [reading("Length", () => Math.abs(integrate((x) => Math.hypot(1, way(x)), a(), b())))];
      return result;
    }
    case "revolve": {
      const about = option === "y" ? "y" : "x";
      const way = compileNumber({ t: "diff", n: letter, order: 1, body }, env, [letter]);
      const angle = number("turn", turn);
      if (request.dimension === 3) result.plots = [{ p: "revolved", f: program, about, range, turn: () => (env.degrees ? (angle() * Math.PI) / 180 : angle()) }];
      else result.plots = [{ p: "band", low: compile(num(0), env, [letter]), high: program, range, isSigned: false }];
      result.readings = [
        reading("Volume", () => Math.abs(about === "x" ? Math.PI * integrate((x) => f(x) ** 2, a(), b()) : 2 * Math.PI * integrate((x) => Math.abs(x * f(x)), a(), b()))),
        reading("Curved surface", () => Math.abs(2 * Math.PI * integrate((x) => Math.abs(about === "x" ? f(x) : x) * Math.hypot(1, way(x)), a(), b()))),
      ];
      if (request.dimension === 2) result.note = "Switch to 3D to see the solid.";
      return result;
    }
  }
}

const isSurface = (plot: Plot): boolean => plot.p === "surface" || plot.p === "implicit3" || plot.p === "surface-parametric" || plot.p === "revolved";
/** A surface as a function of x, y and z that is zero on it, where it has one. */
function levelOf(plot: Plot): Program | null {
  if (plot.p === "implicit3" && !plot.f.list) return plot.f;
  if (plot.p !== "surface" || plot.f.list) return null;
  const f = plot.f.run as unknown as (a: number, b: number) => number;
  const run = plot.axis === "z" ? (x: number, y: number, z: number) => f(x, y) - z : plot.axis === "y" ? (x: number, y: number, z: number) => f(x, z) - y : (x: number, y: number, z: number) => f(y, z) - x;
  return { kind: "num", list: false, fixed: false, params: ["x", "y", "z"], run: run as unknown as Program["run"], restart: () => {} };
}
/** The curve a flat cut makes in a surface, or the one along which two surfaces meet. */
function acrossSurfaces(kind: "slice" | "meet", { surfaces, option, nodes, env }: StudyRequest): StudyResult {
  const result: StudyResult = { plots: [], marks: [], readings: [], note: null };
  const [one, other] = [surfaces.of.filter(isSurface), surfaces.with.filter(isSurface)];
  if (one.length === 0) throw new MeaningProblem("Choose the surface this is about.");
  if (kind === "slice") {
    const axis = option === "x" || option === "y" ? option : "z";
    const f = compile(sub(name(axis), nodes.a ?? num(0)), env, ["x", "y", "z"]);
    result.plots = [{ p: "meet", of: one, f }];
    return result;
  }
  if (other.length === 0) throw new MeaningProblem("Choose a second surface.");
  const second = other.map(levelOf).find((f) => f !== null);
  const first = one.map(levelOf).find((f) => f !== null);
  if (second) result.plots = [{ p: "meet", of: one, f: second }];
  else if (first) result.plots = [{ p: "meet", of: other, f: first }];
  else throw new MeaningProblem("At least one of the surfaces has to be given by an equation in x, y and z.");
  return result;
}

/** The area of strips of equal width, by their left, right or middle height, or with sloping tops. */
export function stripSum(f: (x: number) => number, a: number, b: number, n: number, method: StripMethod): number {
  const h = (b - a) / n;
  let total = 0;
  for (let k = 0; k < n; k += 1) {
    const x = a + k * h;
    if (method === "left") total += f(x);
    else if (method === "right") total += f(x + h);
    else if (method === "middle") total += f(x + h / 2);
    else total += (f(x) + f(x + h)) / 2;
  }
  return total * h;
}

const asPoint = (of: Source): Node => {
  if (of.type === "parametric") return of.body;
  if (of.type === "polar") return { t: "tuple", items: [mul(of.body, call("cos", name("theta"))), mul(of.body, call("sin", name("theta")))] };
  const here = name(of.letter);
  return { t: "tuple", items: of.axis === "y" ? [here, of.body] : [of.body, here] };
};

/** Where a curve is, how fast it moves and how that changes, as its letter goes along. */
function pathOf(of: Source, env: Env): (order: number) => (t: number) => Pt {
  const letter = of.type === "polar" ? "theta" : of.letter;
  const point = asPoint(of);
  const program = compile(point, env, [letter]);
  if (program.list) throw new MeaningProblem("This line has several curves. Choose a line with one.");
  return (order) => {
    if (order === 0) return program.run as unknown as (t: number) => Pt;
    try {
      return compile({ t: "diff", n: letter, order, body: point }, env, [letter]).run as unknown as (t: number) => Pt;
    } catch (error) {
      if (!(error instanceof MeaningProblem) || point.t !== "tuple") throw error;
      const parts = point.items.map((item) => compileNumber({ t: "diff", n: letter, order, body: item }, env, [letter]));
      return (t) => parts.map((part) => part(t));
    }
  };
}
