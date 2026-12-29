import {
  TINY, boxAround, boxCentre, boxes, centroid, distance, dot, foot, heading, middle, minus, onEllipse, plus, polar, positive, quarter, radians, ring,
  rotated, share, signedArea, sweep, times, unit, type Box, type Pt,
} from "./geometry";
import { findIn } from "./describe";
import { pulled, settle, type Settling } from "./constraints";
import { boundBy, idIn, isModel, needs, sideIn, sideRef, type Constraint, type DiagramObject, type Label, type ObjectOf, type Parts, type Style } from "./model";
import { lineAt, placeOf, resolve, shownAt, sidesOf, within, type Resolved, type Shown } from "./resolve";

/**
 * Every change to a diagram, whoever asks for it: a tool, a drag, a number typed
 * in the panel or a written instruction. Each takes a diagram's parts and gives
 * new ones, or null when what was asked can't be done.
 */

// ------------------------------------------------------------- finding things

const pointIn = (parts: Pick<Parts, "objects">, id: string): ObjectOf<"point"> | null => {
  const object = findIn(parts, id);
  return object?.kind === "point" ? object : null;
};

const newest = (ids: Iterable<string>): number => Math.max(0, ...[...ids].map((id) => Number(/^[a-z]+(\d+)$/.exec(id)?.[1] ?? 0)));

/** The first letter not used yet, and A1, B1 … after Z. */
export function nextName(objects: readonly DiagramObject[]): string {
  const used = new Set(objects.map((object) => object.name));
  for (let round = 0; ; round += 1) {
    for (let i = 0; i < 26; i += 1) {
      const name = `${String.fromCharCode(65 + i)}${round || ""}`;
      if (!used.has(name)) return name;
    }
  }
}

/** The objects that stand on any of these, and those that stand on them, and so on. */
export function standingOn(parts: Pick<Parts, "objects">, ids: Iterable<string>): Set<string> {
  const found = new Set(ids);
  for (let grew = true; grew;) {
    grew = false;
    for (const object of parts.objects) {
      if (found.has(object.id) || !needs(object).some((id) => found.has(id))) continue;
      found.add(object.id);
      grew = true;
    }
  }
  return found;
}

// --------------------------------------------------------------- adding things

type Bare<O> = O extends DiagramObject ? Omit<O, "id" | "name" | "labels"> & { name?: string; labels?: Record<string, Label> } : never;
export type NewObject = Bare<DiagramObject>;
export type NewConstraint = Constraint extends infer C ? (C extends Constraint ? Omit<C, "id"> : never) : never;

/** A diagram being added to. */
export class Draft implements Parts {
  objects: DiagramObject[];
  constraints: Constraint[];
  private readonly old: ReadonlySet<string>;
  constructor(parts: Parts) {
    this.old = new Set(parts.objects.map((object) => object.id));
    this.objects = [...parts.objects];
    this.constraints = [...parts.constraints];
  }

  add(object: NewObject): string {
    const id = `n${newest(this.objects.map((o) => o.id)) + 1}`;
    this.objects.push({ name: "", labels: {}, ...object, id } as DiagramObject);
    return id;
  }

  nextName(): string {
    return nextName(this.objects);
  }

  /** A point that can be moved anywhere. It is called by the next letter unless told otherwise. */
  point(at: Pt, { name = nextName(this.objects), isDot = false }: { name?: string; isDot?: boolean } = {}): string {
    return this.add({ kind: "point", at: { by: "free", x: at[0], y: at[1] }, isDot, name });
  }

  segment(a: string, b: string, extent: ObjectOf<"line">["extent"] = "segment"): string {
    return this.add({ kind: "line", extent, course: { by: "points", of: [a, b] } });
  }

  polygon(points: readonly (Pt | string)[], shape?: Extract<Constraint, { kind: "shape" }>["shape"]): string {
    const ids = points.map((p) => (typeof p === "string" ? p : this.point(p)));
    // Corners that are new are named in the order they go round, whichever was drawn first.
    const names = this.objects.filter((object) => !this.old.has(object.id) && ids.includes(object.id)).map((object) => object.name);
    const fresh = [...new Set(ids)].filter((corner) => !this.old.has(corner));
    this.objects = this.objects.map((object) => (fresh.includes(object.id) ? { ...object, name: names[fresh.indexOf(object.id)]! } : object));
    const id = this.add({ kind: "polygon", points: ids });
    if (shape) this.bind({ kind: "shape", of: id, shape });
    return id;
  }

