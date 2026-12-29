import { anyTriangle, freePlace, irregular, isosceles, middleOf, quadrilateral, regular, rightTriangle, triangleWith, type Built } from "@/lib/diagram/build";
import { upper } from "@/lib/diagram/compare";
import { findIn, imageNames } from "@/lib/diagram/describe";
import { gridStep, windowOf } from "@/lib/diagram/draw";
import {
  Draft, NO_LABEL, boundsOf, boundsOfAll, copied, edited, grouped, grownBy, hidden, labelled, layered, locked, movedBy, named, related, removed, styled, ungrouped, withAngle, withLength, withRadius, withScale, type NewConstraint,
} from "@/lib/diagram/edit";
import { fitted, PANEL, WIDE } from "@/lib/diagram/editor";
import { boxAround, boxCentre, boxes, distance, foot, insideAngles, degrees, minus, plus, polar, radians, type Box, type Pt } from "@/lib/diagram/geometry";
import { readGraph } from "@/lib/diagram/graph";
import { angleKind, describe, measuresOf, valueLatex, type Measure } from "@/lib/diagram/measure";
import { STROKE_WIDTHS, UNITS, idIn, isModel, newDiagram, sideIn, sideRef, type CentreKind, type Diagram, type DiagramSettings, type Model, type NumberLine, type Parts, type Style, type Unit, type Venn } from "@/lib/diagram/model";
import { MODELS, areaEquation, slotShaded, vennParts, withBarParts, withEvenParts } from "@/lib/diagram/models";
import { cleanNumber, rounded } from "@/lib/diagram/numbers";
import { endsOf } from "@/lib/diagram/pick";
import { centreOf, hasInside, lineAt, piecesOf, placeOf, resolve, sidesOf, type Resolved } from "@/lib/diagram/resolve";
import { shadedAs, divided } from "@/lib/diagram/shade";
import { signed } from "@/lib/diagram/terms";
import { TOOLS, angleShownIn, initialOptions, lengthPart, withImage, type OptionValue, type Picked, type ToolId } from "@/lib/diagram/tools";
import { canCalculateWith, saysItself } from "@/lib/diagram/values";
import type { Calculate } from "@/lib/visualisation/worked";
import { acrossFrom, angleIn, angleRef, baseOf, find, isOnLine, nameFor, nounFor, ownerOf, pointCalled, type Found, type Need, type Place as Looked } from "./diagram-targets";
import { factorsIn, lettersOf, type Construction, type DiagramAsk, type Look, type Part, type Place, type Sizes, type Target } from "./diagram-words";
import { read } from "./phrases";
import { Unsure, already, fail } from "./planning";

/**
 * Carries out what was asked of a diagram, on a copy of it. It uses the same
 * tools and the same geometry as the drawing itself, so that what is made from
 * words can be pulled about like anything else. It is told what is on the
 * diagram and what is chosen on it, and is never shown the rest of the page.
 */

interface Standing {
  /** What is chosen on the diagram, and what was made last. */
  selection: readonly string[];
  recent: readonly string[];
  /** How large the drawing is on the page, in pixels. */
  size: { width: number; height: number };
}
export interface Outcome {
  diagram: Diagram;
  selection: string[];
  recent: string[];
  /** Things to say, which may have maths between dollar signs. */
  notes: string[];
  /** Measurements to start calculations with. */
  measured: { id: string; measure: Measure }[];
  /** Whether to bring everything into view, and what has to be in view otherwise. */
  isFitted: boolean;
  made: string[];
}

const IT = (): Target => ({ ref: "the", kind: null, isMany: false, isIt: true, which: null, isEvery: false });
const exact = (...refs: string[]): Target => ({ ref: "exact", refs });
/** The same asks with one thing in them put in place of another. */
function swapped<T>(value: T, from: unknown, to: unknown): T {
  if (value === from) return to as T;
  if (Array.isArray(value)) return value.map((one) => swapped(one, from, to)) as T;
  return typeof value === "object" && value !== null ? (Object.fromEntries(Object.entries(value).map(([key, one]) => [key, swapped(one, from, to)])) as T) : value;
}
/** Beyond this many, choosing from a list is slower than pointing at the diagram. */
const MOST_WAYS = 6;
const HELD = "without breaking something else that has to stay true. Take that away in the panel beside the drawing first.";

class Work {
  parts: Parts;
  settings: DiagramSettings;
  selection: string[];
  recent: string[];
  readonly notes: string[] = [];
  readonly measured: Outcome["measured"] = [];
  readonly made = new Set<string>();
  isFitted = false;
  view: Diagram["view"];
  private last: Resolved | undefined;
  /** What is being asked now, so that a question about it can offer the same with one thing named. */
  current: DiagramAsk;

  constructor(private readonly diagram: Diagram, readonly standing: Standing, private readonly asks: DiagramAsk[]) {
    this.parts = { objects: diagram.objects, constraints: diagram.constraints };
    this.settings = diagram.settings;
    this.view = diagram.view;
    this.selection = [...standing.selection];
    this.recent = [...standing.recent];
    this.current = asks[0]!;
  }

  get resolved(): Resolved {
    if (this.last?.objects !== this.parts.objects) this.last = resolve(this.parts.objects, this.last);
    return this.last!;
  }
  get place(): Looked {
    return { parts: this.parts, resolved: this.resolved, selection: this.selection, recent: this.recent };
  }
  get outcome(): Outcome {
    const { parts, settings, view, selection, recent, notes, measured, isFitted } = this;
    const isThere = (ref: string) => findIn(parts, ownerOf(ref)) !== undefined;
    return { diagram: { ...this.diagram, ...parts, settings, view }, selection: selection.filter(isThere).map((ref) => ref.split("@")[0]!), recent: recent.filter(isThere), notes, measured, isFitted, made: [...this.made].filter(isThere) };
  }

  /** Sets the target of what is being asked, for one that was left out. */
  given(target: Target | null, key: "target" | "through" = "target"): Target {
    if (target) return target;
    const it = IT();
    this.current = { ...this.current, [key]: it } as DiagramAsk;
    return it;
  }
  /** Asks which was meant, offering each as the same instruction with that one named. */
  ask(message: string, from: unknown, ways: { label: string; to: unknown }[]): never {
    if (ways.length > MOST_WAYS) return fail(`${message} Choose it on the diagram first, or say its letters.`);
    const at = this.asks.findIndex((ask) => ask === this.asked);
    throw new Unsure(message, ways.map(({ label, to }) => ({ label, asks: this.asks.map((ask, i) => (i === at ? swapped(this.current, from, to) : ask)) })));
  }
  /** The one being carried out as it was asked, before anything left out of it was filled in. */
  asked: DiagramAsk | null = null;

  refs(target: Target, need: Need): string[] {
    const found = find(target, this.place, need);
    if ("refs" in found) return found.refs;
    if ("missing" in found) return this.corner(target, need) ?? fail(found.missing);
    const kind = target.ref === "the" ? target.kind : null;
    return this.ask(`Which ${nounFor(need, kind)}?`, target, found.among.map((ref) => ({ label: nameFor(this.parts, ref), to: exact(ref) })));
  }
  one(target: Target, need: Need): string {
    const refs = this.refs(target, need);
    if (refs.length > 1) return this.ask(`Which ${nounFor(need, target.ref === "the" ? target.kind : null)}?`, target, refs.map((ref) => ({ label: nameFor(this.parts, ref), to: exact(ref) })));
    return refs[0]!;
  }
  /** A′ is the corner of an image, which has no point of its own until something is built on it. */
  private corner(target: Target, need: Need): string[] | null {
    if (target.ref !== "named" || need !== "point" || !target.name.includes("′")) return null;
    for (const image of this.parts.objects) {
      const shown = this.resolved.get(image.id);
      if (image.kind !== "image" || shown?.kind !== "polygon") continue;
      const draft = new Draft(this.parts);
      const n = imageNames(this.parts, image).indexOf(target.name);
      if (n < 0) continue;
      const made = this.tooled("point", [{ ref: null, snap: { kind: "corner", at: shown.points[n]!, of: image.id, n } }], {}, draft.parts);
      return made;
    }
    return null;
  }

  /** Uses one of the drawing's own tools. */
  tooled(id: ToolId, picks: Picked[], options: Record<string, OptionValue> = {}, parts = this.parts): string[] {
    const tool = TOOLS[id];
    const made = tool.make({ parts, resolved: this.resolved, picks, options: { ...initialOptions(tool), ...options }, scale: this.view.scale });
    if ("problem" in made) return fail(made.problem);
    this.keep(made.parts, made.ids);
    if (made.note) this.notes.push(made.note);
    return made.ids;
  }
  at(id: string): Picked {
    return { ref: null, snap: { kind: "point", id, at: placeOf(this.resolved.get, id) ?? [0, 0] } };
  }
  on(ref: string): Picked {
    return { ref, snap: { kind: "free", at: [0, 0] } };
  }
  /** Keeps a change. What it made is what "it" means from now on. */
  keep(parts: Parts, made: readonly string[] = []): void {
    this.parts = parts;
    if (made.length === 0) return;
    for (const id of made) this.made.add(id);
    this.recent = [...made];
    this.selection = [...made];
  }
  /** Keeps a change that may not have been possible. */
  need(parts: Parts | null, problem: string): void {
    this.parts = parts ?? fail(problem);
  }
  relate(constraint: NewConstraint, what: string): void {
    this.need(related(this.parts, constraint), `${what} ${HELD}`);
  }
  name(ref: string): string {
    return nameFor(this.parts, ref);
  }
  set(change: Partial<DiagramSettings>): void {
    this.settings = { ...this.settings, ...change };
  }

  /** The three points of an angle. */
  arms(ref: string): [string, string, string] {
    const corner = angleIn(ref);
    const object = findIn(this.parts, ownerOf(ref));
    if (corner && object?.kind === "polygon") return [object.points.at(corner.n - 1)!, object.points[corner.n]!, object.points[(corner.n + 1) % object.points.length]!];
    return object?.kind === "angle" ? object.of : fail("That angle belongs to an image, so it follows the shape it came from.");
  }
  /** The two points at the ends of a side, for the constructions that need them. */
  ends(ref: string): [string, string] {
    return endsOf(this.parts, ref) ?? fail("That line has no two end points of its own.");
  }

  /** How long something of an ordinary size is, at the scale it is being looked at. */
  usual(pixels = 200): number {
    const { minor } = gridStep(this.view.scale);
    return cleanNumber(Math.max(minor, Math.round(pixels / this.view.scale / minor) * minor));
  }
  /** How far to move something new to where there is room for it. */
  room(points: readonly Pt[]): Pt {
    const { size: { width, height } } = this.standing;
    const { scale } = this.view;
    const { major } = gridStep(scale);
    // The panel for what is chosen lies over the right-hand side of a wide drawing.
    const seen = windowOf(this.view, width, height);
    const view = { ...seen, right: seen.right - (width >= WIDE ? PANEL / scale : 0) };
    const taken = this.parts.objects.filter((o) => o.kind !== "curve" && (o.kind !== "point" || o.isDot)).flatMap((o) => boundsOf(this.resolved.get(o.id)) ?? []);
    return freePlace(boxAround(points)!, taken, view, major, 40 / scale);
  }
}

// ------------------------------------------------------------------- sizes

const IN_METRES: Partial<Record<Unit, number>> = { mm: 0.001, cm: 0.01, m: 1, km: 1000, in: 0.0254, ft: 0.3048 };
/** How many of the diagram's own units one of another unit is. A diagram without a unit takes the first that is used. */
function inUnits(work: Work, said: string | null | undefined): number {
  const unit = UNITS.find((one) => one === said);
  if (!unit || unit === "none" || unit === work.settings.unit) return 1;
  if (work.settings.unit === "none") {
    work.set({ unit });
    return 1;
  }
  return IN_METRES[unit]! / IN_METRES[work.settings.unit]!;
}

