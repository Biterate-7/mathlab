import type { Engine, Statement } from "../engine/engine";
import { branch, branches, measure, programsIn, type Plot, type Rule } from "../engine/plots";
import type { Complex } from "../engine/values";
import { band, strips, type Fill } from "./area";
import { clipped, contour } from "./contour";
import { sampleExplicit, sampleMoving, type Break, type Piece, type Window } from "./curve";
import { asymptotesOf, crossingsOf, featuresOf, type Asymptote, type Feature, type Track } from "./features";

export interface Stroke extends Piece {
  isDashed: boolean;
  /** Which of its line's curves this is, for lines that use a list. */
  branch: number;
}
export interface Dot {
  x: number;
  y: number;
}
/** What one line looks like, in the coordinates of the graph. */
export interface Drawn {
  strokes: Stroke[];
  fills: Fill[];
  /** Points that belong to the drawing itself, such as the terms of a sequence. */
  dots: Dot[];
}

const holds = (rule: Rule, k: number, x: number, y: number): boolean => measure(rule, k, x, y) >= 0;
/** Conditions met exactly on their edge are met, whatever the last digit says. */
const nearly = (rule: Rule, k: number, x: number, y: number): boolean => measure(rule, k, x, y) >= -1e-11 * Math.max(1, Math.abs(x), Math.abs(y));

/** Draws everything on a line but its points and shapes, which need no sampling. */
export function drawn(statement: Statement, window: Window, degrees: boolean): Drawn {
  const out: Drawn = { strokes: [], fills: [], dots: [] };
  for (const plot of statement.plots) draw(plot, window, degrees, out);
  return out;
}

function draw(plot: Plot, window: Window, degrees: boolean, out: Drawn): void {
  const add = (pieces: readonly Piece[], k: number, isDashed = false) => {
    for (const piece of pieces) out.strokes.push({ ...piece, isDashed, branch: k });
  };
  const turn = degrees ? 360 : 2 * Math.PI;
  switch (plot.p) {
    case "explicit": {
      const n = branches([plot.f], 1);
      for (let k = 0; k < n; k += 1) add(sampleExplicit(branch(plot.f, k), window, plot.range?.() ?? null, plot.axis === "x").pieces, k);
      return;
    }
    case "polar": {
      const n = branches([plot.f], 1);
      for (let k = 0; k < n; k += 1) add(sampleMoving(polarPoint(branch(plot.f, k), degrees), window, plot.range(), turn).pieces, k);
      return;
    }
    case "parametric": {
      const n = branches([plot.f], 1);
      for (let k = 0; k < n; k += 1) add(sampleMoving(pointAt(plot.f, k), window, plot.range(), turn).pieces, k);
      return;
    }
    case "implicit": {
      const { where } = plot;
      const n = branches([plot.f, ...(where ? programsIn(where) : [])], 1, 1);
      for (let k = 0; k < n; k += 1) {
        const pieces = contour(branch(plot.f, k), window);
        add(where ? clipped(pieces, (x, y) => holds(where, k, x, y)) : pieces, k);
      }
      return;
    }
    case "region": {
      const n = branches([...programsIn(plot.rule), ...plot.edges.map((e) => e.f)], 1, 1);
      for (let k = 0; k < n; k += 1) {
        const loops = contour((x, y) => measure(plot.rule, k, x, y), window, { isFilled: true }).map((p) => p.points);
        if (loops.length > 0) out.fills.push({ loops, sign: 1 });
        for (const { axis, f, isStrict, where } of plot.edges) {
          const own = branch(f, f.list ? k : 0);
          if (axis) {
            const kept = where ? (t: number) => { const v = own(t); return (axis === "y" ? nearly(where, k, t, v) : nearly(where, k, v, t)) ? v : NaN; } : own;
            add(sampleExplicit(kept, window, null, axis === "x").pieces, k, isStrict);
          } else {
            const pieces = contour(own, window);
            add(where ? clipped(pieces, (x, y) => nearly(where, k, x, y)) : pieces, k, isStrict);
          }
        }
      }
      return;
    }
    case "band": {
      const n = branches([plot.low, plot.high], 1);
      for (let k = 0; k < n; k += 1) out.fills.push(...band(branch(plot.low, plot.low.list ? k : 0), branch(plot.high, plot.high.list ? k : 0), window, plot.range(), plot.isSigned));
      return;
    }
    case "strips": {
      const fills = strips(branch(plot.f, 0), plot.range(), plot.count(), plot.method);
      out.fills.push(...fills);
      for (const { loops } of fills) for (const loop of loops) out.strokes.push({ points: Float64Array.of(...loop, loop[0]!, loop[1]!), at: new Float64Array(0), isDashed: false, branch: 0 });
      return;
    }
    case "sweep": {
      for (const { points } of sampleMoving(pointAt(plot.f, 0), window, plot.range(), turn).pieces) out.fills.push({ loops: [plot.isFromOrigin ? Float64Array.of(0, 0, ...points) : points], sign: 1 });
      return;
    }
    case "sequence": {
      const first = Math.max(plot.from, Math.ceil(window.x[0]));
      const last = Math.min(Math.floor(window.x[1]), first + 3000);
      for (let n = first; n <= last; n += 1) {
        const y = plot.f(n);
        if (Number.isFinite(y)) out.dots.push({ x: n, y });
      }
      return;
    }
    case "roots": {
      const f = plot.f.run as unknown as (z: Complex) => Complex | Complex[];
      const n = branches([plot.f], { re: 1, im: 1 } as never);
      for (let k = 0; k < n; k += 1) for (const z of complexRoots((w) => { const v = f(w); return Array.isArray(v) ? v[k]! : v; }, window)) out.dots.push({ x: z.re, y: z.im });
      return;
    }
    default: return;
  }
}

