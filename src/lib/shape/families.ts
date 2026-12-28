import { add, less, polynomial, power, significant, times, trimmed } from "@/lib/math/formula";
import { compile } from "@/lib/math/compile";
import { argsOf, headOf, numberValue } from "@/lib/math/mathjson";
import type { MathJson } from "@/lib/math/types";
import { evaluate } from "@/lib/sketch/models";
import { solve } from "@/lib/sketch/solve";
import { linearOf, moved, opened, outside, polynomialOf, restored, shiftOf, substituted } from "./read";
import { slackOf, snapX, snapY, type Control, type Place, type Window } from "./types";

/**
 * What can be moved on each kind of function, and what the function then is.
 * These are right-hand sides: `index.ts` puts them back into their equations.
 */
export interface FunctionShape {
  name: string;
  json(variable: string): MathJson;
  f(x: number): number;
  controls(window: Window): Control[];
  drag(id: string, to: Place, window: Window): FunctionShape;
  shift(dx: number, dy: number, window: Window): FunctionShape;
}

const FIGURES = 4;
const tidy = (v: number) => significant(v, FIGURES);
const near = (v: number, w: Window) => Math.min(w.right, Math.max(w.left, v));
const isIn = ({ x, y }: Place, w: Window) => x >= w.left && x <= w.right && y >= w.bottom && y <= w.top;

/** The widest stretch along which a curve is on screen. The whole width if it never is. */
export function visibleStretch(f: (x: number) => number, w: Window): [number, number] {
  const steps = 160;
  let [best, start]: [[number, number] | null, number | null] = [null, null];
  for (let i = 0; i <= steps + 1; i += 1) {
    const x = w.left + ((w.right - w.left) * i) / steps;
    const y = i <= steps ? f(x) : NaN;
    if (y >= w.bottom && y <= w.top) start ??= x;
    else if (start !== null) {
      const end = x - (w.right - w.left) / steps;
      if (!best || end - start > best[1] - best[0]) best = [start, end];
      start = null;
    }
  }
  return best && best[1] > best[0] ? best : [w.left, w.right];
}

/** The place to put a handle that says how steep something is: well clear of `x0`, and on screen if possible. */
function reachFrom(f: (x: number) => number, x0: number, w: Window): number {
  const width = w.right - w.left;
  // Not so near the edge that the first pull would take it off the screen.
  const spare = (w.top - w.bottom) * 0.14;
  const inner = { ...w, bottom: w.bottom + spare, top: w.top - spare };
  let best = x0 + width * 0.1;
  for (const share of [0.06, 0.1, 0.14, 0.18, 0.22]) {
    for (const side of [1, -1]) {
      const x = x0 + side * share * width;
      if (isIn({ x, y: f(x) }, inner) && (side === 1 || !isIn({ x: best, y: f(best) }, inner))) best = x;
    }
  }
  return best;
}

// ------------------------------------------------------ lines and polynomials