function shapeFor(ask: Extract<DiagramAsk, { do: "draw" }>, usual: number): Built | { problem: string } {
  const { shape, sizes: { named: told, count = 5, ...given }, name } = ask;
  if (told) return triangleNamed(ask, told, usual);
  switch (shape) {
    case "triangle": return anyTriangle(given, usual);
    case "scalene": return given.sides && new Set(given.sides).size < given.sides.length ? { problem: "The sides of a scalene triangle are all different." } : anyTriangle(given, usual);
    case "right-triangle": return rightTriangle(given, usual);
    case "isosceles": return isosceles(given, usual);
    case "equilateral": return regular(3, { ...given, ...(given.height === undefined ? {} : { sides: [(2 * given.height) / Math.sqrt(3)] }) }, usual);
    case "square": case "rectangle": case "rhombus": case "parallelogram": case "trapezium": case "kite": return quadrilateral(shape, given, usual);
    case "regular-polygon": return regular(count, given, usual);
    default: {
      const corners = lettersOf(name).length || count;
      return corners === 4 ? quadrilateral("quadrilateral", given, usual) : given.sides || given.angles ? { problem: "Those sizes don’t settle a shape with so many sides. Draw it, and then set each side." } : irregular(corners, usual);
    }
  }
}
/** "Triangle ABC with AB = 5, BC = 4 and angle ABC = 60". */
function triangleNamed({ shape, name, sizes }: Extract<DiagramAsk, { do: "draw" }>, told: Record<string, number>, usual: number): Built | { problem: string } {
  const letters = lettersOf(name).length > 0 ? lettersOf(name) : [...new Set(Object.keys(told).flatMap(lettersOf))];
  if (!["triangle", "right-triangle", "isosceles", "scalene", "equilateral"].includes(shape)) return { problem: "Sides can only be given by their letters for a triangle. Draw the shape, and then set each side." };
  if (letters.length !== 3) return { problem: "A triangle has three corners, so give three letters, such as AB = 5, BC = 4 and angle ABC = 60." };
  const sides: (number | null)[] = [null, null, null];
  const angles: (number | null)[] = [null, null, null];
  for (const [key, value] of Object.entries(told)) {
    const at = lettersOf(key).map((letter) => letters.indexOf(letter));
    if (at.includes(-1)) return { problem: `${key} isn’t part of triangle ${letters.join("")}.` };
    if (at.length === 3) angles[at[1]!] = value;
    else sides[(at[0]! + 1) % 3 === at[1] ? at[0]! : at[1]!] = value;
  }
  if (sizes.sides || sizes.width || sizes.angles) return { problem: "Give every side by its letters, or none of them." };
  if (shape === "right-triangle" && !angles.includes(90)) angles[1] ??= 90;
  const made = triangleWith({ sides, angles }, usual);
  return "problem" in made || shape !== "right-triangle" ? made : { ...made, angle: { n: Math.max(0, angles.indexOf(90)), value: 90 } };
}
const namesFor = ({ name, sizes }: Extract<DiagramAsk, { do: "draw" }>): string[] => (name ? lettersOf(name) : sizes.named ? [...new Set(Object.keys(sizes.named).flatMap(lettersOf))] : []);

// ------------------------------------------------------------------ drawing

function drawn(work: Work, ask: Extract<DiagramAsk, { do: "draw" }>): void {
  if (ask.copies) {
    const { copies: { count, isOverlapping }, ...one } = ask;
    const ids: string[] = [];
    for (let i = 0; i < count; i += 1) {
      drawn(work, one);
      const id = work.recent[0]!;
      if (isOverlapping && ids.length > 0) {
        // Each goes partly over the one before it.
        const [before, box] = [ids.at(-1)!, id].map((each) => boundsOf(work.resolved.get(each))!) as [Box, Box];
        const by: Pt = [before.left - box.left + (before.right - before.left) * 0.6, before.bottom - box.bottom];
        work.parts = movedBy(work.parts, new Set([id]), by) ?? work.parts;
      }
      ids.push(id);
    }
    return work.keep(work.parts, ids);
  }
  const by = inUnits(work, ask.sizes.unit);
  const sizes = by === 1 ? ask.sizes : scaled(ask.sizes, by);
  const it = { ...ask, sizes };
  const letters = namesFor(it);
  const taken = letters.filter((letter) => pointCalled(work.place, letter));
  const isBare = Object.values(ask.sizes).every((value) => value === undefined) || (Object.keys(ask.sizes).length === 1 && ask.sizes.count !== undefined);
  // “Draw triangle ABC” joins up points that are there already.
  if (letters.length > 2 && taken.length === letters.length && isBare) return joinedUp(work, letters, ask);
  if (taken.length > 0 && !(["segment", "line", "ray", "vector"].includes(ask.shape) && taken.length === 2)) fail(`There is already a point ${taken[0]} on this diagram. Use other letters, or rename that one first.`);
  if (sizes.corners || sizes.centre) work.set({ hasAxes: true });
  const ids = ["circle", "semicircle", "sector", "arc", "ellipse"].includes(ask.shape) ? [roundOne(work, it)] : ["angle", "segment", "line", "ray", "vector"].includes(ask.shape) ? straight(work, it, letters) : [polygonOf(work, it, letters)];
  work.keep(styled(work.parts, new Set(ids), styleFrom(ask.look, true)), ids.slice(-1));
}
const scaled = (sizes: Sizes, by: number): Sizes => {
  const grow = (value: number | undefined) => (value === undefined ? undefined : value * by);
  return { ...sizes, sides: sizes.sides?.map((s) => s * by), width: grow(sizes.width), height: grow(sizes.height), radius: grow(sizes.radius), hypotenuse: grow(sizes.hypotenuse), ...(sizes.named ? { named: Object.fromEntries(Object.entries(sizes.named).map(([key, value]) => [key, lettersOf(key).length === 2 ? value * by : value])) } : {}) };
};
function joinedUp(work: Work, letters: readonly string[], ask: Extract<DiagramAsk, { do: "draw" }>): void {
  const points = letters.map((letter) => pointCalled(work.place, letter)!);
  const isThere = work.parts.objects.some((o) => o.kind === "polygon" && o.points.length === points.length && points.every((id) => o.points.includes(id)));
  if (isThere) already(`${upper(letters.join(""))} is on the diagram already.`);
  const draft = new Draft(work.parts);
  const id = draft.polygon(points);
  work.keep(styled(draft.parts, new Set([id]), styleFrom(ask.look, true)), [id]);
}

function polygonOf(work: Work, ask: Extract<DiagramAsk, { do: "draw" }>, letters: readonly string[]): string {
  const { corners, centre } = ask.sizes;
  const draft = new Draft(work.parts);
  let built: Built;
  if (corners) {
    const wanted = lettersOf(ask.name).length || { triangle: 3, "right-triangle": 3, isosceles: 3, equilateral: 3, scalene: 3, polygon: corners.length, "regular-polygon": corners.length }[ask.shape as string] || 4;
    if (corners.length !== wanted) return fail(`That shape has ${wanted} corners, and ${corners.length} were given.`);
    built = { points: [...corners], sides: [], angles: [] };
  } else {
    const made = shapeFor(ask, work.usual());
    if ("problem" in made) return fail(made.problem);
    const by = centre ? minus(centre, middleOf(made.points)) : work.room(made.points);
    built = { ...made, points: made.points.map((p) => plus(p, by).map(cleanNumber) as unknown as Pt) };
  }
  const { points, shape, angle, equal = [], parallel, sides, angles, note } = built;
  if (letters.length > 0 && letters.length !== points.length) return fail(`That shape has ${points.length} corners, so it needs ${points.length} letters.`);
  const ids = points.map((p, i) => draft.point(p, letters[i] ? { name: letters[i] } : {}));
  const id = draft.polygon(ids, shape);
  if (angle) draft.bind({ kind: "angle", of: [ids.at(angle.n - 1)!, ids[angle.n]!, ids[(angle.n + 1) % ids.length]!], value: angle.value });
  for (const [a, b] of equal) draft.bind({ kind: "equal", of: [sideRef(id, a), sideRef(id, b)] });
  if (parallel) draft.bind({ kind: "parallel", of: [sideRef(id, parallel[0]), sideRef(id, parallel[1])] });
  const labels = { ...Object.fromEntries(sides.map((n) => [`side:${n}`, { ...NO_LABEL, hasValue: true }])), ...Object.fromEntries(angles.map((n) => [`angle:${n}`, { ...NO_LABEL, hasValue: true }])) };
  draft.change(id, "polygon", (o) => ({ ...o, labels }));
  work.parts = draft.parts;
  if (note) work.notes.push(note);
  return id;
}

function roundOne(work: Work, { shape, sizes, name }: Extract<DiagramAsk, { do: "draw" }>): string {
  const draft = new Draft(work.parts);
  const [width, height] = [sizes.width ?? work.usual(), sizes.height ?? (sizes.width ?? work.usual()) * 0.6];
  const r = sizes.radius ?? (sizes.width === undefined ? work.usual(100) : sizes.width / 2);
  const [x, y] = shape === "ellipse" ? [width / 2, height / 2] : [r, r];
  if (sizes.sides || sizes.corners) return fail(`Give the radius of ${shape === "arc" || shape === "ellipse" ? "an" : "a"} ${shape}, such as “radius 3”.`);
  const c: Pt = sizes.centre ?? work.room([[-x, -y], [x, y]]);
  const [letter] = lettersOf(name);
  const centre = draft.point(c, { isDot: true, ...(letter ? { name: letter } : {}) });
  if (shape === "ellipse") return finish(draft, draft.add({ kind: "ellipse", centre, rx: width / 2, ry: height / 2, tilt: 0 }), sizes.width === undefined ? [] : ["rx", "ry"]);
  if (shape === "circle") return finish(draft, draft.add({ kind: "circle", centre, radius: { by: "length", value: r } }), sizes.radius === undefined ? [] : ["radius"]);
  const angle = shape === "semicircle" ? 180 : (sizes.angles?.[0] ?? 60);
  if (angle >= 360) return fail("The angle of a sector is less than 360°.");
  const [from, to] = [draft.point(polar(c, r, 0)), draft.point(polar(c, r, radians(angle)))];
  return finish(draft, draft.add({ kind: "arc", form: shape === "sector" ? "sector" : shape === "semicircle" ? "segment" : "arc", of: [centre, from, to] }), [...(sizes.radius === undefined ? [] : ["radius"]), ...(sizes.angles ? ["angle"] : [])]);

  function finish(made: Draft, id: string, shown: string[]): string {
    work.parts = shown.reduce((parts, part) => labelled(parts, id, part, { hasValue: true }), made.parts);
    return id;
  }
}

