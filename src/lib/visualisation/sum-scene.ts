import type { Arrangement, SeriesValue } from "@/lib/math/series";
import type { Summation } from "@/lib/notebook/figures";
import { PALETTE, label, plainNumber, ticks, type Scene, type SceneItem, type Spot } from "./scene";

/**
 * Pictures of a sum being added up. `shown` counts the terms so far. A fraction
 * part, used while playing, draws the next term partly grown.
 */
export interface SumDrawing {
  value: SeriesValue;
  view: Summation["view"];
  index: string;
  shown: number;
  width: number;
  height: number;
}

const COUNTED = 0.42;
const NEWEST = 0.95;
const MARGIN = { left: 52, right: 16, top: 16, bottom: 30 };
/** Beyond this many, single squares are too small to see. */
const MOST_CELLS_ACROSS = 40;

export function sumScene(drawing: SumDrawing): Scene {
  const { value, view, width, height } = drawing;
  const items =
    view === "geometric" && value.arrangement ? arrangement(value.arrangement, drawing) : view === "partial-sums" ? accumulation(drawing) : bars(drawing);
  return { width, height, label: describe(drawing), items };
}

/** How many terms are fully added, and how far along the next one is. */
export const progress = (shown: number, count: number) => {
  const done = Math.min(count, Math.max(0, Math.floor(shown + 1e-9)));
  return { done, part: done < count ? Math.max(0, shown - done) : 0 };
};

function describe({ value, shown, index }: SumDrawing): string {
  const { done } = progress(shown, value.terms.length);
  if (done === 0) return "No terms added yet";
  return `${done} of ${value.terms.length} terms added, up to ${index} = ${value.terms[done - 1]!.k}. The total so far is ${plainNumber(value.partial[done - 1]!.latex)}.`;
}

interface Frame {
  x(i: number): number;
  y(v: number): number;
  slot: number;
  items: SceneItem[];
}

/** Axes with one slot for each term. */
function frame({ value, index, width, height }: SumDrawing, values: number[]): Frame {
  let [low, high] = [Math.min(0, ...values), Math.max(0, ...values)];
  if (low === high) high = 1;
  const pad = (high - low) * 0.06;
  if (high > 0) high += pad;
  if (low < 0) low -= pad;
  const [w, h] = [width - MARGIN.left - MARGIN.right, height - MARGIN.top - MARGIN.bottom];
  const slot = w / value.terms.length;
  const x = (i: number) => MARGIN.left + slot * i;
  const y = (v: number) => MARGIN.top + ((high - v) / (high - low)) * h;
  const items: SceneItem[] = [];
  for (const t of ticks(low, high, Math.max(2, h / 48))) {
    items.push({ kind: "path", lines: [[[MARGIN.left, y(t)], [width - MARGIN.right, y(t)]]], stroke: PALETTE.grid, strokeWidth: 1 });
    items.push({ kind: "text", x: MARGIN.left - 7, y: y(t) + 4, text: label(t), size: 11.5, color: PALETTE.muted, anchor: "end" });
  }
  const every = Math.max(1, Math.ceil(26 / slot));
  value.terms.forEach(({ k }, i) => {
    if (i % every === 0) items.push({ kind: "text", x: x(i + 0.5), y: height - MARGIN.bottom + 17, text: label(k, 6), size: 11.5, color: PALETTE.muted, anchor: "middle" });
  });
  items.push({ kind: "text", x: width - MARGIN.right, y: height - 2, text: index, size: 13, color: PALETTE.muted, anchor: "end", italic: true });
  return { x, y, slot, items };
}
const baseline = ({ y, x }: Frame, count: number): SceneItem => ({ kind: "path", lines: [[[x(0), y(0)], [x(count), y(0)]]], stroke: PALETTE.axis, strokeWidth: 1.2 });
const colorOf = (value: number) => (value < 0 ? PALETTE.red : PALETTE.blue);
const upright = (x: number, width: number, a: number, b: number) => ({ kind: "rect" as const, x, width, y: Math.min(a, b), height: Math.abs(a - b) });