export function polynomialShape(coefficients: number[], anchors: number[] | null = null): FunctionShape {
  const degree = coefficients.length - 1;
  if (degree === 0) return level(coefficients[0]!);
  if (degree === 2) {
    const [c, b, a] = coefficients as [number, number, number];
    const h = -b / (2 * a);
    return anchored(PARABOLA, a, significant(h, 12), significant(c - a * h * h, 12));
  }
  const f = (x: number) => evaluate(coefficients, x);
  const places = (w: Window): number[] => {
    if (anchors && anchors.every((x) => x >= w.left && x <= w.right)) return anchors;
    const [low, high] = visibleStretch(f, w);
    const margin = degree === 1 ? 0.22 : 0.06;
    return Array.from({ length: degree + 1 }, (_, i) => snapX(low + (high - low) * (margin + ((1 - 2 * margin) * i) / degree), w));
  };
  return {
    name: degree === 1 ? "Line" : (["", "", "", "Cubic", "Quartic", "Quintic"][degree] ?? "Polynomial"),
    json: (v) => polynomial(coefficients, v),
    f,
    controls: (w) => places(w).map((x, i) => ({ id: `p${i}`, label: `Point ${i + 1}`, x, y: f(x), moves: "both" })),
    drag(id, to, w) {
      const xs = places(w);
      const i = Number(id.slice(1));
      if (xs[i] === undefined) return this;
      // Points that pass each other would leave no such curve, so each stays between its neighbours.
      const gap = (w.right - w.left) * 0.02;
      const x = Math.min((xs[i + 1] ?? Infinity) - gap, Math.max((xs[i - 1] ?? -Infinity) + gap, snapX(to.x, w)));
      const [nextXs, ys] = [xs.with(i, x), xs.map(f).with(i, snapY(to.y, w))];
      const found = through(nextXs, ys);
      if (!found) return this;
      const rounded = trimmed(found, Math.max(Math.abs(w.left), Math.abs(w.right)), slackOf(w));
      return polynomialLike(rounded, degree, nextXs);
    },
    shift(dx, dy, w) {
      const [x, y] = [snapX(dx, w), snapY(dy, w)];
      const found = polynomialOf(moved(polynomial(coefficients, "x"), "x", x), "x");
      if (!found) return this;
      found[0]! += y;
      const rounded = trimmed(found, Math.max(Math.abs(w.left), Math.abs(w.right)), slackOf(w));
      return polynomialLike(rounded, degree, anchors && anchors.map((a) => a + x));
    },
  };
}
/** A line pulled level is still a line with two points to pull. */
const polynomialLike = (coefficients: number[], degree: number, anchors: number[] | null) =>
  polynomialShape(Array.from({ length: degree + 1 }, (_, n) => coefficients[n] ?? 0), anchors);

function through(xs: number[], ys: number[]): number[] | null {
  const middle = (xs[0]! + xs.at(-1)!) / 2;
  const found = solve(xs.map((x) => xs.map((_, n) => (x - middle) ** n)), ys);
  return found && polynomialOf(moved(polynomial(found, "x"), "x", middle), "x");
}

function level(c: number): FunctionShape {
  return {
    name: "Level line", json: () => c, f: () => c,
    controls: (w) => [{ id: "height", label: "Height", x: (w.left + w.right) / 2, y: c, moves: "y" }],
    drag: (_, to, w) => level(snapY(to.y, w)),
    shift: (_, dy, w) => level(snapY(c + dy, w)),
  };
}

// --------------------------------------------------- one shape about one place

interface Pattern {
  name: string;
  anchor: string;
  g(u: number): number;
  json(u: MathJson): MathJson;
}
const PARABOLA: Pattern = { name: "Parabola", anchor: "Vertex", g: (u) => u * u, json: (u) => power(u, 2) };
const PATTERNS: Record<string, Pattern> = {
  Abs: { name: "Absolute value", anchor: "Corner", g: Math.abs, json: (u) => ["Abs", u] },
  Sqrt: { name: "Square root", anchor: "Start", g: Math.sqrt, json: (u) => ["Sqrt", u] },
  BackSqrt: { name: "Square root", anchor: "Start", g: (u) => Math.sqrt(-u), json: (u) => ["Sqrt", ["Negate", u]] },
  Reciprocal: { name: "Reciprocal", anchor: "Centre", g: (u) => 1 / u, json: (u) => ["Divide", 1, u] },
};