function straight(work: Work, { shape, sizes }: Extract<DiagramAsk, { do: "draw" }>, letters: readonly string[]): string[] {
  const draft = new Draft(work.parts);
  const long = sizes.sides?.[0] ?? sizes.width ?? null;
  const usual = work.usual();
  if (shape === "angle") {
    const angle = sizes.angles?.[0] ?? 60;
    if (angle >= 360) return fail("An angle in a diagram is less than 360°.");
    const reach = usual * 0.7;
    const turn = polar([0, 0], reach, radians(angle));
    const by = work.room([[0, 0], [reach, 0], turn]);
    const [a, v, b] = [[reach, 0], [0, 0], turn].map((p, i) => ({ p: plus(p as unknown as Pt, by), letter: letters[i] })) as { p: Pt; letter?: string }[] as [{ p: Pt; letter?: string }, { p: Pt; letter?: string }, { p: Pt; letter?: string }];
    const [one, corner, other] = [a, v, b].map(({ p, letter }) => draft.point(p, letter ? { name: letter } : {})) as [string, string, string];
    draft.segment(corner, one);
    draft.segment(corner, other);
    if (sizes.angles) draft.bind({ kind: "angle", of: [one, corner, other], value: angle });
    const id = draft.add({ kind: "angle", of: [one, corner, other], isReflex: angle > 180, labels: { angle: { ...NO_LABEL, hasValue: true } } });
    work.parts = draft.parts;
    return [id];
  }
  const extent = shape as "segment" | "line" | "ray" | "vector";
  const known = letters.map((letter) => pointCalled(work.place, letter));
  if (known.length === 2 && known.every((id) => id !== null)) {
    joinPoints(work, [known[0]!, known[1]!], extent === "line" ? "line" : extent);
    return work.made.size > 0 ? [[...work.made].at(-1)!] : [];
  }
  // “The vector (3, 4)” goes that far across and up, from wherever there is room for it.
  const isVector = extent === "vector" && sizes.centre !== undefined;
  const ends: [Pt, Pt] = sizes.corners ? [sizes.corners[0]!, sizes.corners[1]!] : isVector ? [[0, 0], sizes.centre!] : [[0, 0], [long ?? usual, 0]];
  if (sizes.corners && sizes.corners.length !== 2) return fail("A line goes between two points.");
  if (distance(...ends) < 1e-9) return fail("Those are the same place, so there is no line between them.");
  const by = sizes.corners ? ([0, 0] as Pt) : work.room(ends);
  const [a, b] = ends.map((p, i) => draft.point(plus(p, by), letters[i] ? { name: letters[i] } : {})) as [string, string];
  const id = draft.segment(a, b, extent);
  work.parts = long !== null ? labelled(draft.parts, id, "length", { hasValue: true }) : isVector ? labelled(draft.parts, id, "components", { hasValue: true }) : draft.parts;
  return [id];
}

function joinPoints(work: Work, [a, b]: [string, string], extent: "segment" | "line" | "ray" | "vector"): void {
  if (a === b) fail("Those are the same point. Say two different ones.");
  const isJoined = work.parts.objects.some((o) => (o.kind === "line" && o.extent === extent && o.course.by === "points" && o.course.of.includes(a) && o.course.of.includes(b)) || (extent === "segment" && o.kind === "polygon" && o.points.some((id, i) => (id === a && o.points[(i + 1) % o.points.length] === b) || (id === b && o.points[(i + 1) % o.points.length] === a))));
  if (isJoined) already(`${work.name(a).replace("point ", "")} and ${work.name(b).replace("point ", "")} are joined already.`);
  const draft = new Draft(work.parts);
  const id = draft.segment(a, b, extent);
  work.keep(draft.parts, [id]);
}

function addModel(work: Work, model: keyof typeof MODELS, numbers: readonly number[], texts: readonly (readonly string[])[]): void {
  const make = MODELS[model] as (c: Pt, numbers?: readonly number[], texts?: readonly (readonly string[])[]) => ReturnType<(typeof MODELS)[typeof model]>;
  const bare = make([0, 0], numbers.length > 0 ? numbers : undefined, texts.length > 0 ? texts : undefined);
  // It comes out as large on the page as it does at the usual scale.
  const size = 40 / work.view.scale;
  const [width, height] = [bare.width * size, bare.height * size];
  const [x, y] = work.room([[0, 0], [width, height]]);
  const draft = new Draft(work.parts);
  const id = draft.add({ ...bare, x, y, width, height });
  work.keep(draft.parts, [id]);
}