const polarPoint = (r: (t: number) => number, degrees: boolean) => {
  const unit = degrees ? Math.PI / 180 : 1;
  return (t: number): readonly [number, number] => {
    const [far, angle] = [r(t), t * unit];
    return [far * Math.cos(angle), far * Math.sin(angle)];
  };
};
const pointAt = (f: { list: boolean; run: unknown }, k: number): ((t: number) => readonly number[]) => {
  const run = f.run as (t: number) => readonly number[] | readonly (readonly number[])[];
  return f.list ? (t) => ((run(t) as readonly (readonly number[])[])[k] ?? [NaN, NaN]) : (run as (t: number) => readonly number[]);
};

/** Where a function of a complex number is zero: Newton's method from many places at once. */
export function complexRoots(f: (z: Complex) => Complex, window: Window): Complex[] {
  const [spanX, spanY] = [window.x[1] - window.x[0], window.y[1] - window.y[0]];
  const found: Complex[] = [];
  const h = 1e-6;
  for (let i = 0; i < 18; i += 1) for (let j = 0; j < 14; j += 1) {
    let z: Complex = { re: window.x[0] + (spanX * (i + 0.37)) / 18, im: window.y[0] + (spanY * (j + 0.61)) / 14 };
    let step = Infinity;
    for (let k = 0; k < 60; k += 1) {
      const v = f(z);
      const [a, b] = [f({ re: z.re + h, im: z.im }), f({ re: z.re - h, im: z.im })];
      const d = { re: (a.re - b.re) / (2 * h), im: (a.im - b.im) / (2 * h) };
      const size = d.re * d.re + d.im * d.im;
      if (!(size > 0)) break;
      const move = { re: (v.re * d.re + v.im * d.im) / size, im: (v.im * d.re - v.re * d.im) / size };
      z = { re: z.re - move.re, im: z.im - move.im };
      step = Math.hypot(move.re, move.im);
      if (!(step > 1e-13)) break;
    }
    const off = f(z);
    if (!(step < 1e-6) || !(Math.hypot(off.re, off.im) < 1e-7)) continue;
    const clean = { re: Math.abs(z.re) < 1e-10 ? 0 : z.re, im: Math.abs(z.im) < 1e-10 ? 0 : z.im };
    if (found.length < 200 && !found.some((w) => Math.hypot(w.re - clean.re, w.im - clean.im) < 1e-4)) found.push(clean);
  }
  return found.sort((a, b) => a.re - b.re || a.im - b.im);
}

// ------------------------------------------------------------- features

export interface Findings {
  features: Feature[];
  asymptotes: Asymptote[];
  /** Whether y rises or falls over each stretch, for a curve y = f(x). */
  stretches: { from: number; to: number; way: "rising" | "falling" | "level" }[];
}

