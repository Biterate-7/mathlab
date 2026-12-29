import { z } from "zod";
import { graphColorSchema } from "@/lib/notebook/colors";

/**
 * What a diagram is made of. Nothing in it is a picture: every shape is kept as
 * the points, lengths and relations it stands on, and the drawing, the
 * measurements, the tools and the written instructions all work on that.
 */

const number = z.number().finite();
const id = z.string().min(1);
/** An object, as "n4", or one side of a shape, as "n4#0" for the side after its first corner. */
const ref = z.string().min(1);
const pair = z.tuple([id, id]);
const three = z.tuple([id, id, id]);

export const STROKE_WIDTHS = [1, 1.8, 3, 5] as const;
export const PATTERNS = ["solid", "lines", "cross", "dots"] as const;
export type Pattern = (typeof PATTERNS)[number];

const styleSchema = z.object({
  color: graphColorSchema.optional().catch(undefined),
  width: number.min(0.5).max(12).optional().catch(undefined),
  isDashed: z.boolean().optional().catch(undefined),
  fill: graphColorSchema.optional().catch(undefined),
  opacity: number.min(0.05).max(1).optional().catch(undefined),
  pattern: z.enum(PATTERNS).optional().catch(undefined),
});
export type Style = z.infer<typeof styleSchema>;

/**
 * What is written beside one part of an object: "length", "side:0", "angle:2",
 * "area", "name". The value is always worked out from the shape as it is, and
 * the text is the person's own, such as x.
 */
const labelSchema = z.object({
  hasValue: z.boolean().catch(false),
  text: z.string().max(200).catch(""),
  /** How far it was moved from its usual place, in pixels. */
  dx: number.catch(0),
  dy: number.catch(0),
});
export type Label = z.infer<typeof labelSchema>;

const common = {
  id,
  name: z.string().max(24).catch(""),
  isLocked: z.boolean().optional().catch(undefined),
  /** Not drawn, though what is built on it stays where it was. */
  isHidden: z.boolean().optional().catch(undefined),
  /** Objects with the same group are chosen and moved together. */
  group: z.string().optional().catch(undefined),
  style: styleSchema.optional().catch(undefined),
  labels: z.record(z.string(), labelSchema).catch({}),
};

// ----------------------------------------------------------------- points

export const CENTRES = ["centre", "centroid", "circumcentre", "incentre", "orthocentre"] as const;
export type CentreKind = (typeof CENTRES)[number];

/** Where a point is. All but the first follow from other objects, and move with them. */
const placeSchema = z.discriminatedUnion("by", [
  z.object({ by: z.literal("free"), x: number, y: number }),
  z.object({ by: z.literal("midpoint"), of: pair }),
  /** Where two lines or curves cross. `n` counts the crossings along the first. */
  z.object({ by: z.literal("meet"), of: z.tuple([ref, ref]), n: z.number().int().min(0) }),
  /** Somewhere on a line or curve: `t` runs from 0 to 1 along a line, and is an angle on a circle. */
  z.object({ by: z.literal("on"), of: ref, t: number }),
  z.object({ by: z.literal("foot"), from: id, to: ref }),
  /** A corner of a shape that has no points of its own, such as a reflection. */
  z.object({ by: z.literal("corner"), of: id, n: z.number().int().min(0) }),
  z.object({ by: z.literal("centre"), of: id, which: z.enum(CENTRES) }),
]);
export type Place = z.infer<typeof placeSchema>;

const pointSchema = z.object({
  ...common,
  kind: z.literal("point"),
  at: placeSchema,
  /** Drawn even while its shape isn't chosen. */
  isDot: z.boolean().catch(true),
});

// ------------------------------------------------------- lines and curves

const EXTENTS = ["segment", "ray", "line", "vector"] as const;
export type Extent = (typeof EXTENTS)[number];

const courseSchema = z.discriminatedUnion("by", [
  z.object({ by: z.literal("points"), of: pair }),
  z.object({ by: z.literal("parallel"), point: id, to: ref }),
  z.object({ by: z.literal("perpendicular"), point: id, to: ref }),
  /** Halves the angle at the second point. */
  z.object({ by: z.literal("bisector"), of: three }),
  z.object({ by: z.literal("perpendicular-bisector"), of: pair }),
  z.object({ by: z.literal("tangent"), point: id, to: id, n: z.number().int().min(0).max(1) }),
]);

const lineSchema = z.object({ ...common, kind: z.literal("line"), extent: z.enum(EXTENTS), course: courseSchema });

