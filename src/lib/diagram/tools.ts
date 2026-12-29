import { distance, heading, middle, minus, plus, polar, radians, rotated, type Pt } from "./geometry";
import { compared, comparisonText, withMirrors } from "./compare";
import { findIn, imageNames } from "./describe";
import { Draft, NO_LABEL, labelled, regularFrom, related } from "./edit";
import { CENTRES, sideIn, sideRef, type Extent, type Move, type Parts, type Style } from "./model";
import { endPoints, pointFrom, type Snap } from "./pick";
import { canMap, hasInside, lineAt, meetings, resolve, shownAt, type Resolved } from "./resolve";
import { cutBy, divided, shadedAt, type DivideBy } from "./shade";

/**
 * The tools, as data. Each says what it asks for, one thing at a time, and what
 * it makes of the answers. The same function draws the preview while the last
 * answer is still under the pointer.
 */

/** What a step accepts. */
export type Want = "place" | "point-or-line" | "line" | "circle" | "on-circle" | "curve" | "shape" | "object" | "mirror";
export interface Picked {
  snap: Snap;
  /** The object or side that was chosen, for the steps that ask for one. */
  ref: string | null;
}
interface Step {
  want: Want;
  ask: string;
}
export type OptionValue = number | string | boolean;
type ToolOption = { key: string; label: string } & (
  | { kind: "number"; initial: number; min?: number; max?: number; step?: number; suffix?: string; isWhole?: boolean }
  | { kind: "choice"; initial: string; choices: readonly (readonly [value: string, label: string])[] }
  | { kind: "toggle"; initial: boolean });

export type Made = { parts: Parts; ids: string[]; note?: string } | { problem: string };
interface Making {
  parts: Parts;
  resolved: Resolved;
  picks: readonly Picked[];
  options: Readonly<Record<string, OptionValue>>;
  scale: number;
}

export interface Tool {
  name: string;
  /** What a step in the history is called. */
  done: string;
  steps: readonly Step[] | ((picks: readonly Picked[], options: Making["options"]) => readonly Step[]);
  /** Takes more and more points until the first one is chosen again. */
  isOpen?: boolean;
  options?: readonly ToolOption[];
  /** Goes back to choosing things once it has been used. */
  isOnce?: boolean;
  make(making: Making): Made;
}

// ---------------------------------------------------------- shared by several

/** A point for each place that was chosen. The same place chosen twice is one point. */
function pointsOf(draft: Draft, picks: readonly Picked[]): string[] {
  const made: string[] = [];
  picks.forEach(({ snap, ref }, i) => {
    const same = ref === null ? picks.slice(0, i).findIndex((other) => other.ref === null && distance(other.snap.at, snap.at) < 1e-9) : -1;
    made.push(ref !== null ? "" : same >= 0 ? made[same]! : pointFrom(draft, snap));
  });
  return made;
}

/** Adds to a drawing with its points already made from what was chosen. */
function building(work: (draft: Draft, points: string[], making: Making) => string[] | string) {
  return (making: Making): Made => {
    const draft = new Draft(making.parts);
    const points = pointsOf(draft, making.picks);
    const ids = work(draft, points, making);
    return typeof ids === "string" ? { problem: ids } : { parts: draft.parts, ids };
  };
}
const two = (first: string, second: string): Step[] => [{ want: "place", ask: first }, { want: "place", ask: second }];
const SAME_PLACE = "Those are the same point. Choose two different ones.";
const areApart = (...ids: string[]) => new Set(ids).size === ids.length;

const lineTool = (name: string, extent: Extent, done = `${name} drawn`): Tool => ({
  name, done, steps: two("Choose where it starts", extent === "segment" ? "Choose where it ends" : extent === "vector" ? "Choose where it points to" : "Choose another point on it"),
  make: building((draft, [a, b]) => (areApart(a!, b!) ? [draft.segment(a!, b!, extent)] : SAME_PLACE)),
});

/** Two points, or a side that has two. */
const endSteps = (picks: readonly Picked[]): Step[] => {
  const first: Step = { want: "point-or-line", ask: "Choose a side, or the first of two points" };
  return picks[0] && picks[0].ref !== null ? [first] : [first, { want: "place", ask: "Choose the second point" }];
};
const chosenEnds = (draft: Draft, points: readonly string[], { picks, resolved }: Making): [string, string] | null => {
  const ref = picks[0]!.ref;
  if (ref === null) return areApart(points[0]!, points[1]!) ? [points[0]!, points[1]!] : null;
  return endPoints(draft, ref, resolved);
};
const NO_ENDS = "That line has no two end points of its own. Choose two points on it instead.";

