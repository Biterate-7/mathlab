import { z } from "zod";
import { viewportSchema } from "./viewport";

/**
 * What a visualisation block holds: a mathematical object and how it is being
 * looked at. Never pixels. Everything drawn, and every value shown, is worked
 * out again from this, so a figure is the same after a reload, in an earlier
 * version, and in an exported document.
 *
 * To add a kind of figure, add its schema here, describe it in
 * `figure-definitions.ts`, and register its view in
 * `components/visualisation/registry.tsx`.
 */
const finite = z.number().finite();
const letter = z.string().regex(/^[a-zA-Z]$/);

/** A letter in an expression with a value that can be varied. */
export const parameterSchema = z
  .object({ symbol: letter, value: finite, min: finite, max: finite })
  .refine((p) => p.min < p.max, "Minimum must be below maximum");
export type Parameter = z.infer<typeof parameterSchema>;
const parameters = z.array(parameterSchema).max(6).catch([]);

// -------------------------------------------------------------- summation

/** More terms than this can't be told apart on screen. */
export const MOST_TERMS = 200;
export const SPEED = { min: 0.5, max: 20, default: 2 };

export const summationSchema = z
  .object({
    kind: z.literal("summation"),
    /** The term, as LaTeX in the index. */
    term: z.string(),
    index: letter.catch("k"),
    from: z.int().min(-10_000).max(10_000),
    /** The last term. For an infinite series, the last term looked at. */
    to: z.int().min(-10_000).max(10_000),
    infinite: z.boolean().catch(false),
    view: z.enum(["terms", "partial-sums", "geometric"]).catch("terms"),
    /** How many terms have been added so far. Null for all of them. */
    shown: z.int().min(0).nullable().catch(null),
    /** Terms a second. */
    speed: finite.min(SPEED.min).max(SPEED.max).catch(SPEED.default),
  })
  .refine((s) => s.to >= s.from && s.to - s.from < MOST_TERMS, `A sum shows between 1 and ${MOST_TERMS} terms`);
export type Summation = z.infer<typeof summationSchema>;

// ------------------------------------------------------------------- area

export const MOST_STRIPS = 1000;
export const areaMethodSchema = z.enum(["none", "left", "right", "midpoint", "trapezium"]);
export type AreaMethod = z.infer<typeof areaMethodSchema>;

export const areaSchema = z.object({
  kind: z.literal("area"),
  expression: z.string(),
  /** Limits are LaTeX, so that π stays exact. */
  from: z.string(),
  to: z.string(),
  method: areaMethodSchema.catch("none"),
  strips: z.int().min(1).max(MOST_STRIPS).catch(8),
  parameters,
  /** Null to fit the region. */
  viewport: viewportSchema.nullable().catch(null),
  showGrid: z.boolean().catch(true),
});
export type Area = z.infer<typeof areaSchema>;

// ------------------------------------------------------------ three dimensions

const vector = z.tuple([finite, finite, finite]);
export type Vector = z.infer<typeof vector>;

/** Where the scene is seen from, in degrees about the vertical and above the ground. */
export const cameraSchema = z.object({ azimuth: finite, elevation: finite.min(-90).max(90), distance: finite.positive(), target: vector });
export type Camera = z.infer<typeof cameraSchema>;

const scene = {
  /** Null for the usual view, at a distance that shows everything. */
  camera: cameraSchema.nullable().catch(null),
  showAxes: z.boolean().catch(true),
  showGrid: z.boolean().catch(true),
  showEdges: z.boolean().catch(false),
};

/** Where an object lies, and how it is turned from the way its own equation describes it: a quaternion, [x, y, z, w]. */
export const placementSchema = z.object({
  position: vector,
  turn: z.tuple([finite, finite, finite, finite]).refine((q) => Math.abs(Math.hypot(...q) - 1) < 1e-3, "A turn has length 1"),
});
export type Placement = z.infer<typeof placementSchema>;
/** Null for an object that lies where its equation says. A solid has a position and angles of its own instead. */
const placement = placementSchema.nullable().catch(null);

