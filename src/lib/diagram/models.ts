import { ONE, ZERO, plus as sumOf, times as product, toLatex, toNumber } from "@/lib/math/rational";
import type { GraphColor } from "@/lib/notebook/colors";
import { PALETTE, type SceneItem } from "@/lib/visualisation/scene";
import { TURN, areaOfPieces, centroid, intersect, ring, without, areaOf, type Pieces, type Pt } from "./geometry";
import type { NewObject } from "./edit";
import type { Measure } from "./measure";
import type { AreaModel, Bars, Branch, Model, NumberLine, Tree, TwoWayTable, Venn } from "./model";
import { rounded } from "./numbers";
import { collected, multiplied, numberIn, signed, sumLatex, sumText, termIn, termText, termsIn, valueIn, type Term } from "./terms";

/**
 * Bar models, area models, number lines, Venn diagrams, two-way tables and
 * probability trees. Each is drawn from what it says, in pixels from the origin
 * with y going down, and tells the canvas which parts can be written in, shaded
 * or pulled.
 */
export interface Slot {
  key: string;
  outline: Pt[];
  /** What is written in it as it was typed, or null where nothing can be. */
  text: string | null;
  /** What it is called for someone who can't see it. */
  label: string;
  isShadeable?: boolean;
  /** The parts of a Venn diagram aren't one outline. */
  pieces?: Pieces;
}
/** A place that can be pulled to change the numbers behind the drawing. */
export interface Grip {
  key: string;
  at: Pt;
  axis: "x" | "y";
}
interface ModelDrawing {
  items: SceneItem[];
  slots: Slot[];
  grips: Grip[];
}

const INK = PALETTE.ink;
const wide = (text: string, size: number) => signed(text).length * size * 0.56;
/** Writing grows and shrinks with the drawing, as far as it can still be read. */
export const textSize = (scale: number, at = 14): number => Math.min(at * 1.9, Math.max(at * 0.55, (at * scale) / 40));

const box = (x: number, y: number, width: number, height: number): Pt[] => [[x, y], [x + width, y], [x + width, y + height], [x, y + height]];

class Sheet {
  readonly items: SceneItem[] = [];
  readonly slots: Slot[] = [];
  readonly grips: Grip[] = [];
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly size: number;
  constructor(model: Model, readonly scale: number) {
    [this.left, this.top] = [model.x * scale, -(model.y + model.height) * scale];
    [this.width, this.height] = [model.width * scale, model.height * scale];
    this.size = textSize(scale);
  }
  text(x: number, y: number, text: string, { size = this.size, color = INK as string, anchor = "middle" as "start" | "middle" | "end", halo = false, italic = false } = {}) {
    if (text !== "") this.items.push({ kind: "text", x, y: y + size * 0.35, text: signed(text), size, color, anchor, halo, italic });
  }
  line(lines: [number, number][][], { stroke = INK as string, strokeWidth = 1.4, dash = undefined as number[] | undefined } = {}) {
    this.items.push({ kind: "path", lines, stroke, strokeWidth, dash });
  }
  rect(x: number, y: number, width: number, height: number, fill?: string, fillOpacity?: number, stroke: string | undefined = INK) {
    this.items.push({ kind: "rect", x, y, width, height, fill, fillOpacity, stroke, strokeWidth: 1.4 });
  }
}

const colorOf = (model: Model, own?: GraphColor): string => PALETTE[own ?? model.style?.fill ?? model.style?.color ?? "blue"];
const strengthOf = (model: Model): number => model.style?.opacity ?? 0.28;

export function drawModel(model: Model, scale: number): ModelDrawing {
  const sheet = new Sheet(model, scale);
  switch (model.kind) {
    case "bars": drawBars(model, sheet); break;
    case "area-model": drawArea(model, sheet); break;
    case "number-line": drawNumberLine(model, sheet); break;
    case "venn": drawVenn(model, sheet); break;
    case "two-way-table": drawTable(model, sheet); break;
    case "tree": drawTree(model, sheet); break;
  }
  return sheet;
}

// ------------------------------------------------------------------- bars

const rowTotal = (row: Bars["rows"][number]) => row.parts.reduce((sum, part) => sum + part.size, 0);
/** What a row comes to, when every part of it has a number written in it. */
function rowSum(row: Bars["rows"][number]): string {
  const values = row.parts.map((part) => numberIn(part.text));
  if (values.every((value) => value !== null)) return plain(values.reduce(sumOf, ZERO));
  const terms = row.parts.map((part) => termIn(part.text));
  return terms.every((term) => term !== null) ? sumText(collected(terms)) : "";
}
const asFractionText = ({ top, bottom }: Parameters<typeof toNumber>[0]): string => `${String(top).replace("-", "−")}${bottom === 1n ? "" : `/${bottom}`}`;
const plain = (value: Parameters<typeof toNumber>[0]): string => ([5n, 8n, 10n, 20n, 25n, 50n, 100n].includes(value.bottom) ? rounded(toNumber(value), 4) : asFractionText(value));

function barsLayout(model: Bars, sheet: Sheet) {
  const labels = Math.max(0, ...model.rows.map((row) => wide(row.label, sheet.size)));
  const from = sheet.left + (labels > 0 ? Math.min(sheet.width * 0.4, labels + sheet.size) : 0);
  const most = Math.max(...model.rows.map(rowTotal));
  const below = model.shows === "nothing" ? 0 : sheet.size * 1.7;
  const each = (sheet.height - (model.shows === "percent" ? below : 0)) / model.rows.length;
  const gap = model.rows.length > 1 || model.shows === "totals" ? Math.min(each * 0.2, sheet.size) : 0;
  const tall = Math.max(4, each - gap - (model.shows === "totals" ? below : 0));
  return { from, unit: (sheet.left + sheet.width - from) / most, each, tall, most };
}