/** Three points with the corner second, or the two sides that make the corner. */
const armSteps = (picks: readonly Picked[]): Step[] => {
  const first: Step = { want: "point-or-line", ask: "Choose a side, or a point on one arm" };
  return picks[0] && picks[0].ref !== null
    ? [first, { want: "line", ask: "Choose the other side" }]
    : [first, { want: "place", ask: "Choose the corner" }, { want: "place", ask: "Choose a point on the other arm" }];
};
function chosenArms(draft: Draft, picks: readonly Picked[], points: readonly string[], resolved: Resolved): [string, string, string] | string {
  if (picks[0]!.ref === null) {
    const [a, v, b] = points as [string, string, string];
    return areApart(a, v, b) ? [a, v, b] : "An angle needs three different points.";
  }
  const arms = armsBetween(draft, picks[0]!.ref, picks[1]!.ref!, resolved);
  return arms ?? "Those two are parallel, so there is no angle between them.";
}
/** The corner where two sides or lines meet, with a point on each. It is made if it isn't there. */
function armsBetween(draft: Draft, one: string, other: string, resolved: Resolved): [string, string, string] | null {
  const [p, q] = [endPoints(draft, one, resolved), endPoints(draft, other, resolved)];
  const shared = p?.find((id) => q?.includes(id));
  // In the order that turns anticlockwise by less than half a turn.
  const ordered = (a: string, v: string, b: string): [string, string, string] => [a, v, b];
  if (p && q && shared) return ordered(p.find((id) => id !== shared)!, shared, q.find((id) => id !== shared)!);
  const [m, n] = [lineAt(resolved.get, one), lineAt(resolved.get, other)];
  if (!m || !n) return null;
  const at = meetings({ ...m, extent: "line" }, { ...n, extent: "line" })[0];
  if (!at) return null;
  const corner = draft.add({ kind: "point", at: { by: "meet", of: [one, other], n: 0 }, isDot: true, name: draft.nextName() });
  const arm = (ref: string, line: NonNullable<typeof m>, ends: [string, string] | null) => {
    const far = distance(line.a, at) > distance(line.b, at) ? 0 : 1;
    return ends ? ends[far]! : draft.add({ kind: "point", at: { by: "on", of: ref, t: far === 0 ? 0 : 1 }, isDot: false });
  };
  return [arm(one, m, p), corner, arm(other, n, q)];
}

/** Which corner of which shape three points are, if they are one. */
function cornerOf(parts: Pick<Parts, "objects">, [a, v, b]: readonly [string, string, string]): { id: string; n: number } | null {
  for (const object of parts.objects) {
    if (object.kind !== "polygon") continue;
    const n = object.points.indexOf(v);
    if (n < 0) continue;
    const beside = [object.points.at(n - 1), object.points[(n + 1) % object.points.length]];
    if (beside.includes(a) && beside.includes(b)) return { id: object.id, n };
  }
  return null;
}

/** Writes the size of an angle in the corner of the shape it belongs to, or as an angle of its own. */
export function angleShownIn(draft: Draft, arms: [string, string, string], hasValue = true): string {
  const corner = cornerOf(draft, arms);
  if (corner) {
    draft.objects = labelled(draft, corner.id, `angle:${corner.n}`, { hasValue }).objects;
    return corner.id;
  }
  const known = draft.objects.find((o) => o.kind === "angle" && o.of[1] === arms[1] && o.of.includes(arms[0]) && o.of.includes(arms[2]));
  if (known) {
    draft.objects = labelled(draft, known.id, "angle", { hasValue }).objects;
    return known.id;
  }
  return draft.add({ kind: "angle", of: arms, isReflex: false, labels: { angle: { ...NO_LABEL, hasValue } } });
}

const lines = (first = "Choose the first side or line", second = "Choose the second"): Step[] => [{ want: "line", ask: first }, { want: "line", ask: second }];
const relation = (name: string, kind: "equal" | "parallel" | "perpendicular", done: string): Tool => ({
  name, done, steps: kind === "equal" ? [{ want: "curve", ask: "Choose the first side or circle" }, { want: "curve", ask: "Choose the one it should equal" }] : lines(),
  make: ({ parts, picks }) => {
    const of: [string, string] = [picks[0]!.ref!, picks[1]!.ref!];
    if (of[0] === of[1]) return { problem: "Choose two different sides." };
    const next = related(parts, { kind, of });
    return next ? { parts: next, ids: [...new Set(of)] } : { problem: `These can’t be made ${kind === "equal" ? "equal" : kind} without breaking something else that has to stay true.` };
  },
});
const leveller = (name: string, kind: "horizontal" | "vertical"): Tool => ({
  name, done: `Side made ${kind}`, steps: [{ want: "line", ask: "Choose a side or line" }],
  make: ({ parts, picks }) => {
    const next = related(parts, { kind, of: picks[0]!.ref! });
    return next ? { parts: next, ids: [picks[0]!.ref!] } : { problem: `This can’t be made ${kind} without breaking something else that has to stay true.` };
  },
});

/** Writes a measurement beside what it is of, or takes it away if it is there. */
function toggled(parts: Parts, id: string, part: string): Made {
  const isThere = findIn(parts, id)?.labels[part]?.hasValue === true;
  return { parts: labelled(parts, id, part, isThere ? null : { hasValue: true }), ids: [id] };
}
/** Which measurement gives the length of what was chosen. */
export function lengthPart(parts: Pick<Parts, "objects">, ref: string): { id: string; part: string } | null {
  const id = ref.split("#")[0]!;
  const object = findIn(parts, id);
  if (sideIn(ref) !== null) return { id, part: `side:${sideIn(ref)}` };
  if (object?.kind === "line" && (object.extent === "segment" || object.extent === "vector")) return { id, part: "length" };
  if (object?.kind === "circle") return { id, part: "radius" };
  return object?.kind === "arc" ? { id, part: "length" } : null;
}

