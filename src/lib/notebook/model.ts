import { z } from "zod";
import { exportSettingsSchema } from "@/lib/document/options";
import { visualisationSchema } from "./figures";
import { DEFAULT_VIEWPORT, viewportSchema } from "./viewport";

export { DEFAULT_VIEWPORT, viewportSchema, type Viewport } from "./viewport";

/**
 * The notebook data model.
 *
 * Schemas are the single source of truth: TypeScript types are inferred from
 * them and the persistence layer validates stored data against them. Nothing
 * here depends on React, the DOM or any rendering library.
 */

/**
 * Version stamped on every stored record. Bump alongside a migration.
 * 2 added visualisation blocks and the "visualises" link.
 */
export const RECORD_VERSION = 2;

const id = z.string().min(1);
const timestamp = z.number().finite().nonnegative();
const metadata = z.record(z.string(), z.unknown());

// ---------------------------------------------------------------- content

/** ProseMirror document JSON. Its inner structure is owned by the text editor. */
export const richTextSchema = z.looseObject({
  type: z.literal("doc"),
  content: z.array(z.looseObject({ type: z.string() })).optional(),
});
export type RichText = z.infer<typeof richTextSchema>;

export const angleUnitSchema = z.enum(["radians", "degrees"]);
export type AngleUnit = z.infer<typeof angleUnitSchema>;

export const noteKindSchema = z.enum([
  "explanation",
  "definition",
  "theorem",
  "proof",
  "example",
  "remark",
]);
export type NoteKind = z.infer<typeof noteKindSchema>;

export const graphColorSchema = z.enum(["blue", "red", "green", "violet", "ochre", "graphite"]);
export type GraphColor = z.infer<typeof graphColorSchema>;

export const graphExpressionSchema = z.object({
  id,
  latex: z.string(),
  color: graphColorSchema.catch("blue"),
  visible: z.boolean().catch(true),
});
export type GraphExpression = z.infer<typeof graphExpressionSchema>;

export const GRAPH_HEIGHT = { min: 240, max: 900, default: 380 };
export const DEFAULT_GRAPH_SETTINGS = {
  showGrid: true,
  showAxes: true,
  showLabels: true,
  equalScale: true,
  height: GRAPH_HEIGHT.default,
};
export const graphSettingsSchema = z.object({
  showGrid: z.boolean().catch(true),
  showAxes: z.boolean().catch(true),
  showLabels: z.boolean().catch(true),
  /** One unit is the same length on both axes, so circles look round. */
  equalScale: z.boolean().catch(true),
  height: z.number().min(GRAPH_HEIGHT.min).max(GRAPH_HEIGHT.max).catch(GRAPH_HEIGHT.default),
});
export type GraphSettings = z.infer<typeof graphSettingsSchema>;

/**
 * Content per block type. To add a block type, add its schema here, describe
 * it in `block-definitions.ts`, and register its view in
 * `components/blocks/registry.tsx`.
 */
export const blockContentSchemas = {
  text: z.object({ doc: richTextSchema }),
  heading: z.object({
    text: z.string(),
    level: z.union([z.literal(1), z.literal(2), z.literal(3)]).catch(2),
  }),
  equation: z.object({ latex: z.string() }),
  calculation: z.object({ latex: z.string(), angleUnit: angleUnitSchema.catch("radians") }),
  graph: z.object({
    expressions: z.array(graphExpressionSchema),
    viewport: viewportSchema.catch(DEFAULT_VIEWPORT),
    settings: graphSettingsSchema.catch(DEFAULT_GRAPH_SETTINGS),
  }),
  note: z.object({ kind: noteKindSchema.catch("explanation"), doc: richTextSchema }),
  /** Values worked out by a command. Headings and cells are LaTeX. */
  table: z.object({ columns: z.array(z.string()).min(1), rows: z.array(z.array(z.string())) }),
  visualisation: visualisationSchema,
} as const;

export type BlockType = keyof typeof blockContentSchemas;
export type BlockContent<T extends BlockType = BlockType> = z.infer<(typeof blockContentSchemas)[T]>;

export const BLOCK_TYPES = Object.keys(blockContentSchemas) as BlockType[];
/** Types a person can add by hand. Tables only come from commands. */
export const INSERTABLE_TYPES = BLOCK_TYPES.filter((type) => type !== "table");
export const isBlockType = (value: unknown): value is BlockType =>
  typeof value === "string" && Object.hasOwn(blockContentSchemas, value);

// ----------------------------------------------------------------- blocks

/**
 * A typed reference from one block to another, e.g. a graph that was made
 * from an equation. Targets may have been deleted; readers must tolerate that.
 */
export const blockLinkSchema = z.object({
  relation: z.enum(["graphs", "derived-from", "explains", "visualises"]),
  blockId: id,
});
export type BlockLink = z.infer<typeof blockLinkSchema>;

export const blockBaseSchema = z.object({
  id,
  pageId: id,
  links: z.array(blockLinkSchema).catch([]),
  metadata: metadata.catch({}),
  createdAt: timestamp.catch(0),
  updatedAt: timestamp.catch(0),
});
type BlockBase = z.infer<typeof blockBaseSchema>;

export type BlockOf<T extends BlockType> = BlockBase & { type: T; content: BlockContent<T> };

/**
 * A stored block this version cannot interpret: damaged, or written by a newer
 * version. The original record is carried along untouched so it is never lost.
 */
export type UnreadableBlock = BlockBase & {
  type: "unreadable";
  content: { reason: string; record: Record<string, unknown> };
};

export type Block = { [T in BlockType]: BlockOf<T> }[BlockType] | UnreadableBlock;

// -------------------------------------------------------- pages, notebooks

export const pageSchema = z.object({
  id,
  notebookId: id,
  title: z.string().catch(""),
  description: z.string().catch(""),
  /** Order of blocks. Position is derived from here, never stored on a block. */
  blockIds: z.array(id).catch([]),
  metadata: metadata.catch({}),
  createdAt: timestamp.catch(0),
  updatedAt: timestamp.catch(0),
});
export type Page = z.infer<typeof pageSchema>;

export const notebookSchema = z.object({
  id,
  title: z.string().catch(""),
  description: z.string().catch(""),
  pageIds: z.array(id).catch([]),
  metadata: metadata.catch({}),
  createdAt: timestamp.catch(0),
  updatedAt: timestamp.catch(0),
});
export type Notebook = z.infer<typeof notebookSchema>;

// --------------------------------------------------------------- settings

export const settingsSchema = z.object({
  /** The line for typing and speaking. The key is from when it was only for commands. */
  showCommandBar: z.boolean().catch(true),
  /** Whether what was said clearly goes on the page without being accepted first. */
  autoInsert: z.boolean().catch(false),
  /** Who turns speech into text. Null until the person has chosen. */
  speechProvider: z.enum(["device", "browser"]).nullable().catch(null),
  defaultAngleUnit: angleUnitSchema.catch("radians"),
  sidebarCollapsed: z.boolean().catch(false),
  /** How a PDF was last exported. */
  pdf: exportSettingsSchema.catch(() => exportSettingsSchema.parse({})),
  lastNotebookId: z.string().nullable().catch(null),
  lastPageByNotebook: z.record(z.string(), z.string()).catch({}),
});
export type Settings = z.infer<typeof settingsSchema>;
export const DEFAULT_SETTINGS: Settings = settingsSchema.parse({});

export const UNTITLED_NOTEBOOK = "Untitled notebook";
export const UNTITLED_PAGE = "Untitled page";
