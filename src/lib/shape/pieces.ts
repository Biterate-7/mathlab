import { add, between, less, times } from "@/lib/math/formula";
import { argsOf, headOf } from "@/lib/math/mathjson";
import type { MathJson } from "@/lib/math/types";
import { evaluate } from "@/lib/sketch/models";
import { splineJson, splineThrough } from "@/lib/sketch/spline";
import { functionShape, type FunctionShape } from "./families";
import { constantOf, opened, polynomialOf } from "./read";
import { snapX, snapY, type Control, type Window } from "./types";

/** One rule of a function defined in pieces. */
interface Rule {
  low: number;
  high: number;
  value: MathJson;
}

/** Reads the rules if each holds along one stretch of the variable. */
export function rulesOf(json: MathJson, variable: string): Rule[] | null {
  const node = opened(json);
  const args = argsOf(node);
  if (headOf(node) !== "Which" || args.length < 2) return null;
  const rules: Rule[] = [];
  for (let i = 0; i + 1 < args.length; i += 2) {
    const range = rangeOf(args[i]!, variable);
    if (!range) return null;
    rules.push({ ...range, value: single(args[i + 1]!) });
  }
  return rules;
}
/** A value with the comma people put after it. */
const single = (json: MathJson): MathJson => {
  const inner = headOf(json) === "Delimiter" ? argsOf(json)[0] : undefined;
  return inner !== undefined && headOf(inner) === "Sequence" && argsOf(inner).length === 1 ? argsOf(inner)[0]! : json;
};

export function rangeOf(condition: MathJson, variable: string): { low: number; high: number } | null {
  const head = headOf(condition) ?? "";
  const args = argsOf(condition);
  if (head === "Delimiter" || (head === "Sequence" && args.length === 1)) return rangeOf(args[0]!, variable);
  if (head === "And") {
    const parts = args.map((arg) => rangeOf(arg, variable));
    if (parts.some((p) => p === null)) return null;
    return { low: Math.max(...parts.map((p) => p!.low)), high: Math.min(...parts.map((p) => p!.high)) };
  }
  const isUp = head === "Less" || head === "LessEqual";
  if (!isUp && head !== "Greater" && head !== "GreaterEqual") return null;
  const order = isUp ? args : [...args].reverse();
  const at = order.findIndex((arg) => opened(arg) === variable);
  if (at < 0 || order.length > 3) return null;
  const [below, above] = [order.slice(0, at), order.slice(at + 1)].map((side) => (side.length === 0 ? null : constantOf(side[0]!, variable)));
  if ((at > 0 && below === null) || (at < order.length - 1 && above === null)) return null;
  return { low: below ?? -Infinity, high: above ?? Infinity };
}

const adjoins = (rules: Rule[]) => rules.every((r, i) => i === 0 || r.low === rules[i - 1]!.high);

/** The points a spline or a zigzag passes through, if that is what these rules are. */
export function knotsOf(rules: Rule[], variable: string): { kind: "spline" | "corners"; xs: number[]; ys: number[] } | null {
  if (rules.length < 2 && !(rules.length === 1 && rules[0]!.low > -Infinity && rules[0]!.high < Infinity)) return null;
  if (!adjoins(rules) || rules[0]!.low === -Infinity || rules.at(-1)!.high === Infinity) return null;
  const parts = rules.map((r) => polynomialOf(r.value, variable));
  if (parts.some((p) => p === null || p.length > 4)) return null;
  const all = parts as number[][];
  const xs = [rules[0]!.low, ...rules.map((r) => r.high)];
  const ys = [evaluate(all[0]!, xs[0]!), ...all.map((p, i) => evaluate(p, xs[i + 1]!))];
  const size = Math.max(...ys) - Math.min(...ys) || 1;
  // They have to meet, but for rounding.
  if (all.some((p, i) => Math.abs(evaluate(p, xs[i]!) - ys[i]!) > size * 0.004)) return null;
  if (all.every((p) => p.length <= 2)) return rules.length > 1 ? { kind: "corners", xs, ys } : null;
  if (rules.length < 2) return null;
  const spline = splineThrough({ xs, ys });
  const isSpline = all.every((p, i) => [0.2, 0.5, 0.8].every((share) => {
    const x = xs[i]! + (xs[i + 1]! - xs[i]!) * share;
    return Math.abs(spline(x) - evaluate(p, x)) < size * 0.004;
  }));
  return isSpline ? { kind: "spline", xs, ys } : null;
}