async function expanded(work: Work, { words, isFactorising }: Extract<DiagramAsk, { do: "expand" }>, math: Calculate): Promise<void> {
  let said = words;
  if (isFactorising) {
    const latex = read(words, {})?.[0]?.latex ?? fail("That isn’t something to factorise.");
    const result = await math("operate", { op: "transform", expression: latex, into: "factorised" });
    if (result.status !== "done") return fail(result.issue.message);
    said = result.value.latex.replace(/\\left|\\right|\\,|\\cdot|\s/g, "").replace(/\^\{?2\}?/g, "²").replace(/[{}]/g, "");
    if (!/\(/.test(said)) fail("That doesn’t factorise into brackets, so it has no rectangle to draw.");
  }
  const factors = factorsIn(said);
  if (!factors) return fail("An area model shows two things multiplied together, such as (x + 3)(x + 2) or 23 × 14.");
  if ("fractions" in factors) {
    const [a, b, c, d] = factors.fractions as [number, number, number, number];
    if (b < 1 || d < 1 || b > 24 || d > 24 || a > b || c > d) fail("An area model shows fractions no larger than 1, with bottoms up to 24.");
    return addModel(work, "fraction-product", [a, b, c, d], []);
  }
  addModel(work, "area-model", [], factors.map((side) => side.map((term) => signed(term).replace(/^-/, "−"))));
  const model = findIn(work.parts, work.recent[0]!);
  const equation = model?.kind === "area-model" ? areaEquation(model) : null;
  if (equation) work.notes.push(`$${isFactorising ? equation.split("=").reverse().join("=") : equation}$`);
}

async function graphed(work: Work, words: string, math: Calculate): Promise<void> {
  const latex = read(words, {})?.[0]?.latex ?? fail(`“${words}” isn’t something to draw a graph of.`);
  const found = await readGraph(latex, math);
  if ("problem" in found) return fail(found.problem);
  const draft = new Draft(work.parts);
  const colors = ["blue", "red", "green", "violet", "ochre"] as const;
  const id = draft.add({ kind: "curve", latex, json: found.json, style: { color: colors[work.parts.objects.filter((o) => o.kind === "curve").length % colors.length] } });
  work.set({ hasAxes: true });
  work.keep(draft.parts, [id]);
}

function plotted(work: Work, places: readonly Pt[], names: readonly string[]): void {
  const draft = new Draft(work.parts);
  const taken = names.find((name) => pointCalled(work.place, name));
  if (taken) fail(`There is already a point ${taken} on this diagram.`);
  const ids = places.map((at, i) => draft.point(at, { isDot: true, ...(names[i] ? { name: names[i] } : {}) }));
  work.set({ hasAxes: true });
  work.keep(draft.parts, ids);
}

// ------------------------------------------------------------- constructions

const CENTRE_OF: Partial<Record<Construction, CentreKind>> = { centroid: "centroid", circumcentre: "circumcentre", incentre: "incentre", orthocentre: "orthocentre", centre: "centre" };

function constructed(work: Work, ask: Extract<DiagramAsk, { do: "construct" }>): void {
  const { what, isWhole = false } = ask;
  const which = CENTRE_OF[what];
  if (which) return centred(work, ask, which);
  switch (what) {
    case "perpendicular": return dropped(work, ask, isWhole);
    case "parallel": {
      const through = ask.through ?? fail("Say which point it goes through, such as “Draw a line parallel to AB through C”.");
      const point = work.one(through, "point");
      const line = work.one(work.given(ask.target), "side");
      if (isOnLine(work.place, placeOf(work.resolved.get, point)!, line)) fail(`${upper(work.name(point))} is on that line already, so a parallel line through it would lie on top.`);
      work.tooled("parallel", [work.on(line), work.at(point)]);
      return;
    }
    case "height": case "median": return fromCorner(work, ask, what);
    case "midpoint": {
      const target = work.given(ask.target);
      // Two points needn't be joined to have a middle.
      const pair = target.ref === "named" && lettersOf(target.name).length === 2 ? lettersOf(target.name).map((letter) => pointCalled(work.place, letter)) : [];
      if (pair.length === 2 && pair[0] && pair[1]) return void work.tooled("midpoint", [work.at(pair[0]), work.at(pair[1])]);
      const ids = work.refs(target, "side").flatMap((ref) => work.tooled("midpoint", [work.on(ref)]));
      work.keep(work.parts, ids);
      return;
    }
    case "bisector": {
      const refs = work.refs(work.given(ask.target), "angle").map((ref) => work.arms(ref));
      work.keep(work.parts, refs.flatMap((arms) => work.tooled("bisector", arms.map((id) => work.at(id)))));
      return;
    }
    case "perpendicular-bisector": {
      const refs = work.refs(work.given(ask.target), "side");
      work.keep(work.parts, refs.flatMap((ref) => work.tooled("perpendicular-bisector", [work.on(ref)])));
      return;
    }
    case "tangent": return touching(work, ask);
    case "intersection": return crossed(work, ask);
    case "diagonals": {
      const shape = findIn(work.parts, work.one(work.given(ask.target), "polygon"));
      if (shape?.kind !== "polygon" || shape.points.length < 4) return fail("A triangle has no diagonals. They join corners that aren’t next to each other.");
      const n = shape.points.length;
      const draft = new Draft(work.parts);
      const pairs = shape.points.flatMap((a, i) => shape.points.slice(i + 2).filter((_, j) => i > 0 || i + 2 + j < n - 1).map((b) => [a, b] as const));
      const fresh = pairs.filter(([a, b]) => !draft.objects.some((o) => o.kind === "line" && o.course.by === "points" && o.course.of.includes(a) && o.course.of.includes(b)));
      if (fresh.length === 0) already("Its diagonals are drawn already.");
      const ids = fresh.map(([a, b]) => draft.segment(a, b));
      work.keep(draft.parts, ids);
      return;
    }
    case "radius": {
      const circle = findIn(work.parts, work.one(work.given(ask.target), "circle"));
      if (circle?.kind !== "circle") return fail("Choose a circle.");
      const draft = new Draft(work.parts);
      const edge = circle.radius.by === "point" ? circle.radius.id : draft.add({ kind: "point", at: { by: "on", of: circle.id, t: radians(30) }, isDot: true, name: draft.nextName() });
      const id = draft.segment(circle.centre, edge);
      work.keep(labelled(draft.parts, id, "length", { text: "r" }), [id]);
      return;
    }
    case "circumcircle": case "incircle": work.tooled(what, [work.on(work.one(work.given(ask.target), "triangle"))]); return;
    case "symmetry": {
      const id = work.one(work.given(ask.target), "shape");
      work.keep(work.parts, work.tooled("symmetry", [work.on(id)]));
    }
  }
}

function centred(work: Work, ask: Extract<DiagramAsk, { do: "construct" }>, which: CentreKind): void {
  const id = work.one(work.given(ask.target), which === "centre" ? "shape" : which === "centroid" ? "polygon" : "triangle");
  const object = findIn(work.parts, id);
  if (object?.kind === "circle" || object?.kind === "ellipse") {
    const centre = findIn(work.parts, object.centre);
    if (centre?.kind === "point" && centre.isDot) already(`Its centre is ${work.name(centre.id)}.`);
    work.keep(edited(work.parts, new Set([object.centre]), (o) => (o.kind === "point" ? { ...o, isDot: true } : o)), [object.centre]);
    return;
  }
  work.tooled("centre", [work.on(id)], { which: which === "centre" ? "centroid" : which });
}

/** A perpendicular from a point to a line, or one that goes on through it. */
function dropped(work: Work, ask: Extract<DiagramAsk, { do: "construct" }>, isWhole: boolean): void {
  if (!ask.through) {
    const point = work.selection.find((ref) => findIn(work.parts, ref)?.kind === "point");
    if (!point) return fail("Say which point it goes from, such as “Add a perpendicular from A to BC”.");
    return dropped(work, { ...ask, through: exact(point) }, isWhole);
  }
  const point = work.one(ask.through, "point");
  const at = placeOf(work.resolved.get, point) ?? fail("That point isn’t anywhere at the moment.");
  const line = ask.target ? work.one(ask.target, "side") : lineAcross(work, point, at);
  if (isWhole || isOnLine(work.place, at, line)) return void work.tooled("perpendicular", [work.on(line), work.at(point)]);
  footed(work, point, line);
}
/** Which line a perpendicular from a point goes to, when it wasn't said. */
function lineAcross(work: Work, point: string, at: Pt): string {
  const chosen = work.selection.filter((ref) => sideIn(ref) !== null || findIn(work.parts, ref)?.kind === "line");
  if (chosen.length === 1 && !isOnLine(work.place, at, chosen[0]!)) return chosen[0]!;
  const lines = work.parts.objects.flatMap((o) => (o.kind === "polygon" ? o.points.map((_, n) => sideRef(o.id, n)) : o.kind === "line" ? [o.id] : []));
  const apart = lines.filter((ref) => !isOnLine(work.place, at, ref));
  // From the corner of a triangle it can only be to the side across from it.
  const own = work.parts.objects.filter((o) => o.kind === "polygon" && o.points.includes(point));
  const across = own.length === 1 && own[0]!.kind === "polygon" && own[0]!.points.length === 3 ? [sideRef(own[0]!.id, acrossFrom(own[0]!.points.indexOf(point), false))] : own.flatMap((o) => apart.filter((ref) => idIn(ref) === o.id));
  const ways = across.length > 0 ? across : apart;
  if (ways.length === 1) return ways[0]!;
  if (ways.length === 0) return fail(lines.length === 0 ? "There is no line on this diagram for it to be perpendicular to." : "Say which line it is perpendicular to, such as “Add a perpendicular from A to BC”.");
  return work.ask("Perpendicular to which line?", ask0(work).target, ways.map((ref) => ({ label: `to ${work.name(ref)}`, to: exact(ref) })));
}
const ask0 = (work: Work) => work.current as Extract<DiagramAsk, { do: "construct" }>;

function footed(work: Work, point: string, line: string): string {
  const draft = new Draft(work.parts);
  const known = draft.objects.find((o) => o.kind === "point" && o.at.by === "foot" && o.at.from === point && o.at.to === line);
  if (known) already("That perpendicular is drawn already.");
  const end = draft.add({ kind: "point", at: { by: "foot", from: point, to: line }, isDot: false, name: draft.nextName() });
  const id = draft.segment(point, end);
  // The square that shows it is a right angle needs somewhere along the line to turn from.
  const shown = lineAt(work.resolved.get, line)!;
  const at = placeOf(work.resolved.get, point)!;
  const down = foot(at, shown.a, shown.b);
  const ends = endsOf(work.parts, line);
  if (ends) draft.add({ kind: "angle", of: [point, end, distance(down, shown.a) > distance(down, shown.b) ? ends[0] : ends[1]], isReflex: false });
  work.keep(draft.parts, [id]);
  return id;
}

/** A height or a median, from the corner that was named or to the side that was. */
function fromCorner(work: Work, ask: Extract<DiagramAsk, { do: "construct" }>, what: "height" | "median"): void {
  const drop = (id: string, n: number) => {
    const shape = findIn(work.parts, id);
    if (shape?.kind !== "polygon") return;
    if (what === "height") return void footed(work, shape.points[n]!, sideRef(id, acrossFrom(n, false)));
    const [far] = work.tooled("midpoint", [work.on(sideRef(id, acrossFrom(n, false)))]);
    joinPoints(work, [shape.points[n]!, far!], "segment");
  };
  const target = ask.target ? work.refs(ask.target, "any")[0] : undefined;
  if (target && sideIn(target) !== null && !ask.through) {
    const shape = findIn(work.parts, idIn(target));
    if (shape?.kind !== "polygon" || shape.points.length !== 3) return fail(`Only a triangle has ${what === "height" ? "a height to that side" : "medians"}. Say which point it goes from as well.`);
    return drop(shape.id, acrossFrom(sideIn(target)!, true));
  }
  if (ask.through) {
    const point = work.one(ask.through, "point");
    const triangles = work.parts.objects.filter((o) => o.kind === "polygon" && o.points.length === 3 && o.points.includes(point));
    if (triangles.length === 0) {
      if (what === "height" && target) return void footed(work, point, sideIn(target) !== null ? target : fail("Say which side the height goes to, such as “Draw the height from A to BC”."));
      return fail(`${upper(work.name(point))} isn’t the corner of a triangle.`);
    }
    const id = triangles.length === 1 ? triangles[0]!.id : work.one(ask.target ?? exact(...triangles.map((o) => o.id)), "triangle");
    const shape = findIn(work.parts, id);
    return drop(id, shape?.kind === "polygon" ? shape.points.indexOf(point) : 0);
  }
  const id = work.one(work.given(ask.target), "polygon");
  const shape = findIn(work.parts, id);
  if (shape?.kind !== "polygon") return;
  if (shape.points.length === 3 && what === "median") return work.ask("From which corner?", ask0(work).through, shape.points.map((corner) => ({ label: `from ${work.name(corner).replace("point ", "")}`, to: exact(corner) })));
  const base = baseOf(sidesOf(work.resolved.get(id)));
  if (shape.points.length === 3) return drop(id, acrossFrom(base, true));
  if (shape.points.length === 4 && what === "height") return void footed(work, shape.points[(base + 2) % 4]!, sideRef(id, base));
  fail("Say which point it goes from and which side it goes to, such as “Add a perpendicular from A to CD”.");
}

function touching(work: Work, ask: Extract<DiagramAsk, { do: "construct" }>): void {
  const { get } = work.resolved;
  const chosen = work.selection.find((ref) => findIn(work.parts, ref)?.kind === "point");
  const point = ask.through ? work.one(ask.through, "point") : (chosen ?? fail("Say which point it goes through, such as “Draw the tangent at P”. The point can be on the circle or outside it."));
  const at = placeOf(get, point)!;
  const circles = work.parts.objects.filter((o) => {
    const shown = get(o.id);
    return (shown?.kind === "circle" || shown?.kind === "arc") && Math.abs(distance(at, shown.c) - shown.r) < shown.r * 1e-6;
  });
  const circle = ask.target ? work.one(ask.target, "circle") : circles.length === 1 ? circles[0]!.id : work.one(work.given(null), "circle");
  const ids = work.tooled("tangent", [work.on(circle), work.at(point)]);
  if (ids.length > 1) work.notes.push("Two tangents go through a point outside a circle, so both are drawn.");
}

function crossed(work: Work, ask: Extract<DiagramAsk, { do: "construct" }>): void {
  const { get } = work.resolved;
  const whole = (target: Target): string[] => work.refs(target, "any");
  let pair = ask.target && ask.through ? [whole(ask.target)[0]!, whole(ask.through)[0]!] : ask.target ? whole(ask.target) : work.selection.length === 2 ? [...work.selection] : [];
  if (pair.length === 0) pair = work.parts.objects.filter((o) => ["line", "circle", "ellipse", "arc", "curve", "polygon"].includes(o.kind)).map((o) => o.id);
  if (pair.length !== 2) return fail("Say which two, such as “Mark the intersection of AB and CD”.");
  const edges = (ref: string): string[] => (sideIn(ref) === null && get(ref)?.kind === "polygon" ? sidesOf(get(ref)).map((_, n) => sideRef(ref, n)) : [ref]);
  const [one, other] = pair as [string, string];
  const ids: string[] = [];
  const before = work.parts;
  for (const a of edges(one)) {
    for (const b of edges(other)) {
      const made = TOOLS.intersection.make({ parts: work.parts, resolved: work.resolved, picks: [work.on(a), work.on(b)], options: {}, scale: work.view.scale });
      if ("problem" in made) continue;
      // Two sides that meet at a corner cross there both times.
      const fresh = made.ids.filter((id) => !ids.some((known) => distance(placeOf(resolve(made.parts.objects).get, id)!, placeOf(work.resolved.get, known)!) < 1e-6));
      if (fresh.length < made.ids.length) work.parts = removed(made.parts, new Set(made.ids.filter((id) => !fresh.includes(id))));
      else work.parts = made.parts;
      ids.push(...fresh);
    }
  }
  if (ids.length === 0) {
    work.parts = before;
    return fail(`${upper(work.name(one))} and ${work.name(other)} don’t cross where they are now.`);
  }
  work.keep(work.parts, ids);
}

// ------------------------------------------------------------------ changing

function made(work: Work, { how, targets }: Extract<DiagramAsk, { do: "relate" }>): void {
  if (how === "horizontal" || how === "vertical") {
    for (const target of targets) for (const ref of work.refs(target, "side")) work.relate({ kind: how, of: ref }, `${upper(work.name(ref))} can’t be made ${how}`);
    return;
  }
  const need: Need = how === "equal" ? "curve" : "side";
  const isPair = targets.length === 1;
  const [first] = targets;
  if (first!.ref === "the" && first!.kind === "angle") fail("MathLab can keep an angle at a size, but not two angles equal. Set each of them instead, such as “Make angle ABC 60°”.");
  let refs = targets.flatMap((target) => {
    const found = find(target, work.place, need);
    // “These two sides” of a triangle that is chosen as a whole could be any two of them.
    if (isPair && "among" in found) return pairsOf(work, target, found.among, how);
    return work.refs(target, need);
  });
  if (refs.length === 2 && refs[0] === refs[1]) fail("Say two different sides.");
  if (refs.length < 2) fail(`Say which two, such as “Make AB ${how === "equal" ? "equal to" : how === "parallel" ? "parallel to" : "perpendicular to"} CD”, or choose both on the diagram: click one, then hold Shift and click the other.`);
  if (how === "equal" && isPair && refs.length > 2) {
    const shape = findIn(work.parts, idIn(refs[0]!));
    // All the sides at once: a triangle becomes equilateral, and anything else keeps them equal in turn.
    if (shape?.kind === "polygon" && shape.points.length === 3 && refs.length === 3) return work.relate({ kind: "shape", of: shape.id, shape: "regular" }, "These sides can’t be made equal");
  } else if (refs.length > 2) refs = refs.slice(0, how === "perpendicular" ? 2 : undefined);
  const [one, ...others] = refs as [string, ...string[]];
  // The first stays as it is where it can, and the others follow it.
  for (const other of others) work.relate({ kind: how, of: [other, one] }, `${upper(work.name(one))} and ${work.name(other)} can’t be made ${how}`);
}
function pairsOf(work: Work, target: Target, among: readonly string[], how: string): never {
  if (among.length !== 3 || new Set(among.map(idIn)).size !== 1) return fail("Choose the two sides on the diagram first: click one, then hold Shift and click the other. You can also say their letters, such as “Make AB equal to CD”.");
  return work.ask(`Make which two sides ${how}?`, target, [[0, 1], [1, 2], [0, 2]].map(([a, b]) => ({ label: `${work.name(among[a!]!)} and ${work.name(among[b!]!)}`, to: exact(among[a!]!, among[b!]!) })));
}

const BECOMES = { square: "square", rectangle: "rectangle", rhombus: "rhombus", parallelogram: "parallelogram" } as const;
/** How near an angle is to 90° before it is plainly the one that was meant to be a right angle, in degrees. */
const NEARLY = 12;
function became(work: Work, { shape, target }: Extract<DiagramAsk, { do: "become" }>): void {
  if (shape === "right") {
    // An angle or a corner that was chosen says which it is to be.
    const corner = target.ref === "the" && work.selection.length === 1 && findIn(work.parts, ownerOf(work.selection[0]!))?.kind === "point" ? find(target, work.place, "angle") : null;
    if (corner && "refs" in corner && corner.refs.length === 1) return resized(work, { do: "size", part: "angle", target: exact(corner.refs[0]!), value: 90, unit: null, isKept: true });
  }
  const id = work.one(target, shape === "right" || shape === "isosceles" || shape === "equilateral" ? "triangle" : "polygon");
  const object = findIn(work.parts, id);
  const shown = work.resolved.get(id);
  if (object?.kind !== "polygon" || shown?.kind !== "polygon") return;
  work.selection = [id];
  if (shape === "right") {
    const sizes = insideAngles(shown.points).map(degrees);
    const near = sizes.flatMap((a, n) => (Math.abs(a - 90) < NEARLY ? [n] : []));
    const isKept = near.length === 1 && Math.abs(sizes[near[0]!]! - 90) < 1e-6 && work.parts.constraints.some((c) => c.kind === "angle" && c.value === 90 && c.of[1] === object.points[near[0]!]);
    if (isKept) already("This triangle has a right angle already.");
    const right = (n: number): DiagramAsk => ({ do: "size", part: "angle", target: exact(angleRef(id, n)), value: 90, unit: null, isKept: true });
    if (near.length === 1) return resized(work, right(near[0]!) as Extract<DiagramAsk, { do: "size" }>);
    return work.ask("Where is the right angle?", work.current, object.points.map((corner, n) => ({ label: `at ${work.name(corner).replace("point ", "")}`, to: right(n) })));
  }
  if (shape === "isosceles") {
    const sides = sidesOf(shown).map(([a, b]) => distance(a, b));
    const pairs = [[0, 1], [1, 2], [2, 0]] as const;
    if (work.parts.constraints.some((c) => c.kind === "equal" && c.of.every((ref) => idIn(ref) === id))) already("This triangle is isosceles already.");
    const [a, b] = pairs.toSorted((p, q) => Math.abs(sides[p[0]]! - sides[p[1]]!) - Math.abs(sides[q[0]]! - sides[q[1]]!))[0]!;
    work.relate({ kind: "equal", of: [sideRef(id, a), sideRef(id, b)] }, "This triangle can’t be made isosceles");
    work.notes.push(`${work.name(sideRef(id, a))} and ${work.name(sideRef(id, b))} are the equal sides.`);
    return;
  }
  const kind = shape === "equilateral" || shape === "regular" ? "regular" : BECOMES[shape];
  if (kind !== "regular" && object.points.length !== 4) fail(`Only a shape with four sides can be made into a ${shape}.`);
  if (work.parts.constraints.some((c) => c.kind === "shape" && c.of === id && c.shape === kind)) already(`This is ${/^[aeio]/.test(shape) ? "an" : "a"} ${shape === "regular" ? "regular shape" : shape} already.`);
  work.relate({ kind: "shape", of: id, shape: kind }, `This can’t be made ${kind === "regular" ? shape : `into a ${shape}`}`);
}

function resized(work: Work, ask: Extract<DiagramAsk, { do: "size" }>): void {
  const { part, isKept } = ask;
  const by = part === "angle" ? 1 : inUnits(work, ask.unit);
  const value = ask.value * (part === "area" ? by * by : by);
  const cannot = (what: string) => `${upper(what)} can’t be ${part === "angle" ? `${rounded(value, 4)}°` : `made that size`} ${HELD}`;
  if (part === "angle") {
    const sector = ask.target.ref === "the" ? findIn(work.parts, ownerOf(work.selection[0] ?? "")) : undefined;
    if (sector?.kind === "arc") return measureSetOn(work, sector.id, "angle", value);
    const ref = work.one(ask.target, "angle");
    const arms = work.arms(ref);
    if (value >= 360 || (angleIn(ref) && value >= 180)) fail("An angle inside a shape like this is smaller than 180°.");
    const next = isKept ? related(work.parts, { kind: "angle", of: arms, value }) : withAngle(work.parts, arms, value);
    work.need(next, cannot(work.name(ref)));
    const draft = new Draft(work.parts);
    angleShownIn(draft, arms, value !== 90);
    // A right angle is shown by its square.
    if (value === 90) draft.objects = edited(draft.parts, new Set([ownerOf(ref)]), (o) => o).objects;
    work.parts = draft.parts;
    return;
  }
  if (part === null || part === "length" || part === "magnitude") {
    const found = find(ask.target, work.place, "side");
    const circle = part === null && "missing" in found ? find(ask.target, work.place, "circle") : null;
    if (circle && "refs" in circle) return resized(work, { ...ask, part: "radius", target: exact(...circle.refs) });
    const refs = work.refs(ask.target, "side");
    for (const ref of refs) {
      const place = lengthPart(work.parts, ref) ?? fail("That line goes on for ever, so it has no length.");
      const next = isKept ? related(work.parts, { kind: "length", of: ref, value }) : withLength(work.parts, ref, value);
      work.need(next, cannot(work.name(ref)));
      work.parts = labelled(work.parts, place.id, place.part, { hasValue: true });
    }
    return;
  }
  if (part === "radius" || part === "diameter") {
    const id = work.one(ask.target, "circle");
    const r = part === "diameter" ? value / 2 : value;
    if (findIn(work.parts, id)?.kind === "arc") return measureSetOn(work, id, "radius", r);
    work.need(isKept ? related(withRadius(work.parts, id, r) ?? work.parts, { kind: "radius", of: id, value: r }) : withRadius(work.parts, id, r), cannot(work.name(id)));
    work.parts = labelled(work.parts, id, part, { hasValue: true });
    return;
  }
  const id = work.one(ask.target, "shape");
  if (part === "width" || part === "height") return measuredAcross(work, id, part, value, isKept);
  if (isKept) fail("Only a length, a radius or an angle can be fixed.");
  measureSetOn(work, id, part === "perimeter" && work.resolved.get(id)?.kind !== "polygon" ? "circumference" : part, value);
}
function measureSetOn(work: Work, id: string, part: string, value: number): void {
  const measure = measuresOf(work.parts, work.resolved, id).find((m) => m.part === part) ?? fail(`${upper(work.name(id))} has no ${part.split(":")[0]}.`);
  if (!measure.set) fail(`The ${measure.name.toLowerCase()} of ${work.name(id)} follows from the rest of it, so it can’t be set.`);
  work.need(measure.set!(work.parts, value), `${upper(work.name(id))} can’t be made that size ${HELD}`);
  work.parts = labelled(work.parts, id, part, { hasValue: true });
}
/** The width or the height of a rectangle is the side that runs that way. */
function measuredAcross(work: Work, id: string, part: "width" | "height", value: number, isKept: boolean): void {
  const shown = work.resolved.get(id);
  if (shown?.kind === "ellipse") return measureSetOn(work, id, part === "width" ? "rx" : "ry", value / 2);
  if (shown?.kind !== "polygon") return fail("Set its radius instead.");
  const ways = sidesOf(shown).map(([a, b]) => minus(b, a));
  const isSquare = shown.points.length === 4 && ["Square", "Rectangle"].includes(describe(shown.points));
  if (isSquare) {
    const n = Math.abs(ways[0]![0]) >= Math.abs(ways[0]![1]) === (part === "width") ? 0 : 1;
    return resized(work, { do: "size", part: "length", target: exact(sideRef(id, n)), value, unit: null, isKept });
  }
  if (isKept) fail("Only a length, a radius or an angle can be fixed.");
  const box = boundsOf(shown)!;
  const now = part === "width" ? box.right - box.left : box.top - box.bottom;
  const grow: Pt = part === "width" ? [value / now, 1] : [1, value / now];
  work.need(grownBy(work.parts, new Set([id]), [box.left, box.bottom], grow), `${upper(work.name(id))} can’t be made that ${part} ${HELD}`);
}

function grown(work: Work, target: Target, factor: number): void {
  const refs = work.refs(target, "any").map((ref) => (angleIn(ref) ? ownerOf(ref) : ref));
  const [first] = refs;
  if (refs.length === 1 && sideIn(first!) !== null) {
    const line = lineAt(work.resolved.get, first!)!;
    return work.need(withLength(work.parts, first!, distance(line.a, line.b) * factor), `${upper(work.name(first!))} can’t be made that size ${HELD}`);
  }
  const ids = new Set(refs.map(idIn));
  const only = ids.size === 1 ? findIn(work.parts, [...ids][0]!) : undefined;
  if (only?.kind === "point") return fail("A point has no size.");
  if (only && !isModel(only) && only.kind !== "stroke") return work.need(withScale(work.parts, only.id, factor), `${upper(work.name(only.id))} can’t be made that size ${HELD}`);
  const box = boundsOfAll(work.resolved, ids) ?? fail("That can’t be made a different size.");
  work.need(grownBy(work.parts, ids, boxCentre(box), [factor, factor]), `These can’t be made that size ${HELD}`);
}

// ------------------------------------------------------- labels and measuring

function written(work: Work, target: Target, said: string): void {
  const text = signed(said);
  const refs = work.refs(target, "any");
  if (refs.length > 1) return void work.one(target, "any");
  const [ref] = refs as [string];
  const angle = angleIn(ref);
  const id = ownerOf(ref);
  const object = findIn(work.parts, id)!;
  const label = (part: string) => { work.parts = labelled(work.parts, id, part, { text, hasValue: false }); };
  if (angle) return label(`angle:${angle.n}`);
  if (sideIn(ref) !== null) return label(`side:${sideIn(ref)}`);
  if (object.kind === "angle") return label("angle");
  if (object.kind === "text") return void (work.parts = edited(work.parts, new Set([id]), (o) => (o.kind === "text" ? { ...o, text: said } : o)));
  if (object.kind === "line" && !/^[A-Z]{2}$/.test(said)) return label(lengthPart(work.parts, ref)?.part ?? "equation");
  const letters = /^(?:[A-Z]\d*′*)+$/.test(said) ? lettersOf(said) : [];
  const corners = object.kind === "polygon" ? object.points : object.kind === "line" && object.course.by === "points" ? object.course.of : object.kind === "point" ? [id] : object.kind === "circle" && letters.length === 1 ? [object.centre] : [];
  if (corners.length > 0 && letters.length === corners.length) {
    const other = work.parts.objects.find((o) => o.kind === "point" && letters.includes(o.name) && !corners.includes(o.id));
    if (other) fail(`There is already a point ${other.name} on this diagram.`);
    letters.forEach((letter, i) => { work.parts = named(work.parts, corners[i]!, letter); });
    work.set({ hasNames: true });
    return;
  }
  if (text.length > 24) fail("A name can have up to 24 letters. Use the Text tool for anything longer.");
  work.parts = named(work.parts, id, text);
  work.set({ hasNames: true });
}

/** The labels that show one kind of measurement on one object. */
function labelsFor(work: Work, ref: string, part: Part): { id: string; part: string }[] {
  const id = ownerOf(ref);
  const object = findIn(work.parts, id);
  const angle = angleIn(ref);
  if (!object) return [];
  if (angle) return part === "angle" || part === "everything" ? [{ id, part: `angle:${angle.n}` }] : [];
  if (sideIn(ref) !== null) return part === "length" || part === "everything" ? [{ id, part: `side:${sideIn(ref)}` }] : [];
  const parts = measuresOf(work.parts, work.resolved, id).map((m) => m.part);
  const starts = (...some: string[]) => parts.filter((one) => some.some((s) => one === s || one.startsWith(`${s}:`))).map((one) => ({ id, part: one }));
  switch (part) {
    case "length": return object.kind === "circle" ? [] : starts("side", "length");
    case "angle": return starts("angle");
    case "area": return object.kind === "partition" ? starts("shaded-area") : starts("area");
    case "perimeter": return starts("perimeter", "circumference");
    case "everything": return starts("side", "angle", "length", "radius");
    case "magnitude": return starts("length");
    case "radius": case "diameter": case "coordinates": case "gradient": case "equation": case "components": case "direction": return starts(part);
    case "shaded": return starts("shaded");
    case "width": return starts("rx");
    default: return [];
  }
}

const BUILT: Partial<Record<Part, Construction>> = { height: "height", median: "median", diagonal: "diagonals", midpoint: "midpoint", centre: "centre", symmetry: "symmetry" };
const NEEDED: Partial<Record<Part, Need>> = { gradient: "side", equation: "curve", direction: "side", components: "side", magnitude: "side", radius: "circle", diameter: "circle", angle: "any", coordinates: "any" };
function shownOn(work: Work, { part, target, isShown }: Extract<DiagramAsk, { do: "show" }>): void {
  const what = BUILT[part];
  if (what && isShown) return constructed(work, (work.current = { do: "construct", what, target, through: null }) as Extract<DiagramAsk, { do: "construct" }>);
  const near = work.selection.length > 0 ? work.selection.flatMap((ref) => labelsFor(work, ref, part)) : [];
  const all = () => work.parts.objects.flatMap((o) => (o.kind === "point" && (part !== "coordinates" || (work.parts.objects.length > 12 && !o.isDot)) ? [] : labelsFor(work, o.id, part)));
  const isWhole = target === null || (target.ref === "the" && target.isEvery);
  let places = isWhole ? (near.length > 0 && target === null ? near : all()) : work.refs(target, NEEDED[part] && NEEDED[part] !== "any" ? NEEDED[part] : "any").flatMap((ref) => labelsOf(work, ref, part, isShown));
  if (part === "everything" && !isShown) {
    const chosen = new Set(isWhole ? (work.selection.length > 0 ? work.selection.map(ownerOf) : work.parts.objects.map((o) => o.id)) : work.refs(target, "any").map(ownerOf));
    work.parts = edited(work.parts, chosen, (o) => ({ ...o, labels: Object.fromEntries(Object.entries(o.labels).map(([key, one]) => [key, { ...one, hasValue: false }])) }));
    return;
  }
  if (part === "coordinates") places = places.length > 0 ? places : near;
  if (places.length === 0) return fail(work.parts.objects.length === 0 ? "There is nothing on this diagram yet. Draw something first." : part === "angle" ? "There are no angles here to show. Say its three letters, such as “Show angle ABC”." : `There is no ${part} here to show.`);
  for (const { id, part: key } of places) {
    work.parts = labelled(work.parts, id, key, { hasValue: isShown });
    if (key === "coordinates") work.parts = edited(work.parts, new Set([id]), (o) => (o.kind === "point" ? { ...o, isDot: true } : o));
  }
}
/** The same for something that was named, where a side has to become a line to have a gradient. */
function labelsOf(work: Work, ref: string, part: Part, isShown: boolean): { id: string; part: string }[] {
  const found = labelsFor(work, ref, part);
  if (found.length > 0 || !isShown) return found;
  if (["gradient", "equation", "direction"].includes(part) && lineAt(work.resolved.get, ref)) {
    const draft = new Draft(work.parts);
    const id = draft.segment(...work.ends(ref));
    work.parts = draft.parts;
    return [{ id, part }];
  }
  const id = ownerOf(ref);
  if (part === "angle" && findIn(work.parts, id)?.kind === "point") return work.refs(exact(id), "point").flatMap((one) => work.parts.objects.flatMap((o) => (o.kind === "polygon" && o.points.includes(one) ? [{ id: o.id, part: `angle:${o.points.indexOf(one)}` }] : [])));
  if (part === "coordinates") {
    const object = findIn(work.parts, id);
    const points = object?.kind === "polygon" ? object.points : object?.kind === "line" && object.course.by === "points" ? object.course.of : object?.kind === "circle" ? [object.centre] : [];
    return points.map((point) => ({ id: point, part }));
  }
  return fail(`${upper(work.name(ref))} has no ${part}.`);
}

/** Works something out about the diagram: as a calculation that follows it, or in a sentence if it isn't a number. */
function calculated(work: Work, { part, target }: Extract<DiagramAsk, { do: "calculate" }>): void {
  const wants = part ?? "length";
  // Any two points have a distance between them, whether or not they are joined.
  const letters = target?.ref === "named" ? lettersOf(target.name) : [];
  if (wants === "length" && letters.length === 2) {
    const ids = letters.map((letter) => pointCalled(work.place, letter));
    const [a, b] = ids.map((id) => id && placeOf(work.resolved.get, id));
    if (a && b) return void work.measured.push({ id: ids[0]!, measure: { part: "length", name: letters.join(""), symbol: letters.join(""), value: distance(a, b), of: "length" } });
  }
  const isAngle = part === "angle" || (part === null && target !== null && (letters.length === 3 || (target.ref === "named" && target.kind === "angle") || (target.ref === "the" && target.kind === "angle")));
  const sum = part === "angle" && target?.ref === "named" && target.kind !== "angle" && letters.length > 3;
  const need: Need = isAngle && !sum ? "angle" : part === "area" || part === "perimeter" ? "shape" : part === "shaded" ? "divided" : part === "radius" || part === "diameter" ? "circle" : part === "coordinates" ? "point" : ["gradient", "length", "magnitude", "components", "direction"].includes(wants) ? "side" : part === "equation" ? "curve" : part === "centre" ? "circle" : part === null ? "side" : "shape";
  const it = work.given(target);
  let ref: string;
  if (need === "shape" && part === "area") {
    // A shaded part has an area of its own.
    const shaded = [...work.selection, ...work.recent].map(ownerOf).find((id) => ["region", "partition"].includes(findIn(work.parts, id)?.kind ?? ""));
    ref = shaded && it.ref === "the" && (it.isIt || it.kind === "region") ? shaded : it.ref === "the" && it.kind === "region" ? work.one(it, "any") : work.one(it, "shape");
  } else ref = work.one(it, need);
  const id = ownerOf(ref);
  const measures = measuresOf(work.parts, work.resolved, id);
  const angle = angleIn(ref);
  const side = sideIn(ref);
  const key = angle ? `angle:${angle.n}` : side !== null && ["length", "magnitude"].includes(wants) ? `side:${side}` : isAngle ? "angle" : wants === "perimeter" && !measures.some((m) => m.part === "perimeter") ? "circumference" : wants === "magnitude" ? "length" : part === "height" || part === "diagonal" ? `${part}:${part === "height" && findIn(work.parts, id)?.kind === "polygon" ? acrossFrom(baseOf(sidesOf(work.resolved.get(id))), true) : 0}` : part === "area" && findIn(work.parts, id)?.kind === "partition" ? "shaded-area" : wants;
  let measure = measures.find((m) => m.part === key);
  if (!measure && side !== null) {
    // The gradient of a side is that of a line along it.
    const draft = new Draft(work.parts);
    const line = draft.segment(...work.ends(ref));
    measure = measuresOf(draft.parts, resolve(draft.objects), line).find((m) => m.part === key);
    if (measure && canCalculateWith(measure)) {
      work.keep(draft.parts, []);
      return void work.measured.push({ id: line, measure });
    }
  }
  if (!measure) return fail(`${upper(work.name(ref))} has no ${wants}.`);
  if (canCalculateWith(measure)) return void work.measured.push({ id, measure });
  work.notes.push(`The ${measure.name.toLowerCase()} of ${work.name(ref)} is $${valueLatex(measure, work.settings)}$.`);
}

/** What an image is of, or the one image of a shape: the only thing it would be compared with. */
function counterpart({ objects }: Parts, id: string): string[] {
  const object = objects.find((o) => o.id === id);
  if (object?.kind === "image") return [object.of];
  const images = objects.filter((o) => o.kind === "image" && o.of === id);
  return images.length === 1 ? [images[0]!.id] : [];
}

/** "The area of triangle ABC is 6 cm²." */
function answerIn(work: Work, id: string, measure: Measure): string {
  const value = `$${valueLatex(measure, work.settings)}$`;
  // AB and angle ABC say what they are.
  if (saysItself(measure)) return `$${measure.symbol}$ is ${value}.`;
  return `The ${measure.name.replace(/^[A-Z](?=[a-z])/, (letter) => letter.toLowerCase())} of ${work.name(id)} is ${value}.`;
}

function told(work: Work, target: Target): void {
  const ref = target.ref === "named" && target.kind === "angle" ? work.one(target, "angle") : work.one(target, "any");
  const shown = work.resolved.get(ownerOf(ref));
  const angle = angleIn(ref);
  if (angle && shown?.kind === "polygon") return void work.notes.push(`${upper(work.name(ref))} is ${article(angleKind(degrees(insideAngles(shown.points)[angle.n]!)).toLowerCase())}.`);
  if (shown?.kind !== "polygon") return void work.notes.push(`That is ${article(work.name(ref))}.`);
  const kind = describe(shown.points).toLowerCase();
  const n = shown.points.length;
  work.notes.push(`${upper(work.name(ownerOf(ref)))} is ${article(n === 3 ? `${kind} triangle` : n === 4 ? kind : `${kind} shape with ${n} sides`)}.`);
}
const article = (text: string) => `${/^[aeiou]/.test(text) ? "an" : "a"} ${text}`;

// ------------------------------------------------------------------ shading

const shading = ({ fill = "blue", pattern = "solid" }: Look): Style => ({ fill, pattern });
function styleFrom({ color, fill, pattern, isDashed, width }: Look, isNew = false): Style {
  const style: Style = {};
  if (color) style.color = color === "ink" ? undefined : color;
  if (fill) Object.assign(style, shading({ fill, pattern }));
  if (isDashed !== undefined) style.isDashed = isDashed;
  if (width && isNew) style.width = width === "thicker" ? 3 : 1;
  return style;
}

const setsNamed = (venn: Venn, targets: readonly Target[]): number[] => targets.flatMap((target) => {
  const name = target.ref === "named" ? target.name.toLowerCase() : null;
  const n = venn.sets.findIndex((set) => name !== null && set.toLowerCase() === name);
  return n < 0 ? [] : [n];
});
/** Shades part of a Venn diagram, if that is what was meant. */
function vennShaded(work: Work, how: "intersection" | "union" | "difference", targets: readonly Target[]): boolean {
  const venns = work.parts.objects.filter((o): o is Venn => o.kind === "venn");
  const chosen = venns.filter((o) => work.selection.includes(o.id) || work.recent.includes(o.id));
  const isOnly = !work.parts.objects.some((o) => hasInside(work.resolved.get(o.id)));
  const venn = chosen[0] ?? (venns.length === 1 && isOnly ? venns[0] : undefined);
  if (!venn) return false;
  const sets = targets.length > 0 ? setsNamed(venn, targets) : venn.sets.map((_, i) => i);
  if (sets.length !== (targets.length || venn.sets.length)) return false;
  const inSet = (key: string, n: number) => key.includes(String(n));
  const keys = vennParts(venn.sets.length).filter((key) => (how === "intersection" ? sets.every((n) => inSet(key, n)) : how === "union" ? sets.some((n) => inSet(key, n)) : inSet(key, sets[0]!) && !sets.slice(1).some((n) => inSet(key, n))));
  work.keep(edited(work.parts, new Set([venn.id]), (o) => (o.kind === "venn" ? { ...o, shaded: keys } : o)), []);
  return true;
}

function shaded(work: Work, { how, targets, look }: Extract<DiagramAsk, { do: "shade" }>): void {
  if (vennShaded(work, how, targets)) return;
  const [first] = targets;
  // “Shade this” fills in just that one.
  if (how === "union" && targets.length === 1) {
    const refs = work.refs(first!, "any").map(ownerOf);
    const ids = refs.filter((id) => ["region", "partition"].includes(findIn(work.parts, id)?.kind ?? "") || hasInside(work.resolved.get(id)));
    const shapes = ids.length > 0 ? ids : work.refs(first!, "shape");
    work.parts = styled(work.parts, new Set(shapes), shading(look));
    return;
  }
  let ids = [...new Set(targets.flatMap((target) => work.refs(target, "shape")))];
  if (targets.length === 0) {
    const chosen = [...new Set(work.selection.map(ownerOf))].filter((id) => hasInside(work.resolved.get(id)));
    ids = chosen.length > 1 ? chosen : overlapping(work, how);
  }
  if (ids.length < 2) fail("That needs two shapes. Choose both on the diagram: click one, then hold Shift and click the other.");
  const made = shadedAs(work.parts, work.resolved, how, ids, shading(look));
  if (!made) return fail(how === "intersection" ? "These shapes don’t overlap, so there is nothing in both of them." : "There is nothing there to shade.");
  work.keep(made.parts, made.ids);
}
/** The shapes that lie over each other, when it wasn't said which are meant. */
function overlapping(work: Work, how: "intersection" | "union" | "difference"): string[] {
  const shapes = work.parts.objects.filter((o) => ["polygon", "circle", "ellipse", "arc", "image"].includes(o.kind) && hasInside(work.resolved.get(o.id))).map((o) => o.id);
  if (shapes.length < 2) return fail("That needs two shapes, and there aren’t two on this diagram.");
  if (shapes.length === 2) return shapes;
  const pairs = shapes.flatMap((a, i) => shapes.slice(i + 1).filter((b) => piecesMeet(work, a, b)).map((b) => [a, b] as const));
  if (pairs.length === 1) return [...pairs[0]!];
  if (pairs.length === 0) return fail("No two shapes on this diagram overlap.");
  const { current } = work;
  if (current.do !== "shade") return [];
  return work.ask(how === "intersection" ? "The overlap of which two?" : "Which two shapes?", current.targets, pairs.map(([a, b]) => ({ label: `${work.name(a)} and ${work.name(b)}`, to: [exact(a), exact(b)] })));
}
const piecesMeet = (work: Work, a: string, b: string): boolean => piecesOf(work.resolved.get(a)).length > 0 && shadedAs(work.parts, work.resolved, "intersection", [a, b], {}) !== null;

function shadedParts(work: Work, ask: Extract<DiagramAsk, { do: "shade-parts" }>): void {
  const { top, bottom, look } = ask;
  const target = work.given(ask.target);
  const found = find(target, work.place, "divided");
  if (!("refs" in found) && bottom !== null && !("among" in found)) {
    // It isn't divided yet, and the fraction says how it should be.
    const id = work.one(target, "divisible");
    split(work, { do: "divide", target: exact(id), how: "parts", count: bottom, rows: 1 });
    const parts = work.parts.objects.find((o) => o.kind === "partition" && o.of === ownerOf(id))?.id ?? id;
    return shadedParts(work, { ...ask, target: exact(parts) });
  }
  if ("missing" in found) return fail("That isn’t divided into parts yet. Divide it first, such as “Divide this into 4 equal parts”.");
  const id = work.one(target, "divided");
  const object = findIn(work.parts, id)!;
  const shown = work.resolved.get(id);
  const row = object.kind === "bars" ? object.rows.findIndex((one) => one.parts.length > 1) : -1;
  const total = object.kind === "partition" ? (shown?.kind === "cells" ? shown.cells.length : 0) : object.kind === "bars" ? (object.rows[Math.max(0, row)]?.parts.length ?? 0) : object.kind === "area-model" ? object.columns.length : 0;
  const count = bottom === null ? top : (total * top) / bottom;
  if (!Number.isInteger(count)) fail(`It is divided into ${total} parts, and ${top}/${bottom} of ${total} isn’t a whole number of them.`);
  if (count > total) fail(`It has only ${total} parts.`);
  const chosen = new Set([id]);
  if (object.kind === "partition") {
    work.parts = edited(work.parts, chosen, (o) => (o.kind === "partition" ? { ...o, shaded: Array.from({ length: count }, (_, n) => n), style: { ...o.style, ...shading({ fill: o.style?.fill, pattern: o.style?.pattern, ...look }) } } : o));
  } else {
    work.parts = edited(work.parts, chosen, (o) => (isModel(o) ? Array.from({ length: total }, (_, n) => n).reduce((model: Model, n) => slotShaded(model, o.kind === "bars" ? `part:${Math.max(0, row)}:${n}` : `column:${n}`, n < count), o) : o));
  }
  work.selection = [id];
}

function unshaded(work: Work, target: Target | null): void {
  const refs = target ? work.refs(target, "any") : work.selection.length > 0 ? work.selection : work.parts.objects.map((o) => o.id);
  const ids = new Set(refs.map(ownerOf));
  // Parts that were shaded in a shape go with it.
  for (const o of work.parts.objects) if (o.kind === "partition" && ids.has(o.of)) ids.add(o.id);
  for (const o of work.parts.objects) if (o.kind === "region" && o.inside.some((id) => ids.has(id))) ids.add(o.id);
  const regions = new Set(work.parts.objects.filter((o) => o.kind === "region" && ids.has(o.id)).map((o) => o.id));
  const cleared = edited(work.parts, ids, (o) => {
    const plain = { ...o, ...(o.style ? { style: { ...o.style, fill: undefined, pattern: undefined } } : {}) };
    if (plain.kind === "partition" || plain.kind === "venn") return { ...plain, shaded: [] };
    if (plain.kind === "bars") return { ...plain, rows: plain.rows.map((row) => ({ ...row, parts: row.parts.map((p) => ({ ...p, isShaded: false })) })) };
    if (plain.kind === "area-model") return { ...plain, rows: plain.rows.map((r) => ({ ...r, isShaded: false })), columns: plain.columns.map((c) => ({ ...c, isShaded: false })) };
    return plain;
  });
  work.parts = regions.size > 0 ? removed(cleared, regions) : cleared;
}

function split(work: Work, { target, how, count, rows }: Extract<DiagramAsk, { do: "divide" }>): void {
  const id = ownerOf(work.one(target, "divisible"));
  if (findIn(work.parts, id)?.kind === "bars") {
    if (how !== "parts" || rows > 1) fail("A bar can be divided into equal parts across it.");
    work.keep(edited(work.parts, new Set([id]), (o) => {
      if (o.kind !== "bars") return o;
      const row = o.rows.length - 1;
      return withEvenParts(withBarParts(o, row, count), row);
    }), []);
    return;
  }
  const made = divided(work.parts, work.resolved, id, how, count, rows) ?? fail(how === "triangles" ? "Only a shape with more than three straight sides can be cut into triangles from its corners." : "That shape can’t be divided.");
  work.keep(made.parts, made.ids);
}

// ---------------------------------------------------------- transformations

/** Where a transformation is centred, as the point it is kept by. Null for the origin. */
function centreFor(work: Work, id: string, ask: { about: Place | null }, verb: string): string | null {
  const { about } = ask;
  if (about === null) {
    const shown = work.resolved.get(id);
    const object = findIn(work.parts, id);
    const corners = object?.kind === "polygon" ? object.points : object?.kind === "line" && object.course.by === "points" ? object.course.of : [];
    const letters = corners.slice(0, 4).map((corner) => ({ label: `about ${work.name(corner).replace("point ", "")}`, to: { ...work.current, about: { point: exact(corner) } } }));
    return work.ask(`${verb} it about which point?`, work.current, [{ label: "about the origin", to: { ...work.current, about: "origin" } }, ...(shown && shown.kind !== "point" ? [{ label: "about its own centre", to: { ...work.current, about: "own centre" } }] : []), ...letters]);
  }
  if (about === "origin") {
    work.set({ hasAxes: true });
    return null;
  }
  if (about === "own centre") {
    const object = findIn(work.parts, id);
    if (object?.kind === "circle" || object?.kind === "ellipse") return object.centre;
    if (object?.kind === "arc") return object.of[0];
    const shown = work.resolved.get(id);
    const draft = new Draft(work.parts);
    if (shown?.kind === "line" && object?.kind === "line" && object.course.by === "points") {
      const made = draft.add({ kind: "point", at: { by: "midpoint", of: object.course.of }, isDot: true, name: draft.nextName() });
      work.parts = draft.parts;
      return made;
    }
    if (!centreOf(shown, "centroid")) return fail("That has no centre of its own. Say which point, such as “about the origin”.");
    const known = draft.objects.find((o) => o.kind === "point" && o.at.by === "centre" && o.at.of === id && o.at.which === "centroid");
    const made = known?.id ?? draft.add({ kind: "point", at: { by: "centre", of: id, which: "centroid" }, isDot: true, name: draft.nextName() });
    work.parts = draft.parts;
    return made;
  }
  if ("point" in about) return work.one(about.point, "point");
  const known = work.parts.objects.find((o) => o.kind === "point" && distance(placeOf(work.resolved.get, o.id) ?? [Infinity, 0], about.at) < 1e-9);
  work.set({ hasAxes: true });
  if (known) return known.id;
  const draft = new Draft(work.parts);
  const made = draft.point(about.at, { isDot: true });
  work.parts = draft.parts;
  return made;
}

/** What to transform. A side that is chosen stands for its shape. */
function movable(work: Work, target: Target): string[] {
  const refs = work.refs(target, "object").map(ownerOf);
  const ids = [...new Set(refs)].map((id) => {
    const object = findIn(work.parts, id)!;
    // The parts of a divided shape go with the shape.
    return object.kind === "partition" ? object.of : id;
  });
  for (const id of ids) {
    const object = findIn(work.parts, id)!;
    if (isModel(object) || object.kind === "curve" || object.kind === "text" || object.kind === "angle") fail(`${upper(article(work.name(id)))} can’t be transformed. Choose a shape, a line or a point.`);
  }
  return ids;
}
function imaged(work: Work, ids: readonly string[], moveOf: (id: string) => Parameters<typeof withImage>[2]): void {
  const made = ids.map((id) => {
    const move = moveOf(id);
    const draft = new Draft(work.parts);
    const image = withImage(draft, id, move, true);
    work.parts = draft.parts;
    return image;
  });
  work.keep(work.parts, made);
}

function reflected(work: Work, { target, mirror }: Extract<DiagramAsk, { do: "reflect" }>): void {
  const ids = movable(work, target);
  if (mirror === null) return work.ask("Reflect it in which line?", work.current, ([["in the x-axis", "x-axis"], ["in the y-axis", "y-axis"], ["in y = x", "y=x"]] as const).map(([label, line]) => ({ label, to: { ...work.current, mirror: line } })));
  let line: string;
  if (typeof mirror === "string") {
    line = mirror;
    work.set({ hasAxes: true });
  } else if ("line" in mirror) line = work.one(mirror.line, "side");
  else {
    const draft = new Draft(work.parts);
    const ends: [Pt, Pt] = "x" in mirror ? [[mirror.x, 0], [mirror.x, 1]] : [[0, mirror.y], [1, mirror.y]];
    const [a, b] = ends.map((p) => draft.point(p, { name: "" })) as [string, string];
    line = draft.segment(a, b, "line");
    draft.change(line, "line", (o) => ({ ...o, name: "x" in mirror ? `x = ${rounded(mirror.x, 4)}` : `y = ${rounded(mirror.y, 4)}`, style: { color: "red", isDashed: true } }));
    work.parts = draft.parts;
    work.set({ hasAxes: true });
  }
  imaged(work, ids.filter((id) => id !== idIn(line) || sideIn(line) !== null), () => ({ by: "reflect", line }));
}
function rotatedBy(work: Work, ask: Extract<DiagramAsk, { do: "rotate" }>): void {
  const ids = movable(work, ask.target);
  if (ask.isClockwise === null) return work.ask("Which way?", ask, [{ label: "clockwise", to: { ...ask, isClockwise: true } }, { label: "anticlockwise", to: { ...ask, isClockwise: false } }]);
  const centre = centreFor(work, ids[0]!, ask, "Rotate");
  const degreesRound = ask.isClockwise ? -ask.degrees : ask.degrees;
  imaged(work, ids, () => ({ by: "rotate", centre, degrees: degreesRound }));
}
function enlargedBy(work: Work, ask: Extract<DiagramAsk, { do: "enlarge" }>): void {
  const ids = movable(work, ask.target);
  const centre = centreFor(work, ids[0]!, ask, "Enlarge");
  imaged(work, ids, () => ({ by: "enlarge", centre, factor: ask.factor }));
}
function translated(work: Work, { target, by, isMoving }: Extract<DiagramAsk, { do: "translate" }>): void {
  if (!isMoving) return imaged(work, movable(work, target), () => ({ by: "translate", x: by[0], y: by[1] }));
  const ids = new Set(work.refs(target, "any").map(ownerOf));
  work.need(movedBy(work.parts, ids, by), "That is locked, or follows from something else, so it can’t be moved by itself.");
}

// ------------------------------------------------------------ arranging

function restyled(work: Work, target: Target, look: Look): void {
  const refs = work.refs(target, "any");
  const step = (width: number) => {
    const at = STROKE_WIDTHS.reduce((best, w, i) => (Math.abs(w - width) < Math.abs(STROKE_WIDTHS[best]! - width) ? i : best), 0);
    return STROKE_WIDTHS[Math.min(STROKE_WIDTHS.length - 1, Math.max(0, at + (look.width === "thicker" ? 1 : -1)))]!;
  };
  for (const ref of refs) {
    let id = ownerOf(ref);
    if (sideIn(ref) !== null) {
      // One side of a shape can stand out only as a line drawn over it.
      if (look.isDashed) fail("The sides of a shape are all drawn alike. Make the whole shape dashed instead, such as “Make this triangle dashed”.");
      const draft = new Draft(work.parts);
      id = draft.segment(...work.ends(ref));
      work.parts = draft.parts;
    }
    const width = findIn(work.parts, id)?.style?.width ?? 1.8;
    work.parts = styled(work.parts, new Set([id]), { ...styleFrom(look), ...(look.width ? { width: step(width) } : {}) });
  }
}

function deleted(work: Work, target: Target | "everything"): void {
  if (work.parts.objects.length === 0) already("The diagram is empty already.");
  if (target === "everything" || (target.ref === "the" && target.isEvery && target.kind === null)) {
    const open = work.parts.objects.filter((o) => !o.isLocked);
    if (open.length === 0) fail("Everything on this diagram is locked.");
    work.parts = open.length === work.parts.objects.length ? { objects: [], constraints: [] } : removed(work.parts, new Set(open.map((o) => o.id)));
    work.selection = work.recent = [];
    return;
  }
  const refs = work.refs(target, "any");
  const side = refs.find((ref) => sideIn(ref) !== null);
  if (side) fail(`${work.name(side)} is a side of ${work.name(idIn(side))}, so it can’t go by itself. Delete the whole shape, or one of its corners.`);
  for (const ref of refs.filter((one) => angleIn(one))) work.parts = labelled(work.parts, ownerOf(ref), `angle:${angleIn(ref)!.n}`, null);
  const ids = new Set(refs.filter((ref) => !angleIn(ref)));
  if ([...ids].some((id) => findIn(work.parts, id)?.isLocked)) fail("That is locked. Unlock it first.");
  if (ids.size > 0) work.parts = removed(work.parts, ids);
}

/** Shows what was hidden: all of it, or what was named. A kind of thing, such as "the circle", means one that is hidden. */
function shownAgain(work: Work, target: Target): void {
  const away = work.parts.objects.filter((object) => object.isHidden);
  if (away.length === 0) fail("Nothing on this diagram is hidden.");
  const all = new Set(away.map((object) => object.id));
  const others = { ...work.parts, objects: work.parts.objects.map((object) => ({ ...object, isHidden: !object.isHidden || undefined })) };
  const found: Found = target.ref === "the" && target.isEvery ? { refs: [...all] } : find(target, { parts: others, resolved: work.resolved, selection: [], recent: [] }, "any");
  const ids = "among" in found ? found.among : "refs" in found ? found.refs : [];
  const mine = new Set(ids.map(ownerOf).filter((id) => all.has(id)));
  if (mine.size === 0) fail("That isn’t hidden. Say “Show everything that is hidden” to see all of it again.");
  work.parts = hidden(work.parts, mine, false);
  work.selection = [...mine].filter((id) => findIn(work.parts, id)?.kind !== "partition");
}

function putAway(work: Work, target: Target): void {
  const refs = work.refs(target, "any");
  const side = refs.find((ref) => sideIn(ref) !== null);
  if (side) fail(`${work.name(side)} is a side of ${work.name(idIn(side))}, so it can’t be hidden by itself.`);
  for (const ref of refs.filter((one) => angleIn(one))) work.parts = labelled(work.parts, ownerOf(ref), `angle:${angleIn(ref)!.n}`, null);
  work.parts = hidden(work.parts, new Set(refs.filter((ref) => !angleIn(ref))), true);
  work.selection = work.recent = [];
}

function arranged(work: Work, { how, target }: Extract<DiagramAsk, { do: "arrange" }>): void {
  if (how === "unhide") return shownAgain(work, target);
  if (how === "hide") return putAway(work, target);
  const ids = new Set(work.refs(target, "any").map(ownerOf));
  switch (how) {
    case "group":
      if (ids.size < 2) fail("Choose two or more things to group: click one, then hold Shift and click the others.");
      work.parts = grouped(work.parts, ids);
      return;
    case "ungroup": work.parts = ungrouped(work.parts, ids); return;
    case "lock": case "unlock": work.parts = locked(work.parts, ids, how === "lock"); return;
    case "front": case "back": work.parts = layered(work.parts, ids, how); return;
    case "duplicate": {
      const box = boundsOfAll(work.resolved, ids);
      const by = box ? work.room([[box.left, box.bottom], [box.right, box.top]]) : ([1, -1] as Pt);
      const made = copied(work.parts, ids, by);
      work.keep(made.parts, made.ids);
    }
  }
}

// ------------------------------------------------------------- number lines

function onNumberLine(work: Work, change: (line: NumberLine) => NumberLine, values: readonly number[]): void {
  const lines = work.parts.objects.filter((o): o is NumberLine => o.kind === "number-line");
  if (lines.length === 0) fail("There is no number line on this diagram.", ["Draw a number line from 0 to 10"]);
  const id = work.one({ ref: "the", kind: "number-line", isMany: false, isIt: false, which: null, isEvery: false }, "number-line");
  const line = lines.find((o) => o.id === id)!;
  const outside = values.find((v) => v < line.from - 1e-9 || v > line.to + 1e-9);
  if (outside !== undefined) fail(`${rounded(outside, 4)} isn’t on this number line, which goes from ${rounded(line.from, 4)} to ${rounded(line.to, 4)}.`);
  work.parts = edited(work.parts, new Set([id]), (o) => (o.kind === "number-line" ? change(o) : o));
  work.selection = [id];
}

// ---------------------------------------------------------------- all of them

async function perform(work: Work, ask: DiagramAsk, math: Calculate): Promise<void> {
  switch (ask.do) {
    case "draw": return drawn(work, ask);
    case "model": return addModel(work, ask.model, ask.numbers, ask.texts);
    case "expand": return expanded(work, ask, math);
    case "graph": return graphed(work, ask.words, math);
    case "points": return plotted(work, ask.places, ask.names);
    case "join": return joinPoints(work, ask.targets.map((target) => work.one(target, "point")) as [string, string], ask.extent);
    case "construct": return constructed(work, ask);
    case "relate": return made(work, ask);
    case "become": return became(work, ask);
    case "size": return resized(work, ask);
    case "scale": return grown(work, ask.target, ask.factor);
    case "label": return written(work, ask.target, ask.text);
    case "show": return shownOn(work, ask);
    case "calculate": return calculated(work, ask);
    case "describe": return told(work, ask.target);
    case "shade": return shaded(work, ask);
    case "shade-parts": return shadedParts(work, ask);
    case "unshade": return unshaded(work, ask.target);
    case "divide": return split(work, ask);
    case "cut": {
      const [shape, by] = [work.one(ask.target, "shape"), work.one(ask.by, "side")];
      work.tooled("cut", [work.on(shape), work.on(by)]);
      return;
    }
    case "reflect": return reflected(work, ask);
    case "rotate": return rotatedBy(work, ask);
    case "enlarge": return enlargedBy(work, ask);
    case "translate": return translated(work, ask);
    case "style": return restyled(work, ask.target, ask.look);
    case "delete": return deleted(work, ask.target);
    case "arrange": return arranged(work, ask);
    case "compare": {
      const ids = [...new Set(ask.targets.flatMap((target) => work.refs(target, "shape")))];
      if (ids.length === 1) ids.push(...counterpart(work.parts, ids[0]!));
      if (ids.length !== 2) fail("Say which two shapes to compare, or choose both on the diagram: click one, then hold Shift and click the other.");
      work.tooled("compare", ids.map((id) => work.on(id)));
      return;
    }
    case "setting":
      if (work.settings[ask.key] === ask.value) already(`${{ hasGrid: "The grid is", hasAxes: "The axes are", hasNames: "The names of points are", isSnapping: "Snapping is" }[ask.key]} ${ask.key === "isSnapping" ? (ask.value ? "on" : "off") : ask.value ? "shown" : "hidden"} already.`);
      return work.set({ [ask.key]: ask.value });
    case "unit": return work.set({ unit: UNITS.find((unit) => unit === ask.unit) ?? "none" });
    case "fit": work.isFitted = true; return;
    case "zoom": work.view = { ...work.view, scale: work.view.scale * ask.factor }; return;
    case "mark": return onNumberLine(work, (line) => ({ ...line, marks: [...line.marks.filter((mark) => !ask.values.includes(mark.value)), ...ask.values.map((value) => ({ value, text: "", isOpen: ask.isOpen }))] }), ask.values);
    case "range": return onNumberLine(work, (line) => ({ ...line, ranges: [...line.ranges, { from: ask.from, to: ask.to, isFromOpen: ask.isFromOpen, isToOpen: ask.isToOpen }] }), [ask.from, ask.to].filter((value) => value !== null));
    case "jump": return onNumberLine(work, (line) => ({ ...line, jumps: [...line.jumps, { from: ask.from, to: ask.from + ask.by, text: `${ask.by < 0 ? "−" : "+"}${rounded(Math.abs(ask.by), 4)}` }] }), [ask.from, ask.from + ask.by]);
  }
}

/** Everything asked for, in order, on a copy of a diagram. Null stands for a new one. */
export async function carriedOut(asks: DiagramAsk[], diagram: Diagram | null, standing: Standing, math: Calculate): Promise<Outcome> {
  const work = new Work(diagram ?? newDiagram(), standing, asks);
  for (const ask of asks) {
    work.asked = work.current = ask;
    await perform(work, ask, math);
  }
  for (const { id, measure } of work.measured) work.notes.push(`${answerIn(work, id, measure)} A calculation below the diagram follows it.`);
  const { outcome } = work;
  if (diagram !== null) return outcome;
  // A new one is made to show all that is on it.
  const { width, height } = standing.size;
  const resolved = resolve(outcome.diagram.objects);
  const box = boxes(outcome.diagram.objects.map((o) => boundsOf(resolved.get(o.id))));
  const isSeen = box !== null && box.left > -width / 80 && box.right < width / 80 && box.bottom > -height / 80 && box.top < height / 80;
  return { ...outcome, diagram: { ...outcome.diagram, view: isSeen || !box ? outcome.diagram.view : (fitted(outcome.diagram, resolved, width, height) ?? outcome.diagram.view) } };
}