const shape = (ask: string): Step => ({ want: "shape", ask });
const SHOWS_WORKING: ToolOption = { key: "hasWorking", label: "Show how", kind: "toggle", initial: true };
/** Adds where something goes under a transformation, in the same shading as itself. */
export function withImage(draft: Draft, of: string, move: Move, hasWorking: boolean): string {
  const style = findIn(draft, of)?.style;
  const image = { id: "", name: "", labels: {}, kind: "image" as const, of, move, hasWorking };
  const taken = draft.objects.map((object) => imageNames(draft, object).join(""));
  // A′B′C′ is taken if this shape has an image already.
  const primes = [1, 2, 3, 4, 5].find((n) => !taken.filter(Boolean).includes(imageNames(draft, { ...image, primes: n }).join(""))) ?? 1;
  return draft.add({ kind: "image", of, move, hasWorking, primes, style: { color: "violet", ...(style?.fill ? { fill: "violet", opacity: style.opacity, pattern: style.pattern } : {}) } });
}
/** Adds the image of whatever was chosen. */
const mover = (name: string, done: string, steps: Tool["steps"], options: ToolOption[], moveOf: (draft: Draft, points: string[], making: Making) => Move | string): Tool => ({
  name, done, steps, isOnce: true, options: [...options, SHOWS_WORKING],
  make: building((draft, points, making) => {
    const of = making.picks[0]!.ref!.split("#")[0]!;
    const object = findIn(making.parts, of);
    if (!canMap(making.resolved.get(of))) return `A ${object?.kind === "curve" ? "graph" : "model"} can’t be transformed. Choose a shape, a line or a point.`;
    const move = moveOf(draft, points, making);
    if (typeof move === "string") return move;
    return [withImage(draft, of, move, making.options.hasWorking === true)];
  }),
});

const box = ([a, b]: readonly [Pt, Pt]): Pt[] => [a, [b[0], a[1]], b, [a[0], b[1]]];
const TOO_THIN = "Drag further, so that it has some width and some height.";
const isThin = (a: Pt, b: Pt, scale: number) => Math.min(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])) * scale < 3;

const arcTool = (name: string, form: "arc" | "sector"): Tool => ({
  name, done: `${name} drawn`, isOnce: true,
  steps: [{ want: "place", ask: "Choose the centre" }, { want: "place", ask: "Choose where it starts" }, { want: "place", ask: "Choose where it ends, going anticlockwise" }],
  make: building((draft, points) => (areApart(...points) ? [draft.add({ kind: "arc", form, of: points as [string, string, string] })] : `A${form === "arc" ? "n arc" : " sector"} needs three different points.`)),
});

// ----------------------------------------------------------------- the tools