  bind(constraint: NewConstraint): string {
    const id = `c${newest(this.constraints.map((c) => c.id)) + 1}`;
    this.constraints.push({ ...constraint, id } as Constraint);
    return id;
  }

  change<K extends DiagramObject["kind"]>(id: string, kind: K, make: (object: ObjectOf<K>) => ObjectOf<K>): void {
    this.objects = this.objects.map((object) => (object.id === id && object.kind === kind ? make(object as ObjectOf<K>) : object));
  }

  get parts(): Parts {
    return { objects: this.objects, constraints: this.constraints };
  }
}

/** The corners of a regular shape with one side from a to b, going round to the left. */
export function regularFrom(a: Pt, b: Pt, sides: number): Pt[] {
  const points = [a, b];
  while (points.length < sides) points.push(plus(points.at(-1)!, rotated(minus(points.at(-1)!, points.at(-2)!), [0, 0], (2 * Math.PI) / sides)));
  return points;
}

export const edited = (parts: Parts, ids: ReadonlySet<string>, make: (object: DiagramObject) => DiagramObject): Parts => ({
  ...parts, objects: parts.objects.map((object) => (ids.has(object.id) ? make(object) : object)),
});

// ------------------------------------------------------------- removing things

/** Takes objects away, with whatever can't be there without them. */
export function removed(parts: Parts, ids: ReadonlySet<string>): Parts {
  // A corner can be taken out of a shape that has more than three and needn't stay as it is.
  const shaped = new Set(parts.constraints.flatMap((c) => (c.kind === "shape" ? [c.of] : [])));
  let { constraints } = parts;
  const trimmed = parts.objects.map((object) => {
    if (object.kind !== "polygon" || ids.has(object.id) || shaped.has(object.id)) return object;
    const points = object.points.filter((id) => !ids.has(id));
    if (points.length === object.points.length || points.length < 3) return object;
    // Its sides are counted afresh, so what was said about them no longer means the same ones.
    constraints = constraints.filter((c) => !(Array.isArray(c.of) ? c.of : [c.of]).some((r) => r.startsWith(`${object.id}#`)));
    return { ...object, points, labels: {} };
  });
  const gone = standingOn({ objects: trimmed }, ids);
  let objects = trimmed.filter((object) => !gone.has(object.id));
  // Points that were only ever the corners of what has gone go with it.
  const wasUsed = new Set(trimmed.filter((object) => gone.has(object.id)).flatMap(needs));
  const isUsed = new Set(objects.flatMap(needs));
  objects = objects.filter((object) => !(object.kind === "point" && !object.isDot && wasUsed.has(object.id) && !isUsed.has(object.id)));
  return tidy({ objects, constraints });
}

/** Leaves out relations between things that are no longer there. */
function tidy({ objects, constraints }: Parts): Parts {
  const ids = new Set(objects.map((object) => object.id));
  return { objects, constraints: constraints.filter((c) => boundBy(c).every((id) => ids.has(id))) };
}

// ------------------------------------------------------------- copying things

/** The same object standing on other things. */
function rebased(object: DiagramObject, to: (id: string) => string): DiagramObject {
  const ref = (r: string) => (sideIn(r) === null ? to(r) : sideRef(to(idIn(r)), sideIn(r)!));
  const each = <T extends readonly string[]>(ids: T) => ids.map(ref) as unknown as T;
  switch (object.kind) {
    case "point": {
      const { at } = object;
      if (at.by === "free") return object;
      if (at.by === "midpoint") return { ...object, at: { ...at, of: each(at.of) } };
      if (at.by === "meet") return { ...object, at: { ...at, of: each(at.of) } };
      if (at.by === "foot") return { ...object, at: { ...at, from: to(at.from), to: ref(at.to) } };
      return { ...object, at: { ...at, of: ref(at.of) } };
    }
    case "line": {
      const { course } = object;
      if (course.by === "points" || course.by === "perpendicular-bisector") return { ...object, course: { ...course, of: each(course.of) } };
      if (course.by === "bisector") return { ...object, course: { ...course, of: each(course.of) } };
      return { ...object, course: { ...course, point: to(course.point), to: ref(course.to) } };
    }
    case "circle": return { ...object, centre: to(object.centre), radius: object.radius.by === "point" ? { by: "point", id: to(object.radius.id) } : object.radius.by === "touching" ? { by: "touching", to: ref(object.radius.to) } : object.radius };
    case "ellipse": return { ...object, centre: to(object.centre) };
    case "arc": return { ...object, of: each(object.of) };
    case "angle": return { ...object, of: each(object.of) };
    case "polygon": return { ...object, points: each(object.points) };
    case "region": return { ...object, inside: each(object.inside), outside: each(object.outside) };
    case "partition": return { ...object, of: to(object.of), division: object.division.by === "cuts" ? { by: "cuts", lines: each(object.division.lines) } : object.division };
    case "image": {
      const { move } = object;
      const of = to(object.of);
      if (move.by === "translate") return { ...object, of };
      if (move.by === "reflect") return { ...object, of, move: { ...move, line: /^n\d/.test(move.line) ? ref(move.line) : move.line } };
      return { ...object, of, move: { ...move, centre: move.centre === null ? null : to(move.centre) } };
    }
    default: return object;
  }
}