function drawBars(model: Bars, sheet: Sheet) {
  const { from, unit, each, tall, most } = barsLayout(model, sheet);
  model.rows.forEach((row, r) => {
    const y = sheet.top + r * each;
    let x = from;
    if (row.label) sheet.text(sheet.left, y + tall / 2, row.label, { anchor: "start" });
    sheet.slots.push({ key: `label:${r}`, outline: box(sheet.left, y, Math.max(from - sheet.left, 1), tall), text: row.label, label: `Name of bar ${r + 1}` });
    row.parts.forEach((part, p) => {
      const width = part.size * unit;
      sheet.rect(x, y, width, tall, part.isShaded || part.color ? colorOf(model, part.color) : "#ffffff", part.isShaded ? strengthOf(model) : part.color ? 0.12 : 1);
      if (part.text && (wide(part.text, sheet.size) < width + 4 || part.text.length < 3)) sheet.text(x + width / 2, y + tall / 2, part.text);
      sheet.slots.push({ key: `part:${r}:${p}`, outline: box(x, y, width, tall), text: part.text, label: `Part ${p + 1} of bar ${r + 1}`, isShadeable: true });
      x += width;
      sheet.grips.push({ key: `part:${r}:${p}`, at: [x, y + tall / 2], axis: "x" });
    });
    if (model.shows !== "totals") return;
    const [top, bend] = [y + tall + 3, sheet.size * 0.35];
    sheet.line([[[from, top], [from, top + bend], [x, top + bend], [x, top]]], { stroke: PALETTE.muted, strokeWidth: 1 });
    sheet.text((from + x) / 2, top + bend + sheet.size * 0.7, rowSum(row) || "?", { color: PALETTE.muted });
  });
  if (model.shows !== "percent") return;
  const y = sheet.top + model.rows.length * each;
  const right = from + most * unit;
  sheet.line([[[from, y], [right, y]], ...[0, 25, 50, 75, 100].map((n): [number, number][] => [[from + ((right - from) * n) / 100, y - 3], [from + ((right - from) * n) / 100, y + 3]])], { stroke: PALETTE.muted, strokeWidth: 1 });
  for (const n of [0, 25, 50, 75, 100]) sheet.text(from + ((right - from) * n) / 100, y + sheet.size * 0.9, `${n}%`, { size: sheet.size * 0.8, color: PALETTE.muted });
}

// ------------------------------------------------------------ area models

/** What two sides multiply to, or the two side by side when they are too hard to multiply here. */
function productText(a: string, b: string): string {
  const [one, other] = [termIn(a), termIn(b)];
  if (one && other) return termText(multiplied(one, other));
  return a && b ? `(${a})(${b})` : "";
}
function areaTerms(model: AreaModel): Term[] | null {
  const terms = model.rows.flatMap((row) => model.columns.map((column) => {
    const [one, other] = [termIn(column.text), termIn(row.text)];
    return one && other ? multiplied(one, other) : null;
  }));
  return terms.every((term) => term !== null) ? terms : null;
}

function drawArea(model: AreaModel, sheet: Sheet) {
  const { size } = sheet;
  const isLabelled = [...model.columns, ...model.rows].some((edge) => edge.text !== "");
  const side = isLabelled ? Math.max(size * 1.6, ...model.rows.map((row) => wide(row.text, size) + size)) : 0;
  const head = isLabelled ? size * 1.7 : 0;
  const [x0, y0] = [sheet.left + side, sheet.top + head];
  const [w, h] = [sheet.width - side, sheet.height - head];
  const [across, up] = [model.columns.reduce((sum, c) => sum + c.size, 0), model.rows.reduce((sum, r) => sum + r.size, 0)];
  let y = y0;
  model.rows.forEach((row, r) => {
    const tall = (row.size / up) * h;
    let x = x0;
    model.columns.forEach((column, c) => {
      const width = (column.size / across) * w;
      sheet.rect(x, y, width, tall, "#ffffff", 1, undefined);
      if (column.isShaded) sheet.rect(x, y, width, tall, PALETTE.blue, strengthOf(model), undefined);
      if (row.isShaded) sheet.rect(x, y, width, tall, PALETTE.red, strengthOf(model) * 0.9, undefined);
      sheet.rect(x, y, width, tall);
      if (model.hasProducts) sheet.text(x + width / 2, y + tall / 2, productText(column.text, row.text));
      sheet.slots.push({ key: `cell:${r}:${c}`, outline: box(x, y, width, tall), text: null, label: `Row ${r + 1}, column ${c + 1}` });
      if (r === 0) {
        sheet.text(x + width / 2, sheet.top + head * 0.45, column.text);
        sheet.slots.push({ key: `column:${c}`, outline: box(x, sheet.top, width, Math.max(head, size)), text: column.text, label: `Top side, part ${c + 1}`, isShadeable: true });
        if (c + 1 < model.columns.length) sheet.grips.push({ key: `column:${c}`, at: [x + width, y0], axis: "x" });
      }
      x += width;
    });
    sheet.text(sheet.left + side * 0.45, y + tall / 2, row.text);
    sheet.slots.push({ key: `row:${r}`, outline: box(sheet.left, y, Math.max(side, size), tall), text: row.text, label: `Left side, part ${r + 1}`, isShadeable: true });
    y += tall;
    if (r + 1 < model.rows.length) sheet.grips.push({ key: `row:${r}`, at: [x0, y], axis: "y" });
  });
}

// ----------------------------------------------------------- number lines

const lineLayout = (model: NumberLine, sheet: Sheet) => {
  const margin = sheet.size * 1.2;
  const [from, to] = [sheet.left + margin, sheet.left + sheet.width - margin];
  return { y: sheet.top + sheet.height - sheet.size * 2.2, x: (value: number) => from + ((value - model.from) / (model.to - model.from)) * (to - from) };
};