const radiusSchema = z.discriminatedUnion("by", [
  z.object({ by: z.literal("length"), value: number.positive() }),
  z.object({ by: z.literal("point"), id }),
  /** As far as a line, which it then touches. */
  z.object({ by: z.literal("touching"), to: ref }),
]);
export type Radius = z.infer<typeof radiusSchema>;

const circleSchema = z.object({ ...common, kind: z.literal("circle"), centre: id, radius: radiusSchema });
const ellipseSchema = z.object({ ...common, kind: z.literal("ellipse"), centre: id, rx: number.positive(), ry: number.positive(), tilt: number });
/** Anticlockwise about the first point, from the second round to the third. */
const arcSchema = z.object({ ...common, kind: z.literal("arc"), form: z.enum(["arc", "sector", "segment"]), of: three });
const polygonSchema = z.object({ ...common, kind: z.literal("polygon"), points: z.array(id).min(3).max(60) });
/** The angle at the second point, measured on the side below 180° unless it is reflex. */
const angleSchema = z.object({ ...common, kind: z.literal("angle"), of: three, isReflex: z.boolean().catch(false) });
/** A graph. `json` is what the maths engine read the LaTeX as. */
const curveSchema = z.object({ ...common, kind: z.literal("curve"), latex: z.string(), json: z.unknown() });
/** Drawn by hand, and left as it was: x, y and how hard the pen was pressed, from 0 to 1. */
const strokeSchema = z.object({ ...common, kind: z.literal("stroke"), dots: z.array(z.tuple([number, number, number])).min(1) });
const textSchema = z.object({ ...common, kind: z.literal("text"), x: number, y: number, text: z.string().max(2000), size: number.min(8).max(72).catch(16) });

// ------------------------------------------------- regions and partitions

/** The part of the plane inside some shapes and outside others. */
const regionSchema = z.object({ ...common, kind: z.literal("region"), inside: z.array(id).min(1), outside: z.array(id) });

const partSchema = z.discriminatedUnion("by", [
  z.object({ by: z.literal("grid"), columns: z.number().int().min(1).max(100), rows: z.number().int().min(1).max(100) }),
  z.object({ by: z.literal("sectors"), parts: z.number().int().min(2).max(120) }),
  /** From one corner to all the others. */
  z.object({ by: z.literal("triangles") }),
  /** Strips of the same area, across any shape. */
  z.object({ by: z.literal("strips"), parts: z.number().int().min(2).max(60) }),
  z.object({ by: z.literal("cuts"), lines: z.array(ref).min(1).max(8) }),
]);
export type Division = z.infer<typeof partSchema>;
const partitionSchema = z.object({ ...common, kind: z.literal("partition"), of: id, division: partSchema, shaded: z.array(z.number().int().min(0)) });

// -------------------------------------------------------- transformations

const moveSchema = z.discriminatedUnion("by", [
  z.object({ by: z.literal("translate"), x: number, y: number }),
  /** Degrees anticlockwise. A centre of null is the origin. */
  z.object({ by: z.literal("rotate"), centre: id.nullable(), degrees: number }),
  z.object({ by: z.literal("reflect"), line: z.union([z.enum(["x-axis", "y-axis", "y=x", "y=-x"]), ref]) }),
  z.object({ by: z.literal("enlarge"), centre: id.nullable(), factor: number.refine((k) => k !== 0) }),
]);
export type Move = z.infer<typeof moveSchema>;
/** Where another object goes under a transformation. It follows that object. A second image of the same thing has `primes` of 2, so that its corners are A″B″C″. */
const imageSchema = z.object({ ...common, kind: z.literal("image"), of: id, move: moveSchema, hasWorking: z.boolean().catch(false), primes: z.number().int().min(1).max(9).catch(1) });

// ----------------------------------------------------------------- models

const box = { x: number, y: number, width: number.positive(), height: number.positive() };
const words = z.string().max(120);

const barsSchema = z.object({
  ...common, ...box,
  kind: z.literal("bars"),
  /** The left end is shared, so that lengths can be compared. `size` is in the same units for all rows. */
  rows: z.array(z.object({
    label: words.catch(""),
    parts: z.array(z.object({ size: number.positive(), text: words.catch(""), isShaded: z.boolean().catch(false), color: graphColorSchema.optional().catch(undefined) })).min(1).max(100),
  })).min(1).max(12),
  /** What is written under or over the bars: nothing, each row's total, or a scale from 0 to 100%. */
  shows: z.enum(["nothing", "totals", "percent"]).catch("nothing"),
});
export type Bars = z.infer<typeof barsSchema>;

