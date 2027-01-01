import type { GraphColor } from "@/lib/notebook/colors";
import type { ModelName } from "@/lib/diagram/models";
import { sizeIn } from "@/lib/diagram/terms";

/**
 * Reads instructions about a diagram: "add a perpendicular from A", "label this
 * side as x". The whole of an instruction has to be understood, or none of it
 * is. Nothing here looks at the page, or at anything but the words themselves.
 */

/** What something on a diagram is called. */
export type Kind =
  | "triangle" | "square" | "rectangle" | "rhombus" | "parallelogram" | "trapezium" | "kite" | "quadrilateral" | "pentagon" | "hexagon" | "octagon" | "polygon" | "shape"
  | "circle" | "ellipse" | "arc" | "sector" | "line" | "vector" | "side" | "point" | "corner" | "angle" | "region" | "image" | "text" | "drawing" | "graph"
  | "bars" | "number-line" | "venn" | "two-way-table" | "tree" | "area-model" | "thing";

export type Target =
  /** "This", "the triangle", "these two sides", "all the angles". `isIt` is for words that point at something. */
  | { ref: "the"; kind: Kind | null; isMany: boolean; isIt: boolean; which: number | "last" | null; isEvery: boolean }
  /** Triangle ABC, side AB, point A. */
  | { ref: "named"; kind: Kind | null; name: string }
  | { ref: "side"; which: "hypotenuse" | "longest" | "shortest" | "base" }
  /** Settled already, once the student has said which. */
  | { ref: "exact"; refs: string[] };

export type Place = { at: readonly [number, number] } | { point: Target } | "origin" | "own centre";
export type Part =
  | "length" | "angle" | "area" | "perimeter" | "radius" | "diameter" | "coordinates" | "gradient" | "equation" | "height" | "median" | "diagonal" | "width" | "midpoint" | "centre"
  | "magnitude" | "components" | "direction" | "shaded" | "symmetry" | "everything";
export interface Look {
  color?: GraphColor | "ink";
  fill?: GraphColor;
  pattern?: "solid" | "lines" | "cross" | "dots";
  isDashed?: boolean;
  width?: "thicker" | "thinner";
}
export interface Sizes {
  sides?: number[];
  /** Sizes that go with letters: AB = 5, angle ABC = 60. */
  named?: Record<string, number>;
  angles?: number[];
  width?: number;
  height?: number;
  radius?: number;
  /** For a polygon: how many sides. */
  count?: number;
  corners?: (readonly [number, number])[];
  centre?: readonly [number, number];
  /** Ends given by the letters of points that are there. */
  through?: string[];
  hypotenuse?: number;
  unit?: string;
}
export type NewShape =
  | "triangle" | "right-triangle" | "isosceles" | "equilateral" | "scalene" | "square" | "rectangle" | "rhombus" | "parallelogram" | "trapezium" | "kite" | "polygon" | "regular-polygon"
  | "circle" | "semicircle" | "sector" | "arc" | "ellipse" | "angle" | "segment" | "line" | "ray" | "vector";
export type Construction =
  | "perpendicular" | "parallel" | "height" | "median" | "midpoint" | "bisector" | "perpendicular-bisector" | "tangent" | "intersection" | "diagonals" | "radius"
  | "circumcircle" | "incircle" | "centroid" | "circumcentre" | "incentre" | "orthocentre" | "centre" | "symmetry";

export type DiagramAsk =
  /** `copies` is for "two overlapping circles". */
  | { do: "draw"; shape: NewShape; sizes: Sizes; name: string; look: Look; copies?: { count: number; isOverlapping: boolean } }
  | { do: "model"; model: ModelName; numbers: number[]; texts: string[][] }
  /** An area model for something to expand, or for something to factorise first. */
  | { do: "expand"; words: string; isFactorising: boolean }
  /** `isHere` when it was said to go on the diagram, and not only that it should be drawn. */
  | { do: "graph"; words: string; isHere: boolean }
  | { do: "points"; places: (readonly [number, number])[]; names: string[] }
  | { do: "join"; targets: Target[]; extent: "segment" | "line" | "ray" | "vector" }
  /** `isWhole` is for a line that goes on past the point, and not only from it. */
  | { do: "construct"; what: Construction; target: Target | null; through: Target | null; isWhole?: boolean }
  | { do: "relate"; how: "equal" | "parallel" | "perpendicular" | "horizontal" | "vertical"; targets: Target[] }
  | { do: "become"; shape: "right" | "isosceles" | "equilateral" | "square" | "rectangle" | "rhombus" | "parallelogram" | "regular"; target: Target }
  | { do: "size"; part: Part | null; target: Target; value: number; unit: string | null; isKept: boolean }
  | { do: "scale"; target: Target; factor: number }
  | { do: "label"; target: Target; text: string }
  | { do: "show"; part: Part; target: Target | null; isShown: boolean }
  | { do: "calculate"; part: Part | null; target: Target | null }
  | { do: "describe"; target: Target }
  | { do: "shade"; how: "intersection" | "union" | "difference"; targets: Target[]; look: Look }
  | { do: "shade-parts"; top: number; bottom: number | null; target: Target | null; look: Look }
  | { do: "unshade"; target: Target | null }
  | { do: "divide"; target: Target; how: "parts" | "triangles" | "area"; count: number; rows: number }
  | { do: "cut"; target: Target; by: Target }
  | { do: "reflect"; target: Target; mirror: "x-axis" | "y-axis" | "y=x" | "y=-x" | { x: number } | { y: number } | { line: Target } | null }
  /** Anticlockwise. Null for a way that wasn't said. */
  | { do: "rotate"; target: Target; degrees: number; isClockwise: boolean | null; about: Place | null }
  | { do: "translate"; target: Target; by: readonly [number, number]; isMoving: boolean }
  | { do: "enlarge"; target: Target; factor: number; about: Place | null }
  | { do: "style"; target: Target; look: Look }
  | { do: "delete"; target: Target | "everything" }
  | { do: "arrange"; how: "group" | "ungroup" | "lock" | "unlock" | "hide" | "unhide" | "duplicate" | "front" | "back"; target: Target }
  | { do: "compare"; targets: Target[] }
  | { do: "setting"; key: "hasGrid" | "hasAxes" | "hasNames" | "isSnapping"; value: boolean }
  | { do: "unit"; unit: string }
  | { do: "fit" }
  | { do: "zoom"; factor: number }
  | { do: "mark"; values: number[]; isOpen: boolean }
  | { do: "range"; from: number | null; to: number | null; isFromOpen: boolean; isToOpen: boolean }
  | { do: "jump"; from: number; by: number };

// ------------------------------------------------------------------- pieces

const NUM = String.raw`[-−]?(?:\d*\.?\d*√\d+|\d+(?:\.\d+)?(?:/\d+)?|\.\d+)`;
const UNIT = String.raw`(?:\s*(mm|cm|km|m|in|ft|millimet(?:re|er)s?|centimet(?:re|er)s?|kilomet(?:re|er)s?|met(?:re|er)s?|inch(?:es)?|feet|foot|units?)(?![a-z]))?`;
const DEG = String.raw`(?:\s*(?:°|º|degrees?|deg))`;
const PAIR = String.raw`\(\s*(${NUM})\s*,\s*(${NUM})\s*\)`;
const DRAW = "(?:draw|add|create|make|construct|sketch|insert|put(?: in)?|place|give me|show(?: me)?|build|start(?: with)?|mark|drop)";
const ONE = "(?:(?:a|an|the|another|one|some)\\s+)?";

const num = (text: string | undefined): number => (text === undefined ? NaN : (sizeIn(text) ?? NaN));
const nums = (text: string): number[] => [...text.matchAll(new RegExp(NUM, "g"))].map((m) => num(m[0])).filter(Number.isFinite);
/** What a unit is called for short. "" for units with no name. */
function unitIn(said: string | undefined): string | null {
  const text = said?.toLowerCase();
  if (!text) return null;
  if (/^units?$/.test(text)) return "none";
  const found = [["mm", /^(mm|milli)/], ["cm", /^(cm|centi)/], ["km", /^(km|kilo)/], ["m", /^(m$|met)/], ["in", /^in/], ["ft", /^f/]].find(([, is]) => (is as RegExp).test(text));
  return found ? (found[0] as string) : null;
}

/** Which kind each word is for, the longer names first. */
const KINDS: readonly (readonly [Kind, string])[] = [
  ["number-line", "number lines?"], ["venn", "venn diagrams?|venn"], ["two-way-table", "two[- ]way tables?|tables?"], ["tree", "(?:probability )?trees?(?: diagrams?)?|probability diagrams?"],
  ["area-model", "area models?|grid models?|multiplication grids?"], ["bars", "(?:bar|fraction|percentage|ratio|tape) (?:models?|bars?|diagrams?)|bars?"],
  ["triangle", "(?:right[- ]angled |isosceles |equilateral |scalene )?triangles?"], ["square", "squares?"], ["rectangle", "rectangles?|oblongs?"], ["rhombus", "rhombus(?:es)?|rhombi"], ["parallelogram", "parallelograms?"],
  ["trapezium", "trapezi(?:um|a|ums)|trapezoids?"], ["kite", "kites?"], ["quadrilateral", "quadrilaterals?"], ["pentagon", "pentagons?"], ["hexagon", "hexagons?"], ["octagon", "octagons?"], ["polygon", "polygons?"], ["shape", "shapes?|figures?"],
  ["circle", "circles?"], ["ellipse", "ellipses?|ovals?"], ["arc", "arcs?"], ["sector", "sectors?"], ["vector", "vectors?|arrows?"], ["line", "lines?|segments?|line segments?|rays?"],
  ["side", "sides?|edges?|lengths?"], ["corner", "corners?|vert(?:ex|ices|exes)"], ["point", "points?|dots?"], ["angle", "angles?"], ["region", "shad(?:ing|ed (?:part|area|region)s?)|regions?"],
  ["image", "images?|reflections?|rotations?"], ["text", "text|words|writing|notes?"], ["drawing", "drawings?|strokes?|freehand (?:lines?|drawings?)"], ["graph", "graphs?|curves?|parabolas?"], ["thing", "things?|objects?|ones?|selection|part"],
];
const NOUN = KINDS.map(([, words]) => words).join("|");
const kindIn = (word: string): Kind | null => KINDS.find(([, words]) => new RegExp(`^(?:${words})$`, "i").test(word))?.[0] ?? null;
const isPlural = (word: string) => /(?:[^s]s|es|ices|rhombi|trapezia)$/i.test(word) && !/^rhombus$/i.test(word);