function bars(drawing: SumDrawing): SceneItem[] {
  const { value, shown } = drawing;
  const count = value.terms.length;
  const f = frame(drawing, value.terms.map((t) => t.value));
  const { done, part } = progress(shown, count);
  const gap = f.slot > 6 ? Math.min(f.slot * 0.16, 8) : 0;
  const items = [...f.items];
  value.terms.forEach((term, i) => {
    const at = { x: f.x(i) + gap / 2, width: f.slot - gap };
    const color = colorOf(term.value);
    if (i < done || (i === done && part > 0)) {
      const grown = i < done ? 1 : part;
      items.push({ ...upright(at.x, at.width, f.y(0), f.y(term.value * grown)), fill: color, fillOpacity: i === done - (part > 0 ? 0 : 1) ? NEWEST : COUNTED });
    } else {
      items.push({ ...upright(at.x, at.width, f.y(0), f.y(term.value)), stroke: PALETTE.line, strokeWidth: 1, dash: [3, 3] });
    }
    if (f.slot > 34 && i < done) {
      const text = plainNumber(term.latex);
      if (text.length * 6.4 < f.slot + 6) items.push({ kind: "text", x: f.x(i + 0.5), y: f.y(term.value) + (term.value < 0 ? 14 : -5), text, size: 11.5, color: PALETTE.ink, anchor: "middle" });
    }
  });
  items.push(baseline(f, count));
  return items;
}

function accumulation(drawing: SumDrawing): SceneItem[] {
  const { value, shown } = drawing;
  const count = value.terms.length;
  const limit = value.convergence?.limit ?? null;
  const f = frame(drawing, [...value.partial.map((p) => p.value), ...(limit ? [limit.value] : [])]);
  const { done, part } = progress(shown, count);
  const items = [...f.items, baseline(f, count)];
  if (limit) {
    items.push({ kind: "path", lines: [[[f.x(0), f.y(limit.value)], [f.x(count), f.y(limit.value)]]], stroke: PALETTE.green, strokeWidth: 1.6, dash: [6, 4] });
    items.push({ kind: "text", x: f.x(0) + 6, y: f.y(limit.value) - 6, text: "The sum of the whole series", size: 11.5, color: PALETTE.green });
  }
  const gap = f.slot > 6 ? Math.min(f.slot * 0.16, 8) : 0;
  const points: Spot[] = [];
  for (let i = 0; i < done + (part > 0 ? 1 : 0); i += 1) {
    const before = i === 0 ? 0 : value.partial[i - 1]!.value;
    const after = i < done ? value.partial[i]!.value : before + value.terms[i]!.value * part;
    // Each block starts where the last one ended, so its top is the running total.
    items.push({ ...upright(f.x(i) + gap / 2, f.slot - gap, f.y(before), f.y(after)), fill: colorOf(value.terms[i]!.value), fillOpacity: i === done - (part > 0 ? 0 : 1) ? NEWEST : COUNTED });
    if (i > 0) items.push({ kind: "path", lines: [[[f.x(i) - gap / 2, f.y(before)], [f.x(i) + gap / 2, f.y(before)]]], stroke: PALETTE.axis, strokeWidth: 1 });
    points.push([f.x(i + 0.5), f.y(after)]);
  }
  const radius = Math.min(3.4, f.slot / 3);
  for (const [x, y] of points) items.push({ kind: "circle", x, y, radius, fill: PALETTE.ink });
  return items;
}

// ------------------------------------------------------------ arrangements

function arrangement(kind: Arrangement, drawing: SumDrawing): SceneItem[] {
  return { triangle: staircase, gnomon: corners, squares, halves }[kind](drawing);
}

const tone = (i: number, newest: boolean) => (newest ? NEWEST : i % 2 === 0 ? 0.3 : 0.55);