/** Some objects with everything they stand on. */
function withNeeds(parts: Pick<Parts, "objects">, ids: Iterable<string>): Set<string> {
  const wanted = new Set<string>();
  const queue = [...ids];
  while (queue.length > 0) {
    const id = queue.pop()!;
    const object = findIn(parts, id);
    if (!object || wanted.has(id)) continue;
    wanted.add(id);
    queue.push(...needs(object));
  }
  return wanted;
}

/** Copies objects, with all that they stand on, into a diagram, a little to one side. Gives the copies of the ones asked for. */
export function copied(from: Parts, ids: ReadonlySet<string>, by: Pt, into: Parts = from): { parts: Parts; ids: string[] } {
  const wanted = withNeeds(from, ids);
  const draft = new Draft(into);
  const originals = from.objects.filter((object) => wanted.has(object.id));
  const first = newest(into.objects.map((o) => o.id));
  const renamed = new Map(originals.map((object, i) => [object.id, `n${first + i + 1}`]));
  // The new letters come in the order of the old ones, which is the order around a shape.
  const names = new Map<string, string>();
  const lettered = [...into.objects];
  for (const object of originals.filter((o) => o.kind === "point" && o.name !== "").toSorted((a, b) => a.name.localeCompare(b.name, "en", { numeric: true }))) {
    names.set(object.id, nextName(lettered));
    lettered.push({ ...object, name: names.get(object.id)! });
  }
  const groups = new Map<string, string>();
  const groupsThere = into.objects.flatMap((o) => (o.group ? [o.group] : []));
  for (const object of originals) {
    if (object.group && !groups.has(object.group)) groups.set(object.group, `g${newest([...groupsThere, ...groups.values()]) + 1}`);
    draft.objects.push({
      ...rebased(object, (id) => renamed.get(id) ?? id),
      id: renamed.get(object.id)!,
      name: names.get(object.id) ?? object.name,
      isLocked: undefined,
      group: object.group && groups.get(object.group),
    });
  }
  const ref = (r: string) => (sideIn(r) === null ? renamed.get(r)! : sideRef(renamed.get(idIn(r))!, sideIn(r)!));
  for (const c of from.constraints) if (boundBy(c).every((id) => wanted.has(id))) draft.bind({ ...c, of: Array.isArray(c.of) ? c.of.map(ref) : ref(c.of) } as NewConstraint);
  return { parts: carried(draft.parts, new Set(renamed.values()), { at: (p) => plus(p, by) }), ids: [...ids].flatMap((id) => renamed.get(id) ?? []) };
}

// -------------------------------------------------------------- moving things

/** A movement of the places an object is made of. */
interface Carry {
  at(p: Pt): Pt;
  /** By how much it grows across and up. */
  grow?: Pt;
  /** Radians. */
  turn?: number;
}

/** The objects that hold the places these are made of. Moving them moves the whole of it without bending it. */
export function holdersOf(parts: Parts, ids: Iterable<string>): Set<string> {
  const found = new Set<string>();
  const seen = new Set<string>();
  const queue = [...ids];
  while (queue.length > 0) {
    const id = queue.pop()!;
    const object = findIn(parts, id);
    if (!object || seen.has(id)) continue;
    seen.add(id);
    const isPlaced = (object.kind === "point" && object.at.by === "free") || ["circle", "ellipse", "stroke", "text"].includes(object.kind) || isModel(object) || (object.kind === "image" && object.move.by === "translate");
    if (isPlaced) found.add(id);
    // A parallel line goes where its point goes, and not where the line it follows is.
    if (object.kind === "line" && (object.course.by === "parallel" || object.course.by === "perpendicular")) queue.push(object.course.point);
    else if (object.kind === "circle" && object.radius.by === "touching") queue.push(object.centre);
    else if (object.kind === "partition") queue.push(object.of);
    else if (object.kind !== "image" && object.kind !== "curve") queue.push(...needs(object));
  }
  return found;
}