/** a·g(x − h) + k. Moving (h, k) keeps the shape, and moving a point beside it changes only a. */
function anchored(pattern: Pattern, a: number, h: number, k: number, beside: number | null = null): FunctionShape {
  const f = (x: number) => a * pattern.g(x - h) + k;
  const sideOf = (w: Window) => (beside !== null && isIn({ x: h + beside, y: f(h + beside) }, w) ? beside : reachFrom(f, h, w) - h);
  return {
    name: pattern.name, f,
    json: (v) => (pattern === PATTERNS.Reciprocal ? add(["Divide", a, less(v, h)], k) : restored(a, pattern.json(less(v, h)), k)),
    controls(w) {
      const u = sideOf(w);
      return [{ id: "anchor", label: pattern.anchor, x: h, y: k, moves: "both" }, { id: "width", label: pattern === PARABOLA ? "Width" : "Steepness", x: h + u, y: f(h + u), moves: "both" }];
    },
    drag(id, to, w) {
      if (id === "anchor") return anchored(pattern, a, snapX(to.x, w), snapY(to.y, w), beside);
      const u = to.x - h;
      const next = tidy((to.y - k) / pattern.g(u));
      // Right above or below the middle, every steepness looks the same.
      return Math.abs(u) > (w.right - w.left) * 0.012 && Number.isFinite(next) && next !== 0 ? anchored(pattern, next, h, k, u) : this;
    },
    shift: (dx, dy, w) => anchored(pattern, a, snapX(h + dx, w), snapY(k + dy, w), beside),
  };
}

// ---------------------------------------------------------------------- waves

/** a·sin(b(x − h)) + k, with b positive, or the same with a cosine, whichever was written. */
function waveShape(a: number, b: number, h: number, k: number, isCosine = false, held: number | null = null): FunctionShape {
  const period = (2 * Math.PI) / b;
  /** How far through its turn the first crest is. */
  const turn = (isCosine ? 0 : 0.25) + (a > 0 ? 0 : 0.5);
  /** The top that has been taken hold of, or else one near the middle of the screen. */
  const crest = (w: Window) => {
    const first = h + turn * period;
    const wanted = held !== null && held >= w.left && held <= w.right ? held : w.left + (w.right - w.left) * 0.4;
    return first + Math.round((wanted - first) / period) * period;
  };
  const place = (v: number, w: Window) => snapX(v, w);
  return {
    name: "Wave",
    f: (x) => a * (isCosine ? Math.cos : Math.sin)(b * (x - h)) + k,
    json: (v) => add(times(a, [isCosine ? "Cos" : "Sin", h === 0 ? times(b, v) : b === 1 ? less(v, h) : ["Multiply", b, less(v, h)]]), k),
    controls(w) {
      const top = crest(w);
      return [
        { id: "crest", label: "Crest", x: top, y: k + Math.abs(a), moves: "both" },
        { id: "period", label: "Period", x: top + period, y: k + Math.abs(a), moves: "x" },
        { id: "middle", label: "Midline", x: top + period / 4, y: k, moves: "y" },
      ];
    },
    drag(id, to, w) {
      const top = crest(w);
      if (id === "middle") return waveShape(a, b, h, snapY(to.y, w), isCosine, top);
      if (id === "period") {
        const next = tidy((2 * Math.PI) / Math.max((w.right - w.left) * 0.01, to.x - top));
        // The crest beside it stays where it is.
        return waveShape(a, next, tidy(nearest(top - (turn * 2 * Math.PI) / next, (2 * Math.PI) / next)), k, isCosine, top);
      }
      const height = snapY(to.y, w) - k;
      const size = Math.sign(a) * height;
      return size === 0 ? this : waveShape(tidy(size), b, tidy(nearest(h + to.x - top, period)), k, isCosine, to.x);
    },
    shift: (dx, dy, w) => waveShape(a, b, dx === 0 ? h : place(nearest(h + dx, period), w), snapY(k + dy, w), isCosine, held !== null ? held + dx : crest(w) + dx),
  };
}
const nearest = (h: number, period: number) => h - Math.round(h / period) * period;

// ---------------------------------------------------------- growth and logarithms