function drawNumberLine(model: NumberLine, sheet: Sheet) {
  const { x, y } = lineLayout(model, sheet);
  const { size } = sheet;
  const color = PALETTE[model.style?.color ?? "blue"];
  const count = Math.min(400, Math.floor((model.to - model.from) / model.step + 1e-9));
  const values = Array.from({ length: count + 1 }, (_, i) => Number((model.from + i * model.step).toPrecision(12)));
  const [left, right] = [sheet.left, sheet.left + sheet.width];
  const barb = size * 0.35;
  sheet.line([[[left, y], [right, y]], [[left + barb, y - barb * 0.7], [left, y], [left + barb, y + barb * 0.7]], [[right - barb, y - barb * 0.7], [right, y], [right - barb, y + barb * 0.7]], ...values.map((v): [number, number][] => [[x(v), y - size * 0.35], [x(v), y + size * 0.35]])]);
  // Numbers that would run into each other are left out evenly.
  const widest = Math.max(...values.map((v) => wide(rounded(v, 4), size * 0.85))) + size * 0.5;
  const every = Math.max(1, Math.ceil(widest / Math.max(1e-6, x(model.from + model.step) - x(model.from))));
  values.forEach((v, i) => { if (i % every === 0) sheet.text(x(v), y + size * 1.15, rounded(v, 4), { size: size * 0.85, color: PALETTE.muted }); });
  model.ranges.forEach((range) => {
    const [a, b] = [range.from === null ? left : x(range.from), range.to === null ? right : x(range.to)];
    const high = y - size * 0.95;
    sheet.line([[[a, high], [b, high]], ...(range.from === null ? [[[a + barb, high - barb * 0.7], [a, high], [a + barb, high + barb * 0.7]] as [number, number][]] : []), ...(range.to === null ? [[[b - barb, high - barb * 0.7], [b, high], [b - barb, high + barb * 0.7]] as [number, number][]] : [])], { stroke: color, strokeWidth: 2.4 });
    for (const [end, value, isOpen] of [[a, range.from, range.isFromOpen], [b, range.to, range.isToOpen]] as const) {
      if (value !== null) sheet.items.push({ kind: "circle", x: end, y: high, radius: size * 0.3, fill: isOpen ? "#ffffff" : color, stroke: color, strokeWidth: 1.8 });
    }
  });
  model.jumps.forEach((jump, i) => {
    const [a, b] = [x(jump.from), x(jump.to)];
    const high = Math.min(Math.abs(b - a) * 0.42, y - sheet.top - size * 1.4);
    const at = (t: number): [number, number] => [a + (b - a) * t, y - 4 * high * t * (1 - t) - size * 0.2];
    const path = Array.from({ length: 25 }, (_, k) => at(k / 24));
    const [p, q] = [at(0.93), at(1)];
    const [ux, uy] = [(q[0] - p[0]) / Math.hypot(q[0] - p[0], q[1] - p[1]), (q[1] - p[1]) / Math.hypot(q[0] - p[0], q[1] - p[1])];
    const head = (turn: number): [number, number] => [q[0] - barb * (ux * 0.9 - turn * uy * 0.5), q[1] - barb * (uy * 0.9 + turn * ux * 0.5)];
    sheet.line([path, [head(1), q, head(-1)]], { stroke: color, strokeWidth: 1.5 });
    const text = jump.text || `${jump.to >= jump.from ? "+" : "−"}${rounded(Math.abs(jump.to - jump.from), 4)}`;
    sheet.text((a + b) / 2, y - high - size * 0.9, text, { size: size * 0.9, color });
    sheet.slots.push({ key: `jump:${i}`, outline: box(Math.min(a, b), y - high - size * 1.5, Math.abs(b - a), high + size), text: jump.text, label: `Jump ${i + 1}` });
  });
  model.marks.forEach((mark, i) => {
    const at = x(mark.value);
    sheet.items.push({ kind: "circle", x: at, y, radius: size * 0.33, fill: mark.isOpen ? "#ffffff" : color, stroke: mark.isOpen ? color : "#ffffff", strokeWidth: mark.isOpen ? 1.8 : 1 });
    sheet.text(at, y - size, mark.text, { color });
    sheet.slots.push({ key: `mark:${i}`, outline: box(at - size * 0.6, y - size * 1.6, size * 1.2, size * 2.2), text: mark.text, label: `Mark at ${rounded(mark.value, 4)}` });
    sheet.grips.push({ key: `mark:${i}`, at: [at, y], axis: "x" });
  });
}

// ---------------------------------------------------------- Venn diagrams

/** Every part of a Venn diagram: "0" is in the first set alone, and "" in none. */
export const vennParts = (count: number): string[] => (count === 2 ? ["0", "01", "1", ""] : ["0", "1", "2", "01", "02", "12", "012", ""]);

function vennRings(model: Venn, sheet: Sheet): { rings: Pt[][]; circles: { c: Pt; r: number }[] } {
  const { left, top, width, height, size } = sheet;
  const [cx, cy] = [left + width / 2, top + height / 2 + size * 0.4];
  const room = Math.min(width, height * (model.sets.length === 2 ? 1.55 : 1.15));
  const r = room * (model.sets.length === 2 ? 0.27 : 0.25);
  const apart = r * 0.62;
  const circles = model.sets.length === 2
    ? [{ c: [cx - apart, cy] as Pt, r }, { c: [cx + apart, cy] as Pt, r }]
    : [0, 1, 2].map((i) => ({ c: [cx + apart * Math.sin((TURN * (i - 0.5)) / 3) * 1.02, cy - apart * Math.cos((TURN * (i - 0.5)) / 3) * 1.02] as Pt, r }));
  return { circles, rings: circles.map(({ c }) => ring(c, r, r, 0, 90)) };
}