/** A line's curves in the form that finding points on them needs. */
export function tracksOf(statement: Statement, window: Window, degrees: boolean): { track: Track; breaks: readonly Break[]; plot: Plot; k: number }[] {
  const { id } = statement;
  const turn = degrees ? 360 : 2 * Math.PI;
  return statement.plots.flatMap((plot): { track: Track; breaks: readonly Break[]; plot: Plot; k: number }[] => {
    switch (plot.p) {
      case "explicit":
        return Array.from({ length: Math.min(12, branches([plot.f], 1)) }, (_, k) => {
          const f = branch(plot.f, k);
          const { pieces, breaks } = sampleExplicit(f, window, plot.range?.() ?? null, plot.axis === "x");
          const range = plot.range?.();
          const kept = range ? (t: number) => (t >= range[0] && t <= range[1] ? f(t) : NaN) : f;
          return { track: { id, pieces, by: plot.axis === "y" ? "x" : "y", f: kept }, breaks, plot, k };
        });
      case "polar": case "parametric":
        if (plot.p === "parametric" && plot.f.kind === "point3") return [];
        return Array.from({ length: Math.min(12, branches([plot.f], 1)) }, (_, k) => {
          const f = plot.p === "polar" ? polarPoint(branch(plot.f, k), degrees) : pointAt(plot.f, k);
          const { pieces, breaks } = sampleMoving(f, window, plot.range(), turn);
          return { track: { id, pieces, by: "path", f }, breaks, plot, k };
        });
      case "implicit":
        return Array.from({ length: Math.min(12, branches([plot.f], 1, 1)) }, (_, k) => {
          const { where } = plot;
          const f = branch(plot.f, k);
          const pieces = contour(f, window);
          return { track: { id, by: "level", pieces: where ? clipped(pieces, (x, y) => holds(where, k, x, y)) : pieces, f: where ? (x, y) => (nearly(where, k, x, y) ? f(x, y) : NaN) : f }, breaks: [], plot, k };
        });
      default: return [];
    }
  });
}

/** Everything worth knowing about one curve, and where it meets the others. */
export function findingsOf(engine: Engine, id: string, others: readonly string[], window: Window): Findings {
  const { degrees } = engine.settings;
  const statement = engine.statement(id);
  const out: Findings = { features: [], asymptotes: [], stretches: [] };
  if (!statement || statement.problem) return out;
  const own = tracksOf(statement, window, degrees);
  const isSingle = own.length === 1;
  const numbers = (program: { run: unknown } | null) => (program && isSingle ? (program.run as (t: number) => number) : null);
  own.forEach(({ track, breaks, plot }) => {
    const divisors = isSingle ? engine.divisors(id).map((p) => p.run as unknown as (t: number) => number) : [];
    out.features.push(...featuresOf(track, window, { d1: numbers(engine.derivative(id, 1)), d2: numbers(engine.derivative(id, 2)), divisors, range: plot.p === "explicit" ? (plot.range?.() ?? null) : null }));
    if (track.by === "x" && isSingle) {
      out.asymptotes = asymptotesOf(track.f, window, divisors, breaks);
      out.stretches = stretchesOf(track, out.features, breaks, out.asymptotes);
    }
  });
  own.forEach(({ track }, i) => {
    for (const { track: other } of own.slice(i + 1)) out.features.push(...crossingsOf(track, other, window));
  });
  for (const other of others) {
    const s = engine.statement(other);
    if (other === id || !s || s.problem) continue;
    for (const { track: theirs } of tracksOf(s, window, degrees)) for (const { track } of own) out.features.push(...crossingsOf(track, theirs, window));
  }
  return out;
}

function stretchesOf(track: Track & { by: "x" | "y" }, features: readonly Feature[], breaks: readonly Break[], asymptotes: readonly Asymptote[]): Findings["stretches"] {
  const turns = features.filter((f) => f.kind === "max" || f.kind === "min").map((f) => f.x);
  const cuts = [...turns, ...breaks.map((b) => b.at), ...asymptotes.filter((a) => a.kind === "vertical").map((a) => a.at)].sort((a, b) => a - b);
  const out: Findings["stretches"] = [];
  for (const { at } of track.pieces) {
    const [from, to] = [at[0]!, at[at.length - 1]!];
    const ends = [from, ...cuts.filter((c) => c > from + 1e-9 && c < to - 1e-9), to];
    for (let i = 1; i < ends.length; i += 1) {
      const [a, b] = [ends[i - 1]!, ends[i]!];
      const [u, v] = [track.f(a + (b - a) * 0.31), track.f(a + (b - a) * 0.67)];
      if (!Number.isFinite(u) || !Number.isFinite(v)) continue;
      out.push({ from: a, to: b, way: Math.abs(u - v) <= 1e-12 * Math.max(1, Math.abs(u)) ? "level" : v > u ? "rising" : "falling" });
    }
  }
  return out;
}