const ORDER = ["first", "second", "third", "fourth", "fifth"];
const LETTERS = String.raw`(?:[A-Z]\d*['′″]*){1,12}`;
/** How many letters a kind of thing is called by. */
const lettersFor: Partial<Record<Kind, readonly number[]>> = {
  point: [1], corner: [1], circle: [1], side: [2], line: [2], vector: [2], angle: [1, 3], triangle: [3], square: [4], rectangle: [4], rhombus: [4], parallelogram: [4], trapezium: [4], kite: [4], quadrilateral: [4], pentagon: [5], hexagon: [6], octagon: [8],
};
export const lettersOf = (name: string): string[] => name.match(/[A-Z]\d*′*/g) ?? [];
const nameFrom = (text: string): string => text.replace(/'/g, "′").replace(/["″]/g, "′′").replace(/[a-z]/g, (c) => c.toUpperCase());

/** What some words point at, or null if they don't point at anything. */
export function targetIn(said: string): Target | null {
  const text = said.trim().replace(/^(?:just|only)\s+/i, "").replace(/\s+(?:here|there|on (?:the|this|my) (?:diagram|drawing|canvas|page))$/i, "");
  const the = (kind: Kind | null, more: Partial<Extract<Target, { ref: "the" }>> = {}): Target => ({ ref: "the", kind, isMany: false, isIt: false, which: null, isEvery: false, ...more });
  if (/^(?:this|that|it|this one|that one|the selected one|(?:the|my) selection|what(?: is|'s|’s|s)? (?:i(?:'ve|’ve| have)? )?(?:selected|chosen|chose))$/i.test(text)) return the(null, { isIt: true });
  if (/^(?:these|those|them|both|both of (?:them|these|those)|these (?:two|2)|the (?:two|2)|all of (?:them|these|those))$/i.test(text)) return the(null, { isIt: true, isMany: true });
  if (/^(?:everything|all|all of it|the (?:whole )?(?:diagram|drawing|picture))$/i.test(text)) return the(null, { isMany: true, isEvery: true });
  const side = /^(?:the )?(hypotenuse|longest side|shortest side|base)(?: of .+)?$/i.exec(text);
  if (side) return { ref: "side", which: side[1]!.toLowerCase().split(" ")[0] as "base" };

  // By its letters. They may be small ones where a word says what they are for.
  const bare = new RegExp(`^(?:the )?(?:∠\\s*)?(${LETTERS})$`).exec(text);
  if (bare) return { ref: "named", kind: text.includes("∠") ? "angle" : null, name: nameFrom(bare[1]!) };
  const called = new RegExp(`^(?:the )?(?:∠\\s*|(${NOUN})\\s+)(?:at |with centre |centre |centred at |called |named )?((?:[A-Za-z]\\d*['′″"]*){1,12})$`, "i").exec(text);
  if (called) {
    const kind = called[1] ? kindIn(called[1]) : "angle";
    const name = nameFrom(called[2]!);
    const wanted = kind && lettersFor[kind];
    if (kind && (wanted ? wanted.includes(lettersOf(name).length) : new RegExp(`^${LETTERS}$`).test(called[2]!))) return { ref: "named", kind, name };
  }

  const phrase = new RegExp(`^((?:(?:this|that|these|those|the|my|its|both|all|every|each|any|of|other|selected|whole|entire|new|two|three|2|3|first|second|third|fourth|fifth|last|latest)\\s+)*)(${NOUN})$`, "i").exec(text);
  const kind = phrase && kindIn(phrase[2]!);
  if (!phrase || !kind) return null;
  const before = phrase[1]!.toLowerCase().split(/\s+/);
  const has = (...some: string[]) => some.some((word) => before.includes(word));
  const order = ORDER.findIndex((word) => before.includes(word));
  return the(kind === "thing" ? null : kind, {
    isIt: has("this", "that", "these", "those", "selected"),
    isMany: isPlural(phrase[2]!) || has("both", "all", "every", "each"),
    isEvery: has("all", "every", "each"),
    which: has("last", "latest") ? "last" : order >= 0 ? order : null,
  });
}
/** One thing, or several joined by "and". */
function targetsIn(said: string): Target[] | null {
  const whole = targetIn(said);
  if (whole) return [whole];
  const parts = said.split(/\s*(?:,|\band\b|&|\bwith\b)\s*/i).filter(Boolean).map(targetIn);
  return parts.length > 1 && parts.every((part) => part !== null) ? parts : null;
}
const isOne = (target: Target): Target[] => [target];

const COLORS: Record<string, GraphColor | "ink"> = { blue: "blue", red: "red", green: "green", purple: "violet", violet: "violet", orange: "ochre", brown: "ochre", ochre: "ochre", yellow: "ochre", grey: "graphite", gray: "graphite", black: "ink" };
const COLOR = `(?:light |dark )?(?:${Object.keys(COLORS).join("|")})`;
const colorIn = (text: string | undefined) => COLORS[text?.toLowerCase().replace(/^(?:light|dark) /, "") ?? ""];
/** Takes what is said about colours and patterns out of an instruction to shade. */
function fillIn(said: string): { rest: string; look: Look } {
  const look: Look = {};
  const rest = said
    .replace(new RegExp(`\\s*(?:\\b(?:in|with)\\s+)?\\b(${COLOR})\\b(?:\\s+colou?r)?`, "i"), (_, name: string) => {
      const color = colorIn(name);
      look.fill = color === "ink" || color === undefined ? "graphite" : color;
      return "";
    })
    .replace(/\s*\b(?:with|using|in)\s+(?:a\s+)?(?:(?:pattern|hatching) of\s+)?(?:diagonal\s+)?(crossed lines|cross[- ]?hatching|lines|stripes|hatching|dots|spots)\b/i, (_, name: string) => {
      look.pattern = /cross/i.test(name) ? "cross" : /dots|spots/i.test(name) ? "dots" : "lines";
      return "";
    });
  return { rest: rest.trim(), look };
}

const PARTS: readonly (readonly [Part, string])[] = [
  ["length", "(?:side )?lengths?|sides?|distances?|how long"], ["angle", "angles?|size of (?:the )?angles?"], ["area", "areas?"], ["perimeter", "perimeters?|circumferences?|distance around"], ["radius", "radi(?:us|i)"], ["diameter", "diameters?"],
  ["coordinates", "coordinates?|co-ordinates?|positions?"], ["gradient", "gradients?|slopes?"], ["equation", "equations?"], ["height", "heights?|altitudes?"], ["median", "medians?"], ["diagonal", "diagonals?"], ["width", "widths?"], ["midpoint", "mid-?points?"], ["centre", "cent(?:re|er)s?"],
  ["magnitude", "magnitudes?"], ["components", "components?"], ["direction", "directions?"], ["shaded", "shaded (?:area|fraction|part|amount)|fraction (?:that is |that's )?shaded"], ["symmetry", "lines? of symmetry|symmetry"], ["everything", "measurements?|everything"],
];
const PART = PARTS.map(([, words]) => words).join("|");
const partIn = (word: string): Part | null => PARTS.find(([, words]) => new RegExp(`^(?:${words})$`, "i").test(word.trim()))?.[0] ?? null;