/** Fits a drawing of `across` by `up` units in the space, and returns its scale and corner. */
function fitted({ width, height }: SumDrawing, across: number, up: number) {
  const unit = Math.min((width - 40) / across, (height - 52) / up);
  return { unit, left: (width - unit * across) / 2, bottom: height - 34 };
}

const caption = ({ width, height }: SumDrawing, text: string): SceneItem => ({ kind: "text", x: width / 2, y: height - 10, text, size: 12.5, color: PALETTE.muted, anchor: "middle" });

/** Lines between unit squares, left out where they would merge into a block of ink. */
function cells(x: number, y: number, across: number, up: number, unit: number): SceneItem[] {
  if (Math.max(across, up) > MOST_CELLS_ACROSS) return [];
  const lines: Spot[][] = [];
  for (let i = 0; i <= across; i += 1) lines.push([[x + i * unit, y], [x + i * unit, y + up * unit]]);
  for (let i = 0; i <= up; i += 1) lines.push([[x, y + i * unit], [x + across * unit, y + i * unit]]);
  return [{ kind: "path", lines, stroke: "#ffffff", strokeWidth: unit > 12 ? 1.5 : 0.75 }];
}

/** 1 + 2 + … + n as columns, and the same again upside down to make a rectangle. */
function staircase(drawing: SumDrawing): SceneItem[] {
  const n = drawing.value.terms.length;
  const { done, part } = progress(drawing.shown, n);
  const { unit, left, bottom } = fitted(drawing, n + 1, n);
  const items: SceneItem[] = [];
  for (let i = 0; i < done + (part > 0 ? 1 : 0); i += 1) {
    const tall = (i + 1) * (i < done ? 1 : part);
    items.push({ kind: "rect", x: left + (i + 1) * unit, y: bottom - tall * unit, width: unit, height: tall * unit, fill: PALETTE.blue, fillOpacity: tone(i, i === done - (part > 0 ? 0 : 1) && done < n) });
    if (i < done) items.push(...cells(left + (i + 1) * unit, bottom - (i + 1) * unit, 1, i + 1, unit).filter(() => n <= MOST_CELLS_ACROSS));
  }
  if (done < n || n < 2) {
    items.push(caption(drawing, done === 0 ? "Each term is a column" : `${done} column${done === 1 ? "" : "s"}, ${plainNumber(drawing.value.partial[done - 1]!.latex)} squares`));
    return items;
  }
  // Column i of the rectangle holds i squares of the staircase, which leaves room for n − i of the copy.
  for (let i = 0; i < n; i += 1) {
    const [x, y] = [left + i * unit, bottom - n * unit];
    items.push({ kind: "rect", x, y, width: unit, height: (n - i) * unit, fill: PALETTE.ochre, fillOpacity: 0.14, stroke: "#ffffff", strokeWidth: 0.75 });
  }
  items.push({ kind: "rect", x: left, y: bottom - n * unit, width: (n + 1) * unit, height: n * unit, stroke: PALETTE.axis, strokeWidth: 1.2 });
  items.push(caption(drawing, `Two copies fill a rectangle of ${n} by ${n + 1}, so one copy is half of ${label(n * (n + 1), 9)}: ${plainNumber(drawing.value.total.latex)}`));
  return items;
}