function drawVenn(model: Venn, sheet: Sheet) {
  const { left, top, width, height, size } = sheet;
  const { rings, circles } = vennRings(model, sheet);
  const frame = box(left, top, width, height);
  sheet.rect(left, top, width, height, "#ffffff", 1);
  const pieces = vennParts(model.sets.length).map((key) => {
    const [inside, outside] = [rings.filter((_, i) => key.includes(String(i))), rings.filter((_, i) => !key.includes(String(i)))];
    return { key, pieces: outside.reduce<Pieces>((left_, one) => without(left_, [one]), inside.reduce<Pieces>((all, one) => intersect(all, [one]), [frame])) };
  });
  for (const part of pieces) {
    if (model.shaded.includes(part.key)) sheet.items.push({ kind: "path", lines: part.pieces.map((piece) => piece.map(([x, y]): [number, number] => [x, y])), closed: true, fill: colorOf(model), fillOpacity: strengthOf(model), stroke: colorOf(model), strokeWidth: 0.4 });
  }
  circles.forEach(({ c, r }) => sheet.items.push({ kind: "circle", x: c[0], y: c[1], radius: r, stroke: INK, strokeWidth: 1.5 }));
  model.sets.forEach((name, i) => {
    const { c, r } = circles[i]!;
    const [x, y, anchor] = model.sets.length === 2
      ? ([c[0] + (i === 0 ? -r * 0.72 : r * 0.72), c[1] - r * 0.86, i === 0 ? "end" : "start"] as const)
      : ([[c[0] - r * 0.76, c[1] - r * 0.8, "end"], [c[0] + r * 0.76, c[1] - r * 0.8, "start"], [c[0] + r * 0.8, c[1] + r * 0.76, "start"]] as const)[i]!;
    sheet.text(x, y, name, { anchor, italic: name.length === 1, size: size * 1.05 });
    const span = Math.max(size * 1.4, wide(name, size));
    sheet.slots.push({ key: `set:${i}`, outline: box(anchor === "end" ? x - span : x, y - size * 0.8, span, size * 1.6), text: name, label: `Name of set ${i + 1}` });
  });
  for (const { key, pieces: part } of pieces) {
    const text = model.entries[key] ?? "";
    // The largest piece holds the middle of these shapes, except for what is outside them all.
    const middle: Pt = key === "" ? [left + width - size * 1.2, top + height - size] : weighted(part);
    if (text) sheet.text(middle[0], middle[1], text, { anchor: key === "" ? "end" : "middle" });
    sheet.slots.push({ key: `entry:${key}`, outline: box(middle[0] - size, middle[1] - size, 2 * size, 2 * size), pieces: part, text, label: vennName(model, key), isShadeable: true });
  }
}
const weighted = (pieces: Pieces): Pt => {
  const total = areaOfPieces(pieces);
  return pieces.reduce<Pt>((sum, piece) => { const c = centroid(piece); const share = areaOf(piece) / total; return [sum[0] + c[0] * share, sum[1] + c[1] * share]; }, [0, 0]);
};
function vennName({ sets }: Venn, key: string): string {
  if (key === "") return "In none of the sets";
  const [inside, outside] = [sets.filter((_, i) => key.includes(String(i))), sets.filter((_, i) => !key.includes(String(i)))];
  return `In ${inside.join(" and ")}${outside.length > 0 ? ` but not ${outside.join(" or ")}` : ""}`;
}

// --------------------------------------------------------- two-way tables

/** A sum of what is written in some cells, or null while one of them has no number. */
function total(texts: readonly string[]): string {
  const values = texts.map(numberIn);
  return values.length > 0 && values.every((value) => value !== null) ? plain(values.reduce(sumOf, ZERO)) : "";
}
export function tableTotals(model: TwoWayTable): { rows: string[]; columns: string[]; all: string } {
  const cell = (r: number, c: number) => model.cells[r]?.[c] ?? "";
  return {
    rows: model.rows.map((_, r) => total(model.columns.map((__, c) => cell(r, c)))),
    columns: model.columns.map((_, c) => total(model.rows.map((__, r) => cell(r, c)))),
    all: total(model.rows.flatMap((_, r) => model.columns.map((__, c) => cell(r, c)))),
  };
}

function drawTable(model: TwoWayTable, sheet: Sheet) {
  const { left, top, width, height, size } = sheet;
  const head = Math.min(width * 0.4, Math.max(width / (model.columns.length + 2), ...model.rows.map((name) => wide(name, size) + size)));
  const [columns, rows] = [model.columns.length + (model.hasTotals ? 1 : 0), model.rows.length + (model.hasTotals ? 1 : 0)];
  const [w, h] = [(width - head) / columns, height / (rows + 1)];
  const totals = tableTotals(model);
  sheet.rect(left, top, width, height, "#ffffff", 1);
  sheet.rect(left, top, width, h, PALETTE.panel, 1);
  if (model.hasTotals) sheet.rect(left + width - w, top, w, height, PALETTE.panel, 0.7, undefined);
  sheet.line([
    ...Array.from({ length: rows }, (_, i): [number, number][] => [[left, top + h * (i + 1)], [left + width, top + h * (i + 1)]]),
    ...Array.from({ length: columns }, (_, i): [number, number][] => [[left + head + w * i, top], [left + head + w * i, top + height]]),
  ], { strokeWidth: 1 });
  model.columns.forEach((name, c) => {
    sheet.text(left + head + w * (c + 0.5), top + h / 2, name);
    sheet.slots.push({ key: `column:${c}`, outline: box(left + head + w * c, top, w, h), text: name, label: `Heading of column ${c + 1}` });
  });
  model.rows.forEach((name, r) => {
    sheet.text(left + size * 0.5, top + h * (r + 1.5), name, { anchor: "start" });
    sheet.slots.push({ key: `row:${r}`, outline: box(left, top + h * (r + 1), head, h), text: name, label: `Heading of row ${r + 1}` });
    model.columns.forEach((column, c) => {
      const text = model.cells[r]?.[c] ?? "";
      sheet.text(left + head + w * (c + 0.5), top + h * (r + 1.5), text);
      sheet.slots.push({ key: `cell:${r}:${c}`, outline: box(left + head + w * c, top + h * (r + 1), w, h), text, label: `${name || `Row ${r + 1}`}, ${column || `column ${c + 1}`}` });
    });
  });
  if (!model.hasTotals) return;
  const last = left + head + w * (columns - 0.5);
  sheet.text(last, top + h / 2, "Total", { color: PALETTE.muted });
  sheet.text(left + size * 0.5, top + h * (rows + 0.5), "Total", { anchor: "start", color: PALETTE.muted });
  totals.rows.forEach((text, r) => sheet.text(last, top + h * (r + 1.5), text, { color: PALETTE.muted }));
  totals.columns.forEach((text, c) => sheet.text(left + head + w * (c + 0.5), top + h * (rows + 0.5), text, { color: PALETTE.muted }));
  sheet.text(last, top + h * (rows + 0.5), totals.all, { color: PALETTE.muted });
}

