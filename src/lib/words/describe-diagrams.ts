import { rounded } from "@/lib/diagram/numbers";
import { lettersOf, type Construction, type DiagramAsk, type Kind, type Look, type NewShape, type Part, type Place, type Sizes, type Target } from "./diagram-words";

/** Says in a few words what an instruction would do to a diagram, before anything is changed. */

const a = (noun: string) => `${/^[aeiou]/i.test(noun) ? "an" : "a"} ${noun}`;
const NEW: Partial<Record<NewShape, string>> = { "right-triangle": "right-angled triangle", isosceles: "isosceles triangle", equilateral: "equilateral triangle", scalene: "scalene triangle", "regular-polygon": "regular polygon", segment: "line segment" };
const SIDED: Record<number, string> = { 5: "pentagon", 6: "hexagon", 7: "heptagon", 8: "octagon", 9: "nonagon", 10: "decagon" };
const MODEL: Record<string, string> = {
  "comparison-bars": "comparison bars", "part-whole-bars": "part–whole bars", "ratio-bars": "ratio bars", "fraction-bar": "a fraction bar", "percentage-bar": "a percentage bar", "area-model": "an area model", "fraction-product": "an area model",
  "number-line": "a number line", venn: "a Venn diagram", "two-way-table": "a two-way table", tree: "a probability tree",
};
const CONSTRUCTION: Record<Construction, string> = {
  perpendicular: "Draw a perpendicular", parallel: "Draw a line parallel", height: "Draw the height", median: "Draw the median", midpoint: "Mark the midpoint", bisector: "Bisect the angle", "perpendicular-bisector": "Draw the perpendicular bisector",
  tangent: "Draw the tangent", intersection: "Mark where lines cross", diagonals: "Draw the diagonals", radius: "Draw a radius", circumcircle: "Draw the circumcircle", incircle: "Draw the incircle", centroid: "Mark the centroid",
  circumcentre: "Mark the circumcentre", incentre: "Mark the incentre", orthocentre: "Mark the orthocentre", centre: "Mark the centre", symmetry: "Show the lines of symmetry",
};
const SHOWN: Partial<Record<Part, string>> = { angle: "angles", length: "lengths", symmetry: "lines of symmetry", shaded: "shaded fraction", everything: "measurements", coordinates: "coordinates", components: "components" };
const BECOMES = { right: "right-angled", isosceles: "isosceles", equilateral: "equilateral", regular: "regular" } as const;
const NTH = ["first", "second", "third", "fourth", "fifth"];
const NOUN: Partial<Record<Kind, string>> = { venn: "Venn diagram", bars: "bar", "two-way-table": "table", region: "shading", "number-line": "number line", "area-model": "area model" };
const plural = (noun: string) => (noun === "rhombus" ? "rhombuses" : /(?:x|s)$/.test(noun) ? `${noun}es` : `${noun}s`);

/** "Triangle ABC", "this side", "the circles". */
function nameOf(target: Target | "everything" | null): string {
  if (target === null) return "this";
  if (target === "everything") return "everything";
  if (target.ref === "exact") return "this";
  if (target.ref === "side") return target.which === "longest" || target.which === "shortest" ? `the ${target.which} side` : `the ${target.which}`;
  if (target.ref === "named") return target.kind && target.kind !== "side" ? `${target.kind} ${target.name}` : lettersOf(target.name).length === 1 ? `point ${target.name}` : target.name;
  const { kind, isMany, isIt, isEvery, which } = target;
  if (kind === null) return isEvery ? "everything" : isMany ? "these" : "this";
  const noun = NOUN[kind] ?? kind;
  if (which !== null) return `the ${which === "last" ? "last" : NTH[which]} ${noun}`;
  if (isEvery) return `every ${noun}`;
  return `${isIt ? (isMany ? "these" : "this") : "the"} ${isMany ? plural(noun) : noun}`;
}
const namesOf = (targets: readonly Target[]) => targets.map(nameOf).join(" and ");

