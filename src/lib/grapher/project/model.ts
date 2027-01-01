import { z } from "zod";
import { createId } from "@/lib/id";
import { CURVE_COLORS, LOOKS, type CurveColor, type Theme } from "./colors";

/**
 * A graph, as it is kept in its block of a page. Everything in it is what the
 * person wrote or chose. What it comes to is worked out again each time, so
 * there is nothing here that could fall out of step.
 */

const id = z.string().min(1).max(80);
const text = (max: number) => z.string().max(max);
const latex = text(100_000).catch("");
const color = z.enum(CURVE_COLORS).catch("blue");
const folder = id.nullable().catch(null);
const fields = z.record(z.string().max(20), text(400)).catch({});

export const styleSchema = z.object({
  line: z.enum(["solid", "dashed", "dotted"]).catch("solid"),
  width: z.number().min(0.5).max(12).catch(2.5),
  opacity: z.number().min(0).max(1).catch(1),
  /** How strongly areas are filled. */
  fill: z.number().min(0).max(1).catch(0.22),
  point: z.enum(["dot", "ring", "square", "cross", "diamond"]).catch("dot"),
  size: z.number().min(2).max(30).catch(9),
});
export type Style = z.infer<typeof styleSchema>;
export const DEFAULT_STYLE: Style = { line: "solid", width: 2.5, opacity: 1, fill: 0.22, point: "dot", size: 9 };
const style = styleSchema.catch(DEFAULT_STYLE);

export const motionSchema = z.object({
  /** Values per second, as a share of the way from one end to the other. 1 is ten seconds end to end. */
  speed: z.number().min(0.02).max(20).catch(1),
  mode: z.enum(["bounce", "loop", "once", "forever"]).catch("bounce"),
  isReversed: z.boolean().catch(false),
});
export type Motion = z.infer<typeof motionSchema>;
export const DEFAULT_MOTION: Motion = { speed: 1, mode: "bounce", isReversed: false };

const expressionSchema = z.object({
  type: z.literal("expression"), id, folder, latex, color, style,
  isHidden: z.boolean().catch(false),
  label: text(200).catch(""),
  hasLabel: z.boolean().catch(false),
  /** Where a letter starts and stops, and the ends and step of a slider. */
  fields,
  motion: motionSchema.catch(DEFAULT_MOTION),
  /** What clicking on it does, for example a → a + 1. */
  onClick: latex,
  /** Which way it runs, for a curve that is followed as a letter grows. */
  hasArrows: z.boolean().catch(false),
});
const columnSchema = z.object({ id, header: latex, cells: z.array(text(200).catch("")).max(10_000).catch([]), color, isHidden: z.boolean().catch(false), hasPoints: z.boolean().catch(true), hasLine: z.boolean().catch(false), style });
const tableSchema = z.object({ type: z.literal("table"), id, folder, columns: z.array(columnSchema).min(1).max(40), isHidden: z.boolean().catch(false), hasStatistics: z.boolean().catch(false) });
const noteSchema = z.object({ type: z.literal("note"), id, folder, text: text(20_000).catch("") });
const folderSchema = z.object({ type: z.literal("folder"), id, folder, title: text(200).catch(""), isOpen: z.boolean().catch(true), isHidden: z.boolean().catch(false) });
const imageSchema = z.object({
  type: z.literal("image"), id, folder, title: text(200).catch(""), isHidden: z.boolean().catch(false),
  /** The picture itself, shrunk before it is kept. Never an address: opening someone’s graph would then tell its owner. */
  source: z.string().max(6_000_000).regex(/^data:image\/(png|jpeg|webp);base64,/), opacity: z.number().min(0).max(1).catch(1), isBehind: z.boolean().catch(true),
  /** Its centre and size, which may use letters. */
  fields,
});
export const STUDY_KINDS = ["tangent", "normal", "derivative", "second", "area", "between", "sum", "limit", "accumulate", "length", "motion", "revolve", "slice", "meet"] as const;
const studySchema = z.object({
  type: z.literal("study"), id, folder, study: z.enum(STUDY_KINDS), of: text(80).catch(""), with: text(80).catch(""), option: text(20).catch(""), fields, color, isHidden: z.boolean().catch(false),
});
export const TEST_KINDS = ["mean-z", "mean-t", "means-z", "means-t", "paired-t", "proportion", "proportions", "fit", "independence"] as const;
const testSchema = z.object({
  type: z.literal("test"), id, folder, test: z.enum(TEST_KINDS), title: text(200).catch(""),
  /** From lists of data, or from their means and spreads. */
  source: z.enum(["data", "summary"]).catch("data"),
  tail: z.enum(["two", "less", "greater"]).catch("two"),
  fields, rows: z.array(z.array(text(40).catch("")).max(12)).max(12).catch([]),
  isOpen: z.boolean().catch(true),
});