// ------------------------------------------------------ probability trees

export interface Outcome {
  path: string[];
  chance: string;
}
/** Each way through a tree, with its chances multiplied. Fractions give a fraction. */
export function outcomesOf(branches: readonly Branch[]): Outcome[] {
  const walk = (some: readonly Branch[], path: string[], chance: ReturnType<typeof numberIn>, isFraction: boolean): Outcome[] => some.flatMap((branch) => {
    const own = numberIn(branch.chance);
    const next = chance && own && product(chance, own);
    const along = [...path, branch.text];
    const isWritten = isFraction || branch.chance.includes("/");
    return branch.next.length > 0 ? walk(branch.next, along, next, isWritten) : [{ path: along, chance: !next ? "" : isWritten ? asFractionText(next) : plain(next) }];
  });
  return walk(branches, [], ONE, false);
}
export const depthOf = (branches: readonly Branch[]): number => (branches.length === 0 ? 0 : 1 + Math.max(...branches.map((b) => depthOf(b.next))));

function drawTree(model: Tree, sheet: Sheet) {
  const { left, top, width, height, size } = sheet;
  const depth = depthOf(model.branches);
  const outcomes = outcomesOf(model.branches);
  const tail = Math.max(size * 6, ...outcomes.map((o) => wide(`${o.path.join(", ")}  ${o.chance}`, size) + size * 1.5));
  const across = Math.max(size * 3, (width - Math.min(tail, width * 0.45)) / depth);
  const each = height / outcomes.length;
  let row = 0;
  const place = (branches: readonly Branch[], level: number, key: string): number => {
    const x = left + level * across;
    const spots = branches.map((branch, i) => {
      const own = `${key}${key ? "." : ""}${i}`;
      if (branch.next.length > 0) return { branch, own, y: place(branch.next, level + 1, own) };
      const y = top + (row + 0.5) * each;
      const outcome = outcomes[row]!;
      row += 1;
      sheet.text(left + width, y, `${outcome.path.filter(Boolean).join(", ")}${outcome.chance ? `   ${outcome.chance}` : ""}`, { anchor: "end", size: size * 0.9, color: PALETTE.muted });
      return { branch, own, y };
    });
    const from = (spots[0]!.y + spots.at(-1)!.y) / 2;
    for (const { branch, own, y } of spots) {
      const end = x + across - wide(branch.text || "?", size) - size * 0.9;
      sheet.line([[[x + (level === 0 ? 0 : size * 0.2), from], [end, y]]], { strokeWidth: 1.3 });
      sheet.text(end + size * 0.3, y, branch.text, { anchor: "start" });
      sheet.text((x + end) / 2, (from + y) / 2 - (y <= from ? size * 0.7 : -size * 0.7), branch.chance, { size: size * 0.9, color: PALETTE.blue, halo: true });
      sheet.slots.push({ key: `name:${own}`, outline: box(end, y - size * 0.8, x + across - end, size * 1.6), text: branch.text, label: `Outcome ${own}` });
      sheet.slots.push({ key: `chance:${own}`, outline: box((x + end) / 2 - size * 1.2, (from + y) / 2 - size * 1.5, size * 2.4, size * 3), text: branch.chance, label: `Chance of ${branch.text || "this outcome"}` });
    }
    return from;
  };
  place(model.branches, 0, "");
}
/** Changes the branch at "0.1", the second one after the first. */
export function branchChanged(branches: readonly Branch[], path: string, make: (branch: Branch) => Branch): Branch[] {
  const [first, ...rest] = path.split(".");
  return branches.map((branch, i) => (i !== Number(first) ? branch : rest.length === 0 ? make(branch) : { ...branch, next: branchChanged(branch.next, rest.join("."), make) }));
}

// -------------------------------------------------------------- changing them

const at = <T>(list: readonly T[], n: number, make: (item: T) => T): T[] => list.map((item, i) => (i === n ? make(item) : item));

/** Writes something in one of a model's slots. A number written in a bar also sets how long it is. */
export function slotWritten(model: Model, key: string, typed: string): Model {
  const text = typed.trim().slice(0, 120);
  const [part, ...rest] = key.split(":") as [string, ...string[]];
  const [m, n] = rest.map(Number) as [number, number];
  const value = valueIn(text);
  switch (model.kind) {
    case "bars": return { ...model, rows: at(model.rows, m, (row) => (part === "label" ? { ...row, label: text } : { ...row, parts: at(row.parts, n, (p) => ({ ...p, text, size: value && value > 0 && row.parts.some((other) => other !== p && valueIn(other.text) !== null) ? sizeBeside(row.parts, p, value) : p.size })) })) };
    case "area-model": {
      const write = (edge: AreaModel["rows"][number]) => ({ ...edge, text });
      return part === "column" ? { ...model, columns: at(model.columns, m, write) } : { ...model, rows: at(model.rows, m, write) };
    }
    case "number-line": return part === "mark" ? { ...model, marks: at(model.marks, m, (mark) => ({ ...mark, text })) } : { ...model, jumps: at(model.jumps, m, (jump) => ({ ...jump, text })) };
    case "venn": {
      if (part === "set") return { ...model, sets: at(model.sets, m, () => text) };
      return { ...model, entries: { ...model.entries, [rest[0] ?? ""]: text } };
    }
    case "two-way-table": {
      if (part === "column") return { ...model, columns: at(model.columns, m, () => text) };
      if (part === "row") return { ...model, rows: at(model.rows, m, () => text) };
      return { ...model, cells: model.rows.map((_, r) => model.columns.map((__, c) => (r === m && c === n ? text : (model.cells[r]?.[c] ?? "")))) };
    }
    case "tree": return { ...model, branches: branchChanged(model.branches, rest[0]!, (branch) => (part === "chance" ? { ...branch, chance: text } : { ...branch, text })) };
  }
}
/** How long a part should be for its number, beside the others that have one. */
function sizeBeside(parts: Bars["rows"][number]["parts"], own: Bars["rows"][number]["parts"][number], value: number): number {
  const other = parts.find((p) => p !== own && (valueIn(p.text) ?? 0) > 0);
  return other ? Math.max(other.size * 0.04, (other.size * value) / valueIn(other.text)!) : own.size;
}