function carried(parts: Parts, holders: ReadonlySet<string>, { at, grow = [1, 1], turn = 0 }: Carry): Parts {
  const even = Math.sqrt(Math.abs(grow[0] * grow[1]));
  return edited(parts, holders, (object) => {
    if (object.isLocked) return object;
    switch (object.kind) {
      case "point": {
        if (object.at.by !== "free") return object;
        const [x, y] = at([object.at.x, object.at.y]);
        return { ...object, at: { by: "free", x, y } };
      }
      case "circle": return object.radius.by === "length" ? { ...object, radius: { by: "length", value: object.radius.value * even } } : object;
      case "ellipse": {
        const isUpright = Math.abs(Math.sin(object.tilt)) < 1e-9;
        const isLevel = isUpright || Math.abs(Math.cos(object.tilt)) < 1e-9;
        const [kx, ky] = isLevel ? (isUpright ? grow : [grow[1], grow[0]]) : [even, even];
        return { ...object, rx: object.rx * Math.abs(kx), ry: object.ry * Math.abs(ky), tilt: object.tilt + turn };
      }
      case "stroke": return { ...object, dots: object.dots.map(([x, y, p]) => [...at([x, y]), p]) };
      case "text": {
        const [x, y] = at([object.x, object.y]);
        return { ...object, x, y };
      }
      case "image": {
        if (object.move.by !== "translate") return object;
        const [x, y] = minus(at([0, 0]), [0, 0]);
        return { ...object, move: { ...object.move, x: object.move.x + x, y: object.move.y + y } };
      }
      default: {
        if (!isModel(object)) return object;
        const [width, height] = [object.width * Math.abs(grow[0]), object.height * Math.abs(grow[1])];
        const [x, y] = at([object.x + object.width / 2, object.y + object.height / 2]);
        return { ...object, width, height, x: x - width / 2, y: y - height / 2 };
      }
    }
  });
}

const settled = (parts: Parts, options?: Settling): Parts | null => settle(parts, options);

/** Moves whole objects. Null if something else holds them where they are. */
export function movedBy(parts: Parts, ids: ReadonlySet<string>, by: Pt): Parts | null {
  // An image under a translation is moved by changing how far it goes, unless its original moves too.
  const holders = holdersOf(parts, ids);
  if (!canMove(parts, holders)) return null;
  return settled(carried(parts, holders, { at: (p) => plus(p, by) }), { held: holders });
}
export const canMove = (parts: Parts, holders: ReadonlySet<string>): boolean => holders.size > 0 && ![...holders].some((id) => findIn(parts, id)!.isLocked);

export function turnedBy(parts: Parts, ids: ReadonlySet<string>, about: Pt, angle: number): Parts | null {
  const holders = holdersOf(parts, ids);
  if (!canMove(parts, holders)) return null;
  return settled(carried(parts, holders, { at: (p) => rotated(p, about, angle), turn: angle }), { held: holders });
}

/** Whether growing by different amounts across and up leaves it the kind of thing it is. */
export function canStretch(parts: Parts, ids: ReadonlySet<string>): boolean {
  const holders = holdersOf(parts, ids);
  return parts.objects.every((object) => !(holders.has(object.id) || ids.has(object.id)) || !(object.kind === "circle" || object.kind === "arc" || (object.kind === "ellipse" && Math.abs(Math.sin(2 * object.tilt)) > 1e-9)))
    && !parts.constraints.some((c) => (c.kind === "shape" ? c.shape !== "rectangle" && c.shape !== "parallelogram" : !["horizontal", "vertical"].includes(c.kind)) && boundBy(c).some((id) => ids.has(id)));
}

export function grownBy(parts: Parts, ids: ReadonlySet<string>, about: Pt, grow: Pt): Parts | null {
  const holders = holdersOf(parts, ids);
  if (!canMove(parts, holders) || Math.abs(grow[0]) < 1e-6 || Math.abs(grow[1]) < 1e-6) return null;
  return settled(carried(parts, holders, { at: ([x, y]) => [about[0] + (x - about[0]) * grow[0], about[1] + (y - about[1]) * grow[1]], grow }), {});
}

