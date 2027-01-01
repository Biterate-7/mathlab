import { countOf } from "@/lib/diagram/describe";
import type { Diagram } from "@/lib/diagram/model";
import { COLOR_NAMES } from "@/lib/grapher/project/colors";
import type { Item } from "@/lib/grapher/project/model";
import { blockLabel } from "@/lib/notebook/block-definitions";
import { figureLabel } from "@/lib/notebook/figure-definitions";
import type { Figure } from "@/lib/notebook/figures";
import { UNTITLED_PAGE, type Block, type BlockContent, type Page } from "@/lib/notebook/model";
import { same, type ChangeCounts, type Contents } from "./model";

/** What differs between two versions of a notebook. Pure, and independent of where they came from. */
export interface BlockChange {
  id: string;
  change: "added" | "removed" | "changed" | "moved";
  before: Block | null;
  after: Block | null;
  /** Sentences with maths between $ signs. */
  details: string[];
}
export interface PageChange {
  id: string;
  title: string;
  change: "added" | "removed" | "changed";
  details: string[];
  blocks: BlockChange[];
}
export interface Diff {
  notebook: string[];
  pages: PageChange[];
  counts: ChangeCounts;
}

export const isUnchanged = (diff: Diff): boolean => diff.notebook.length === 0 && diff.pages.length === 0;

const quoted = (text: string, empty: string) => (text ? `“${text}”` : empty);
const renamed = (before: string, after: string, empty: string) => (before === after ? [] : [`Renamed from ${quoted(before, empty)} to ${quoted(after, empty)}.`]);

export function diffContents(before: Contents, after: Contents): Diff {
  const counts: ChangeCounts = { added: 0, removed: 0, changed: 0, moved: 0 };
  const old = new Map(before.pages.map((p) => [p.page.id, p]));
  const current = new Map(after.pages.map((p) => [p.page.id, p]));
  // A block is looked for in the whole notebook, so one that changes page has moved.
  const oldBlocks = new Map(before.pages.flatMap((p) => p.blocks.map((b) => [b.id, b] as const)));
  const newBlocks = new Map(after.pages.flatMap((p) => p.blocks.map((b) => [b.id, b] as const)));
  const titles = new Map([...before.pages, ...after.pages].map(({ page }) => [page.id, page.title || UNTITLED_PAGE]));

  const pages: PageChange[] = [];
  const pagesMoved = outOfPlace(before.pages.map((p) => p.page.id), after.pages.map((p) => p.page.id));
  for (const { page, blocks } of after.pages) {
    const was = old.get(page.id);
    const moved = outOfPlace(was?.blocks.map((b) => b.id) ?? [], blocks.map((b) => b.id));
    const changes: BlockChange[] = [];
    for (const block of blocks) {
      const earlier = oldBlocks.get(block.id);
      if (!earlier) changes.push({ id: block.id, change: "added", before: null, after: block, details: [] });
      else {
        const details = blockDetails(earlier, block);
        const place = earlier.pageId !== block.pageId ? [`Moved here from “${titles.get(earlier.pageId) ?? UNTITLED_PAGE}”.`] : moved.has(block.id) ? ["Moved to another place on the page."] : [];
        if (details.length > 0) changes.push({ id: block.id, change: "changed", before: earlier, after: block, details: [...details, ...place] });
        else if (place.length > 0) changes.push({ id: block.id, change: "moved", before: earlier, after: block, details: place });
      }
    }
    for (const block of was?.blocks ?? []) if (!newBlocks.has(block.id)) changes.push({ id: block.id, change: "removed", before: block, after: null, details: [] });
    const details = was ? [...pageDetails(was.page, page), ...(pagesMoved.has(page.id) ? ["Moved to another place in the notebook."] : [])] : [];
    if (!was || details.length > 0 || changes.length > 0) {
      pages.push({ id: page.id, title: page.title || UNTITLED_PAGE, change: was ? "changed" : "added", details, blocks: changes });
    }
  }
  for (const { page, blocks } of before.pages) {
    if (current.has(page.id)) continue;
    pages.push({
      id: page.id, title: page.title || UNTITLED_PAGE, change: "removed", details: [],
      blocks: blocks.filter((b) => !newBlocks.has(b.id)).map((b) => ({ id: b.id, change: "removed", before: b, after: null, details: [] })),
    });
  }
  for (const page of pages) for (const { change } of page.blocks) counts[change] += 1;

  const [a, b] = [before.notebook, after.notebook];
  return {
    notebook: [
      ...renamed(a.title, b.title, "no title"),
      ...(a.description === b.description ? [] : ["The description was changed."]),
      ...(same(a.metadata, b.metadata) ? [] : ["The notebook’s details were changed."]),
    ],
    pages, counts,
  };
}