const tools = {
  point: { name: "Point", done: "Point added", steps: [{ want: "place", ask: "Choose where the point goes" }], make: ({ parts, picks }) => {
    const draft = new Draft(parts);
    const { snap } = picks[0]!;
    if (snap.kind === "point") {
      draft.change(snap.id, "point", (o) => ({ ...o, isDot: true }));
      return { parts: draft.parts, ids: [snap.id] };
    }
    return { ids: [pointFrom(draft, snap, { isDot: true })], parts: draft.parts };
  } },
  midpoint: { name: "Midpoint", done: "Midpoint added", steps: endSteps, make: building((draft, points, making) => {
    const ends = chosenEnds(draft, points, making);
    return ends ? [draft.add({ kind: "point", at: { by: "midpoint", of: ends }, isDot: true, name: draft.nextName() })] : NO_ENDS;
  }) },
  intersection: { name: "Intersection", done: "Intersection added", steps: [{ want: "curve", ask: "Choose the first line, side, circle or graph" }, { want: "curve", ask: "Choose the one it crosses" }], make: ({ parts, resolved, picks }) => {
    const of: [string, string] = [picks[0]!.ref!, picks[1]!.ref!];
    if (of[0] === of[1]) return { problem: "Choose two different lines or curves." };
    const draft = new Draft(parts);
    const ids = meetings(shownAt(resolved.get, of[0]), shownAt(resolved.get, of[1])).flatMap((at, n) => (at ? [draft.add({ kind: "point", at: { by: "meet", of, n }, isDot: true, name: draft.nextName() })] : []));
    return ids.length > 0 ? { parts: draft.parts, ids } : { problem: "These two don’t cross where they are now." };
  } },
  centre: { name: "Centre", done: "Centre added", isOnce: true, steps: [shape("Choose a shape")], options: [{ key: "which", label: "Which", kind: "choice", initial: "centroid", choices: CENTRES.filter((c) => c !== "centre").map((c) => [c, `${c[0]!.toUpperCase()}${c.slice(1)}`] as const) }], make: ({ parts, resolved, picks, options }) => {
    const id = picks[0]!.ref!;
    const shown = resolved.get(id);
    const isRound = shown?.kind === "circle" || shown?.kind === "ellipse" || shown?.kind === "arc";
    const which = isRound ? "centre" : (options.which as (typeof CENTRES)[number]);
    if (!isRound && which !== "centroid" && (shown?.kind !== "polygon" || shown.points.length !== 3)) return { problem: "Only a triangle has one of those. Choose Centroid for other shapes." };
    const draft = new Draft(parts);
    return { ids: [draft.add({ kind: "point", at: { by: "centre", of: id, which }, isDot: true, name: draft.nextName() })], parts: draft.parts };
  } },

  segment: lineTool("Segment", "segment"),
  line: lineTool("Line", "line"),
  ray: lineTool("Ray", "ray"),
  vector: lineTool("Vector", "vector"),
  "fixed-segment": { name: "Segment of a fixed length", done: "Segment drawn", steps: two("Choose where it starts", "Choose which way it goes"), options: [{ key: "length", label: "Length", kind: "number", initial: 5, min: 0.01 }], make: ({ parts, picks, options }) => {
    const draft = new Draft(parts);
    const [from, to] = picks.map((pick) => pick.snap) as [Snap, Snap];
    const long = Number(options.length);
    if (distance(from.at, to.at) < 1e-9) return { problem: SAME_PLACE };
    const id = draft.segment(pointFrom(draft, from), draft.point(polar(from.at, long, heading(from.at, to.at))));
    draft.bind({ kind: "length", of: id, value: long });
    draft.objects = labelled(draft, id, "length", { hasValue: true }).objects;
    return { parts: draft.parts, ids: [id] };
  } },
  parallel: { name: "Parallel line", done: "Parallel line drawn", steps: [{ want: "line", ask: "Choose the line it is parallel to" }, { want: "place", ask: "Choose a point it goes through" }], make: building((draft, [, point], { picks }) => [draft.add({ kind: "line", extent: "line", course: { by: "parallel", point: point!, to: picks[0]!.ref! } })]) },
  perpendicular: { name: "Perpendicular line", done: "Perpendicular line drawn", steps: [{ want: "line", ask: "Choose the line it is perpendicular to" }, { want: "place", ask: "Choose a point it goes through" }], make: building((draft, [, point], { picks }) => [draft.add({ kind: "line", extent: "line", course: { by: "perpendicular", point: point!, to: picks[0]!.ref! } })]) },
  bisector: { name: "Angle bisector", done: "Angle bisector drawn", steps: armSteps, make: building((draft, points, { picks, resolved }) => {
    const arms = chosenArms(draft, picks, points, resolved);
    return typeof arms === "string" ? arms : [draft.add({ kind: "line", extent: "ray", course: { by: "bisector", of: arms } })];
  }) },
  "perpendicular-bisector": { name: "Perpendicular bisector", done: "Perpendicular bisector drawn", steps: endSteps, make: building((draft, points, making) => {
    const ends = chosenEnds(draft, points, making);
    return ends ? [draft.add({ kind: "line", extent: "line", course: { by: "perpendicular-bisector", of: ends } })] : NO_ENDS;
  }) },
  tangent: { name: "Tangent", done: "Tangent drawn", steps: [{ want: "circle", ask: "Choose a circle" }, { want: "place", ask: "Choose a point on the circle or outside it" }], make: building((draft, [, point], { picks, resolved }) => {
    const to = picks[0]!.ref!;
    const circle = resolved.get(to);
    if (circle?.kind !== "circle" && circle?.kind !== "arc") return "Choose a circle or an arc.";
    const { at } = picks[1]!.snap;
    const away = distance(at, circle.c) / circle.r;
    if (away < 1 - 1e-6) return "No tangent goes through a point inside the circle.";
    // From outside there are two. On the circle there is one.
    return (away < 1 + 1e-6 ? [0] : [0, 1]).map((n) => draft.add({ kind: "line", extent: "line", course: { by: "tangent", point: point!, to, n } }));
  }) },
  secant: { name: "Secant", done: "Secant drawn", steps: [{ want: "on-circle", ask: "Choose a point on a circle" }, { want: "on-circle", ask: "Choose another point on it" }], make: building((draft, [a, b]) => (areApart(a!, b!) ? [draft.segment(a!, b!, "line")] : SAME_PLACE)) },

  triangle: { name: "Triangle", done: "Triangle drawn", isOnce: true, steps: [...two("Choose the first corner", "Choose the second corner"), { want: "place", ask: "Choose the third corner" }], make: building((draft, points) => (areApart(...points) ? [draft.polygon(points)] : SAME_PLACE)) },
  "right-triangle": { name: "Right-angled triangle", done: "Triangle drawn", isOnce: true, steps: two("Choose the end of one side", "Drag to the end of the other"), make: building((draft, [a, c], { picks, scale }) => {
    const [p, q] = [picks[0]!.snap.at, picks[1]!.snap.at];
    if (isThin(p, q, scale)) return TOO_THIN;
    const corner = draft.point([q[0], p[1]]);
    const id = draft.polygon([a!, corner, c!]);
    draft.bind({ kind: "angle", of: [a!, corner, c!], value: 90 });
    draft.objects = labelled(draft, id, "angle:1", {}).objects;
    return [id];
  }) },
  equilateral: { name: "Equilateral triangle", done: "Triangle drawn", isOnce: true, steps: two("Choose one end of a side", "Choose the other end"), make: building((draft, [a, b], { picks }) => (areApart(a!, b!) ? [draft.polygon([a!, b!, regularFrom(picks[0]!.snap.at, picks[1]!.snap.at, 3)[2]!], "regular")] : SAME_PLACE)) },
  rectangle: { name: "Rectangle", done: "Rectangle drawn", isOnce: true, steps: two("Choose one corner", "Choose the opposite corner"), make: building((draft, [a, c], { picks, scale }) => {
    const [p, q] = [picks[0]!.snap.at, picks[1]!.snap.at];
    if (isThin(p, q, scale)) return TOO_THIN;
    const [, second, , fourth] = box([p, q]);
    return [draft.polygon([a!, draft.point(second!), c!, draft.point(fourth!)], "rectangle")];
  }) },
  square: { name: "Square", done: "Square drawn", isOnce: true, steps: two("Choose one corner", "Choose the opposite corner"), make: ({ parts, picks, scale }) => {
    const draft = new Draft(parts);
    const [p, q] = [picks[0]!.snap.at, picks[1]!.snap.at];
    const long = Math.max(Math.abs(q[0] - p[0]), Math.abs(q[1] - p[1]));
    if (long * scale < 3) return { problem: TOO_THIN };
    const far: Pt = [p[0] + long * (q[0] < p[0] ? -1 : 1), p[1] + long * (q[1] < p[1] ? -1 : 1)];
    const [, ...rest] = box([p, far]);
    return { ids: [draft.polygon([pointFrom(draft, picks[0]!.snap), ...rest], "square")], parts: draft.parts };
  } },
  parallelogram: { name: "Parallelogram", done: "Parallelogram drawn", isOnce: true, steps: [...two("Choose the first corner", "Choose the next corner"), { want: "place", ask: "Choose the third corner" }], make: building((draft, points, { picks }) => {
    if (!areApart(...points)) return SAME_PLACE;
    const [a, b, c] = picks.map((pick) => pick.snap.at) as [Pt, Pt, Pt];
    return [draft.polygon([...points, plus(a, minus(c, b))], "parallelogram")];
  }) },
  polygon: { name: "Polygon", done: "Polygon drawn", isOnce: true, isOpen: true, steps: (picks) => Array.from({ length: Math.max(3, picks.length + 1) }, (_, i): Step => ({ want: "place", ask: i < 3 ? ["Choose the first corner", "Choose the next corner", "Choose another corner"][i]! : "Choose another corner, or the first one again to finish" })), make: building((draft, points) => (areApart(...points) ? [draft.polygon(points)] : "The same corner was chosen twice.")) },
  "regular-polygon": { name: "Regular polygon", done: "Regular polygon drawn", isOnce: true, steps: two("Choose its centre", "Choose one corner"), options: [{ key: "sides", label: "Sides", kind: "number", initial: 5, min: 3, max: 30, isWhole: true }], make: ({ parts, picks, options }) => {
    const [c, p] = [picks[0]!.snap.at, picks[1]!.snap.at];
    if (distance(c, p) < 1e-9) return { problem: SAME_PLACE };
    const draft = new Draft(parts);
    const sides = Number(options.sides);
    return { ids: [draft.polygon(Array.from({ length: sides }, (_, i) => rotated(p, c, (i * 2 * Math.PI) / sides)), "regular")], parts: draft.parts };
  } },
  circle: { name: "Circle", done: "Circle drawn", isOnce: true, steps: two("Choose its centre", "Choose a point on it"), make: ({ parts, picks }) => {
    const draft = new Draft(parts);
    const [c, p] = picks.map((pick) => pick.snap) as [Snap, Snap];
    const r = distance(c.at, p.at);
    if (r < 1e-9) return { problem: SAME_PLACE };
    const centre = pointFrom(draft, c, { isDot: true });
    // A point that is there already holds the circle. Anywhere else only says how large it is.
    return { ids: [draft.add({ kind: "circle", centre, radius: p.kind === "grid" || p.kind === "free" ? { by: "length", value: r } : { by: "point", id: pointFrom(draft, p) } })], parts: draft.parts };
  } },
  "circle-radius": { name: "Circle with a given radius", done: "Circle drawn", isOnce: true, steps: [{ want: "place", ask: "Choose its centre" }], options: [{ key: "radius", label: "Radius", kind: "number", initial: 3, min: 0.01 }], make: ({ parts, picks, options }) => {
    const draft = new Draft(parts);
    return { ids: [draft.add({ kind: "circle", centre: pointFrom(draft, picks[0]!.snap, { isDot: true }), radius: { by: "length", value: Number(options.radius) } })], parts: draft.parts };
  } },
  ellipse: { name: "Ellipse", done: "Ellipse drawn", isOnce: true, steps: two("Choose one corner of the space it fills", "Choose the opposite corner"), make: ({ parts, picks, scale }) => {
    const [p, q] = [picks[0]!.snap.at, picks[1]!.snap.at];
    if (isThin(p, q, scale)) return { problem: TOO_THIN };
    const draft = new Draft(parts);
    return { ids: [draft.add({ kind: "ellipse", centre: draft.point(middle(p, q)), rx: Math.abs(p[0] - q[0]) / 2, ry: Math.abs(p[1] - q[1]) / 2, tilt: 0 })], parts: draft.parts };
  } },
  arc: arcTool("Arc", "arc"),
  sector: arcTool("Sector", "sector"),
  circumcircle: { name: "Circumcircle", done: "Circumcircle drawn", isOnce: true, steps: [shape("Choose a triangle")], make: ({ parts, resolved, picks }) => {
    const triangle = findIn(parts, picks[0]!.ref!);
    if (triangle?.kind !== "polygon" || triangle.points.length !== 3 || !resolved.get(triangle.id)) return { problem: "Choose a triangle." };
    const draft = new Draft(parts);
    const centre = draft.add({ kind: "point", at: { by: "centre", of: triangle.id, which: "circumcentre" }, isDot: true, name: draft.nextName() });
    return { ids: [draft.add({ kind: "circle", centre, radius: { by: "point", id: triangle.points[0]! } })], parts: draft.parts };
  } },
  incircle: { name: "Incircle", done: "Incircle drawn", isOnce: true, steps: [shape("Choose a triangle")], make: ({ parts, resolved, picks }) => {
    const triangle = findIn(parts, picks[0]!.ref!);
    if (triangle?.kind !== "polygon" || triangle.points.length !== 3 || !resolved.get(triangle.id)) return { problem: "Choose a triangle." };
    const draft = new Draft(parts);
    const centre = draft.add({ kind: "point", at: { by: "centre", of: triangle.id, which: "incentre" }, isDot: true, name: draft.nextName() });
    return { ids: [draft.add({ kind: "circle", centre, radius: { by: "touching", to: sideRef(triangle.id, 0) } })], parts: draft.parts };
  } },

  angle: { name: "Measure an angle", done: "Angle measured", steps: armSteps, make: building((draft, points, { picks, resolved }) => {
    const arms = chosenArms(draft, picks, points, resolved);
    return typeof arms === "string" ? arms : [angleShownIn(draft, arms)];
  }) },
  "reflex-angle": { name: "Measure a reflex angle", done: "Angle measured", steps: armSteps, make: building((draft, points, { picks, resolved }) => {
    const arms = chosenArms(draft, picks, points, resolved);
    return typeof arms === "string" ? arms : [draft.add({ kind: "angle", of: arms, isReflex: true, labels: { angle: { ...NO_LABEL, hasValue: true } } })];
  }) },
  "angle-size": { name: "Angle of a given size", done: "Angle drawn", steps: two("Choose a point on one arm", "Choose the corner"), options: [{ key: "degrees", label: "Size", kind: "number", initial: 60, min: 1, max: 359, suffix: "°" }], make: building((draft, [a, v], { picks, options }) => {
    if (!areApart(a!, v!)) return SAME_PLACE;
    const [p, q] = [picks[0]!.snap.at, picks[1]!.snap.at];
    const size = Number(options.degrees);
    const b = draft.point(rotated(p, q, radians(size)));
    const isJoined = draft.objects.some((o) => (o.kind === "polygon" && o.points.includes(a!) && o.points.includes(v!)) || (o.kind === "line" && o.course.by === "points" && o.course.of.includes(a!) && o.course.of.includes(v!)));
    const arms = [...(isJoined ? [] : [draft.segment(v!, a!)]), draft.segment(v!, b)];
    draft.bind({ kind: "angle", of: [a!, v!, b], value: size });
    return [...arms, draft.add({ kind: "angle", of: [a!, v!, b], isReflex: size > 180, labels: { angle: { ...NO_LABEL, hasValue: true } } })];
  }) },
  "right-angle": { name: "Make a right angle", done: "Right angle made", steps: armSteps, make: ({ parts, resolved, picks }) => {
    const draft = new Draft(parts);
    const arms = chosenArms(draft, picks, pointsOf(draft, picks), resolved);
    if (typeof arms === "string") return { problem: arms };
    const id = angleShownIn(draft, arms, false);
    const next = related(draft.parts, { kind: "angle", of: arms, value: 90 });
    return next ? { parts: next, ids: [id] } : { problem: "This can’t be a right angle without breaking something else that has to stay true." };
  } },

  length: { name: "Length", done: "Length shown", steps: (picks) => (picks[0] && picks[0].ref !== null ? [{ want: "point-or-line", ask: "" }] : [{ want: "point-or-line", ask: "Choose a side or a circle, or the first of two points" }, { want: "place", ask: "Choose the second point" }]), make: ({ parts, picks }) => {
    const { ref } = picks[0]!;
    if (ref !== null) {
      const found = lengthPart(parts, ref);
      return found ? toggled(parts, found.id, found.part) : { problem: "A line goes on for ever, so it has no length. Choose a segment, or two points." };
    }
    const draft = new Draft(parts);
    const [a, b] = pointsOf(draft, picks) as [string, string];
    if (a === b) return { problem: SAME_PLACE };
    const id = draft.segment(a, b);
    draft.change(id, "line", (o) => ({ ...o, style: { isDashed: true, width: 1, color: "graphite" }, labels: { length: { ...NO_LABEL, hasValue: true } } }));
    return { parts: draft.parts, ids: [id] };
  } },
  gradient: { name: "Gradient", done: "Gradient shown", steps: [{ want: "line", ask: "Choose a line or side" }], make: ({ parts, resolved, picks }) => {
    const ref = picks[0]!.ref!;
    if (sideIn(ref) === null) return toggled(parts, ref, "gradient");
    // A side has no label of its own for this, so a line is drawn along it.
    const draft = new Draft(parts);
    const id = draft.segment(...endPoints(draft, ref, resolved)!);
    draft.objects = labelled(draft, id, "gradient", { hasValue: true, text: "m" }).objects;
    return { parts: draft.parts, ids: [id] };
  } },
  area: { name: "Area", done: "Area shown", steps: [shape("Choose a shape or a shaded region")], make: ({ parts, picks }) => toggled(parts, picks[0]!.ref!, findIn(parts, picks[0]!.ref!)?.kind === "partition" ? "shaded-area" : "area") },
  perimeter: { name: "Perimeter", done: "Perimeter shown", steps: [shape("Choose a shape")], make: ({ parts, resolved, picks }) => {
    const shown = resolved.get(picks[0]!.ref!);
    if (shown?.kind === "area" || shown?.kind === "cells" || shown?.kind === "arc") return { problem: "Choose a polygon, a circle or an ellipse." };
    return toggled(parts, picks[0]!.ref!, shown?.kind === "polygon" ? "perimeter" : "circumference");
  } },
  coordinates: { name: "Coordinates", done: "Coordinates shown", steps: [{ want: "place", ask: "Choose a point" }], make: ({ parts, picks }) => {
    const draft = new Draft(parts);
    return toggled(draft.parts, pointFrom(draft, picks[0]!.snap, { isDot: true }), "coordinates");
  } },

  equal: relation("Make equal", "equal", "Sides made equal"),
  "make-parallel": relation("Make parallel", "parallel", "Sides made parallel"),
  "make-perpendicular": relation("Make perpendicular", "perpendicular", "Sides made perpendicular"),
  horizontal: leveller("Make horizontal", "horizontal"),
  vertical: leveller("Make vertical", "vertical"),
  "fix-length": { name: "Fix a length", done: "Length fixed", steps: [{ want: "line", ask: "Choose a side or segment" }], options: [{ key: "length", label: "Length", kind: "number", initial: 5, min: 0.01 }], make: ({ parts, picks, options }) => {
    const ref = picks[0]!.ref!;
    const found = lengthPart(parts, ref);
    if (!found) return { problem: "Choose a side or a segment, which has a length." };
    const next = related(parts, { kind: "length", of: ref, value: Number(options.length) });
    return next ? { parts: labelled(next, found.id, found.part, { hasValue: true }), ids: [ref] } : { problem: "This side can’t have that length without breaking something else that has to stay true." };
  } },
  "fix-angle": { name: "Fix an angle", done: "Angle fixed", steps: armSteps, options: [{ key: "degrees", label: "Size", kind: "number", initial: 60, min: 1, max: 179, suffix: "°" }], make: ({ parts, resolved, picks, options }) => {
    const draft = new Draft(parts);
    const arms = chosenArms(draft, picks, pointsOf(draft, picks), resolved);
    if (typeof arms === "string") return { problem: arms };
    const id = angleShownIn(draft, arms);
    const next = related(draft.parts, { kind: "angle", of: arms, value: Number(options.degrees) });
    return next ? { parts: next, ids: [id] } : { problem: "This angle can’t have that size without breaking something else that has to stay true." };
  } },

  translate: mover("Translate", "Shape translated", [{ want: "object", ask: "Choose what to move" }], [{ key: "x", label: "Right", kind: "number", initial: 4 }, { key: "y", label: "Up", kind: "number", initial: 2 }], (_, __, { options }) => (options.x === 0 && options.y === 0 ? "Say how far to move it." : { by: "translate", x: Number(options.x), y: Number(options.y) })),
  rotate: mover("Rotate", "Shape rotated", [{ want: "object", ask: "Choose what to rotate" }, { want: "place", ask: "Choose the centre to rotate it about" }], [{ key: "degrees", label: "Anticlockwise", kind: "number", initial: 90, min: -360, max: 360, suffix: "°" }], (_, points, { options }) => ({ by: "rotate", centre: points[1]!, degrees: Number(options.degrees) })),
  reflect: mover("Reflect", "Shape reflected", (_, options) => [{ want: "object", ask: "Choose what to reflect" }, ...(options.line === "line" ? [{ want: "mirror" as const, ask: "Choose the line, side or axis to reflect it in" }] : [])], [{ key: "line", label: "In", kind: "choice", initial: "line", choices: [["line", "a line I choose"], ["x-axis", "the x-axis"], ["y-axis", "the y-axis"], ["y=x", "y = x"], ["y=-x", "y = −x"]] }], (_, __, { options, picks }) => ({ by: "reflect", line: options.line === "line" ? picks[1]!.ref! : String(options.line) })),
  enlarge: mover("Enlarge", "Shape enlarged", [{ want: "object", ask: "Choose what to enlarge" }, { want: "place", ask: "Choose the centre of enlargement" }], [{ key: "factor", label: "Scale factor", kind: "number", initial: 2, step: 0.5 }], (_, points, { options }) => (options.factor === 0 ? "A scale factor of 0 would leave nothing." : { by: "enlarge", centre: points[1]!, factor: Number(options.factor) })),
  symmetry: { name: "Lines of symmetry", done: "Lines of symmetry drawn", isOnce: true, steps: [shape("Choose a shape")], make: ({ parts, resolved, picks }) => withMirrors(parts, resolved, picks[0]!.ref!) ?? { problem: "Choose a polygon or a circle." } },
  compare: { name: "Compare two shapes", done: "Shapes compared", isOnce: true, steps: [shape("Choose the first shape"), shape("Choose the shape to compare it with")], make: ({ parts, resolved, picks }) => {
    const ids: [string, string] = [picks[0]!.ref!, picks[1]!.ref!];
    if (ids[0] === ids[1]) return { problem: "Choose two different shapes." };
    const note = comparisonText(parts, resolved, ids);
    return note && compared(resolved.get(ids[0]), resolved.get(ids[1])) ? { parts, ids, note } : { problem: "Choose two shapes of the same kind." };
  } },

  shade: { name: "Shade", done: "Shading changed", steps: [{ want: "place", ask: "Choose inside a shape, or where shapes overlap" }], options: [
    { key: "fill", label: "Colour", kind: "choice", initial: "blue", choices: [["blue", "Blue"], ["red", "Red"], ["green", "Green"], ["violet", "Violet"], ["ochre", "Ochre"], ["graphite", "Grey"]] },
    { key: "pattern", label: "Pattern", kind: "choice", initial: "solid", choices: [["solid", "Tint"], ["lines", "Lines"], ["cross", "Crossed lines"], ["dots", "Dots"]] },
  ], make: ({ parts, resolved, picks, options, scale }) => shadedAt(parts, resolved, picks[0]!.snap.at, scale, { fill: options.fill, pattern: options.pattern } as Style) ?? { problem: "There is nothing closed here to shade." } },
  divide: { name: "Divide into parts", done: "Shape divided", isOnce: true, steps: [shape("Choose a shape")], options: [
    { key: "how", label: "Into", kind: "choice", initial: "parts", choices: [["parts", "equal parts"], ["area", "strips of equal area"], ["triangles", "triangles"]] },
    { key: "count", label: "Across", kind: "number", initial: 4, min: 1, max: 60, isWhole: true },
    { key: "rows", label: "Down", kind: "number", initial: 1, min: 1, max: 60, isWhole: true },
  ], make: ({ parts, resolved, picks, options }) => divided(parts, resolved, picks[0]!.ref!, options.how as DivideBy, Number(options.count), Number(options.rows)) ?? { problem: options.how === "triangles" ? "Only a polygon with more than three sides can be cut into triangles from its corners." : "Choose at least two parts, and a shape that isn’t divided already." } },
  cut: { name: "Cut along a line", done: "Shape cut", isOnce: true, steps: [shape("Choose a shape"), { want: "line", ask: "Choose a line or segment that crosses it" }], make: ({ parts, resolved, picks }) => {
    const [id, ref] = [picks[0]!.ref!, picks[1]!.ref!];
    const made = cutBy(parts, id, ref);
    const cells = made && resolve(made.parts.objects).get(made.ids[0]!);
    if (cells?.kind !== "cells" || cells.cells.length < 2 || !hasInside(resolved.get(id))) return { problem: "That line doesn’t cross the shape." };
    return made!;
  } },
} satisfies Record<string, Tool>;

export type ToolId = keyof typeof tools;
export const TOOLS: Record<ToolId, Tool> = tools;

export const stepsOf = (tool: Tool, picks: readonly Picked[], options: Making["options"]): readonly Step[] => (typeof tool.steps === "function" ? tool.steps(picks, options) : tool.steps);
export const initialOptions = (tool: Tool): Record<string, OptionValue> => Object.fromEntries((tool.options ?? []).map((option) => [option.key, option.initial]));

/** What is shown between choices: the sides there are so far. */
export function sketchOf(parts: Parts, picks: readonly Picked[]): Parts {
  const places = picks.filter((pick) => pick.ref === null);
  const draft = new Draft({ objects: parts.objects, constraints: [] });
  const points = pointsOf(draft, places);
  points.slice(1).forEach((p, i) => { if (p !== points[i]) draft.segment(points[i]!, p); });
  return draft.parts;
}