/** The value of `t` for the place on a line or curve nearest to p. */
export function nearestShare(shown: Shown | null, p: Pt): number | null {
  switch (shown?.kind) {
    case "line": return within(share(p, shown.a, shown.b), shown.extent);
    case "circle": return heading(shown.c, p);
    case "ellipse": return onEllipse(p, shown.c, shown.rx, shown.ry, shown.tilt);
    case "arc": {
      const at = positive(heading(shown.c, p) - shown.from);
      return at <= shown.by ? at / shown.by : at - shown.by < 2 * Math.PI - at ? 1 : 0;
    }
    case "curve": return shown.plot.kind === "x-of-y" ? p[1] : p[0];
    default: return null;
  }
}

/** Whether a point can be pulled somewhere else by itself. */
export const isPullable = (object: DiagramObject | undefined): object is ObjectOf<"point"> => object?.kind === "point" && !object.isLocked && (object.at.by === "free" || object.at.by === "on");

/** Pulls one point somewhere, bringing along what has to keep its shape. */
export function pointMoved(parts: Parts, id: string, to: Pt): Parts | null {
  const point = findIn(parts, id);
  if (!isPullable(point)) return null;
  const resolved = resolve(parts.objects);
  if (point.at.by === "on") {
    const t = nearestShare(shownAt(resolved.get, point.at.of), to);
    return t === null ? null : settled(edited(parts, new Set([id]), (o) => (o.kind === "point" && o.at.by === "on" ? { ...o, at: { ...o.at, t } } : o)), { held: new Set([id]) });
  }
  const targets = new Map<string, Pt>([[id, to]]);
  for (const c of parts.constraints) {
    if (c.kind !== "shape") continue;
    const shape = findIn(parts, c.of);
    const n = shape?.kind === "polygon" ? shape.points.indexOf(id) : -1;
    if (shape?.kind !== "polygon" || n < 0) continue;
    const points = shape.points.map((p) => placeOf(resolved.get, p));
    if (!points.every((p) => p !== null)) continue;
    pulled(c.shape, points, n, to).forEach((p, i) => {
      // The corner itself goes where the shape lets it.
      if (i === n || !targets.has(shape.points[i]!)) targets.set(shape.points[i]!, p);
    });
  }
  return settled(placed(parts, targets), { held: new Set([id]) });
}

/** Puts free points somewhere. */
export const placed = (parts: Parts, targets: ReadonlyMap<string, Pt>): Parts => edited(parts, new Set(targets.keys()), (object) => {
  if (object.kind !== "point" || object.at.by !== "free" || object.isLocked) return object;
  const [x, y] = targets.get(object.id)!;
  return { ...object, at: { by: "free", x, y } };
});

/** Pulls one side of a shape: a rectangle grows or shrinks, and any other shape bends or grows. */
export function sideMoved(parts: Parts, id: string, n: number, by: Pt): Parts | null {
  const polygon = findIn(parts, id);
  if (polygon?.kind !== "polygon") return null;
  const { get } = resolve(parts.objects);
  const shown = get(id);
  if (shown?.kind !== "polygon") return null;
  const [a, b] = sidesOf(shown)[n]!;
  const shape = parts.constraints.find((c) => c.kind === "shape" && c.of === id);
  const out = unit(quarter(minus(b, a)));
  const push = dot(by, out);
  if (shape?.kind === "shape" && (shape.shape === "square" || shape.shape === "regular")) {
    const m = middle(a, b);
    const from = shape.shape === "square" ? middle(...(sidesOf(shown)[(n + 2) % 4]!)) : centroid(shown.points);
    const deep = dot(minus(m, from), out);
    const factor = (deep + push) / deep;
    return factor < 0.02 ? null : grownBy(parts, new Set([id]), from, [factor, factor]);
  }
  const ends = [polygon.points[n]!, polygon.points[(n + 1) % polygon.points.length]!];
  if (!ends.every((end) => isPullable(findIn(parts, end)) && pointIn(parts, end)!.at.by === "free")) return null;
  const isUpright = shape?.kind === "shape" && shape.shape === "rectangle";
  const step = isUpright ? times(out, push) : by;
  // A rectangle pushed right through its other side would be turned inside out.
  if (isUpright && distance(plus(a, step), foot(plus(a, step), ...sidesOf(shown)[(n + 2) % 4]!)) < TINY) return null;
  return settled(placed(parts, new Map([[ends[0]!, plus(a, step)], [ends[1]!, plus(b, step)]])), { held: new Set(ends) });
}