/** Shades a part, or takes its shading away. */
export function slotShaded(model: Model, key: string, isShaded?: boolean): Model {
  const [part, ...rest] = key.split(":") as [string, ...string[]];
  const [m, n] = rest.map(Number) as [number, number];
  const shade = <T extends { isShaded: boolean }>(item: T): T => ({ ...item, isShaded: isShaded ?? !item.isShaded });
  if (model.kind === "bars" && part === "part") return { ...model, rows: at(model.rows, m, (row) => ({ ...row, parts: at(row.parts, n, shade) })) };
  if (model.kind === "area-model" && part === "column") return { ...model, columns: at(model.columns, m, shade) };
  if (model.kind === "area-model" && part === "row") return { ...model, rows: at(model.rows, m, shade) };
  if (model.kind === "venn" && part === "entry") {
    const name = rest[0] ?? "";
    const isOn = isShaded ?? !model.shaded.includes(name);
    return { ...model, shaded: isOn ? [...new Set([...model.shaded, name])] : model.shaded.filter((one) => one !== name) };
  }
  return model;
}

/** Pulls a grip to a place given in the same pixels it was drawn in. */
export function gripPulled(model: Model, key: string, [x, y]: Pt, scale: number): Model {
  const [part, ...rest] = key.split(":") as [string, ...string[]];
  const [m, n] = rest.map(Number) as [number, number];
  const sheet = new Sheet(model, scale);
  if (model.kind === "bars") {
    const { from, unit, most } = barsLayout(model, sheet);
    const row = model.rows[m]!;
    const before = row.parts.slice(0, n).reduce((sum, p) => sum + p.size, 0);
    const least = most * 0.02;
    const next = row.parts[n + 1];
    // Between two parts the edge moves. At the end of the bar the bar grows or shrinks.
    const reach = Math.max(least, (x - from) / unit - before);
    const size = tidy(next ? Math.min(reach, row.parts[n]!.size + next.size - least) : reach, most);
    const parts = at(row.parts, n, (p) => ({ ...p, size }));
    return { ...model, rows: at(model.rows, m, (r) => ({ ...r, parts: next ? at(parts, n + 1, (p) => ({ ...p, size: row.parts[n]!.size + next.size - size })) : parts })) };
  }
  if (model.kind === "area-model") {
    const drawn = drawModel(model, scale);
    const isColumn = part === "column";
    const edges = isColumn ? model.columns : model.rows;
    const slots = drawn.slots.filter((slot) => slot.key.startsWith(isColumn ? "column:" : "row:"));
    const [start, end] = [slots[m]!.outline[0]![isColumn ? 0 : 1], slots[m + 1]!.outline[2]![isColumn ? 0 : 1]];
    const both = edges[m]!.size + edges[m + 1]!.size;
    const share = Math.min(0.95, Math.max(0.05, ((isColumn ? x : y) - start) / (end - start)));
    const moved = at(at(edges, m, (e) => ({ ...e, size: both * share })), m + 1, (e) => ({ ...e, size: both * (1 - share) }));
    return isColumn ? { ...model, columns: moved } : { ...model, rows: moved };
  }
  if (model.kind === "number-line" && part === "mark") {
    const layout = lineLayout(model, sheet);
    const value = model.from + ((x - layout.x(model.from)) / (layout.x(model.to) - layout.x(model.from))) * (model.to - model.from);
    // It catches on the divisions, and otherwise goes in tenths of one.
    const steps = (value - model.from) / model.step;
    const near = Math.abs(steps - Math.round(steps)) < 0.2 ? Math.round(steps) : Math.round(steps * 10) / 10;
    const put = Number((model.from + Math.min((model.to - model.from) / model.step, Math.max(0, near)) * model.step).toPrecision(12));
    return { ...model, marks: at(model.marks, m, (mark) => ({ ...mark, value: put })) };
  }
  return model;
}
const tidy = (size: number, most: number) => {
  const step = 10 ** Math.floor(Math.log10(most)) / 20;
  return Math.max(step, Math.round(size / step) * step);
};

// ----------------------------------------------------------- facts about them

const fact = (part: string, name: string, latex: string, value = 0, symbol = "n"): Measure => ({ part, name, symbol, value, of: "number", latex });