const edgeSchema = z.object({ size: number.positive(), text: words.catch(""), isShaded: z.boolean().catch(false) });
const areaSchema = z.object({
  ...common, ...box,
  kind: z.literal("area-model"),
  columns: z.array(edgeSchema).min(1).max(24),
  rows: z.array(edgeSchema).min(1).max(24),
  /** Writes in each cell what its two sides multiply to. */
  hasProducts: z.boolean().catch(true),
});
export type AreaModel = z.infer<typeof areaSchema>;

const numberLineSchema = z.object({
  ...common, ...box,
  kind: z.literal("number-line"),
  from: number, to: number, step: number.positive(),
  marks: z.array(z.object({ value: number, text: words.catch(""), isOpen: z.boolean().catch(false) })).max(60),
  jumps: z.array(z.object({ from: number, to: number, text: words.catch("") })).max(60),
  ranges: z.array(z.object({ from: number.nullable(), to: number.nullable(), isFromOpen: z.boolean().catch(false), isToOpen: z.boolean().catch(false) })).max(12),
});
export type NumberLine = z.infer<typeof numberLineSchema>;

/** Which sets a part of a Venn diagram is in: "0", "01", or "" for outside them all. */
const vennSchema = z.object({
  ...common, ...box,
  kind: z.literal("venn"),
  sets: z.array(words).min(2).max(3),
  entries: z.record(z.string(), words).catch({}),
  shaded: z.array(z.string()).catch([]),
});
export type Venn = z.infer<typeof vennSchema>;

const tableSchema = z.object({
  ...common, ...box,
  kind: z.literal("two-way-table"),
  columns: z.array(words).min(1).max(10),
  rows: z.array(words).min(1).max(10),
  cells: z.array(z.array(words)),
  hasTotals: z.boolean().catch(true),
});
export type TwoWayTable = z.infer<typeof tableSchema>;

export interface Branch {
  text: string;
  /** A fraction, a decimal or a letter, as it was typed. */
  chance: string;
  next: Branch[];
}
const branchSchema: z.ZodType<Branch> = z.lazy(() => z.object({ text: words, chance: words, next: z.array(branchSchema).max(8) }));
const treeSchema = z.object({ ...common, ...box, kind: z.literal("tree"), branches: z.array(branchSchema).min(1).max(8) });
export type Tree = z.infer<typeof treeSchema>;

// ------------------------------------------------------------ all of them

export const diagramObjectSchema = z.discriminatedUnion("kind", [
  pointSchema, lineSchema, circleSchema, ellipseSchema, arcSchema, polygonSchema, angleSchema, curveSchema, strokeSchema, textSchema,
  regionSchema, partitionSchema, imageSchema, barsSchema, areaSchema, numberLineSchema, vennSchema, tableSchema, treeSchema,
]);
export type DiagramObject = z.infer<typeof diagramObjectSchema>;
type ObjectKind = DiagramObject["kind"];
export type ObjectOf<K extends ObjectKind> = Extract<DiagramObject, { kind: K }>;
export type Model = ObjectOf<"bars" | "area-model" | "number-line" | "venn" | "two-way-table" | "tree">;

const MODEL_KINDS = ["bars", "area-model", "number-line", "venn", "two-way-table", "tree"] as const;
export const isModel = (object: DiagramObject): object is Model => (MODEL_KINDS as readonly string[]).includes(object.kind);

/**
 * Something that has to stay true however the diagram is changed. It is never
 * read off the drawing: it is here because a tool, an instruction or a corrected
 * drawing put it here, and it can be taken away again.
 */
const constraintSchema = z.discriminatedUnion("kind", [
  z.object({ id, kind: z.literal("shape"), of: id, shape: z.enum(["parallelogram", "rectangle", "rhombus", "square", "regular"]) }),
  z.object({ id, kind: z.literal("equal"), of: z.tuple([ref, ref]) }),
  z.object({ id, kind: z.literal("parallel"), of: z.tuple([ref, ref]) }),
  z.object({ id, kind: z.literal("perpendicular"), of: z.tuple([ref, ref]) }),
  z.object({ id, kind: z.literal("horizontal"), of: ref }),
  z.object({ id, kind: z.literal("vertical"), of: ref }),
  z.object({ id, kind: z.literal("length"), of: ref, value: number.positive() }),
  z.object({ id, kind: z.literal("radius"), of: id, value: number.positive() }),
  z.object({ id, kind: z.literal("angle"), of: three, value: number.gt(0).lt(360) }),
]);
export type Constraint = z.infer<typeof constraintSchema>;
export type ShapeName = Extract<Constraint, { kind: "shape" }>["shape"];