/** a·e^(bx) + c, held at two points and by the level it settles towards. */
function growthShape(a: number, b: number, c: number, anchors: [number, number] | null = null): FunctionShape {
  const f = (x: number) => a * Math.exp(b * x) + c;
  const places = (w: Window): [number, number] => {
    if (anchors && anchors.every((x) => isIn({ x, y: f(x) }, w))) return anchors;
    const [low, high] = visibleStretch((x) => (Math.abs(f(x) - c) > (w.top - w.bottom) * 0.03 ? f(x) : NaN), w);
    return [low + (high - low) * 0.3, low + (high - low) * 0.8];
  };
  return {
    name: "Exponential", f,
    json: (v) => add(times(a, ["Power", "e", times(b, v)]), c),
    controls(w) {
      const [p, q] = places(w);
      return [
        { id: "p0", label: "Point 1", x: p, y: f(p), moves: "both" }, { id: "p1", label: "Point 2", x: q, y: f(q), moves: "both" },
        { id: "level", label: "Asymptote", x: b > 0 ? near(w.left + (w.right - w.left) * 0.08, w) : near(w.right - (w.right - w.left) * 0.08, w), y: c, moves: "y" },
      ];
    },
    drag(id, to, w) {
      const xs = places(w);
      const ys = xs.map(f) as [number, number];
      if (id === "level") {
        const next = snapY(to.y, w);
        // The curve can’t cross the level it settles towards.
        return Math.sign(ys[0] - next) === Math.sign(ys[1] - next) ? (between2(xs, ys, next) ?? this) : this;
      }
      const i = id === "p0" ? 0 : 1;
      const gap = (w.right - w.left) * 0.01;
      xs[i] = i === 0 ? Math.min(xs[1] - gap, snapX(to.x, w)) : Math.max(xs[0] + gap, snapX(to.x, w));
      ys[i] = snapY(to.y, w);
      return between2(xs, ys, c) ?? this;
    },
    shift(dx, dy, w) {
      const by = snapX(dx, w);
      return growthShape(tidy(a * Math.exp(-b * by)), b, snapY(c + dy, w), anchors && [anchors[0] + by, anchors[1] + by]);
    },
  };
}
function between2(xs: [number, number], ys: [number, number], c: number): FunctionShape | null {
  const ratio = (ys[1] - c) / (ys[0] - c);
  if (!(ratio > 0) || !Number.isFinite(ratio) || ratio === 1) return null;
  const b = significant(Math.log(ratio) / (xs[1] - xs[0]), 5);
  // Found from the point where the curve is furthest from its level, which is where an error would show.
  const at = Math.abs(ys[1] - c) > Math.abs(ys[0] - c) ? 1 : 0;
  const a = significant((ys[at] - c) / Math.exp(b * xs[at]), 5);
  return Number.isFinite(a) && a !== 0 ? growthShape(a, b, c, [...xs]) : null;
}

/** a·ln(x − h) + k. */
function logShape(a: number, h: number, k: number, anchors: [number, number] | null = null): FunctionShape {
  const f = (x: number) => (x > h ? a * Math.log(x - h) + k : NaN);
  const places = (w: Window): [number, number] => {
    if (anchors && anchors.every((x) => isIn({ x, y: f(x) }, w))) return anchors;
    const [low, high] = visibleStretch(f, w);
    return [low + (high - low) * 0.15, low + (high - low) * 0.75];
  };
  const fitted = (xs: [number, number], ys: [number, number], at: number): FunctionShape | null => {
    if (!(xs[0] > at) || !(xs[1] > at)) return null;
    const next = significant((ys[1] - ys[0]) / Math.log((xs[1] - at) / (xs[0] - at)), 5);
    return Number.isFinite(next) && next !== 0 ? logShape(next, at, tidy(ys[1] - next * Math.log(xs[1] - at)), xs) : null;
  };
  return {
    name: "Logarithm", f,
    json: (v) => add(times(a, ["Ln", less(v, h)]), k),
    controls(w) {
      const [p, q] = places(w);
      return [
        { id: "p0", label: "Point 1", x: p, y: f(p), moves: "both" }, { id: "p1", label: "Point 2", x: q, y: f(q), moves: "both" },
        { id: "wall", label: "Asymptote", x: h, y: w.bottom + (w.top - w.bottom) * 0.15, moves: "x" },
      ];
    },
    drag(id, to, w) {
      const xs: [number, number] = [...places(w)];
      const ys = xs.map(f) as [number, number];
      if (id === "wall") return fitted(xs, ys, Math.min(xs[0] - (w.right - w.left) * 0.004, snapX(to.x, w))) ?? this;
      const i = id === "p0" ? 0 : 1;
      const gap = (w.right - w.left) * 0.01;
      xs[i] = i === 0 ? Math.min(xs[1] - gap, Math.max(h + gap / 2, snapX(to.x, w))) : Math.max(xs[0] + gap, snapX(to.x, w));
      ys[i] = snapY(to.y, w);
      return fitted(xs, ys, h) ?? this;
    },
    shift: (dx, dy, w) => { const by = snapX(dx, w); return logShape(a, significant(h + by, 12), snapY(k + dy, w), anchors && [anchors[0] + by, anchors[1] + by]); },
  };
}