const pageDetails = (before: Page, after: Page): string[] => [
  ...renamed(before.title, after.title, "no title"),
  ...(before.description === after.description ? [] : ["The description was changed."]),
  ...(same(before.metadata, after.metadata) ? [] : ["The page’s details were changed."]),
];

/** The fewest items that have to move to turn one order into another. */
function outOfPlace(before: string[], after: string[]): Set<string> {
  const place = new Map(before.map((id, i) => [id, i]));
  const kept = after.filter((id) => place.has(id));
  // The longest run already in order stays, and the rest have moved.
  const best = kept.map((id, i) => ({ id, length: 1, from: -1, i }));
  for (let i = 0; i < kept.length; i += 1) {
    for (let j = 0; j < i; j += 1) {
      if (place.get(kept[j]!)! < place.get(kept[i]!)! && best[j]!.length + 1 > best[i]!.length) Object.assign(best[i]!, { length: best[j]!.length + 1, from: j });
    }
  }
  const stay = new Set<string>();
  let at = best.reduce((top, b, i) => (b.length > (best[top]?.length ?? 0) ? i : top), 0);
  while (best[at]) {
    stay.add(best[at]!.id);
    at = best[at]!.from;
  }
  return new Set(kept.filter((id) => !stay.has(id)));
}

// ----------------------------------------------------------------- blocks

const math = (latex: string) => (latex.trim() ? `$${latex}$` : "nothing");
const from = (what: string, a: string, b: string) => `${what} changed from ${a} to ${b}.`;

function blockDetails(before: Block, after: Block): string[] {
  const details: string[] = [];
  if (before.type !== after.type) details.push(from("Kind of block", blockLabel(before).toLowerCase(), blockLabel(after).toLowerCase()));
  else if (!same(before.content, after.content)) details.push(...contentDetails(before, after));
  if (!same(before.links, after.links)) details.push("Links to other blocks were changed.");
  if (details.length === 0 && !same(before.metadata, after.metadata)) details.push("The block’s details were changed.");
  return details;
}

function diagramDetails(before: Diagram, after: Diagram): string[] {
  const [a, b] = [countOf(before), countOf(after)];
  const counted = (n: number, name: string) => (n === 1 ? `one ${name}` : `${n} × ${name}`);
  const counts = [...new Set([...a.keys(), ...b.keys()])].flatMap((name) => {
    const by = (b.get(name) ?? 0) - (a.get(name) ?? 0);
    return by === 0 ? [] : [`${by > 0 ? "Added" : "Removed"} ${counted(Math.abs(by), name)}.`];
  });
  const isDrawnDifferently = !same(before.objects, after.objects) || !same(before.constraints, after.constraints);
  return [
    ...renamed(before.title, after.title, "no title"),
    ...(counts.length > 0 ? counts : isDrawnDifferently ? ["What is drawn was changed."] : []),
    ...(same(before.settings, after.settings) ? [] : ["Its grid, axes or units were changed."]),
    ...(same(before.view, after.view) && before.height === after.height ? [] : ["The part of it in view was changed."]),
  ];
}

function contentDetails(before: Block, after: Block): string[] {
  if (before.type === "graph" && after.type === "graph") return graphDetails(before.content, after.content);
  if (before.type === "visualisation" && after.type === "visualisation") {
    const [a, b] = [before.content, after.content];
    return [
      ...renamed(a.title, b.title, "no title"),
      ...figureDetails(a.figure, b.figure),
      ...(a.height === b.height ? [] : ["Its height was changed."]),
    ];
  }
  if (before.type === "diagram" && after.type === "diagram") return diagramDetails(before.content, after.content);
  if ((before.type === "equation" && after.type === "equation") || (before.type === "calculation" && after.type === "calculation")) {
    return [
      ...(before.content.latex === after.content.latex ? [] : [from("Expression", math(before.content.latex), math(after.content.latex))]),
      ...(before.type === "calculation" && after.type === "calculation" && before.content.angleUnit !== after.content.angleUnit ? [from("Angles", before.content.angleUnit, after.content.angleUnit)] : []),
    ];
  }
  if (before.type === "heading" && after.type === "heading") {
    return [
      ...(before.content.text === after.content.text ? [] : [from("Heading", quoted(before.content.text, "nothing"), quoted(after.content.text, "nothing"))]),
      ...(before.content.level === after.content.level ? [] : ["Its size was changed."]),
    ];
  }
  if (before.type === "note" && after.type === "note" && before.content.kind !== after.content.kind) {
    return [from("Kind of note", before.content.kind, after.content.kind), ...(same(before.content.doc, after.content.doc) ? [] : ["The text was changed."])];
  }
  return [after.type === "text" || after.type === "note" ? "The text was changed." : "The contents were changed."];
}