export const itemSchema = z.discriminatedUnion("type", [expressionSchema, tableSchema, noteSchema, folderSchema, imageSchema, studySchema, testSchema]);
export type Item = z.infer<typeof itemSchema>;
export type ItemOf<T extends Item["type"]> = Extract<Item, { type: T }>;
export type Expression = ItemOf<"expression">;
export type TableItem = ItemOf<"table">;
export type Column = TableItem["columns"][number];
export type TestKind = (typeof TEST_KINDS)[number];

const span = z.tuple([z.number(), z.number()]).refine(([a, b]) => b > a && Number.isFinite(b - a));
export const viewSchema = z.object({ x: span, y: span });
export type View = z.infer<typeof viewSchema>;
export const DEFAULT_VIEW: View = { x: [-10, 10], y: [-7, 7] };

export const spaceSchema = z.object({
  /** Turned about the z-axis, and tilted from the ground, in radians. */
  turn: z.number().catch(-0.9), tilt: z.number().min(-1.57).max(1.57).catch(0.42), zoom: z.number().min(0.05).max(40).catch(1), pan: z.tuple([z.number(), z.number()]).catch([0, 0]),
  x: span.catch([-5, 5]), y: span.catch([-5, 5]), z: span.catch([-5, 5]),
  isFlat: z.boolean().catch(false),
});
export type SpaceView = z.infer<typeof spaceSchema>;
export const DEFAULT_SPACE: SpaceView = { turn: -0.9, tilt: 0.42, zoom: 1, pan: [0, 0], x: [-5, 5], y: [-5, 5], z: [-5, 5], isFlat: false };

export const settingsSchema = z.object({
  dimension: z.union([z.literal(2), z.literal(3)]).catch(2),
  isDegrees: z.boolean().catch(false),
  isComplex: z.boolean().catch(false),
  /** Its colours. */
  theme: z.enum(LOOKS).catch("app"),
  grid: z.enum(["none", "major", "all", "polar"]).catch("all"),
  hasAxes: z.boolean().catch(true),
  hasNumbers: z.boolean().catch(true),
  hasOrigin: z.boolean().catch(true),
  hasArrows: z.boolean().catch(false),
  /** Lines through the pointer, out to both axes. */
  hasCrosshair: z.boolean().catch(false),
  xLabel: text(60).catch(""), yLabel: text(60).catch(""), zLabel: text(60).catch(""),
  /** How far apart numbered lines are. Empty lets MathLab choose. May be written as π/2. */
  xStep: text(60).catch(""), yStep: text(60).catch(""),
  /** Finer lines between numbered ones. 0 lets MathLab choose. */
  divisions: z.number().int().min(0).max(20).catch(0),
  isPi: z.boolean().catch(false),
  /** Significant figures in coordinates and results. */
  precision: z.number().int().min(2).max(14).catch(6),
  textSize: z.number().min(0.75).max(2).catch(1),
  isLocked: z.boolean().catch(true),
});
export type GraphSettings = z.infer<typeof settingsSchema>;
/** As they are when something is drawn, by which time it is known which colours the app has. */
export type ShownSettings = GraphSettings & { theme: Theme };
export const DEFAULT_SETTINGS: GraphSettings = {
  dimension: 2, isDegrees: false, isComplex: false, theme: "app", grid: "all", hasAxes: true, hasNumbers: true, hasOrigin: true, hasArrows: false, hasCrosshair: false, xLabel: "", yLabel: "", zLabel: "", xStep: "", yStep: "", divisions: 0, isPi: false, precision: 6, textSize: 1, isLocked: true,
};