// ------------------------------------------------------- relations and numbers

const sameConstraint = (a: NewConstraint, b: Constraint): boolean => {
  if (a.kind !== b.kind) return false;
  const [one, other] = [[a.of].flat(), [b.of].flat()];
  return one.length === other.length && (one.every((r, i) => r === other[i]) || one.every((r, i) => r === other[other.length - 1 - i]));
};

/** Adds a relation and makes it true. Null if it can't be, beside those there already. */
export function related(parts: Parts, constraint: NewConstraint, held?: ReadonlySet<string>): Parts | null {
  const others = parts.constraints.filter((c) => !sameConstraint(constraint, c) && !(constraint.kind === "shape" && c.kind === "shape" && c.of === constraint.of));
  if (constraint.kind === "shape") {
    // A shape is first drawn again from its first side, so that a level one stays level.
    const again = redrawn({ ...parts, constraints: others }, constraint, held);
    if (again) return again;
  }
  const draft = new Draft({ ...parts, constraints: others });
  draft.bind(constraint);
  return settle(draft.parts, { isAdding: true, held });
}
/** Makes a polygon a square, a rectangle and so on by moving its other corners. Null if they aren't free to go there. */
function redrawn(parts: Parts, constraint: Extract<NewConstraint, { kind: "shape" }>, held?: ReadonlySet<string>): Parts | null {
  const object = findIn(parts, constraint.of);
  const shown = resolve(parts.objects).get(constraint.of);
  if (object?.kind !== "polygon" || shown?.kind !== "polygon" || held || object.isLocked) return null;
  const { points } = shown;
  const [a, b] = points as [Pt, Pt];
  const along = minus(b, a);
  const long = distance(a, b);
  const turn = signedArea(points) < 0 ? -1 : 1;
  const up: Pt = times([-along[1] / long, along[0] / long], turn);
  let ideal: Pt[];
  if (constraint.shape === "regular") {
    ideal = [a, b];
    while (ideal.length < points.length) {
      const [p, q] = [ideal.at(-2)!, ideal.at(-1)!];
      ideal.push(plus(q, rotated(minus(q, p), [0, 0], (turn * 2 * Math.PI) / points.length)));
    }
  } else {
    if (points.length !== 4) return null;
    const [c, d] = [points[2]!, points[3]!];
    const slope = times(plus(minus(d, a), minus(c, b)), 0.5);
    const height = Math.abs(dot(slope, up));
    if (!(height > long * 1e-3)) return null;
    const side = { square: times(up, long), rectangle: times(up, height), parallelogram: slope, rhombus: times(slope, long / Math.hypot(...slope)) }[constraint.shape];
    ideal = [a, b, plus(b, side), plus(a, side)];
  }
  const to = new Map(object.points.map((id, i) => [id, ideal[i]!]));
  // The first two corners stay where they are, so they can stand on anything.
  const isFree = object.points.slice(2).every((id) => pointIn(parts, id)?.at.by === "free" && !pointIn(parts, id)?.isLocked);
  if (!isFree) return null;
  const draft = new Draft(placed(parts, to));
  draft.bind(constraint);
  return settle(draft.parts);
}
export const unrelated = (parts: Parts, id: string): Parts => ({ ...parts, constraints: parts.constraints.filter((c) => c.id !== id) });

/** Makes something true once, without keeping it so. */
function onceTrue(parts: Parts, constraint: NewConstraint): Parts | null {
  const fixed = parts.constraints.find((c) => sameConstraint(constraint, c));
  if (fixed) return settle({ ...parts, constraints: parts.constraints.map((c) => (c === fixed ? ({ ...constraint, id: c.id } as Constraint) : c)) }, { isAdding: true });
  const draft = new Draft(parts);
  const id = draft.bind(constraint);
  const done = settle(draft.parts, { isAdding: true });
  return done && unrelated(done, id);
}