/** A curve held by the points it passes through, as a freeform drawing is. */
export function knotShape(kind: "spline" | "corners", xs: number[], ys: number[]): FunctionShape {
  const f = kind === "spline" ? splineThrough({ xs, ys }) : (x: number) => {
    const i = Math.min(xs.length - 2, Math.max(0, xs.findIndex((at) => at > x) - 1));
    return ys[i]! + ((ys[i + 1]! - ys[i]!) * (x - xs[i]!)) / (xs[i + 1]! - xs[i]!);
  };
  return {
    name: kind === "spline" ? "Freeform curve" : "Straight pieces",
    f: (x) => (x >= xs[0]! && x <= xs.at(-1)! ? f(x) : NaN),
    json: (v) => (kind === "spline" ? splineJson({ xs, ys }, v) : cornersJson(xs, ys, v)),
    controls: () => xs.map((x, i): Control => ({ id: `k${i}`, label: i === 0 ? "Start" : i === xs.length - 1 ? "End" : kind === "spline" ? "Curve point" : "Corner", x, y: ys[i]!, moves: "both" })),
    drag(id, to, w) {
      const i = Number(id.slice(1));
      if (xs[i] === undefined) return this;
      const gap = (w.right - w.left) * 0.01;
      const x = Math.min((xs[i + 1] ?? Infinity) - gap, Math.max((xs[i - 1] ?? -Infinity) + gap, snapX(to.x, w)));
      return knotShape(kind, xs.with(i, rounded(x)), ys.with(i, snapY(to.y, w)));
    },
    shift(dx, dy, w) {
      const [x, y] = [snapX(dx, w), snapY(dy, w)];
      return knotShape(kind, xs.map((v) => rounded(v + x)), ys.map((v) => rounded(v + y)));
    },
  };
}
const rounded = (v: number) => Number(v.toPrecision(10));

function cornersJson(xs: number[], ys: number[], variable: string): MathJson {
  const size = Math.max(...ys) - Math.min(...ys) || 1;
  return ["Which", ...xs.slice(0, -1).flatMap((x, i): MathJson[] => {
    const slope = (ys[i + 1]! - ys[i]!) / (xs[i + 1]! - x);
    const digits = Math.max(1, Math.ceil(Math.log10((Math.abs(slope) * (xs[i + 1]! - x)) / size + 1e-9)) + 5);
    return [between(x, variable, xs[i + 1]!, i === xs.length - 2), add(times(Number(slope.toPrecision(Math.min(12, digits))), less(variable, x)), ys[i]!)];
  })];
}

/** Different kinds of curve side by side. Each can be changed like any other of its kind, and so can the places where one gives way to the next. */
export function rulesShape(rules: Rule[], variable: string, shapes = rules.map((r) => functionShape(r.value, variable))): FunctionShape {
  const inner = (r: Rule, w: Window): Window => ({ ...w, left: Math.max(w.left, r.low), right: Math.min(w.right, r.high) });
  return {
    name: rules.length === 1 ? shapes[0]!.name : `${rules.length} pieces`,
    f: (x) => { const i = rules.findIndex((r) => x >= r.low && x <= r.high); return i < 0 ? NaN : shapes[i]!.f(x); },
    json: (v) => ["Which", ...rules.flatMap((r, i): MathJson[] => [between(r.low, v, r.high, rules[i + 1]?.low !== r.high), shapes[i]!.json(v)])],
    controls(w) {
      const controls: Control[] = [];
      rules.forEach((r, i) => {
        const visible = inner(r, w);
        if (visible.right > visible.left) for (const c of shapes[i]!.controls(visible)) if (c.x >= r.low && c.x <= r.high) controls.push({ ...c, id: `${i}:${c.id}` });
        if (r.low > -Infinity && rules[i - 1]?.high !== r.low) controls.push({ id: `${i}<`, label: i === 0 ? "Start" : "Boundary", x: r.low, y: shapes[i]!.f(r.low), moves: "x" });
        if (r.high < Infinity) controls.push({ id: `${i}>`, label: i === rules.length - 1 ? "End" : "Boundary", x: r.high, y: shapes[i]!.f(r.high), moves: "x" });
      });
      return controls.filter((c) => Number.isFinite(c.y));
    },
    drag(id, to, w) {
      const [, index, rest] = /^(\d+)(.+)$/.exec(id) ?? [];
      const i = Number(index);
      const rule = rules[i];
      if (!rule || rest === undefined) return this;
      // A piece can’t be held by a place where it doesn’t apply.
      if (rest.startsWith(":")) {
        const next = shapes[i]!.drag(rest.slice(1), { x: Math.min(rule.high, Math.max(rule.low, to.x)), y: to.y }, inner(rule, w));
        return next === shapes[i] ? this : rulesShape(rules, variable, shapes.with(i, next));
      }
      const gap = (w.right - w.left) * 0.01;
      if (rest === "<") return rulesShape(rules.with(i, { ...rule, low: Math.min(rule.high - gap, Math.max(rules[i - 1]?.high ?? -Infinity, snapX(to.x, w))) }), variable, shapes);
      const next = rules[i + 1];
      const isShared = next?.low === rule.high;
      const high = Math.max(rule.low + gap, Math.min((isShared ? next.high - gap : (next?.low ?? Infinity)), snapX(to.x, w)));
      const changed = rules.with(i, { ...rule, high });
      return rulesShape(isShared ? changed.with(i + 1, { ...next, low: high }) : changed, variable, shapes);
    },
    shift(dx, dy, w) {
      const x = snapX(dx, w);
      return rulesShape(rules.map((r) => ({ ...r, low: rounded(r.low + x), high: rounded(r.high + x) })), variable, shapes.map((s) => s.shift(x, dy, w)));
    },
  };
}

/** The richest shape a function with rules has. */
export function piecewiseShape(json: MathJson, variable: string): FunctionShape | null {
  const rules = rulesOf(json, variable);
  if (!rules) return null;
  const knots = knotsOf(rules, variable);
  return knots ? knotShape(knots.kind, knots.xs, knots.ys) : rulesShape(rules, variable);
}