const number = (value: number) => rounded(value, 3);
const list = (items: readonly string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);
const pair = ([x, y]: readonly [number, number]) => `(${number(x)}, ${number(y)})`;
/** A quarter turn is 90°, and a length has its unit if one was given. */
const sized = (value: number, unit: string | null | undefined) => `${number(value)}${unit && unit !== "none" ? ` ${unit}` : ""}`;

/** What was said about the sizes of something new: "with radius 3", "6 by 4". */
function sizesIn(shape: NewShape, { sides = [], named = {}, angles = [], width, height, radius, corners, centre, through, hypotenuse, unit }: Sizes): string {
  const long = (value: number) => sized(value, unit);
  if (through) return ` through ${list(through)}`;
  if (corners) return ["segment", "line", "ray", "vector"].includes(shape) ? ` from ${corners.map(pair).join(" to ")}` : ` with corners ${list(corners.map(pair))}`;
  if (shape === "angle") return angles.length > 0 ? ` of ${number(angles[0]!)}°` : "";
  if (width !== undefined && height !== undefined && shape === "rectangle") return ` ${number(width)} by ${long(height)}`;
  const said = [
    ...(centre ? [`centre ${pair(centre)}`] : []), ...(radius !== undefined ? [`radius ${long(radius)}`] : []),
    ...(width !== undefined ? [`${shape === "ellipse" ? "width" : "base"} ${long(width)}`] : []), ...(height !== undefined ? [`height ${long(height)}`] : []), ...(hypotenuse !== undefined ? [`hypotenuse ${long(hypotenuse)}`] : []),
    ...(sides.length > 0 ? [`${["segment", "vector"].includes(shape) ? "length" : sides.length === 1 ? "side" : "sides"} ${list(sides.map(long))}`] : []),
    ...(angles.length > 0 ? [`${angles.length === 1 ? "angle" : "angles"} ${list(angles.map((angle) => `${number(angle)}°`))}`] : []),
    ...Object.entries(named).map(([name, value]) => (lettersOf(name).length === 2 ? `${name} = ${long(value)}` : `angle ${name} = ${number(value)}°`)),
  ];
  return said.length > 0 ? ` with ${list(said)}` : "";
}
function numbersIn({ model, numbers: [one, two] }: Extract<DiagramAsk, { do: "model" }>): string {
  if (one === undefined) return "";
  if (model === "percentage-bar") return ` for ${number(one)}%`;
  if (two === undefined) return "";
  if (model === "number-line") return ` from ${number(one)} to ${number(two)}`;
  if (model === "fraction-bar") return ` for ${one}/${two}`;
  if (model === "ratio-bars") return ` for ${number(one)} : ${number(two)}`;
  if (model === "comparison-bars" || model === "part-whole-bars") return ` for ${number(one)} and ${number(two)}`;
  return model === "two-way-table" ? `, ${one} by ${two}` : "";
}
const about = (place: Place | null): string => (place === null ? "" : ` about ${typeof place === "string" ? (place === "origin" ? "the origin" : "its own centre") : "at" in place ? pair(place.at) : nameOf(place.point).replace(/^point /, "")}`);
function mirrorIn(mirror: Extract<DiagramAsk, { do: "reflect" }>["mirror"]): string {
  if (mirror === null) return "";
  if (typeof mirror === "string") return ` in ${mirror === "x-axis" || mirror === "y-axis" ? `the ${mirror}` : mirror === "y=x" ? "y = x" : "y = −x"}`;
  return ` in ${"line" in mirror ? nameOf(mirror.line) : "x" in mirror ? `x = ${number(mirror.x)}` : `y = ${number(mirror.y)}`}`;
}
function lookOf({ color, fill, isDashed, width }: Look): string {
  const named = color ?? fill;
  return named ? (named === "ink" ? "black" : named) : isDashed !== undefined ? (isDashed ? "dashed" : "solid") : (width ?? "different");
}
/** What a construction is made on: "of AB", "from A to BC", "to AB through C". */
function madeOn({ what, target, through }: Extract<DiagramAsk, { do: "construct" }>): string {
  const [on, from] = [target && nameOf(target), through && nameOf(through).replace(/^point /, "")];
  if (what === "perpendicular" || what === "parallel" || what === "tangent") return `${on ? ` to ${on}` : ""}${from ? ` ${what === "perpendicular" ? "from" : "through"} ${from}` : ""}`;
  return `${on ? ` of ${on}` : ""}${from ? ` ${what === "midpoint" ? "of" : "from"} ${from}` : ""}`;
}