/** Gives a side, or a line between two points, a length. */
export function withLength(parts: Parts, ref: string, value: number): Parts | null {
  if (!(value > 0)) return null;
  const { get } = resolve(parts.objects);
  const line = lineAt(get, ref);
  if (!line) return null;
  const id = idIn(ref);
  const object = findIn(parts, id);
  const isShape = parts.constraints.some((c) => c.kind === "shape" && c.of === id && (c.shape === "square" || c.shape === "regular" || c.shape === "rhombus"));
  // All the sides of these are the same, so the whole shape grows about its first corner.
  if (isShape && object?.kind === "polygon" && !parts.constraints.some((c) => c.kind === "length" && idIn(c.of) === id)) {
    const factor = value / distance(line.a, line.b);
    return grownBy(parts, new Set([id]), placeOf(get, object.points[0]!)!, [factor, factor]);
  }
  const side = sideIn(ref);
  // The side across the end of this one goes along with it, and the other way the shape stays as it is.
  if (side !== null && parts.constraints.some((c) => c.kind === "shape" && c.of === id && (c.shape === "rectangle" || c.shape === "parallelogram"))) {
    const moved = sideMoved(parts, id, (side + 1) % 4, times(unit(minus(line.b, line.a)), value - distance(line.a, line.b)));
    const now = moved && lineAt(resolve(moved.objects).get, ref);
    if (now && Math.abs(distance(now.a, now.b) - value) < value * 1e-6) return moved;
  }
  return onceTrue(parts, { kind: "length", of: ref, value });
}

export function withRadius(parts: Parts, id: string, value: number): Parts | null {
  const object = findIn(parts, id);
  if (object?.kind !== "circle" || !(value > 0)) return null;
  if (object.radius.by !== "length") return onceTrue(parts, { kind: "radius", of: id, value });
  const next = edited(parts, new Set([id]), (o) => (o.kind === "circle" ? { ...o, radius: { by: "length", value } } : o));
  return settle({ ...next, constraints: next.constraints.map((c) => (c.kind === "radius" && c.of === id ? { ...c, value } : c)) });
}

/** Turns the last arm of an angle until it is as large as asked. */
export function withAngle(parts: Parts, of: readonly [string, string, string], value: number): Parts | null {
  if (!(value > 0) || value >= 360) return null;
  const { get } = resolve(parts.objects);
  const [a, v, b] = of.map((id) => placeOf(get, id));
  if (!a || !v || !b) return null;
  const small = radians(value > 180 ? 360 - value : value);
  const isLeft = positive(heading(v, b) - heading(v, a)) <= Math.PI;
  for (const [arm, from, way] of [[of[2], heading(v, a), isLeft ? 1 : -1], [of[0], heading(v, b), isLeft ? -1 : 1]] as const) {
    if (pointIn(parts, arm)?.at.by !== "free" || pointIn(parts, arm)?.isLocked) continue;
    const turned = placed(parts, new Map([[arm, polar(v, distance(v, arm === of[2] ? b : a), from + way * small)]]));
    const done = onceTrue(turned, { kind: "angle", of: [...of], value });
    if (done) return done;
  }
  return onceTrue(parts, { kind: "angle", of: [...of], value });
}

/** Grows an object evenly until its area, or the way round it, is as large as asked. */
export function withScale(parts: Parts, id: string, factor: number): Parts | null {
  const shown = resolve(parts.objects).get(id);
  if (!shown || !(factor > 0) || !Number.isFinite(factor)) return null;
  const about = shown.kind === "polygon" ? shown.points[0]! : "c" in shown ? shown.c : boxCentre(boundsOf(shown)!);
  return grownBy(parts, new Set([id]), about, [factor, factor]);
}

/** Gives an ellipse one or both of its half-widths. */
export function withEllipse(parts: Parts, id: string, change: Partial<Pick<ObjectOf<"ellipse">, "rx" | "ry">>): Parts | null {
  if (Object.values(change).some((value) => !(value > 0))) return null;
  return edited(parts, new Set([id]), (o) => (o.kind === "ellipse" ? { ...o, ...change } : o));
}

// ------------------------------------------------------- how things are arranged

/** Every object in the same group as one of these. */
export function withGroups(parts: Pick<Parts, "objects">, ids: Iterable<string>): Set<string> {
  const chosen = new Set(ids);
  const groups = new Set(parts.objects.flatMap((object) => (chosen.has(object.id) && object.group ? [object.group] : [])));
  for (const object of parts.objects) if (object.group && groups.has(object.group)) chosen.add(object.id);
  return chosen;
}
export function grouped(parts: Parts, ids: ReadonlySet<string>): Parts {
  const group = `g${newest(parts.objects.flatMap((object) => (object.group ? [object.group] : []))) + 1}`;
  return edited(parts, ids, (object) => ({ ...object, group }));
}
export const ungrouped = (parts: Parts, ids: ReadonlySet<string>): Parts => edited(parts, withGroups(parts, ids), (object) => ({ ...object, group: undefined }));