export const UNITS = ["none", "mm", "cm", "m", "km", "in", "ft"] as const;
export type Unit = (typeof UNITS)[number];

const DEFAULT_DIAGRAM_SETTINGS = { hasGrid: true, hasAxes: false, isSnapping: true, isCorrecting: true, hasNames: true, unit: "none", decimals: 2 } as const;
const settingsSchema = z.object({
  hasGrid: z.boolean().catch(true),
  hasAxes: z.boolean().catch(false),
  isSnapping: z.boolean().catch(true),
  /** Rough drawings become the shape they are of. */
  isCorrecting: z.boolean().catch(true),
  /** Writes A, B, C beside the points. */
  hasNames: z.boolean().catch(true),
  unit: z.enum(UNITS).catch("none"),
  decimals: z.number().int().min(0).max(6).catch(2),
});
export type DiagramSettings = z.infer<typeof settingsSchema>;

/** What is in the middle, and how many pixels a unit takes. */
export const DEFAULT_VIEW = { x: 0, y: 0, scale: 40 };
const viewSchema = z.object({ x: number, y: number, scale: number.positive() });
export type View = z.infer<typeof viewSchema>;

export const DIAGRAM_HEIGHT = { min: 300, max: 1000, default: 420 };

export const diagramSchema = z.object({
  title: z.string().catch(""),
  height: number.min(DIAGRAM_HEIGHT.min).max(DIAGRAM_HEIGHT.max).catch(DIAGRAM_HEIGHT.default),
  view: viewSchema.catch(DEFAULT_VIEW),
  settings: settingsSchema.catch(DEFAULT_DIAGRAM_SETTINGS),
  /** From the back to the front. */
  objects: z.array(diagramObjectSchema),
  constraints: z.array(constraintSchema),
});
export type Diagram = z.infer<typeof diagramSchema>;

/** The part of a diagram that its mathematics is in. */
export type Parts = Pick<Diagram, "objects" | "constraints">;

export const newDiagram = (): Diagram => ({
  title: "", height: DIAGRAM_HEIGHT.default, view: { ...DEFAULT_VIEW }, settings: { ...DEFAULT_DIAGRAM_SETTINGS }, objects: [], constraints: [],
});

// ------------------------------------------------------------- references

export const idIn = (r: string): string => r.split("#")[0]!;
/** Which side a reference is to, or null when it is to the whole object. */
export function sideIn(r: string): number | null {
  const n = r.split("#")[1];
  return n === undefined ? null : Number(n);
}
export const sideRef = (of: string, n: number): string => `${of}#${n}`;

const AXES = new Set(["x-axis", "y-axis", "y=x", "y=-x"]);

/** The objects one stands on, by id. */
export function needs(object: DiagramObject): string[] {
  switch (object.kind) {
    case "point":
      switch (object.at.by) {
        case "free": return [];
        case "midpoint": case "meet": return object.at.of.map(idIn);
        case "on": case "corner": case "centre": return [idIn(object.at.of)];
        case "foot": return [object.at.from, idIn(object.at.to)];
      }
      break;
    case "line":
      return "of" in object.course ? [...object.course.of] : [object.course.point, idIn(object.course.to)];
    case "circle": return [object.centre, ...(object.radius.by === "point" ? [object.radius.id] : object.radius.by === "touching" ? [idIn(object.radius.to)] : [])];
    case "ellipse": return [object.centre];
    case "arc": case "angle": return [...object.of];
    case "polygon": return object.points;
    case "region": return [...object.inside, ...object.outside];
    case "partition": return [object.of, ...(object.division.by === "cuts" ? object.division.lines.map(idIn) : [])];
    case "image": {
      const { move } = object;
      if (move.by === "translate") return [object.of];
      if (move.by === "reflect") return AXES.has(move.line) ? [object.of] : [object.of, idIn(move.line)];
      return move.centre === null ? [object.of] : [object.of, move.centre];
    }
  }
  return [];
}

/** The objects a relation is between, by id. */
export function boundBy(constraint: Constraint): string[] {
  if (constraint.kind === "angle") return [...constraint.of];
  return (Array.isArray(constraint.of) ? constraint.of : [constraint.of]).map(idIn);
}