export function modelMeasures(model: Model): Measure[] {
  switch (model.kind) {
    case "bars": return model.rows.flatMap((row, i) => {
      const [name, whole] = [row.label || (model.rows.length > 1 ? `Bar ${i + 1}` : "Bar"), rowTotal(row)];
      const shaded = row.parts.reduce((sum, p) => sum + (p.isShaded ? p.size : 0), 0);
      const isEven = row.parts.every((p) => Math.abs(p.size - row.parts[0]!.size) < 1e-9 * whole);
      const count = row.parts.filter((p) => p.isShaded).length;
      const facts: Measure[] = [];
      if (shaded > 0) facts.push(fact(`shaded:${i}`, `${name}, shaded`, `${isEven ? `\\frac{${count}}{${row.parts.length}}=` : ""}${rounded((shaded / whole) * 100, 1)}\\%`, shaded / whole, "p"));
      const sum = rowSum(row);
      if (sum && row.parts.length > 1) facts.push(fact(`total:${i}`, `${name}, total`, sum.replace(/−/g, "-"), valueIn(sum) ?? NaN, "T"));
      return facts;
    });
    case "area-model": {
      const terms = areaTerms(model);
      const [columns, rows] = [model.columns.filter((c) => c.isShaded).length, model.rows.filter((r) => r.isShaded).length];
      const facts: Measure[] = [];
      if (columns > 0 && rows > 0) {
        const [top, bottom] = [columns * rows, model.columns.length * model.rows.length];
        const short = toLatex({ ...ONE, ...reduced(top, bottom) });
        facts.push(fact("overlap", "Both shaded", `\\frac{${rows}}{${model.rows.length}}\\times\\frac{${columns}}{${model.columns.length}}=\\frac{${top}}{${bottom}}${short === `\\frac{${top}}{${bottom}}` ? "" : `=${short}`}`, top / bottom, "p"));
      }
      if (terms && terms.length > 1) facts.push(fact("sum", "Total area", sumLatex(collected(terms)), NaN, "A"));
      return facts;
    }
    case "venn": {
      const values = vennParts(model.sets.length).map((key) => ({ key, value: numberIn(model.entries[key] ?? "") }));
      if (values.filter((v) => v.key !== "").some((v) => v.value === null)) return [];
      const sum = (some: typeof values) => some.reduce((s, v) => sumOf(s, v.value ?? ZERO), ZERO);
      const facts = model.sets.map((name, i) => {
        const value = sum(values.filter((v) => v.key.includes(String(i))));
        return fact(`set:${i}`, `In ${name || `set ${i + 1}`}`, toLatex(value), toNumber(value), name.length === 1 ? `n_{${name}}` : "n");
      });
      const any = sum(values.filter((v) => v.key !== ""));
      const all = sum(values);
      return [...facts, fact("union", "In at least one", toLatex(any), toNumber(any), "u"), fact("total", "In all", toLatex(all), toNumber(all), "T")];
    }
    case "two-way-table": {
      const { all } = tableTotals(model);
      return all ? [fact("total", "Total", all.replace("−", "-"), valueIn(all)!, "T")] : [];
    }
    case "tree": {
      const sums = splits(model.branches);
      if (sums.length === 0) return [];
      const isWhole = sums.every((value) => value.top === value.bottom);
      return [fact("sums", "At each split", isWhole ? "\\text{adds up to }1" : `\\text{one adds up to }${toLatex(sums.find((value) => value.top !== value.bottom)!)}`, NaN, "p")];
    }
    case "number-line": return [];
  }
}
/** What an area model says as an equation: its two sides multiplied, and what they come to. */
export function areaEquation(model: AreaModel): string | null {
  const [across, down] = [model.columns, model.rows].map((edges) => edges.map(({ text }) => termIn(text)));
  const terms = areaTerms(model);
  if (!terms || !across!.every((term) => term !== null) || !down!.every((term) => term !== null)) return null;
  const side = (parts: readonly Term[]) => (parts.length > 1 ? `\\left(${sumLatex(parts)}\\right)` : sumLatex(parts));
  return `${side(across!)}${down!.length > 1 ? "" : "\\times "}${side(down!)}=${sumLatex(collected(terms))}`;
}
const reduced = (top: number, bottom: number) => {
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const by = gcd(top, bottom);
  return { top: BigInt(top / by), bottom: BigInt(bottom / by) };
};
/** What the chances add up to wherever a tree divides, where all of them are numbers. */
function splits(branches: readonly Branch[]): NonNullable<ReturnType<typeof numberIn>>[] {
  if (branches.length === 0) return [];
  const chances = branches.map((b) => numberIn(b.chance));
  return [...(chances.every((c) => c !== null) ? [chances.reduce(sumOf, ZERO)] : []), ...branches.flatMap((b) => splits(b.next))];
}

// ------------------------------------------------------------- new ones

type ModelKind = Model["kind"];
type NewModel = Extract<NewObject, { kind: ModelKind }>;
const part = (size: number, text = "", isShaded = false) => ({ size, text, isShaded });
const evenParts = (count: number, shaded = 0, texts: readonly string[] = []) => Array.from({ length: count }, (_, i) => part(1, texts[i] ?? "", i < shaded));

const around = ([x, y]: Pt, width: number, height: number) => ({ x: x - width / 2, y: y - height / 2, width, height });