/** How tall the graph is on its page, in pixels. */
export const GRAPH_HEIGHT = { min: 240, max: 900, default: 400 };
const MOST_ITEMS = 2000;
const parts = {
  title: text(200).catch(""),
  view: viewSchema.catch(DEFAULT_VIEW), home: viewSchema.catch(DEFAULT_VIEW), space: spaceSchema.catch(DEFAULT_SPACE), settings: settingsSchema.catch(DEFAULT_SETTINGS),
  seed: z.number().int().catch(1),
  height: z.number().min(GRAPH_HEIGHT.min).max(GRAPH_HEIGHT.max).catch(GRAPH_HEIGHT.default),
  /** Whether its expressions are shown beside it. */
  hasList: z.boolean().catch(true),
};
/**
 * One line that can't be read makes the whole graph unreadable here. A page
 * then keeps what was stored as it is, where leaving the line out would lose
 * it the next time the graph is saved.
 */
export const graphSchema = z.object({ items: z.array(itemSchema).transform((items) => arranged(distinct(items))), ...parts });
export type Graph = z.infer<typeof graphSchema>;
export const UNTITLED_GRAPH = "Untitled graph";

/** No two items with the same id, whatever is in the file. */
function distinct(items: readonly Item[]): Item[] {
  const seen = new Set<string>();
  return items.map((item) => {
    let own = item.id;
    for (let k = 2; seen.has(own); k += 1) own = `${item.id}~${k}`;
    seen.add(own);
    return own === item.id ? item : { ...item, id: own };
  });
}

/**
 * How graphs are written in links and files. 1 is from when graphs were kept
 * apart from notebooks. Dark was then how they all began, so it doesn't count
 * as having been chosen.
 */
export const GRAPH_VERSION = 2;
const carriedSchema = z.object({ version: z.union([z.literal(1), z.literal(GRAPH_VERSION)]), items: z.array(z.unknown()).max(MOST_ITEMS), ...parts });
/** Reads a graph from a link or a file. Damaged lines are left out and counted, rather than losing all the others. */
export function readGraph(raw: unknown): { graph: Graph; skipped: number } | null {
  const found = carriedSchema.safeParse(raw);
  if (!found.success) return null;
  const { version, items: all, settings, ...rest } = found.data;
  const items = all.flatMap((one) => itemSchema.safeParse(one).data ?? []);
  const theme = version === 1 && settings.theme === "dark" ? DEFAULT_SETTINGS.theme : settings.theme;
  return { graph: { ...rest, settings: { ...settings, theme }, items: arranged(distinct(items)) }, skipped: all.length - items.length };
}

// ------------------------------------------------------------ new things

/** The first of the colours that have been used least. An empty line that is about to be replaced doesn’t count. */
export const nextColor = (items: readonly Item[], replaced: string | null = null): CurveColor => {
  const used = items.filter((item) => item.id !== replaced || item.type !== "expression" || item.latex.trim() !== "").flatMap((item) => (item.type === "expression" || item.type === "study" ? [item.color] : item.type === "table" ? item.columns.slice(1).map((c) => c.color) : []));
  const times = (color: CurveColor) => used.filter((c) => c === color).length;
  const choices = CURVE_COLORS.filter((c) => c !== "graphite");
  return choices.reduce((best, color) => (times(color) < times(best) ? color : best));
};
export const newExpression = (given: Partial<Expression> = {}): Expression => ({
  type: "expression", id: createId("gi"), folder: null, latex: "", color: "blue", style: DEFAULT_STYLE, isHidden: false, label: "", hasLabel: false, fields: {}, motion: DEFAULT_MOTION, onClick: "", hasArrows: false, ...given,
});
export const newColumn = (given: Partial<Column> = {}): Column => ({ id: createId("gi"), header: "", cells: [], color: "blue", isHidden: false, hasPoints: true, hasLine: false, style: DEFAULT_STYLE, ...given });