function placeIn(said: string): Place | null {
  const text = said.trim();
  if (/^(?:the )?origin$/i.test(text)) return "origin";
  if (/^(?:its|the|their|it's)(?: own)? (?:cent(?:re|er)|middle)(?: point)?$/i.test(text)) return "own centre";
  const pair = new RegExp(`^(?:the point )?${PAIR}$`).exec(text);
  if (pair) return num(pair[1]) === 0 && num(pair[2]) === 0 ? "origin" : { at: [num(pair[1]), num(pair[2])] };
  const target = targetIn(text);
  return target && (target.ref !== "named" || lettersOf(target.name).length === 1) ? { point: target } : null;
}

// ------------------------------------------------------------- new shapes

const SHAPES: readonly (readonly [NewShape, string])[] = [
  ["right-triangle", "(?:right[- ]angled?|right) (?:scalene )?triangle"], ["isosceles", "isosceles(?: triangle)?"], ["equilateral", "equilateral(?: triangle)?"], ["scalene", "scalene(?: triangle)?"], ["triangle", "triangle"],
  ["square", "square"], ["rectangle", "rectangle|oblong"], ["rhombus", "rhombus|diamond"], ["parallelogram", "parallelogram"], ["trapezium", "trapezium|trapezoid"], ["kite", "kite"],
  ["regular-polygon", "regular (?:polygon|pentagon|hexagon|heptagon|octagon|nonagon|decagon)|pentagon|hexagon|heptagon|octagon|nonagon|decagon|(?:regular )?\\d+[- ]sided (?:regular )?(?:polygon|shape)"], ["polygon", "irregular (?:pentagon|hexagon|polygon)|polygon|quadrilateral"],
  ["semicircle", "semi-?circle"], ["circle", "circle"], ["sector", "(?:circle )?sector|quarter circle"], ["arc", "arc"], ["ellipse", "ellipse|oval"],
  ["angle", "(?:acute |obtuse |reflex |right )?angle"], ["vector", "vector|arrow"], ["ray", "ray"], ["segment", "(?:straight )?line segment|segment"], ["line", "(?:straight )?line"],
];
const SHAPE = SHAPES.map(([, words]) => words).join("|");
const COUNTS: Record<string, number> = { pentagon: 5, hexagon: 6, heptagon: 7, octagon: 8, nonagon: 9, decagon: 10, quadrilateral: 4 };

/** What is said about a shape after its name. Null if any of it isn't understood. */
function detailsIn(said: string): { sizes: Sizes; name: string; look: Look } | null {
  const sizes: Sizes = {};
  const look: Look = {};
  let name = "";
  let rest = said.trim();
  const unit = (text: string | undefined) => {
    const found = unitIn(text);
    if (found) sizes.unit = found;
  };
  const patterns: [RegExp, (m: RegExpExecArray) => void][] = [
    [new RegExp(`^(?:called |named |labelled |with (?:corners|vertices|points) )?(?:the )?(${LETTERS})(?![A-Za-z\\d(]|\\s*=)`), (m) => { name = m[1]!; }],
    [new RegExp(`^(?:from |through |between |with (?:corners|vertices|points|ends) )?(?:the )?(?:corners |vertices |points? )?(?:at )?((?:${PAIR}[\\s,]*(?:and|to|through)?\\s*){2,})`, "i"), (m) => { sizes.corners = [...m[1]!.matchAll(new RegExp(PAIR, "g"))].map((p) => [num(p[1]), num(p[2])] as const); }],
    [/^(?:from|through|between|joining)\s+(?:points?\s+)?([a-z]\d*)\s+(?:to|and|through)\s+(?:points?\s+)?([a-z]\d*)(?![a-z])/i, (m) => { sizes.through = [m[1]!.toUpperCase(), m[2]!.toUpperCase()]; }],
    [new RegExp(`^(?:with )?(?:its )?(?:a )?(?:(?:centre|center|centred|centered|middle)\\s*)?(?:at |on |is )?(?:the point )?(?:${PAIR}|the (origin))`, "i"), (m) => { sizes.centre = m[3] ? [0, 0] : [num(m[1]), num(m[2])]; }],
    [new RegExp(`^(?:angle\\s+)([A-Z])([A-Z])([A-Z])\\s*(?:=|is|of|equal to|being)?\\s*(${NUM})${DEG}?`, "i"), (m) => { (sizes.named ??= {})[`${m[1]}${m[2]}${m[3]}`.toUpperCase()] = num(m[4]); }],
    [new RegExp(`^(?:side\\s+)?([A-Z][A-Z])\\s*(?:=|is|of|equal to|being)\\s*(${NUM})${UNIT}`), (m) => { (sizes.named ??= {})[m[1]!] = num(m[2]); unit(m[3]); }],
    [new RegExp(`^(?:(?:an? |the )?angles?(?: of)?\\s*)?((?:${NUM}${DEG}(?:\\s*,\\s*|\\s+and\\s+)?)+)(?:\\s*angles?)?(?:\\s+(?:between them|at the cent(?:re|er)))?`, "i"), (m) => { sizes.angles = nums(m[1]!); }],
    [new RegExp(`^(?:an? |the )?(?:cent(?:re|er) )?angles?(?: of)?\\s*((?:${NUM}(?:\\s*,\\s*(?:and\\s+)?|\\s+and\\s+)?)+)(?:\\s+between them)?`, "i"), (m) => { sizes.angles = nums(m[1]!); }],
    [new RegExp(`^(${NUM})${UNIT}\\s*(?:by|x|×)\\s*(${NUM})${UNIT}`, "i"), (m) => { [sizes.width, sizes.height] = [num(m[1]), num(m[3])]; unit(m[4] ?? m[2]); }],
    [new RegExp(`^(?:an? |the |its )?(base|width|length|height|altitude|radius|diameter|hypotenuse)(?: length)?\\s*(?:of|is|=|equal to|being)?\\s*(${NUM})${UNIT}`, "i"), (m) => {
      const [what, value] = [m[1]!.toLowerCase(), num(m[2])];
      if (what === "radius") sizes.radius = value;
      else if (what === "diameter") sizes.radius = value / 2;
      else if (what === "hypotenuse") sizes.hypotenuse = value;
      else if (what === "height" || what === "altitude") sizes.height = value;
      else if (what === "width" && sizes.width !== undefined && sizes.height === undefined) sizes.height = value;
      else sizes.width = value;
      unit(m[3]);
    }],
    [new RegExp(`^(\\d+)\\s+(?:equal\\s+)?sides\\b`, "i"), (m) => { sizes.count = Number(m[1]); }],
    [new RegExp(`^(?:(?:the |all )?(?:legs?|shorter sides?|equal sides?|sides?)(?: lengths?)?|lengths?)\\s*(?:of|are|is|=|equal to)?\\s*(?:lengths?\\s+)?((?:${NUM}${UNIT}(?:\\s*,\\s*(?:and\\s+)?|\\s+and\\s+)?)+)`, "i"), (m) => { sizes.sides = nums(m[1]!); unit(new RegExp(`${NUM}${UNIT}$`, "i").exec(m[1]!.trim())?.[1]); }],
    [new RegExp(`^(${NUM})${UNIT}\\s*(wide|across|long|high|tall)\\b`, "i"), (m) => { sizes[/wide|across|long/i.test(m[3]!) ? "width" : "height"] = num(m[1]); unit(m[2]); }],
    [new RegExp(`^(?:in |coloured |colored )?(${COLOR})\\b`, "i"), (m) => { look.color = colorIn(m[1]); }],
    [/^(?:on (?:the|this|my) (?:diagram|drawing|canvas|page)|here|for me|please)\b/i, () => {}],
  ];
  while (rest) {
    const clear = rest.replace(/^(?:[\s,]+|(?:and|with|that has|which has|having|has|whose|where|of|its|a (?=\())\s+)+/i, "");
    const text = clear || rest;
    if (!clear) break;
    let isRead = false;
    for (const [pattern, take] of patterns) {
      const match = pattern.exec(text) ?? pattern.exec(rest.trim());
      if (!match || match[0] === "") continue;
      const from = pattern.exec(text) ? text : rest.trim();
      take(match);
      rest = from.slice(match[0].length).trim();
      isRead = true;
      break;
    }
    if (!isRead) return null;
  }
  const values = [...(sizes.sides ?? []), ...(sizes.angles ?? []), ...Object.values(sizes.named ?? {}), ...[sizes.width, sizes.height, sizes.radius, sizes.hypotenuse].filter((v) => v !== undefined)];
  return values.every((v) => Number.isFinite(v) && v > 0) ? { sizes, name, look } : null;
}

function newShape(text: string): DiagramAsk | null {
  const several = new RegExp(`^${DRAW}\\s+([2-4])\\s+(overlapping\\s+|intersecting\\s+|(?:separate|different)\\s+)?((?:(?:${COLOR})\\s+)?(?:${SHAPE}))(?:s|es)\\b(.*)$`, "i").exec(text);
  if (several) {
    const overlap = /^(?:\s+(?:that|which))?\s+(?:overlap|intersect|overlapping|intersecting)$/i;
    const one = newShape(`draw a ${several[3]}${several[4]!.replace(overlap, "")}`);
    const isOverlapping = /^(?:overl|inter)/i.test(several[2] ?? "") || overlap.test(several[4]!);
    // Letters could only be for one of them.
    return one?.do === "draw" && !one.name && !one.sizes.corners && !one.sizes.centre ? { ...one, copies: { count: Number(several[1]), isOverlapping } } : null;
  }
  const start = new RegExp(`^${DRAW}\\s+${ONE}(?:(?:new|simple|basic|rough)\\s+)?(?:(${COLOR})\\s+)?(?:(${NUM})${UNIT}\\s*(?:by|x|×)\\s*(${NUM})${UNIT}\\s+)?(${SHAPE})(?![a-z])`, "i").exec(text);
  if (!start) return null;
  const word = start[6]!.toLowerCase();
  const shape = SHAPES.find(([, words]) => new RegExp(`^(?:${words})$`, "i").test(word))![0];
  const details = detailsIn(text.slice(start[0].length));
  if (!details) return null;
  const { sizes, name, look } = details;
  if (start[2]) {
    [sizes.width, sizes.height] = [num(start[2]), num(start[4])];
    const unit = unitIn(start[5] ?? start[3]);
    if (unit) sizes.unit = unit;
  }
  if (start[1]) look.color = colorIn(start[1]);
  const count = /^(?:regular )?(\d+)/.exec(word)?.[1];
  sizes.count = count ? Number(count) : (COUNTS[word.replace(/^(?:ir)?regular /, "")] ?? sizes.count);
  if (word === "quarter circle") sizes.angles = [90];
  if (shape === "angle" && !sizes.angles && /^(?:acute|obtuse|reflex|right)/.test(word)) sizes.angles = [{ acute: 50, obtuse: 120, reflex: 240, right: 90 }[word.split(" ")[0]!]!];
  // A line can only be drawn from words that say where it goes.
  if (["line", "segment", "ray"].includes(shape) && !sizes.corners && !sizes.through && !sizes.sides && sizes.width === undefined) {
    if (!name && text.slice(start[0].length).trim() !== "") return null;
    if (name && lettersOf(name).length !== 2) return null;
  }
  if (sizes.through) return { do: "join", targets: sizes.through.map((letter): Target => ({ ref: "named", kind: "point", name: letter })), extent: shape === "vector" ? "vector" : shape === "ray" ? "ray" : shape === "line" ? "segment" : "segment" };
  return { do: "draw", shape, sizes, name, look };
}

// -------------------------------------------------------------- new models

const NAMES = /\s*(?:,|\band\b|&)\s*/i;
const plainSum = (said: string): string => said.replace(/\s+plus\s+/gi, "+").replace(/\s+minus\s+/gi, "-").replace(/\s*squared/gi, "²").replace(/\s*cubed/gi, "³").replace(/\s+(?:times|into|x)\s+/gi, "×").replace(/\s+/g, "");
/** The two sides of something to multiply: (x + 3)(x + 2), 23 × 14, 2/3 × 3/4. */
export function factorsIn(said: string): [string[], string[]] | { fractions: number[] } | null {
  const text = plainSum(said);
  const fractions = /^(\d+)\/(\d+)[×x*](\d+)\/(\d+)$/.exec(text);
  if (fractions) return { fractions: fractions.slice(1).map(Number) };
  const whole = /^(\d{1,4})[×x*](\d{1,4})$/.exec(text);
  const places = (digits: string) => [...digits].map((d, i) => `${Number(d) * 10 ** (digits.length - 1 - i)}`).filter((d) => d !== "0");
  if (whole) return [places(whole[1]!), places(whole[2]!)];
  const sum = (inside: string) => inside.replace(/−/g, "-").match(/[-+]?[^-+]+/g)?.map((term) => term.replace(/^\+/, "")) ?? [];
  const pair = /^(?:\(([^()]+)\)|([\dA-Za-z²³.]+))[×*]?\(([^()]+)\)(²)?$/.exec(text);
  if (pair) return pair[4] ? null : [sum(pair[1] ?? pair[2]!), sum(pair[3]!)];
  const square = /^\(([^()]+)\)(?:²|\^2)$/.exec(text);
  return square ? [sum(square[1]!), sum(square[1]!)] : null;
}

function newModel(text: string): DiagramAsk | null {
  const model = (name: ModelName, numbers: number[] = [], texts: string[][] = []): DiagramAsk => ({ do: "model", model: name, numbers, texts });
  const how = /^(expand|multiply out|factori[sz]e)\s+(.+?)\s+(?:with|using|on|as|in)\s+(?:an?|the)\s+(?:area model|grid|area diagram|box)$/i.exec(text) ?? /^(?:show|draw)\s+(?:the\s+)?(expansion|factori[sz]ation)\s+of\s+(.+?)\s+(?:with|using|on|as|in)\s+(?:an?|the)\s+(?:area model|grid|area diagram|box)$/i.exec(text);
  if (how) return { do: "expand", words: how[2]!, isFactorising: /^factor/i.test(how[1]!) };
  const start = new RegExp(`^${DRAW}\\s+${ONE}(.+)$`, "i").exec(text);
  if (!start) return null;
  const said = start[1]!.replace(/\s+(?:here|on (?:the|this) diagram)$/i, "");
  const line = new RegExp(`^(?:blank |empty )?number line(?:\\s+(?:going |running )?(?:from|between)\\s+(${NUM})\\s+(?:to|and)\\s+(${NUM}))?(?:,?\\s+(?:and )?(?:(?:going )?(?:up )?in|with)\\s+(?:steps|intervals|jumps) of\\s+(${NUM}))?$`, "i").exec(said);
  if (line) {
    const [from, to, step] = [line[1] ? num(line[1]) : 0, line[2] ? num(line[2]) : 10, line[3] ? num(line[3]) : null];
    return from < to && (step === null || step > 0) ? model("number-line", step === null ? [from, to] : [from, to, step]) : null;
  }
  const venn = /^(?:(two|three|2|3)[- ](?:set|circle|way)\s+)?venn(?: diagram)?(?:\s+(?:with|of|for|showing)\s+(.+))?$/i.exec(said);
  if (venn) {
    const more = /^(two|three|2|3)\s+(?:sets?|circles?)(?:\s+(?:called|named)\s+(.+))?$/i.exec(venn[2] ?? "");
    const sets = (more ? more[2] : venn[2])?.replace(/^(?:the )?sets?\s+/i, "").split(NAMES).filter(Boolean) ?? [];
    const count = sets.length || (/three|3/i.test(more?.[1] ?? venn[1] ?? "") ? 3 : 2);
    return count === 2 || count === 3 ? model("venn", [count], sets.length > 0 ? [sets] : []) : null;
  }
  const table = /^(?:(\d+)\s*(?:by|x|×)\s*(\d+)\s+)?two[- ]way table(?:\s+with\s+(\d+)\s+rows?\s+and\s+(\d+)\s+columns?)?$/i.exec(said);
  if (table) {
    const [rows, columns] = [Number(table[1] ?? table[3] ?? 2), Number(table[2] ?? table[4] ?? 2)];
    return Math.min(rows, columns) >= 1 && Math.max(rows, columns) <= 10 ? model("two-way-table", [rows, columns]) : null;
  }
  const tree = /^(?:probability )?tree(?: diagram)?(?:\s+(?:with|for)\s+(\d+)\s+(?:stages?|events?|steps?|goes|trials?|turns?)(?:\s+(?:and|with|of)\s+(\d+)\s+(?:outcomes?|branches)(?: each)?)?)?$/i.exec(said);
  if (tree) {
    const [stages, ways] = [Number(tree[1] ?? 2), Number(tree[2] ?? 2)];
    return stages >= 1 && stages <= 4 && ways >= 2 && ways <= 5 ? model("tree", [stages, ways]) : null;
  }
  const area = /^(?:area model|multiplication grid|area diagram)(?:\s+(?:of|for|showing|to (?:show|expand|work out))\s+(.+))?$/i.exec(said);
  if (area) return area[1] ? { do: "expand", words: area[1], isFactorising: false } : model("area-model");
  const bar = /^(?:(comparison|part[- ]whole|ratio|fraction|percentage)\s+)?(?:bar|tape)(?: model| diagram| chart)?s?(?:\s+(?:showing|of|for|with|to show|comparing|split into|in)\s+(.+))?$/i.exec(said);
  if (bar && !/chart/i.test(said) && (bar[1] || /model|diagram/i.test(said) || bar[2])) return barsFor(bar[1]?.toLowerCase() ?? "", bar[2] ?? "", /comparing/i.test(said), model);
  return null;
}
function barsFor(kind: string, said: string, isComparing: boolean, model: (name: ModelName, numbers?: number[], texts?: string[][]) => DiagramAsk): DiagramAsk | null {
  const text = said.replace(/^(?:the |a )?(?:ratio|fraction|percentage)(?: of)?\s+/i, "").trim();
  if (text === "") return model(({ comparison: "comparison-bars", "part-whole": "part-whole-bars", "part whole": "part-whole-bars", ratio: "ratio-bars", fraction: "fraction-bar", percentage: "percentage-bar" } as Record<string, ModelName>)[kind] ?? "part-whole-bars");
  const fraction = /^(\d+)\s*\/\s*(\d+)$/.exec(text);
  if (fraction) return Number(fraction[2]) >= 1 && Number(fraction[2]) <= 100 && Number(fraction[1]) <= Number(fraction[2]) ? model("fraction-bar", [Number(fraction[1]), Number(fraction[2])]) : null;
  const percent = /^(\d+(?:\.\d+)?)\s*(?:%|per ?cent)$/i.exec(text);
  if (percent) return Number(percent[1]) > 0 && Number(percent[1]) <= 100 ? model("percentage-bar", [Number(percent[1])]) : null;
  const ratio = /^(\d+)\s*(?::|to)\s*(\d+)$/i.exec(text);
  if (ratio) return Math.max(Number(ratio[1]), Number(ratio[2])) <= 100 && Math.min(Number(ratio[1]), Number(ratio[2])) > 0 ? model("ratio-bars", [Number(ratio[1]), Number(ratio[2])]) : null;
  const parts = /^(\d+)\s+(?:equal\s+)?(?:parts|sections|pieces)$/i.exec(text);
  if (parts) return Number(parts[1]) >= 1 && Number(parts[1]) <= 100 ? model("fraction-bar", [0, Number(parts[1])]) : null;
  const pair = /^(\d+(?:\.\d+)?)\s+(and|with|\+)\s+(\d+(?:\.\d+)?)$/i.exec(text);
  if (pair && Number(pair[1]) > 0 && Number(pair[3]) > 0) return model(isComparing || kind === "comparison" ? "comparison-bars" : "part-whole-bars", [Number(pair[1]), Number(pair[3])]);
  return null;
}

// ------------------------------------------------------------- instructions

type Rule = (text: string) => DiagramAsk | null;
/** The longest beginning of some words that points at something, and what is left. */
function splitTarget(said: string): [Target, string] | null {
  const words = said.trim().split(/\s+/);
  for (let n = words.length - 1; n > 0; n -= 1) {
    const target = targetIn(words.slice(0, n).join(" "));
    if (target) return [target, words.slice(n).join(" ")];
  }
  return null;
}
const unquoted = (text: string) => text.trim().replace(/^["“'‘](.*)["”'’]$/, "$1").trim();

const become: Rule = (text) => {
  const m = /^(?:make|turn|change|convert)\s+(.+?)\s+(?:(?:into|to|be|as)\s+)?(?:an?\s+)?(right[- ]angled?(?: triangle)?|right triangle|isosceles(?: triangle)?|equilateral(?: triangle)?|square|rectangle|rhombus|parallelogram|regular(?: \w+)?)$/i.exec(text);
  const target = m && targetIn(m[1]!);
  if (!m || !target) return null;
  if (/^right[- ]angled?$/i.test(m[2]!) && target.ref === "named" && lettersOf(target.name).length === 1) return { do: "size", part: "angle", target, value: 90, unit: null, isKept: true };
  if (/^right[- ]angle$/i.test(m[2]!)) return { do: "size", part: "angle", target, value: 90, unit: null, isKept: true };
  const shape = /^right/i.test(m[2]!) ? "right" : m[2]!.toLowerCase().split(" ")[0]!;
  return { do: "become", shape: shape as "right", target };
};

const relate: Rule = (text) => {
  const HOW: [RegExp, "equal" | "parallel" | "perpendicular" | "horizontal" | "vertical"][] = [[/parallel/i, "parallel"], [/perpendicular|right angles/i, "perpendicular"], [/horizontal|level|flat/i, "horizontal"], [/vertical|upright/i, "vertical"], [/equal|same/i, "equal"]];
  const m = /^(?:make|set|keep)\s+(.+?)\s+(?:be\s+|to be\s+)?(equal(?: in length| in size)?|the same(?: length| size)?|congruent|parallel|perpendicular|at right angles|horizontal|vertical|level|upright)(?:\s+(?:to|as|with)\s+(.+)|\s+to each other)?$/i.exec(text) ?? /^(?:make|set)\s+([A-Z]{2})\s*(=)\s*([A-Z]{2})$/.exec(text);
  if (!m) return null;
  const how = m[2] === "=" ? "equal" : HOW.find(([is]) => is.test(m[2]!))?.[1];
  const [one, other] = [targetsIn(m[1]!), m[3] && !/^each other$/i.test(m[3]) ? targetsIn(m[3]) : []];
  if (!how || !one || !other) return null;
  return { do: "relate", how, targets: [...one, ...other] };
};

const size: Rule = (text) => {
  const half = /^make\s+(.+?)\s+(twice|double|half|three times|(?:\d+(?:\.\d+)?) times)\s+(?:as (?:big|large|long|wide|tall)|(?:the|its|their) (?:current |original )?size|bigger|larger|as big as it is)$/i.exec(text) ?? /^(double|halve|treble|triple)\s+(?:the size of\s+)?(.+)$/i.exec(text);
  if (half) {
    const isFirst = /^(?:double|halve|treble|triple)$/i.test(half[1]!);
    const [word, target] = isFirst ? [half[1]!.toLowerCase(), targetIn(half[2]!)] : [half[2]!.toLowerCase(), targetIn(half[1]!)];
    const factor = ({ twice: 2, double: 2, half: 0.5, halve: 0.5, "three times": 3, treble: 3, triple: 3 } as Record<string, number>)[word] ?? parseFloat(word);
    return target && factor > 0 ? { do: "scale", target, factor } : null;
  }
  const grown = /^make\s+(.+?)\s+(?:a (?:bit|little) )?(bigger|larger|smaller)$/i.exec(text);
  if (grown) {
    const target = targetIn(grown[1]!);
    return target && !(target.ref === "the" && target.kind === "graph") ? { do: "scale", target, factor: /small/i.test(grown[2]!) ? 2 / 3 : 1.5 } : null;
  }
  const isKept = /^(?:fix|keep|lock)\b/i.test(text);
  const withPart = new RegExp(`^(?:make|set|change|fix|keep|lock)\\s+(?:the\\s+)?(${PART})(?:\\s+(?:of|at)\\s+(.+?))?\\s*(?:to be|equal to|to|=|be|at|is|as)?\\s*(${NUM})(${DEG})?${UNIT}$`, "i").exec(text);
  if (withPart) {
    const part = partIn(withPart[1]!);
    const target = withPart[2] ? targetIn(withPart[2]) : targetIn("this");
    const value = num(withPart[3]);
    if (part && target && value > 0 && !["coordinates", "equation", "midpoint", "centre", "symmetry", "everything", "components"].includes(part)) return { do: "size", part, target, value, unit: unitIn(withPart[5]), isKept };
  }
  const plain = new RegExp(`^(?:make|set|change|fix|keep|lock|let)\\s+(.+?)\\s*(?:to be|equal to|to|=|be|at|is|equal)?\\s*(${NUM})(${DEG})?${UNIT}(?:\\s+(?:long|wide|across|high|tall))?$`, "i").exec(text);
  const target = plain && targetIn(plain[1]!);
  if (!plain || !target || !(num(plain[2]) > 0)) return null;
  const isAngle = plain[3] !== undefined || (target.ref === "named" && (target.kind === "angle" || (target.kind === null && lettersOf(target.name).length === 3))) || (target.ref === "the" && target.kind === "angle");
  return { do: "size", part: isAngle ? "angle" : null, target, value: num(plain[2]), unit: unitIn(plain[4]), isKept };
};

const label: Rule = (text) => {
  const m = /^(label|name|call|mark|rename)\s+(.+)$/i.exec(text);
  if (!m || /^mark/i.test(m[1]!) && new RegExp(NUM).test(m[2]!) && /number line/i.test(m[2]!)) return null;
  const rest = m[2]!;
  if (/^(?:all )?(?:the |its |my )?(?:vertices|corners|points)$/i.test(rest)) return { do: "setting", key: "hasNames", value: true };
  const shown = new RegExp(`^(?:all )?(?:of )?(?:the |its )?(${PART})(?:\\s+(?:of|in|on)\\s+(.+?))?(?:\\s+with (?:their|its) (?:lengths?|sizes?|values?|measurements?))?$`, "i").exec(rest);
  const part = shown && partIn(shown[1]!);
  const isPlural = shown && /s$|vertices/i.test(shown[1]!);
  if (shown && part && (isPlural || shown[2] || part !== "length") && !/^name|^call/i.test(m[1]!)) {
    const target = shown[2] ? targetIn(shown[2]) : null;
    if (!shown[2] || target) return { do: "show", part, target, isShown: true };
  }
  const said = /^(.+?)\s+(?:as|with(?: the (?:letter|name|label))?|to|to be|=)\s+(.+)$/i.exec(rest);
  const target = said && targetIn(said[1]!);
  if (said && target) return { do: "label", target, text: unquoted(said[2]!).slice(0, 40) };
  const split = splitTarget(rest);
  return split && split[1].length <= 24 ? { do: "label", target: split[0], text: unquoted(split[1]) } : null;
};

const show: Rule = (text) => {
  const m = /^(show|display|hide|measure|remove|take away|take off|turn on|turn off|switch on|switch off|write|give me|add)(?: me)?\s+(.+)$/i.exec(text);
  if (!m) return null;
  const isShown = !/^(?:hide|remove|take|turn off|switch off)/i.test(m[1]!);
  const rest = m[2]!;
  const setting = /^(?:all )?(?:the |its )?(grid(?:lines)?|axes|axis|coordinate axes|(?:point )?names|letters|snapping|labels? of the points|vertices|corner names)$/i.exec(rest);
  if (setting) {
    const word = setting[1]!.toLowerCase();
    return { do: "setting", key: word.startsWith("grid") ? "hasGrid" : /ax[ei]s/.test(word) ? "hasAxes" : word === "snapping" ? "isSnapping" : "hasNames", value: isShown };
  }
  if (/^(?:add|give me)/i.test(m[1]!) && !/\b(?:coordinates|measurements|lengths)\b/i.test(rest)) return null;
  if (!isShown && /^(?:all )?(?:the )?(?:shading|fill|colour|color)(?: (?:of|from|in) (.+))?$/i.test(rest)) {
    const of = /(?:of|from|in) (.+)$/i.exec(rest)?.[1];
    const target = of ? targetIn(of) : null;
    return of && !target ? null : { do: "unshade", target };
  }
  if (!isShown && /^(?:all )?(?:the )?(?:labels|measurements|values)$/i.test(rest)) return { do: "show", part: "everything", target: null, isShown };
  const part = new RegExp(`^(?:all )?(?:of )?(?:the |its |their )?(${PART})(?:\\s+of (?:the )?(?:sides|angles|points|corners|vertices))?(?:\\s+(?:of|in|on|for|at|between)\\s+(.+))?$`, "i").exec(rest);
  if (part) {
    const target = part[2] ? targetIn(part[2]) : null;
    const what = partIn(part[1]!);
    if (what && (!part[2] || target)) {
      // Taking away “the angles” could as well mean the angles themselves, but the labels are what can be put back.
      return !isShown && /^(?:remove|take)/i.test(m[1]!) && !/s$/i.test(part[1]!) ? null : { do: "show", part: what, target, isShown };
    }
  }
  if (!/^measure/i.test(m[1]!)) return null;
  const target = targetIn(rest);
  return target && { do: "show", part: target.ref === "named" && (target.kind === "angle" || (target.kind === null && lettersOf(target.name).length === 3)) ? "angle" : target.ref === "the" && target.kind === "angle" ? "angle" : "length", target, isShown };
};

const calculate: Rule = (text) => {
  const kindOf = /^(?:what (?:kind|type|sort) of (?:triangle|quadrilateral|shape|angle) is|describe|classify) (.+?)\??$/i.exec(text);
  if (kindOf) {
    const target = targetIn(kindOf[1]!);
    return target && { do: "describe", target };
  }
  const long = /^how (?:long|far|big|large|wide|tall) (?:is|are) (.+?)\??$/i.exec(text);
  const m = long ?? /^(?:calculate|find|work out|compute|determine|get|tell me|give me|what(?: is|'s|’s|s| are))\s+(?:me\s+)?(.+?)\??$/i.exec(text);
  if (!m) return null;
  const rest = m[1]!.trim();
  const between = /^(?:the )?(?:distance|length)\s+(?:from|between)\s+(?:points?\s+)?([A-Za-z]\d*)\s+(?:to|and)\s+(?:points?\s+)?([A-Za-z]\d*)$/i.exec(rest);
  if (between) return { do: "calculate", part: "length", target: { ref: "named", kind: "side", name: `${between[1]}${between[2]}`.toUpperCase() } };
  const part = new RegExp(`^(?:all )?(?:the |its |their )?(${PART})(?:\\s+(?:of|in|on|for|at)\\s+(.+))?$`, "i").exec(rest);
  if (part && !/^(?:side|sides|angles?)$/i.test(part[1]!)) {
    const what = partIn(part[1]!)!;
    const target = part[2] ? targetIn(part[2]) : null;
    if (part[2] && !target) return null;
    if (what === "midpoint") return { do: "construct", what: "midpoint", target, through: null };
    if (what === "symmetry") return { do: "construct", what: "symmetry", target, through: null };
    if (what === "everything") return { do: "show", part: what, target, isShown: true };
    return { do: "calculate", part: what, target };
  }
  const target = targetIn(rest);
  const isValue = target && (target.ref === "side" || (target.ref === "named" && [2, 3].includes(lettersOf(target.name).length) && (target.kind === null || ["side", "line", "angle"].includes(target.kind))) || (target.ref === "named" && target.kind === "angle") || (target.ref === "the" && (target.kind === "side" || target.kind === "angle") && !target.isMany));
  return isValue ? { do: "calculate", part: null, target } : null;
};

const CENTRES: Record<string, Construction> = { centroid: "centroid", circumcentre: "circumcentre", circumcenter: "circumcentre", incentre: "incentre", incenter: "incentre", orthocentre: "orthocentre", orthocenter: "orthocentre", centre: "centre", center: "centre", circumcircle: "circumcircle", incircle: "incircle", diagonals: "diagonals", diagonal: "diagonals" };
const FROM = "(?:from|through|at|passing through|that (?:goes|passes) through|going through)";
const construct: Rule = (said) => {
  const verb = new RegExp(`^(?:${DRAW}|find|bisect|halve|join|connect|show)\\b`, "i").exec(said);
  if (!verb) return null;
  const made = (what: Construction, target: string | undefined, through?: string): DiagramAsk | null => {
    const [one, other] = [target ? targetIn(target) : null, through ? targetIn(through) : null];
    return (target && !one) || (through && !other) ? null : { do: "construct", what, target: one, through: other, ...(/\bthrough\b/i.test(said) ? { isWhole: true } : {}) };
  };
  const joined = /^(?:join|connect)\s+(?:up\s+)?(?:points?\s+)?(.+?)\s+(?:to|and|with)\s+(.+)$/i.exec(said) ?? new RegExp(`^${DRAW}\\s+${ONE}(?:straight )?(line|segment|line segment|ray|vector|arrow)\\s+(?:from|between|joining)\\s+(.+?)\\s+(?:to|and)\\s+(.+)$`, "i").exec(said);
  if (joined) {
    const isTold = joined.length === 4;
    const ends = [joined.at(-2)!, joined.at(-1)!].map((end) => targetIn(/^[a-z]\d*$/.test(end) ? end.toUpperCase() : end));
    const extent = isTold && /ray/i.test(joined[1]!) ? "ray" : isTold && /vector|arrow/i.test(joined[1]!) ? "vector" : "segment";
    return ends.every((end) => end !== null && (end.ref !== "named" || lettersOf(end.name).length === 1)) ? { do: "join", targets: ends as Target[], extent } : null;
  }
  const halved = /^(?:bisect|halve)\s+(.+)$/i.exec(said);
  if (halved) {
    const target = targetIn(halved[1]!);
    const isAngle = target && ((target.ref === "named" && (target.kind === "angle" || lettersOf(target.name).length !== 2)) || (target.ref === "the" && (target.kind === "angle" || target.kind === "corner")));
    return target && { do: "construct", what: isAngle ? "bisector" : "perpendicular-bisector", target, through: null };
  }
  const text = said.slice(verb[0].length).trim().replace(/^(?:me\s+)?(?:(?:a|an|the|all|both|another|its|every)\s+)*/i, "").replace(/\s+(?:here|on (?:the|this) diagram)$/i, "");
  const across = new RegExp(`^(?:line\\s+)?(?:which is |that is |that's )?(perpendicular|parallel)(?: line)?\\s+to\\s+(.+?)\\s+${FROM}\\s+(.+)$`, "i").exec(text);
  if (across) return made(across[1]!.toLowerCase() as "parallel", across[2], across[3]);
  const through = new RegExp(`^(?:line|(?:line\\s+)?(perpendicular|parallel)(?: line)?)\\s+${FROM}\\s+(.+?)\\s+(?:(?:which is |that is )?(perpendicular|parallel)\\s+)?(?:to|onto|meeting)\\s+(.+)$`, "i").exec(text);
  if (through && (through[1] || through[3])) return made((through[1] ?? through[3])!.toLowerCase() as "parallel", through[4], through[2]);
  const perpendicular = new RegExp(`^(?:line\\s+)?perpendicular(?: line)?(?:\\s+(?:to\\s+(.+)|${FROM}\\s+(.+)))?$`, "i").exec(text);
  if (perpendicular) return made("perpendicular", perpendicular[1], perpendicular[2]);
  const parallel = /^(?:line\s+)?parallel(?: line)?(?:\s+to\s+(.+))?$/i.exec(text);
  if (parallel) return made("parallel", parallel[1]);
  const from = /^(heights?|altitudes?|medians?)(?:\s+(?:from|at|through)\s+(.+?))?(?:\s+(?:to|of|in)\s+(.+))?$/i.exec(text);
  if (from) return made(/^median/i.test(from[1]!) ? "median" : "height", from[3], from[2]);
  const middle = /^perpendicular bisectors?(?:\s+(?:of|to|for)\s+(.+))?$/i.exec(text);
  if (middle) return made("perpendicular-bisector", middle[1]);
  const bisector = /^(?:angle )?bisectors?(?:\s+(?:of|at|from|for)\s+(.+))?$/i.exec(text);
  if (bisector) return made("bisector", bisector[1]);
  const midpoint = /^mid-?points?(?:\s+(?:of|on|between)\s+(.+))?$/i.exec(text);
  if (midpoint) return made("midpoint", midpoint[1]?.replace(/^(?:points? )?([A-Z]) and (?:point )?([A-Z])$/i, (_, a: string, b: string) => `side ${a}${b}`));
  const tangent = new RegExp(`^tangents?(?: lines?)?(?:\\s+to\\s+(.+?))?(?:\\s+${FROM}\\s+(.+?))?(?:\\s+to\\s+(.+))?$`, "i").exec(text);
  if (tangent) return made("tangent", tangent[1] ?? tangent[3], tangent[2]);
  const symmetry = /^(?:lines? of symmetry|symmetry lines?|mirror lines?)(?:\s+(?:of|on|for|in)\s+(.+))?$/i.exec(text);
  if (symmetry) return made("symmetry", symmetry[1]);
  const meeting = /^(?:points? of )?(?:intersections?|crossing points?)(?:\s+(?:of|between|with)\s+(.+))?$/i.exec(text) ?? /^where\s+(.+?)\s+(?:meet|cross|intersect)$/i.exec(text) ?? /^points?\s+where\s+(.+?)\s+(?:meet|cross|intersect)$/i.exec(text);
  if (meeting) {
    const both = meeting[1] ? targetsIn(meeting[1]) : [];
    return both && both.length <= 2 ? { do: "construct", what: "intersection", target: both[0] ?? null, through: both[1] ?? null } : null;
  }
  const inside = /^radius(?:\s+(?:of|on|in|to|for)\s+(.+))?$/i.exec(text);
  if (inside && !/^(?:find|show)/i.test(said)) return made("radius", inside[1]);
  const centre = new RegExp(`^(${Object.keys(CENTRES).join("|")})(?:\\s+(?:of|for|around|in|to)\\s+(.+))?$`, "i").exec(text);
  return centre ? made(CENTRES[centre[1]!.toLowerCase()]!, centre[2]) : null;
};

const points: Rule = (text) => {
  const m = new RegExp(`^(?:${DRAW}|plot)\\s+(?:(?:the|a|an|these|some)\\s+)?(?:points?\\s+)?(?:(?:called\\s+)?[A-Z]\\s*)?(?:at\\s+)?((?:(?:,|and|\\s|[A-Z]\\s*(?=\\())*${PAIR}\\s*)+)(?:\\s*(?:called|named|labelled|and (?:call|label|name) (?:it|them))\\s+([A-Z](?:\\s*(?:,|and)\\s*[A-Z])*))?$`).exec(text.replace(/^[A-Z](?=[a-z])/, (letter) => letter.toLowerCase())) ?? new RegExp(`^(?:plot|add|draw|mark|put(?: in)?)\\s+(?:a\\s+)?points?\\s+([A-Za-z])\\s+at\\s+${PAIR}$`, "i").exec(text);
  if (!m) return null;
  const said = text.replace(/^\S+\s*/, "");
  const places = [...said.matchAll(new RegExp(PAIR, "g"))].map((p) => [num(p[1]), num(p[2])] as const);
  if (!places.flat().every(Number.isFinite) || (!/\bpoints?\b/i.test(text) && !/[A-Z]\s*\(/.test(text) && !/^(?:plot|mark|add|put)/i.test(text))) return null;
  const before = [...said.matchAll(new RegExp(`([A-Z])\\s*(?:at\\s*|\\s)?${PAIR}`, "g"))].map((p) => p[1]!);
  const after = /(?:called|named|labelled|(?:call|label|name) (?:it|them))\s+([A-Z][A-Z,\sand]*)$/.exec(said)?.[1]?.match(/[A-Z]/g) ?? [];
  return { do: "points", places, names: before.length === places.length ? before : after };
};

const FRACTIONS: Record<string, readonly [number, number]> = { "a half": [1, 2], half: [1, 2], "one half": [1, 2], "a third": [1, 3], "a quarter": [1, 4], "a fifth": [1, 5], "a sixth": [1, 6], "an eighth": [1, 8], "a tenth": [1, 10] };
const shade: Rule = (text) => {
  const m = /^(shade|fill|colou?r)(?: in)?\s+(.+)$/i.exec(text);
  if (!m) return null;
  const { rest, look } = fillIn(m[2]!);
  const inside = rest.replace(/^(?:only |just )?(?:the )?(?:area|part|region|inside|space|bit)\s+(?:of |in |inside |that is in |that's in )?/i, "") || "this";
  const sets = /^(.+?)\s*(\bunion\b|∪|∩|\bintersect(?:ion|ed with|s)?\b)\s*(.+)$/i.exec(rest);
  const pairOfSets = sets && [targetIn(sets[1]!), targetIn(sets[3]!)];
  if (pairOfSets?.every((target) => target !== null)) return { do: "shade", how: /union|∪/i.test(sets![2]!) ? "union" : "intersection", targets: pairOfSets, look };
  const together = /^(?:the |their |just the )?(intersection|overlap(?:ping (?:part|area|region))?|union|(?:part|area|region) (?:where they overlap|in both|they share)|where they overlap|both)(?:\s+(?:of|between|in)\s+(.+))?$/i.exec(rest);
  if (together) {
    const targets = together[2] ? targetsIn(together[2]) : [];
    return targets && { do: "shade", how: /union/i.test(together[1]!) ? "union" : "intersection", targets, look };
  }
  const less = /^(.+?)\s*,?\s*(?:but not|and not|except(?: for)?|outside(?: of)?|without|(?:that is |that's |which is )?not in(?:side)?|minus)\s+(.+)$/i.exec(inside);
  if (less) {
    const pair = [targetIn(less[1]!), targetIn(less[2]!.replace(/^inside /i, ""))];
    return pair.every((target) => target !== null) ? { do: "shade", how: "difference", targets: pair, look } : null;
  }
  const amount = /^(?:(\d+)\s*\/\s*(\d+)|(\d+)|(a half|half|one half|an? (?:third|quarter|fifth|sixth|eighth|tenth)))(?:\s+(?:of\s+)?(?:the\s+)?(?:parts?|sections?|squares|pieces|slices|sectors|strips))?(?:\s+(?:of|in|on)\s+(.+))?$/i.exec(rest);
  if (amount) {
    const target = amount[5] ? targetIn(amount[5]) : null;
    if (amount[5] && !target) return null;
    const [top, bottom] = amount[1] ? [Number(amount[1]), Number(amount[2])] : amount[3] ? [Number(amount[3]), null] : FRACTIONS[amount[4]!.toLowerCase()]!;
    return bottom === 0 || (bottom !== null && top > bottom) ? null : { do: "shade-parts", top, bottom, target, look };
  }
  const targets = targetsIn(inside);
  return targets && { do: "shade", how: "union", targets, look };
};

const DIVIDED: Record<string, number> = { half: 2, halves: 2, two: 2, thirds: 3, quarters: 4, fourths: 4, fifths: 5, sixths: 6, sevenths: 7, eighths: 8, ninths: 9, tenths: 10 };
const divide: Rule = (text) => {
  const along = /^(?:cut|split|divide)\s+(.+?)\s+(?:along|by|with|using)\s+(.+)$/i.exec(text);
  if (along) {
    const [target, by] = [targetIn(along[1]!), targetIn(along[2]!)];
    if (target && by) return { do: "cut", target, by };
  }
  const m = /^(?:divide|split|cut|partition|break|share)(?:\s+up)?\s+(.+?)\s+(?:up\s+)?(?:in|into|in to)\s+(.+)$/i.exec(text);
  const target = m && targetIn(m[1]!);
  if (!m || !target) return null;
  const how = m[2]!.replace(/^(?:an?|the)\s+/i, "").replace(/\bequal(?:ly)?(?:[- ]sized)?\s+/gi, "").trim();
  const made = (count: number, rows = 1, by: "parts" | "triangles" | "area" = "parts"): DiagramAsk | null => (by === "triangles" || (count * rows >= 2 && count <= 60 && rows <= 60) ? { do: "divide", target, how: by, count, rows } : null);
  if (/^triangles$/i.test(how)) return made(1, 1, "triangles");
  const word = DIVIDED[how.toLowerCase()];
  if (word) return made(word);
  const grid = /^(\d+)\s*(?:by|x|×)\s*(\d+)(?:\s+(?:grid|squares|parts|sections))?$/i.exec(how) ?? /^(\d+)\s+rows?\s+(?:and|by)\s+(\d+)\s+columns?$/i.exec(how);
  if (grid) return made(Number(grid[2]), Number(grid[1]));
  const rows = /^(\d+)\s+rows?$/i.exec(how);
  if (rows) return made(1, Number(rows[1]));
  const strips = /^(\d+)\s+(?:strips?|parts|sections|pieces) of (?:the same|equal) area$/i.exec(how);
  if (strips) return made(Number(strips[1]), 1, "area");
  const parts = /^(\d+)(?:\s+(?:parts|sections|pieces|slices|sectors|strips|columns|squares|areas|regions))?$/i.exec(how);
  return parts ? made(Number(parts[1])) : null;
};

const ABOUT = "(?:about|around|from|with cent(?:re|er)(?: at)?|cent(?:re|er)(?: at)?|using cent(?:re|er)|cent(?:red|ered) (?:at|on))";
const transform: Rule = (text) => {
  const flipped = /^(?:reflect|flip|mirror)\s+(.+?)(?:\s+(?:across|in|about|over|through|along|using)\s+(.+))?$/i.exec(text);
  if (flipped) {
    const target = targetIn(flipped[1]!);
    if (!target) return null;
    if (!flipped[2]) return { do: "reflect", target, mirror: null };
    const line = flipped[2].replace(/^(?:the )?(?:mirror )?(?:line )?(?=[xy]\b)/i, "").replace(/[−]/g, "-").replace(/\s+/g, " ").trim();
    if (/^(?:the )?x[- ]?axis$/i.test(line)) return { do: "reflect", target, mirror: "x-axis" };
    if (/^(?:the )?y[- ]?axis$/i.test(line)) return { do: "reflect", target, mirror: "y-axis" };
    if (/^y ?= ?x$/i.test(line)) return { do: "reflect", target, mirror: "y=x" };
    if (/^y ?= ?- ?x$/i.test(line)) return { do: "reflect", target, mirror: "y=-x" };
    const level = new RegExp(`^([xy]) ?= ?(${NUM})$`, "i").exec(line);
    if (level) return { do: "reflect", target, mirror: level[1]!.toLowerCase() === "x" ? { x: num(level[2]) } : { y: num(level[2]) } };
    const mirror = targetIn(line);
    return mirror && { do: "reflect", target, mirror: { line: mirror } };
  }
  const turned = /^(?:rotate|turn|spin)\s+(.+)$/i.exec(text);
  if (turned) {
    let rest = turned[1]!;
    const take = (pattern: RegExp) => {
      const found = pattern.exec(rest);
      if (found) rest = `${rest.slice(0, found.index)} ${rest.slice(found.index + found[0].length)}`.replace(/\s+/g, " ").trim();
      return found;
    };
    const way = take(/\b(?:(anti-?clockwise|counter-?clockwise)|clockwise)\b/i);
    const around = take(new RegExp(`\\s*\\b${ABOUT}\\s+(.+)$`, "i"));
    const by = take(new RegExp(`\\s*(?:\\b(?:by|through)\\s+)?(?:(?:an angle of )?(${NUM})${DEG}?|a (half|quarter|three[- ]quarter) turn)(?=\\s|$)`, "i"));
    const about = around ? placeIn(around[1]!) : null;
    const target = targetIn(rest);
    if (!by || !target || (around && !about)) return null;
    const degrees = by[2] ? { h: 180, q: 90, t: 270 }[by[2][0]!.toLowerCase() as "h"] : num(by[1]);
    // Half a turn is the same whichever way it goes.
    const isClockwise = way ? !way[1] : Math.abs(degrees) === 180 || Math.abs(degrees) === 360 ? false : null;
    return degrees === 0 ? null : { do: "rotate", target, degrees, isClockwise, about };
  }
  const moved = /^(translate|move|shift|slide)\s+(.+)$/i.exec(text);
  if (moved) {
    const isMoving = !/^translate$/i.test(moved[1]!);
    const pair = new RegExp(`^(.+?)\\s+(?:by|through|along)\\s+(?:the\\s+)?(?:vector\\s+)?${PAIR}$`, "i").exec(moved[2]!);
    if (pair) {
      const target = targetIn(pair[1]!);
      return target && { do: "translate", target, by: [num(pair[2]), num(pair[3])], isMoving };
    }
    const step = `(?:(${NUM})(?:\\s+(?:units?|squares?|places?))?\\s+(?:to the\\s+)?(right|left|up|down)|(right|left|up|down)\\s+(?:by\\s+)?(${NUM})(?:\\s+(?:units?|squares?|places?))?)(?:wards?)?`;
    const steps = new RegExp(`^(.+?)\\s+(?:by\\s+)?((?:${step}(?:\\s*(?:,|and)\\s*)?)+)$`, "i").exec(moved[2]!);
    const target = steps && targetIn(steps[1]!);
    if (!steps || !target) return null;
    const by: [number, number] = [0, 0];
    for (const m of steps[2]!.matchAll(new RegExp(step, "gi"))) {
      const [value, way] = [num(m[1] ?? m[4]), (m[2] ?? m[3])!.toLowerCase()];
      by[way === "left" || way === "right" ? 0 : 1] += way === "left" || way === "down" ? -value : value;
    }
    return by[0] === 0 && by[1] === 0 ? null : { do: "translate", target, by, isMoving };
  }
  const grown = new RegExp(`^(enlarge|scale|dilate|reduce|shrink|stretch)\\s+(.+?)\\s+(?:by|with|using)\\s+(?:an?\\s+)?(?:scale\\s+)?(?:factor\\s+)?(?:of\\s+)?(${NUM})(?:\\s+times)?(?:\\s*,?\\s*${ABOUT}\\s+(.+))?$`, "i").exec(text);
  if (!grown) return null;
  const [target, about] = [targetIn(grown[2]!), grown[4] ? placeIn(grown[4]) : null];
  const factor = num(grown[3]);
  return !target || !factor || (grown[4] && !about) ? null : { do: "enlarge", target, factor: /^(?:reduce|shrink)$/i.test(grown[1]!) && factor > 1 ? 1 / factor : factor, about };
};

const style: Rule = (text) => {
  const m = new RegExp(`^(?:make|turn|colou?r|draw|set|change)\\s+(.+?)\\s+(?:(?:to|to be|in|with)\\s+)?(${COLOR}|dashed|dotted|solid|thicker|thinner|bolder|bold)(?:\\s+lines?)?$`, "i").exec(text);
  const target = m && targetIn(m[1]!);
  if (!m || !target) return null;
  const word = m[2]!.toLowerCase();
  if (word === "dashed" || word === "dotted") return { do: "style", target, look: { isDashed: true } };
  if (word === "solid") return { do: "style", target, look: { isDashed: false } };
  if (/^(?:thicker|bold)/.test(word)) return { do: "style", target, look: { width: "thicker" } };
  if (word === "thinner") return { do: "style", target, look: { width: "thinner" } };
  const color = colorIn(word)!;
  // “Colour the triangle red” fills it in, where “make it red” is about its lines.
  return /^colou?r/i.test(text) ? { do: "shade", how: "union", targets: isOne(target), look: { fill: color === "ink" ? "graphite" : color } } : { do: "style", target, look: { color } };
};

const arrange: Rule = (text) => {
  if (/^(?:clear|empty|wipe)(?:\s+(?:everything|all|(?:the |this |my )?(?:whole )?(?:diagram|drawing|canvas|board)))?$/i.test(text) || /^(?:delete|remove|erase|rub out)\s+(?:everything|all(?: of it)?|the (?:whole|entire) (?:diagram|drawing))$/i.test(text)) return { do: "delete", target: "everything" };
  const gone = /^(?:delete|remove|erase|rub out|get rid of|take away|clear)\s+(.+)$/i.exec(text);
  if (gone) {
    // The diagram itself is an entry on the page, like any other.
    if (/^(?:the|this|my) (?:diagram|drawing|picture)$/i.test(gone[1]!)) return null;
    const target = targetIn(gone[1]!);
    return target && { do: "delete", target };
  }
  const front = /^(?:bring|send|move|put)\s+(.+?)\s+(?:to|in|at)\s+(?:the\s+)?(front|back|top|bottom)$/i.exec(text);
  if (front) {
    const target = targetIn(front[1]!);
    return target && { do: "arrange", how: /front|top/i.test(front[2]!) ? "front" : "back", target };
  }
  if (/^(?:unhide|show|bring back)\s+(?:(?:everything|all)|(?:everything |all )?(?:(?:of )?the |that is |that's |my )?hidden(?: (?:things?|objects?|shapes?|parts?|lines?|points?))?)$/i.test(text)) return { do: "arrange", how: "unhide", target: targetIn("everything")! };
  const again = /^(?:show\s+(.+?)\s+again|unhide\s+(.+))$/i.exec(text);
  if (again) {
    const target = targetIn(again[1] ?? again[2]!);
    return target && { do: "arrange", how: "unhide", target };
  }
  const m = /^(group|ungroup|lock|unlock|hide|duplicate|copy)\s+(.+?)(?:\s+together)?$/i.exec(text);
  const target = m && targetIn(m[2]!);
  return m && target ? { do: "arrange", how: m[1]!.toLowerCase().replace("copy", "duplicate") as "group", target } : null;
};

const compare: Rule = (text) => {
  const m = /^compare\s+(.+?)(?:\s+(?:with|to|and)\s+(?:the|its)\s+(?:original|image)(?:\s+shape)?)?$/i.exec(text) ?? /^(?:are|is)\s+(.+?)\s+(?:congruent|similar|the same (?:shape|size)|congruent or similar|similar or congruent)(?:\s+to\s+(.+?))?\??$/i.exec(text);
  if (!m) return null;
  const [one, other] = [targetsIn(m[1]!), m[2] ? targetsIn(m[2]) : []];
  return one && other ? { do: "compare", targets: [...one, ...other] } : null;
};

const settings: Rule = (text) => {
  const unit = /^(?:use|work in|measure in|change (?:the )?units? to|set (?:the )?units? to)\s+(mm|cm|m|km|in|ft|millimet(?:re|er)s|centimet(?:re|er)s|met(?:re|er)s|kilomet(?:re|er)s|inches|feet|no units?)$/i.exec(text);
  if (unit) return { do: "unit", unit: /^no/i.test(unit[1]!) ? "none" : unitIn(unit[1])! };
  if (/^zoom (?:in|out)(?: a (?:bit|little))?$/i.test(text)) return { do: "zoom", factor: /in/i.test(text) ? 1.5 : 1 / 1.5 };
  if (/^(?:fit (?:the |this )?(?:diagram|drawing|view|everything)|zoom to fit|show (?:me )?(?:everything|the whole (?:diagram|drawing)))$/i.test(text)) return { do: "fit" };
  const graph = /^(?:draw|plot|sketch|graph|add|show)\s+(?:the\s+)?(graph\s+of\s+|line\s+(?=y\b)|curve\s+)?(.+?)(\s+(?:on|to|onto|in)\s+(?:the|this|my)\s+(?:diagram|drawing|axes|canvas))?$/i.exec(text);
  if (!graph || !/(?<![a-z])[xy](?![a-z])/i.test(graph[2]!) || new RegExp(`\\b(?:${NOUN}|${SHAPE})\\b`, "i").test(graph[2]!)) return null;
  return graph[1] || graph[3] || /^y\s*(?:=|equals)/i.test(graph[2]!) ? { do: "graph", words: graph[2]!, isHere: graph[3] !== undefined } : null;
};

const numberLine: Rule = (text) => {
  const on = "(?:\\s+on\\s+(?:the|this|my)\\s+(?:number\\s+)?line)";
  const mark = new RegExp(`^(?:mark|show|plot|put|add|label)\\s+(?:an?\\s+)?(?:(open|hollow|empty|closed|filled)\\s+(?:circle|dot|point)\\s+(?:at|on)\\s+)?((?:${NUM}(?:\\s*,\\s*(?:and\\s+)?|\\s+and\\s+)?)+)${on}$`, "i").exec(text);
  if (mark) return { do: "mark", values: nums(mark[2]!), isOpen: /open|hollow|empty/i.test(mark[1] ?? "") };
  const jump = new RegExp(`^(?:(?:add|draw|show|make)\\s+a\\s+)?jump\\s+(?:(?:of\\s+)?([+−-]?\\d+(?:\\.\\d+)?)\\s+)?from\\s+(${NUM})(?:\\s+to\\s+(${NUM})|\\s+by\\s+([+−-]?\\d+(?:\\.\\d+)?))?${on}?$`, "i").exec(text);
  if (jump && (jump[1] || jump[3] || jump[4])) {
    const from = num(jump[2]);
    return { do: "jump", from, by: jump[3] ? num(jump[3]) - from : num((jump[1] ?? jump[4])!.replace("+", "")) };
  }
  const plain = text.replace(/\s+is\s+(?=less|greater|more|at)/gi, " ").replace(/\b(?:less than or equal to|at most)\b/gi, "≤").replace(/\b(?:(?:greater|more) than or equal to|at least)\b/gi, "≥").replace(/\bless than\b/gi, "<").replace(/\b(?:greater|more) than\b/gi, ">").replace(/<=/g, "≤").replace(/>=/g, "≥");
  const range = new RegExp(`^(?:show|mark|shade|draw|put|add)\\s+(?:the\\s+)?(?:(?:inequality|solution|range)\\s+)?(?:(${NUM})\\s*([<≤])\\s*)?[a-z]\\s*([<≤>≥])\\s*(${NUM})${on}$`, "i").exec(plain);
  if (range) {
    const [low, lowSign, sign, value] = [range[1], range[2], range[3]!, num(range[4])];
    if (low !== undefined) return /[<≤]/.test(sign) && num(low) < value ? { do: "range", from: num(low), isFromOpen: lowSign === "<", to: value, isToOpen: sign === "<" } : null;
    return /[<≤]/.test(sign) ? { do: "range", from: null, isFromOpen: false, to: value, isToOpen: sign === "<" } : { do: "range", from: value, isFromOpen: sign === ">", to: null, isToOpen: false };
  }
  const between = new RegExp(`^(?:shade|show|mark)\\s+(?:from|between)\\s+(${NUM})\\s+(?:to|and)\\s+(${NUM})${on}$`, "i").exec(text);
  return between && num(between[1]) < num(between[2]) ? { do: "range", from: num(between[1]), to: num(between[2]), isFromOpen: false, isToOpen: false } : null;
};

/** In the order they are tried. The more particular come first. */
const RULES: readonly Rule[] = [newModel, numberLine, settings, points, become, relate, size, transform, divide, compare, style, shade, construct, newShape, label, show, calculate, arrange];

// ---------------------------------------------------------------- sentences

const POLITE = /^(?:please|now|then|next|ok(?:ay)?|and|also|can you|could you|would you|will you|i want you to|i(?:'d| would) like (?:you )?to|i want to|let'?s|help me(?: to)?|mathlab|hey|hi)\b[\s,]*/i;
const NUMBERS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const NTHS: Record<string, number> = { half: 2, halves: 2, third: 3, thirds: 3, quarter: 4, quarters: 4, fifth: 5, fifths: 5, sixth: 6, sixths: 6, eighth: 8, eighths: 8, tenth: 10, tenths: 10 };
/** The same instruction without its politeness, and with its numbers as figures. */
function tidied(text: string): string {
  let rest = text.trim().replace(/[‘’]/g, "'").replace(/\s+/g, " ");
  for (let before = ""; before !== rest;) {
    before = rest;
    rest = rest.replace(POLITE, "");
  }
  const words = NUMBERS.slice(2).join("|");
  return rest
    .replace(/[\s,]*(?:,?\s*please|for me|thanks|thank you)\s*$/i, "").replace(/[\s.!?]+$/, "")
    // Two thirds, but not “the second third of it”.
    .replace(new RegExp(`\\b(one|${words}|\\d+)[ -](${Object.keys(NTHS).join("|")})\\b`, "gi"), (_, top: string, nth: string) => `${NUMBERS.indexOf(top.toLowerCase()) >= 0 ? NUMBERS.indexOf(top.toLowerCase()) : top}/${NTHS[nth.toLowerCase()]}`)
    .replace(new RegExp(`\\b(${words})\\b(?!-way)`, "gi"), (word) => String(NUMBERS.indexOf(word.toLowerCase())))
    .replace(/\banti clockwise\b/gi, "anticlockwise");
}

const VERBS = "draw|add|make|label|name|call|show|hide|shade|fill|reflect|flip|rotate|turn|translate|move|enlarge|scale|divide|split|calculate|find|work out|measure|mark|join|connect|delete|remove|construct|set|fix|colou?r|cut|compare|plot|group|lock|duplicate|copy|rename|bisect|use|create|sketch";
const BREAK = new RegExp(`(?:\\s*[;.]\\s+|\\s*,\\s*(?:and\\s+)?(?:then\\s+)?|\\s+(?:and\\s+)?then\\s+|\\s+and\\s+)(?=(?:${VERBS})\\b)`, "gi");
/** Longer than any instruction, and so something else, such as a question that was pasted in. */
const LONGEST = 240;

const oneAsk = (text: string): DiagramAsk | null => {
  for (const rule of RULES) {
    const ask = rule(text);
    if (ask) return ask;
  }
  return null;
};
/** What is asked for, in order. Null unless every part of it is an instruction about a diagram. */
export function readDiagram(said: string): DiagramAsk[] | null {
  if (said.length > LONGEST) return null;
  const text = tidied(said);
  if (!text) return null;
  const whole = oneAsk(text);
  if (whole) return [whole];
  const parts = text.split(BREAK).map((part) => part.trim()).filter(Boolean);
  if (parts.length < 2 || parts.length > 8) return null;
  const asks = parts.map((part) => oneAsk(tidied(part)));
  return asks.every((ask) => ask !== null) ? asks : null;
}

/** Whether it makes something new, which needs no diagram to be there already. */
export const isNew = (ask: DiagramAsk): boolean => ["draw", "model", "expand", "points"].includes(ask.do);

/** Whether it draws a shape or a model, whose names mean nothing else in MathLab. */
export const isDrawing = (ask: DiagramAsk): boolean => ["draw", "model", "expand"].includes(ask.do);

/**
 * How plainly it is about a diagram, for when nothing on one is chosen. 2 when
 * it names a kind of shape or its letters, 1 when it could be about a graph as
 * well, and 0 when it could be about anything.
 */
export function plainness(ask: DiagramAsk): 0 | 1 | 2 {
  const targets = targetsOf(ask);
  const isNamed = targets.some((target) => target.ref === "side" || (target.ref === "named" && (target.kind !== null || lettersOf(target.name).length > 1)) || (target.ref === "the" && target.kind !== null && !["graph", "line", "point", "two-way-table", "region", "text"].includes(target.kind)));
  if (isNamed || ["become", "join", "mark", "range", "jump"].includes(ask.do) || (ask.do === "graph" && ask.isHere)) return 2;
  return ["construct", "relate", "shade-parts", "divide", "cut"].includes(ask.do) || (ask.do === "shade" && ask.how !== "union") ? 1 : 0;
}
export function targetsOf(ask: DiagramAsk): Target[] {
  const found: unknown[] = [];
  if ("target" in ask) found.push(ask.target);
  if ("targets" in ask) found.push(...ask.targets);
  if ("through" in ask) found.push(ask.through);
  if ("by" in ask) found.push(ask.by);
  if ("mirror" in ask && ask.mirror !== null && typeof ask.mirror === "object" && "line" in ask.mirror) found.push(ask.mirror.line);
  if ("about" in ask && ask.about !== null && typeof ask.about === "object" && "point" in ask.about) found.push(ask.about.point);
  return found.filter((target): target is Target => typeof target === "object" && target !== null && "ref" in target);
}