const KINDS: Record<Exclude<Item["type"], "expression">, string> = { table: "A table", note: "A note", folder: "A folder", image: "An image", study: "A construction", test: "A test" };
/** What a line of a graph goes by, at the start of a sentence. */
const lineOf = (item: Item): string => (item.type === "expression" ? (item.latex.trim() ? `Line ${math(item.latex)}` : "An empty line") : KINDS[item.type]);

function graphDetails(before: BlockContent<"graph">, after: BlockContent<"graph">): string[] {
  const details: string[] = [];
  const old = new Map(before.items.map((item) => [item.id, item]));
  const kept = new Set(after.items.map((item) => item.id));
  for (const item of after.items) {
    const was = old.get(item.id);
    if (!was || was.type !== item.type) {
      details.push(`${lineOf(item)} was added.`);
      continue;
    }
    if (same(was, item)) continue;
    const found = details.length;
    if (was.type === "expression" && item.type === "expression" && was.latex !== item.latex) details.push(from("Line", math(was.latex), math(item.latex)));
    if ("color" in was && "color" in item && was.color !== item.color) details.push(from(item.type === "expression" ? `Colour of ${math(item.latex)}` : "Colour of a construction", COLOR_NAMES[was.color].toLowerCase(), COLOR_NAMES[item.color].toLowerCase()));
    if ("isHidden" in was && "isHidden" in item && was.isHidden !== item.isHidden) details.push(`${lineOf(item)} was ${item.isHidden ? "hidden" : "shown"}.`);
    if (details.length === found) details.push(`${lineOf(item)} was changed.`);
  }
  for (const item of before.items) if (!kept.has(item.id)) details.push(`${lineOf(item)} was removed.`);
  if (before.title !== after.title) details.push(from("Name", quoted(before.title, "nothing"), quoted(after.title, "nothing")));
  if (!same(before.view, after.view) || !same(before.space, after.space)) details.push("The part of the graph shown was changed.");
  if (!same(before.settings, after.settings) || before.hasList !== after.hasList) details.push("Display settings were changed.");
  if (before.height !== after.height) details.push("Its size was changed.");
  return details.length > 0 ? details : ["The lines were put in another order."];
}

const SETTINGS: Record<string, string> = {
  term: "Term", expression: "Expression", index: "Index", from: "Lower limit", to: "Upper limit", infinite: "Goes on for ever", view: "View", shown: "Terms added", speed: "Speed",
  method: "Approximation", strips: "Number of strips", parameters: "Parameters", viewport: "Part of the plane shown", showGrid: "Grid", showAxes: "Axes",
  shape: "Shape", radius: "Radius", height: "Height", width: "Width", length: "Length", position: "Position", rotation: "Rotation", section: "Cross-section",
  camera: "Viewing angle", axis: "Axis", angle: "Angle turned", slice: "Slice", xRange: "Range of $x$", yRange: "Range of $y$",
};
const LATEX = new Set(["term", "expression", "index"]);

function figureDetails(before: Figure, after: Figure): string[] {
  if (before.kind !== after.kind) return [from("Visualisation", figureLabel(before.kind).toLowerCase(), figureLabel(after.kind).toLowerCase())];
  const [a, b] = [before, after] as unknown as Record<string, unknown>[];
  return Object.keys({ ...a, ...b }).filter((key) => !same(a![key], b![key])).map((key) => {
    const name = SETTINGS[key] ?? key;
    const [x, y] = [a![key], b![key]].map((value) => shown(key, value, after.kind));
    return x === undefined || y === undefined ? `${name} was changed.` : from(name, x, y);
  });
}

function shown(key: string, value: unknown, kind: Figure["kind"]): string | undefined {
  if (LATEX.has(key) || ((key === "from" || key === "to") && kind !== "summation")) return math(String(value));
  if (key === "parameters" && Array.isArray(value)) {
    const list = (value as { symbol: string; value: number }[]).map((p) => `$${p.symbol}=${p.value}$`);
    return list.length > 0 ? list.join(", ") : "none";
  }
  if (value === null) return { shown: "all", section: "none", slice: "none" }[key];
  if (typeof value === "boolean") return value ? "on" : "off";
  if (typeof value === "number") return String(Number(value.toPrecision(6)));
  if (typeof value === "string") return value;
  if (Array.isArray(value) && value.every((v) => typeof v === "number")) return `(${value.map((v) => Number((v as number).toPrecision(4))).join(", ")})`;
  return undefined;
}

/** “2 blocks added, 1 changed”, or null if nothing about the blocks changed. */
export function summarise({ added, removed, changed, moved }: ChangeCounts): string | null {
  const parts = ([[added, "added"], [changed, "changed"], [moved, "moved"], [removed, "removed"]] as const).filter(([n]) => n > 0);
  return parts.length === 0 ? null : parts.map(([n, what], i) => `${n}${i === 0 ? (n === 1 ? " block" : " blocks") : ""} ${what}`).join(", ");
}