/** Locks objects with the points that hold them, or lets them go. */
/** Hides things, or shows them again. The parts that a shape is divided into go with it. */
export function hidden(parts: Parts, ids: ReadonlySet<string>, isHidden: boolean): Parts {
  const all = new Set([...ids, ...parts.objects.flatMap((object) => (object.kind === "partition" && ids.has(object.of) ? [object.id] : []))]);
  return edited(parts, all, (object) => ({ ...object, isHidden: isHidden || undefined }));
}
export function locked(parts: Parts, ids: ReadonlySet<string>, isLocked: boolean): Parts {
  return edited(parts, new Set([...ids, ...holdersOf(parts, ids)]), (object) => ({ ...object, isLocked: isLocked || undefined }));
}

export type Layer = "front" | "forward" | "backward" | "back";
export function layered(parts: Parts, ids: ReadonlySet<string>, to: Layer): Parts {
  const { objects } = parts;
  const [mine, others] = [objects.filter((o) => ids.has(o.id)), objects.filter((o) => !ids.has(o.id))];
  if (to === "front") return { ...parts, objects: [...others, ...mine] };
  if (to === "back") return { ...parts, objects: [...mine, ...others] };
  // Points are drawn over everything, so passing one would look like nothing had happened.
  const next = [...objects];
  const order = to === "forward" ? next.length - 1 : 0;
  const way = to === "forward" ? -1 : 1;
  for (let i = order; i >= 0 && i < next.length; i += way) {
    if (!ids.has(next[i]!.id) || next[i]!.kind === "point") continue;
    let j = i - way;
    while (j >= 0 && j < next.length && next[j]!.kind === "point") j -= way;
    if (j < 0 || j >= next.length || ids.has(next[j]!.id)) continue;
    const [moving] = next.splice(i, 1);
    next.splice(j, 0, moving!);
  }
  return { ...parts, objects: next };
}

export const styled = (parts: Parts, ids: ReadonlySet<string>, style: Style): Parts => edited(parts, ids, (object) => ({ ...object, style: { ...object.style, ...style } }));

export const NO_LABEL: Label = { hasValue: false, text: "", dx: 0, dy: 0 };
/** Changes what is written beside one part of an object. Null takes it away. */
export function labelled(parts: Parts, id: string, part: string, change: Partial<Label> | null): Parts {
  return edited(parts, new Set([id]), (object) => {
    const { [part]: old, ...rest } = object.labels;
    return { ...object, labels: change === null ? rest : { ...rest, [part]: { ...NO_LABEL, ...old, ...change } } };
  });
}
export const named = (parts: Parts, id: string, name: string): Parts => edited(parts, new Set([id]), (object) => ({ ...object, name: name.trim().slice(0, 24) }));

// ------------------------------------------------------------ how large it is

/** The box around an object, or null for one that goes on for ever. */
export function boundsOf(shown: Shown | null): Box | null {
  switch (shown?.kind) {
    case "point": case "text": return boxAround([shown.at]);
    case "line": return boxAround([shown.a, shown.b]);
    case "circle": return { left: shown.c[0] - shown.r, right: shown.c[0] + shown.r, bottom: shown.c[1] - shown.r, top: shown.c[1] + shown.r };
    case "ellipse": return boxAround(ring(shown.c, shown.rx, shown.ry, shown.tilt, 72));
    case "arc": return boxAround([...(shown.form === "sector" ? [shown.c] : []), ...sweep(shown.c, shown.r, shown.from, shown.by, 48)]);
    case "polygon": return boxAround(shown.points);
    case "angle": return boxAround([shown.v]);
    case "path": return boxAround(shown.dots.map(([x, y]): Pt => [x, y]));
    case "area": return boxAround(shown.pieces.flat());
    case "cells": return boxAround(shown.cells.flat(2));
    case "box": return { left: shown.x, right: shown.x + shown.width, bottom: shown.y, top: shown.y + shown.height };
    default: return null;
  }
}
export const boundsOfAll = (resolved: Resolved, ids: Iterable<string>): Box | null => boxes([...ids].map((id) => boundsOf(resolved.get(id))));