export const MODELS = {
  "comparison-bars": (c: Pt, [a, b]: readonly number[] = [5, 3]): NewModel => ({ kind: "bars", ...around(c, 8, 3), rows: [{ label: "A", parts: [part(a!, String(a))] }, { label: "B", parts: [part(b!, String(b))] }], shows: "nothing" }),
  "part-whole-bars": (c: Pt, [a, b]: readonly number[] = []): NewModel => ({ kind: "bars", ...around(c, 8, 2.6), rows: [{ label: "", parts: [part((a ?? 6) + (b ?? 4), a === undefined ? "whole" : String(Number((a + b!).toPrecision(12))))] }, { label: "", parts: [part(a ?? 6, a === undefined ? "part" : String(a)), part(b ?? 4, b === undefined ? "part" : String(b))] }], shows: "nothing" }),
  "ratio-bars": (c: Pt, [a, b]: readonly number[] = [2, 3]): NewModel => ({ kind: "bars", ...around(c, 8, 3), rows: [{ label: "A", parts: evenParts(a!) }, { label: "B", parts: evenParts(b!) }], shows: "nothing" }),
  "fraction-bar": (c: Pt, [top, bottom]: readonly number[] = [3, 4]): NewModel => ({ kind: "bars", ...around(c, 8, 1.2), rows: [{ label: "", parts: evenParts(bottom!, top!) }], shows: "nothing" }),
  "percentage-bar": (c: Pt, [percent]: readonly number[] = [40]): NewModel => ({ kind: "bars", ...around(c, 8, 1.8), rows: [{ label: "", parts: percent! >= 100 ? [part(100, "100%", true)] : [part(percent!, `${percent}%`, true), part(100 - percent!)] }], shows: "percent" }),
  "area-model": (c: Pt, _: readonly number[] = [], texts: readonly (readonly string[])[] = [["x", "3"], ["x", "2"]]): NewModel => ({ kind: "area-model", ...around(c, 6, 5), columns: texts[0]!.map(edgeFor), rows: texts[1]!.map(edgeFor), hasProducts: true }),
  "fraction-product": (c: Pt, [a, b, d, e]: readonly number[] = [2, 3, 3, 4]): NewModel => ({ kind: "area-model", ...around(c, 5, 5), rows: evenParts(b!, a!), columns: evenParts(e!, d!), hasProducts: false }),
  "number-line": (c: Pt, [from, to, step]: readonly number[] = [0, 10, 1]): NewModel => ({ kind: "number-line", ...around(c, 10, 2), from: from!, to: to!, step: step ?? niceStepFor(to! - from!), marks: [], jumps: [], ranges: [] }),
  venn: (c: Pt, [count]: readonly number[] = [2], names: readonly (readonly string[])[] = [["A", "B", "C"]]): NewModel => ({ kind: "venn", ...around(c, 7, count === 3 ? 6 : 4.6), sets: names[0]!.slice(0, count), entries: {}, shaded: [] }),
  "two-way-table": (c: Pt, [rows, columns]: readonly number[] = [2, 2]): NewModel => ({ kind: "two-way-table", ...around(c, 7, 3.2), rows: Array.from({ length: rows! }, (_, i) => `Row ${i + 1}`), columns: Array.from({ length: columns! }, (_, i) => `Column ${i + 1}`), cells: Array.from({ length: rows! }, () => Array.from({ length: columns! }, () => "")), hasTotals: true }),
  tree: (c: Pt, [stages, ways]: readonly number[] = [2, 2]): NewModel => ({ kind: "tree", ...around(c, 9, 5), branches: treeOf(stages!, ways!) }),
} as const;
export type ModelName = keyof typeof MODELS;

/** Divisions that a line of this length can show without crowding. */
export const niceStepFor = (span: number): number => {
  const rough = span / 12;
  const power = 10 ** Math.floor(Math.log10(rough));
  return Number(([1, 2, 5, 10].find((m) => m * power >= rough * 0.999)! * power).toPrecision(6));
};
/** A letter has no length of its own, so it is drawn a little longer than a small number. */
const edgeFor = (text: string) => {
  const term = termIn(text);
  const value = term && term.letters.size === 0 ? Math.abs(toNumber(term.by)) : null;
  return part(value === null ? 4 : Math.min(8, Math.max(1, value > 10 ? 4 + Math.log10(value) : value * 0.8)), text);
};
function treeOf(stages: number, ways: number, names = ["Red", "Blue", "Green", "White", "Black"]): Branch[] {
  if (stages === 0) return [];
  return Array.from({ length: ways }, (_, i) => ({ text: names[i] ?? `Outcome ${i + 1}`, chance: `1/${ways}`, next: treeOf(stages - 1, ways, names) }));
}

// ------------------------------------------------------- more or fewer parts

/** The first few of a list, or the list with more like its last. */
const resized = <T>(list: readonly T[], count: number, more: (i: number) => T): T[] => Array.from({ length: count }, (_, i) => list[i] ?? more(i));

/** Gives a bar more or fewer parts. Those that are added are as long as the last one. */
export const withBarParts = (model: Bars, row: number, count: number): Bars => ({
  ...model, rows: at(model.rows, row, (one) => ({ ...one, parts: resized(one.parts, count, () => ({ size: one.parts.at(-1)!.size, text: "", isShaded: false })) })),
});
/** Makes every part of a bar as long as the others, keeping the length of the bar. */
export const withEvenParts = (model: Bars, row: number): Bars => ({
  ...model, rows: at(model.rows, row, (one) => ({ ...one, parts: one.parts.map((p) => ({ ...p, size: rowTotal(one) / one.parts.length })) })),
});
/** Divides one side of an area model as a sum is written: x + 3. */
export function withEdges(model: AreaModel, side: "columns" | "rows", text: string): AreaModel | null {
  const terms = termsIn(text);
  return terms && terms.length <= 24 ? { ...model, [side]: terms.map((term) => edgeFor(termText(term))) } : null;
}
export const withEdgeCount = (model: AreaModel, side: "columns" | "rows", count: number): AreaModel => ({ ...model, [side]: resized(model[side], count, () => ({ size: model[side].at(-1)!.size, text: "", isShaded: false })) });

export const withTableSize = (model: TwoWayTable, rows: number, columns: number): TwoWayTable => ({
  ...model,
  rows: resized(model.rows, rows, (i) => `Row ${i + 1}`),
  columns: resized(model.columns, columns, (i) => `Column ${i + 1}`),
  cells: Array.from({ length: rows }, (_, r) => Array.from({ length: columns }, (__, c) => model.cells[r]?.[c] ?? "")),
});

/** Gives a tree more or fewer stages. A new one has the same outcomes as the first. */
export function withDepth(branches: readonly Branch[], depth: number, first = branches): Branch[] {
  if (depth === 0) return [];
  const here = branches.length > 0 ? branches : first;
  return here.map((branch) => ({ ...branch, next: withDepth(branch.next, depth - 1, first) }));
}
/** Gives every split of a tree this many branches. */
export function withWays(branches: readonly Branch[], ways: number): Branch[] {
  if (branches.length === 0) return [];
  return resized(branches, ways, (i) => ({ text: treeOf(1, i + 1)[i]!.text, chance: "", next: branches[0]!.next })).map((branch) => ({ ...branch, next: withWays(branch.next, ways) }));
}