export function diagramHeadline(ask: DiagramAsk): string {
  switch (ask.do) {
    case "draw": {
      const count = ask.sizes.count ?? 0;
      const noun = (ask.shape === "regular-polygon" && SIDED[count] ? `regular ${SIDED[count]}` : ask.shape === "polygon" && count ? `shape with ${count} sides` : NEW[ask.shape]) ?? ask.shape;
      const look = Object.keys(ask.look).length > 0 ? `${lookOf(ask.look)} ` : "";
      const sizes = sizesIn(ask.shape, ask.sizes);
      if (ask.copies) return `Draw ${ask.copies.count} ${ask.copies.isOverlapping ? "overlapping " : ""}${plural(noun)}${sizes}`;
      return `${ask.name ? `Draw ${look}${noun} ${ask.name}` : `Draw ${a(`${look}${noun}`)}`}${sizes}`;
    }
    case "model": return `Draw ${MODEL[ask.model]}${numbersIn(ask)}`;
    case "expand": return ask.isFactorising ? "Factorise with an area model" : "Multiply with an area model";
    case "graph": return `Draw the graph of ${ask.words.trim()} on the diagram`;
    case "points": return `Plot ${list(ask.places.map((place, i) => `${ask.names[i] ?? ""}${pair(place)}`))}`;
    case "join": {
      const ends = ask.targets.map((target) => nameOf(target).replace(/^point /, "")).join(" to ");
      return ask.extent === "segment" ? `Join ${ends}` : `Draw the ${ask.extent} from ${ends}`;
    }
    case "construct": {
      if (ask.what === "bisector" && ask.target) return `Bisect ${nameOf(ask.target)}`;
      if (ask.what === "intersection" && ask.target) return `Mark where ${ask.through ? `${nameOf(ask.target)} and ${nameOf(ask.through)}` : nameOf(ask.target)} cross`;
      return `${CONSTRUCTION[ask.what]}${madeOn(ask)}`;
    }
    case "relate": return `Make ${namesOf(ask.targets)} ${ask.how}`;
    case "become": return `Make ${nameOf(ask.target)} ${ask.shape in BECOMES ? BECOMES[ask.shape as keyof typeof BECOMES] : a(ask.shape)}`;
    case "size": {
      const value = ask.part === "angle" ? `${number(ask.value)}°` : sized(ask.value, ask.unit);
      const name = nameOf(ask.target);
      const isSaid = ask.part === null || ask.part === "length" || ask.part === "angle" || (ask.target.ref === "the" && ask.target.kind === null);
      return `${ask.isKept ? "Fix" : "Set"} ${isSaid && ask.part && ask.target.ref === "the" ? `the ${ask.part}` : isSaid ? name : `the ${ask.part} of ${name}`} ${ask.isKept ? "at" : "to"} ${value}`;
    }
    case "scale": return `Make ${nameOf(ask.target)} ${number(ask.factor)} times as big`;
    case "label": return `Label ${nameOf(ask.target)} as ${ask.text}`;
    case "show": {
      const show = ask.isShown ? "Show" : "Hide";
      const { target } = ask;
      if (target === null || (target.ref === "the" && target.kind === null)) return `${show} the ${SHOWN[ask.part] ?? ask.part}`;
      const isOwn = (ask.part === "angle" && nameOf(target).includes("angle ") && !nameOf(target).includes("triangle")) || (ask.part === "length" && target.ref === "named" && lettersOf(target.name).length === 2);
      return isOwn ? `${show} ${ask.part === "length" ? "the length of " : ""}${nameOf(target)}` : `${show} the ${SHOWN[ask.part] ?? ask.part} of ${nameOf(target)}`;
    }
    case "calculate": return `Work out ${ask.part ? `the ${ask.part}${ask.target ? ` of ${nameOf(ask.target)}` : ""}` : nameOf(ask.target)}`;
    case "describe": return `Say what kind of shape ${nameOf(ask.target)} is`;
    case "shade": {
      const look = Object.keys(ask.look).length > 0 && ask.look.fill ? ` ${ask.look.fill}` : "";
      if (ask.how === "intersection") return `Shade the overlap${ask.targets.length > 1 ? ` of ${namesOf(ask.targets)}` : ""}${look}`;
      if (ask.how === "difference") return `Shade ${nameOf(ask.targets[0]!)} without ${namesOf(ask.targets.slice(1))}${look}`;
      return `Shade ${ask.targets.length > 0 ? namesOf(ask.targets) : "both"}${look}`;
    }
    case "shade-parts": return ask.bottom === null ? `Shade ${ask.top} part${ask.top === 1 ? "" : "s"}` : `Shade ${ask.top}/${ask.bottom}`;
    case "unshade": return "Take the shading off";
    case "divide": return `Divide ${nameOf(ask.target)} into ${ask.how === "triangles" ? "triangles" : ask.rows > 1 ? `${ask.rows} rows of ${ask.count}` : `${ask.count} equal parts`}`;
    case "cut": return `Cut ${nameOf(ask.target)} along ${nameOf(ask.by)}`;
    case "reflect": return `Reflect ${nameOf(ask.target)}${mirrorIn(ask.mirror)}`;
    case "rotate": return `Rotate ${nameOf(ask.target)} ${number(ask.degrees)}°${ask.isClockwise === null || Math.abs(ask.degrees) === 180 ? "" : ask.isClockwise ? " clockwise" : " anticlockwise"}${about(ask.about)}`;
    case "translate": return `${ask.isMoving ? "Move" : "Translate"} ${nameOf(ask.target)} by ${pair(ask.by)}`;
    case "enlarge": return `Enlarge ${nameOf(ask.target)} by scale factor ${number(ask.factor)}${about(ask.about)}`;
    case "style": return `Make ${nameOf(ask.target)} ${lookOf(ask.look)}`;
    case "delete": return `Delete ${nameOf(ask.target)}`;
    case "arrange": {
      if (ask.how === "front" || ask.how === "back") return `Send ${nameOf(ask.target)} to the ${ask.how}`;
      if (ask.how === "unhide") return ask.target?.ref === "the" && ask.target.isEvery ? "Show everything that is hidden" : `Show ${nameOf(ask.target)} again`;
      return `${{ hide: "Hide", group: "Group", ungroup: "Ungroup", lock: "Lock", unlock: "Unlock", duplicate: "Duplicate" }[ask.how]} ${nameOf(ask.target)}`;
    }
    case "compare": return ask.targets.length > 1 ? `Compare ${namesOf(ask.targets)}` : `Compare ${nameOf(ask.targets[0] ?? null)}`;
    case "setting": return `${ask.key === "isSnapping" ? `Turn ${ask.value ? "on" : "off"}` : ask.value ? "Show" : "Hide"} ${{ hasGrid: "the grid", hasAxes: "the axes", hasNames: "the names", isSnapping: "snapping" }[ask.key]}`;
    case "unit": return ask.unit === "none" ? "Use no unit" : `Measure in ${ask.unit}`;
    case "fit": return "Fit the diagram";
    case "zoom": return ask.factor > 1 ? "Zoom in" : "Zoom out";
    case "mark": return `Mark ${list(ask.values.map(number))} on the number line`;
    case "range": return `Show ${rangeOf(ask)} on the number line`;
    case "jump": return `Jump from ${number(ask.from)} to ${number(ask.from + ask.by)}`;
  }
}
function rangeOf({ from, to, isFromOpen, isToOpen }: Extract<DiagramAsk, { do: "range" }>): string {
  if (from === null) return `x ${isToOpen ? "<" : "≤"} ${number(to ?? 0)}`;
  if (to === null) return `x ${isFromOpen ? ">" : "≥"} ${number(from)}`;
  return `${number(from)} ${isFromOpen ? "<" : "≤"} x ${isToOpen ? "<" : "≤"} ${number(to)}`;
}
