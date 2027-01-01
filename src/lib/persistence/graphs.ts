import { z } from "zod";
import { DEFAULT_SETTINGS, newExpression, newGraph, readGraph, type Graph } from "@/lib/grapher/project/model";
import { createId } from "@/lib/id";
import { createBlock, createNotebook, createPage } from "@/lib/notebook/factory";
import { DEFAULT_SETTINGS as WORKSPACE_SETTINGS, type Block, type Notebook, type Page } from "@/lib/notebook/model";

/**
 * The graph a block held up to version 3: curves, a viewport and five
 * settings. It is described here as it was, whatever graphs become later.
 */
const old = z.object({
  expressions: z.array(
    z.object({
      id: z.string().min(1),
      latex: z.string(),
      color: z.enum(["blue", "red", "green", "violet", "ochre", "graphite"]).catch("blue"),
      visible: z.boolean().catch(true),
      isMarked: z.boolean().optional().catch(undefined),
    }),
  ),
  viewport: z
    .object({ xMin: z.number(), xMax: z.number(), yMin: z.number(), yMax: z.number() })
    .refine((v) => v.xMin < v.xMax && v.yMin < v.yMax)
    .catch({ xMin: -10, xMax: 10, yMin: -6, yMax: 6 }),
  settings: z
    .object({ showGrid: z.boolean().catch(true), showAxes: z.boolean().catch(true), showLabels: z.boolean().catch(true), equalScale: z.boolean().catch(true), height: z.number().min(240).max(900).catch(380) })
    .catch({ showGrid: true, showAxes: true, showLabels: true, equalScale: true, height: 380 }),
});

/**
 * Turns such a graph into a whole one. A record is upgraded each time it is
 * read until something on it is changed, so the same one always has to give the
 * same graph: every line keeps its id. What isn't a graph is given back as it
 * is, and is then kept as a block that can't be read.
 */
export function graphFromVersion3(content: unknown): Graph | unknown {
  const read = old.safeParse(content);
  if (!read.success) return content;
  const { expressions, viewport, settings } = read.data;
  const view: Graph["view"] = { x: [viewport.xMin, viewport.xMax], y: [viewport.yMin, viewport.yMax] };
  return newGraph({
    items: expressions.map(({ id, latex, color, visible, isMarked }) =>
      newExpression({ id: id.slice(0, 80), latex, color: color === "red" ? "orange" : color, isHidden: !visible, hasLabel: isMarked ?? false }),
    ),
    view,
    home: view,
    settings: { ...DEFAULT_SETTINGS, grid: settings.showGrid ? "major" : "none", hasAxes: settings.showAxes, hasNumbers: settings.showLabels, isLocked: settings.equalScale },
    height: settings.height,
  });
}

// ------------------------------------------------ graphs of their own

/**
 * For a while graphs could also be made outside notebooks, and were kept in a
 * table of their own. Each of them becomes a page of one notebook.
 */
export const GRAPHS_NOTEBOOK_ID = "nb_graphs";
export const graphsNotebook = (): Notebook => ({ ...createNotebook("Graphs"), id: GRAPHS_NOTEBOOK_ID });

/** The page such a graph is on now. It is known from the graph alone, so that old links to it still lead somewhere. */
export const pageOfGraph = (graphId: string): string => `pg_${graphId}`;

/** Set on a graph that has been copied into a page but had lines that couldn't be read, and so is kept. */
const MOVED = "movedTo";
export const isMoved = (row: Record<string, unknown>): boolean => typeof row[MOVED] === "string";
export const markMoved = (row: Record<string, unknown>, blockId: string): Record<string, unknown> => ({ ...row, [MOVED]: blockId });

export interface AdoptedGraph {
  page: Page;
  block: Block;
  /** Whether every line of it could be read. */
  isWhole: boolean;
}
/** The page for a stored graph, or null if what is stored isn't a graph. `isNew` gives it a place of its own, when it has been moved before. */
export function adopted(row: Record<string, unknown>, isNew = false): AdoptedGraph | null {
  const read = readGraph(row);
  if (!read || typeof row.id !== "string") return null;
  const key = isNew ? createId("gr") : row.id;
  const time = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : Date.now());
  const dates = { createdAt: time(row.createdAt), updatedAt: time(row.updatedAt) };
  const { graph } = read;
  const page: Page = { ...createPage(GRAPHS_NOTEBOOK_ID, graph.title), ...dates, id: pageOfGraph(key) };
  const block: Block = { ...createBlock(page.id, { type: "graph", content: graph }, WORKSPACE_SETTINGS), ...dates, id: `blk_${key}` };
  return { page: { ...page, blockIds: [block.id] }, block, isWhole: read.skipped === 0 };
}