export const SHAPES = ["cube", "cuboid", "sphere", "cylinder", "cone", "plane"] as const;
export type Shape = (typeof SHAPES)[number];
export const SIZE = { min: 0.01, max: 1000 };
const size = finite.min(SIZE.min).max(SIZE.max);

export const solidSchema = z.object({
  kind: z.literal("solid"),
  shape: z.enum(SHAPES),
  /** Each shape uses some of these. The rest are kept for when the shape changes. */
  radius: size.catch(2),
  height: size.catch(4),
  width: size.catch(3),
  length: size.catch(3),
  position: vector.catch([0, 0, 0]),
  /** Degrees about the x, y and z axes, applied in that order. */
  rotation: vector.catch([0, 0, 0]),
  /** A cut across the solid at this height above its base, or null for none. */
  section: finite.nullable().catch(null),
  ...scene,
});
export type Solid = z.infer<typeof solidSchema>;

export const revolutionSchema = z.object({
  kind: z.literal("revolution"),
  expression: z.string(),
  from: z.string(),
  to: z.string(),
  axis: z.enum(["x", "y"]).catch("x"),
  /** Degrees turned so far. */
  angle: finite.min(0).max(360).catch(360),
  /** Where the solid is sliced, from 0 at the lower limit to 1 at the upper. Null for no slice. */
  slice: finite.min(0).max(1).nullable().catch(0.5),
  parameters,
  placement,
  ...scene,
});
export type Revolution = z.infer<typeof revolutionSchema>;

const range = z.tuple([finite, finite]).refine(([a, b]) => a < b, "Minimum must be below maximum");
export const surfaceSchema = z.object({
  kind: z.literal("surface"),
  expression: z.string(),
  xRange: range.catch([-3, 3]),
  yRange: range.catch([-3, 3]),
  parameters,
  /** A flat cut across the surface where x, y or the height has this value, or null for none. */
  slice: z.object({ axis: z.enum(["x", "y", "z"]), at: finite }).nullable().catch(null),
  placement,
  ...scene,
});
export type Surface = z.infer<typeof surfaceSchema>;

export const MOST_PATHS = 6;
/** A shape made from paths, as when it has been drawn: nothing else of it is kept. */
export const formSchema = z.object({
  kind: z.literal("form"),
  /** What is made of the paths. */
  made: z.enum(["curve", "tube", "extrude", "revolve", "blend"]),
  /** LaTeX such as (cos t, sin t), 0 ≤ t ≤ 2π. Only a blend has more than one. */
  paths: z.array(z.string()).min(1).max(MOST_PATHS),
  height: size.catch(2),
  /** Of a tube. */
  radius: size.catch(0.2),
  axis: z.enum(["x", "y"]).catch("y"),
  /** Degrees a profile is turned through. */
  angle: finite.min(0).max(360).catch(360),
  placement,
  ...scene,
});
export type Form = z.infer<typeof formSchema>;

// -------------------------------------------------------------------- all

export const figureSchemas = {
  summation: summationSchema,
  area: areaSchema,
  solid: solidSchema,
  revolution: revolutionSchema,
  surface: surfaceSchema,
  form: formSchema,
} as const;
export type FigureKind = keyof typeof figureSchemas;
export const FIGURE_KINDS = Object.keys(figureSchemas) as FigureKind[];
export type FigureOf<K extends FigureKind> = z.infer<(typeof figureSchemas)[K]>;

export const figureSchema = z.discriminatedUnion("kind", [summationSchema, areaSchema, solidSchema, revolutionSchema, surfaceSchema, formSchema]);
export type Figure = z.infer<typeof figureSchema>;

export const FIGURE_HEIGHT = { min: 220, max: 900, default: 340 };
export const visualisationSchema = z.object({
  title: z.string().catch(""),
  height: finite.min(FIGURE_HEIGHT.min).max(FIGURE_HEIGHT.max).catch(FIGURE_HEIGHT.default),
  figure: figureSchema,
});
export type Visualisation = z.infer<typeof visualisationSchema>;