export const newGraph = (given: Partial<Graph> = {}): Graph => ({
  title: "", items: [newExpression()], view: DEFAULT_VIEW, home: DEFAULT_VIEW, space: DEFAULT_SPACE, settings: DEFAULT_SETTINGS, seed: 1, height: GRAPH_HEIGHT.default, hasList: true, ...given,
});
/** Copies of items under ids of their own. What refers to another of them refers to its copy. */
export function copiesOf(items: readonly Item[]): Item[] {
  const ids = new Map<string, string>();
  for (const item of items) {
    ids.set(item.id, createId("gi"));
    if (item.type === "table") for (const column of item.columns) ids.set(column.id, createId("gi"));
  }
  const now = (id: string) => ids.get(id) ?? id;
  return items.map((item): Item => {
    const own = { ...item, id: now(item.id), folder: item.folder && now(item.folder) };
    if (own.type === "table") return { ...own, columns: own.columns.map((column) => ({ ...column, id: now(column.id) })) };
    return own.type === "study" ? { ...own, of: now(own.of), with: now(own.with) } : own;
  });
}

// ------------------------------------------------------------ arrangement

const MOST_NESTED = 4;
/** Every item straight after the folder it is in, with folders that no longer exist forgotten. */
export function arranged(items: readonly Item[]): Item[] {
  const folders = new Map(items.filter((i) => i.type === "folder").map((i) => [i.id, i]));
  const isInside = (item: Item): boolean => {
    let [at, steps]: [string | null, number] = [item.folder, 0];
    while (at !== null) {
      const next = folders.get(at);
      if (!next || next.id === item.id || steps > MOST_NESTED) return false;
      at = next.folder;
      steps += 1;
    }
    return true;
  };
  const sound = items.map((item) => (item.folder === null || isInside(item) ? item : { ...item, folder: null }));
  const inside = new Map<string | null, Item[]>();
  for (const item of sound) {
    const list = inside.get(item.folder);
    if (list) list.push(item);
    else inside.set(item.folder, [item]);
  }
  const out: Item[] = [];
  const put = (list: readonly Item[] | undefined): void => {
    for (const item of list ?? []) {
      out.push(item);
      if (item.type === "folder") put(inside.get(item.id));
    }
  };
  put(inside.get(null));
  return out;
}

/** An item and everything inside it. */
export function withContents(items: readonly Item[], id: string): Item[] {
  const chosen = new Set([id]);
  for (const item of items) if (item.folder !== null && chosen.has(item.folder)) chosen.add(item.id);
  return items.filter((item) => chosen.has(item.id));
}
export function depthOf(items: readonly Item[], item: Item): number {
  let depth = 0;
  let at = item.folder;
  while (at !== null && depth < 10) {
    depth += 1;
    at = items.find((i) => i.id === at)?.folder ?? null;
  }
  return depth;
}
/** Whether something is out of sight, either by itself or with the folder it is in. */
export function isConcealed(items: readonly Item[], item: Item): boolean {
  if ("isHidden" in item && item.isHidden) return true;
  const parent = item.folder === null ? null : items.find((i) => i.id === item.folder);
  return parent ? isConcealed(items, parent) : false;
}
/** Whether its row is folded away inside a closed folder. */
export function isFolded(items: readonly Item[], item: Item): boolean {
  const parent = item.folder === null ? null : items.find((i) => i.id === item.folder);
  return parent?.type === "folder" ? !parent.isOpen || isFolded(items, parent) : false;
}