/** Odd numbers as L-shaped borders, each growing the square by one. */
function corners(drawing: SumDrawing): SceneItem[] {
  const n = drawing.value.terms.length;
  const { done, part } = progress(drawing.shown, n);
  const { unit, left, bottom } = fitted(drawing, n, n);
  const items: SceneItem[] = [];
  for (let i = 0; i < done + (part > 0 ? 1 : 0); i += 1) {
    const [a, b] = [i * unit, (i + 1) * unit];
    const whole = i < done;
    // While growing, the border runs up the side and then along the top.
    const run = whole ? 1 : part;
    const lines: Spot[][] = whole
      ? [[[left + a, bottom], [left + b, bottom], [left + b, bottom - b], [left, bottom - b], [left, bottom - a], [left + a, bottom - a]]]
      : [[[left + a, bottom], [left + b, bottom], [left + b, bottom - b * run], [left + a, bottom - b * run]]];
    items.push({ kind: "path", lines, closed: true, fill: PALETTE.blue, fillOpacity: tone(i, i === done - (part > 0 ? 0 : 1) && done < n) });
  }
  if (done > 0) items.push(...cells(left, bottom - done * unit, done, done, unit));
  items.push(caption(drawing, done === 0 ? "Each odd number is a border around a square" : `${done} odd number${done === 1 ? "" : "s"} make${done === 1 ? "s" : ""} a square of side ${done}: ${done} × ${done} = ${label(done * done, 9)}`));
  return items;
}

function squares(drawing: SumDrawing): SceneItem[] {
  const n = drawing.value.terms.length;
  const { done, part } = progress(drawing.shown, n);
  const { unit, left, bottom } = fitted(drawing, (n * (n + 1)) / 2, n);
  const items: SceneItem[] = [];
  for (let i = 0; i < n; i += 1) {
    const x = left + ((i * (i + 1)) / 2) * unit;
    const side = (i + 1) * unit;
    if (i < done || (i === done && part > 0)) {
      const tall = side * (i < done ? 1 : part);
      items.push({ kind: "rect", x, y: bottom - tall, width: side, height: tall, fill: PALETTE.blue, fillOpacity: tone(i, i === done - (part > 0 ? 0 : 1) && done < n) });
      if (i < done && unit > 3) items.push(...cells(x, bottom - side, i + 1, i + 1, unit));
    } else items.push({ kind: "rect", x, y: bottom - side, width: side, height: side, stroke: PALETTE.line, strokeWidth: 1, dash: [3, 3] });
  }
  items.push(caption(drawing, done === 0 ? "Each term is the area of a square" : `Total area ${plainNumber(drawing.value.partial[done - 1]!.latex)}`));
  return items;
}

/** 1/2 + 1/4 + … as pieces of a square of area 1. Each takes half of what is left. */
function halves(drawing: SumDrawing): SceneItem[] {
  const n = drawing.value.terms.length;
  const { done, part } = progress(drawing.shown, n);
  const { unit, left, bottom } = fitted(drawing, 1, 1);
  let [x, y, w, h] = [left, bottom - unit, unit, unit];
  const items: SceneItem[] = [];
  for (let i = 0; i < done + (part > 0 ? 1 : 0); i += 1) {
    const grown = i < done ? 1 : part;
    const across = i % 2 === 0;
    const piece = across ? { x, y, width: (w / 2) * grown, height: h } : { x, y, width: w, height: (h / 2) * grown };
    items.push({ kind: "rect", ...piece, fill: PALETTE.blue, fillOpacity: tone(i, i === done - (part > 0 ? 0 : 1) && done < n), stroke: "#ffffff", strokeWidth: Math.min(1, w / 8) });
    if (grown === 1 && Math.min(piece.width, piece.height) > 24) {
      items.push({ kind: "text", x: piece.x + piece.width / 2, y: piece.y + piece.height / 2 + 5, text: plainNumber(drawing.value.terms[i]!.latex), size: 13, color: PALETTE.ink, anchor: "middle" });
    }
    if (across) [x, w] = [x + w / 2, w / 2];
    else [y, h] = [y + h / 2, h / 2];
  }
  items.push({ kind: "rect", x: left, y: bottom - unit, width: unit, height: unit, stroke: PALETTE.axis, strokeWidth: 1.2 });
  items.push(caption(drawing, done === 0 ? "A square of area 1" : `Each piece is half of what was left, so ${plainNumber(drawing.value.partial[done - 1]!.latex)} of the square is filled`));
  return items;
}