/** a·e^(−((x − h)/s)²) + k. */
function bellShape(a: number, h: number, s: number, k: number): FunctionShape {
  return {
    name: "Bell curve",
    f: (x) => a * Math.exp(-(((x - h) / s) ** 2)) + k,
    json: (v) => add(times(a, ["Power", "e", ["Negate", ["Power", s === 1 ? less(v, h) : ["Divide", less(v, h), s], 2]]]), k),
    controls: (w) => [
      { id: "peak", label: "Peak", x: h, y: a + k, moves: "both" },
      { id: "width", label: "Width", x: h + s, y: a / Math.E + k, moves: "x" },
      { id: "level", label: "Base", x: near(h + 3 * s, w), y: k, moves: "y" },
    ],
    drag(id, to, w) {
      if (id === "width") return bellShape(a, h, tidy(Math.max((w.right - w.left) * 0.004, Math.abs(to.x - h))), k);
      if (id === "level") { const next = snapY(to.y, w); return next === a + k ? this : bellShape(significant(a + k - next, 10), h, s, next); }
      const height = significant(snapY(to.y, w) - k, 10);
      return height === 0 ? this : bellShape(height, snapX(to.x, w), s, k);
    },
    shift: (dx, dy, w) => bellShape(a, snapX(h + dx, w), s, snapY(k + dy, w)),
  };
}

// ------------------------------------------------------------------ any function

/**
 * Any formula at all, moved and stretched as a whole: a·f(b(x − h)) + k. It
 * keeps what the person wrote and changes only what is around it.
 */
function transformed(base: MathJson, variable: string, a: number, b: number, h: number, k: number, pulled: number | null = null): FunctionShape {
  const g = compile(base, [variable]);
  const f = (x: number) => a * g(b * (x - h)) + k;
  /** The place on the curve furthest up or down that is on screen, away from the axis it is stretched from. */
  const place = (w: Window): number | null => {
    if (pulled !== null && isIn({ x: h + pulled / b, y: f(h + pulled / b) }, w)) return pulled;
    let [best, most]: [number | null, number] = [null, 0];
    for (let i = 4; i <= 76; i += 1) {
      const x = w.left + ((w.right - w.left) * i) / 80;
      const y = f(x);
      const away = Math.min(Math.abs(y - k) / (w.top - w.bottom), 0.3) + Math.min(Math.abs(x - h) / (w.right - w.left), 0.2);
      if (isIn({ x, y }, { ...w, bottom: w.bottom + (w.top - w.bottom) * 0.06, top: w.top - (w.top - w.bottom) * 0.06 }) && Math.abs(y - k) > (w.top - w.bottom) * 0.02 && Math.abs(x - h) > (w.right - w.left) * 0.02 && away > most) [best, most] = [b * (x - h), away];
    }
    return best;
  };
  const middle = (w: Window) => { const [low, high] = visibleStretch(f, w); return low + (high - low) * 0.5; };
  return {
    name: "Curve", f,
    json(v) {
      const at = less(v, h);
      return restored(a, substituted(base, variable, b === 1 ? at : h === 0 ? times(b, v) : ["Multiply", b, at]), k);
    },
    controls(w) {
      const [u, x] = [place(w), middle(w)];
      const controls: Control[] = [];
      if (isIn({ x, y: f(x) }, w)) controls.push({ id: "move", label: "Move", x, y: f(x), moves: "both" });
      if (u !== null) controls.push({ id: "stretch", label: "Stretch", x: h + u / b, y: f(h + u / b), moves: "both" });
      return controls;
    },
    drag(id, to, w) {
      if (id === "move") { const x = middle(w); return this.shift(to.x - x, to.y - f(x), w); }
      const u = place(w);
      if (u === null) return this;
      const [height, width] = [g(u), (to.x - h) / u];
      const next = { a: tidy((to.y - k) / height), b: tidy(1 / width) };
      return Number.isFinite(next.a) && Number.isFinite(next.b) && next.a !== 0 && width > 0.02 ? transformed(base, variable, next.a, next.b, h, k, u) : this;
    },
    shift: (dx, dy, w) => transformed(base, variable, a, b, snapX(h + dx, w), snapY(k + dy, w), pulled),
  };
}

// -------------------------------------------------------------------- reading

/** The richest shape that this formula is an example of. */
export function functionShape(json: MathJson, variable: string): FunctionShape {
  const found = polynomialOf(json, variable);
  if (found) return polynomialShape(found);
  return special(json, variable) ?? general(json, variable);
}

function special(json: MathJson, variable: string): FunctionShape | null {
  const { a, core, k } = outside(json, variable);
  const [first, second] = argsOf(core);
  if (first === undefined) return null;
  const head = headOf(core)!;
  const inner = linearOf(first, variable);
  const nice = (v: number) => significant(v, 12);
  if (inner) {
    const { b, c } = inner;
    const h = nice(-c / b);
    switch (head) {
      case "Sin": return b > 0 ? waveShape(a, b, h, k) : waveShape(-a, -b, h, k);
      case "Cos": return waveShape(a, Math.abs(b), h, k, true);
      case "Abs": return anchored(PATTERNS.Abs!, nice(a * Math.abs(b)), h, k);
      case "Sqrt": return anchored(b > 0 ? PATTERNS.Sqrt! : PATTERNS.BackSqrt!, nice(a * Math.sqrt(Math.abs(b))), h, k);
      case "Ln": return b > 0 ? logShape(a, h, nice(k + a * Math.log(b))) : null;
      case "Exp": return growthShape(nice(a * Math.exp(c)), b, k);
    }
  }
  if (head === "Divide" && second !== undefined) {
    const below = linearOf(second, variable);
    const above = numberValue(opened(first));
    if (below && above) return anchored(PATTERNS.Reciprocal!, nice((a * above) / below.b), nice(-below.c / below.b), k);
  }
  if (head === "Power" && second !== undefined && ["e", "ExponentialE"].includes(String(opened(first)))) {
    const straight = linearOf(second, variable);
    if (straight) return growthShape(nice(a * Math.exp(straight.c)), straight.b, k);
    const bent = polynomialOf(second, variable);
    if (bent?.length === 3 && bent[2]! < 0) {
      const [p, q, r] = bent as [number, number, number];
      const h = -q / (2 * r);
      return bellShape(nice(a * Math.exp(p - r * h * h)), nice(h), nice(1 / Math.sqrt(-r)), k);
    }
  }
  return null;
}

function general(json: MathJson, variable: string): FunctionShape {
  const { a, core, k } = outside(json, variable);
  const { base, by } = shiftOf(core, variable);
  return transformed(base, variable, a, 1, by, k);
}
