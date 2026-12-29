import { findIn, imageNames, kindName, seenIn, shortName, titleOf } from "@/lib/diagram/describe";
import { distance, foot, type Pt } from "@/lib/diagram/geometry";
import { describe } from "@/lib/diagram/measure";
import { idIn, isModel, sideIn, sideRef, type DiagramObject, type Parts } from "@/lib/diagram/model";
import { hasInside, lineAt, sidesOf, type Resolved } from "@/lib/diagram/resolve";
import type { Kind, Target } from "./diagram-words";
import { lettersOf } from "./diagram-words";

/**
 * Works out which things on a diagram some words are about. Only the diagram is
 * looked at, with what is chosen on it, and nothing else on the page.
 */

/** What an instruction can be used on. */
export type Need = "any" | "object" | "shape" | "polygon" | "triangle" | "side" | "angle" | "point" | "circle" | "curve" | "number-line" | "divisible" | "divided";

/** The angle at one corner of a shape, as "n4@2". An angle that was drawn has an id of its own. */
export const angleRef = (id: string, n: number): string => `${id}@${n}`;
export const angleIn = (ref: string): { id: string; n: number } | null => {
  const [id, n] = ref.split("@");
  return n === undefined ? null : { id: id!, n: Number(n) };
};
export const ownerOf = (ref: string): string => idIn(ref.split("@")[0]!);

export interface Place {
  parts: Parts;
  resolved: Resolved;
  /** What is chosen, and what was made last. */
  selection: readonly string[];
  recent: readonly string[];
}
/** What was found, or what it could be when that isn't clear. */
export type Found = { refs: string[] } | { among: string[] } | { missing: string };

const cornersOf = ({ parts, resolved }: Place, id: string): number => {
  const shown = resolved.get(id);
  return shown?.kind === "polygon" && findIn(parts, id)?.kind !== "region" ? shown.points.length : 0;
};
const isClosed = (place: Place, id: string): boolean => {
  const object = findIn(place.parts, id);
  return object !== undefined && !isModel(object) && ["polygon", "circle", "ellipse", "arc", "image"].includes(object.kind) && hasInside(place.resolved.get(id));
};

/** Whether something is what an instruction can be used on. */
function fits(place: Place, ref: string, need: Need): boolean {
  const id = ownerOf(ref);
  const object = findIn(place.parts, id);
  const shown = place.resolved.get(id);
  if (!object || !shown) return false;
  if (angleIn(ref)) return need === "angle" || need === "any";
  if (sideIn(ref) !== null) return ["any", "side", "curve"].includes(need);
  switch (need) {
    case "any": return true;
    case "object": return object.kind !== "point" || object.isDot;
    case "shape": return isClosed(place, id);
    case "polygon": return object.kind === "polygon";
    case "triangle": return object.kind === "polygon" && object.points.length === 3;
    case "side": return shown.kind === "line";
    case "angle": return object.kind === "angle";
    case "point": return object.kind === "point";
    case "circle": return shown.kind === "circle" || shown.kind === "arc";
    case "curve": return ["line", "circle", "ellipse", "arc", "curve"].includes(shown.kind);
    case "number-line": return object.kind === "number-line";
    case "divisible": return isClosed(place, id) || object.kind === "bars";
    case "divided": return object.kind === "partition" || object.kind === "bars" || object.kind === "area-model";
  }
}

const every = (count: number, make: (n: number) => string): string[] => Array.from({ length: count }, (_, n) => make(n));
/** What there is of a kind in, on or around something that was chosen. */
function within(place: Place, ref: string, need: Need): string[] {
  if (fits(place, ref, need)) return [ref];
  const { parts } = place;
  const id = ownerOf(ref);
  const object = findIn(parts, id);
  if (!object) return [];
  const isWhole = ref === id;
  switch (need) {
    case "side": case "curve": return isWhole ? every(cornersOf(place, id), (n) => sideRef(id, n)) : [];
    case "angle":
      if (object.kind === "point") return anglesAt(place, id);
      return isWhole ? every(cornersOf(place, id), (n) => angleRef(id, n)) : [];
    case "point": return object.kind === "polygon" ? [...object.points] : object.kind === "circle" ? [object.centre] : [];
    case "divided": return parts.objects.filter((o) => o.kind === "partition" && o.of === id).map((o) => o.id);
    case "shape": case "polygon": case "triangle": case "divisible": {
      if (object.kind === "partition") return within(place, object.of, need);
      const owners = object.kind === "point" ? parts.objects.filter((o) => (o.kind === "polygon" && o.points.includes(id)) || (o.kind === "circle" && o.centre === id)).map((o) => o.id) : [id];
      return owners.filter((owner) => fits(place, owner, need));
    }
    case "object": return [id];
    default: return [];
  }
}
/** The angles there are at a point. */
const anglesAt = (place: Place, id: string): string[] => place.parts.objects.flatMap((o) => (o.kind === "polygon" && o.points.includes(id) ? [angleRef(o.id, o.points.indexOf(id))] : o.kind === "angle" && o.of[1] === id ? [o.id] : []));

const QUADRILATERALS = ["square", "rectangle", "rhombus", "parallelogram", "trapezium", "kite"];
/** Whether something is what a word such as "rectangle" or "side" is for. */
function isKind(place: Place, ref: string, kind: Kind | null): boolean {
  if (kind === null) return true;
  const { parts, resolved } = place;
  const id = ownerOf(ref);
  const object = findIn(parts, id);
  const shown = resolved.get(id);
  if (!object || !shown) return false;
  if (angleIn(ref)) return kind === "angle" || kind === "corner";
  if (sideIn(ref) !== null) return kind === "side" || kind === "line";
  const count = cornersOf(place, id);
  const sided: Partial<Record<Kind, number>> = { triangle: 3, quadrilateral: 4, pentagon: 5, hexagon: 6, octagon: 8 };
  if (sided[kind]) return count === sided[kind];
  // What it looks like is enough. It needn't have been drawn as one.
  if (QUADRILATERALS.includes(kind)) return count === 4 && (kindName(parts, object) === kind || (shown.kind === "polygon" && describe(shown.points).toLowerCase() === kind));
  switch (kind) {
    case "polygon": return count > 0;
    case "shape": return isClosed(place, id);
    case "circle": case "ellipse": return shown.kind === kind;
    case "arc": return shown.kind === "arc";
    case "sector": return shown.kind === "arc" && shown.form !== "arc";
    case "line": case "side": return shown.kind === "line";
    case "vector": return shown.kind === "line" && shown.extent === "vector";
    case "point": case "corner": return object.kind === "point";
    case "region": return object.kind === "region" || object.kind === "partition";
    case "drawing": return object.kind === "stroke";
    case "graph": return object.kind === "curve";
    default: return object.kind === kind;
  }
}

/** Everything on the diagram that would do. */
function pool(place: Place, need: Need, kind: Kind | null): string[] {
  const objects = seenIn(place.parts.objects);
  // Corners aren't dots of their own, but "point" can still mean one when it is named or nothing else would do.
  const whole = objects.filter((o) => (o.kind !== "point" || need === "point" || kind === "point" || (kind === "corner" && need !== "angle") || o.isDot)).map((o) => o.id);
  const refs = need === "side" || need === "curve" || need === "angle" || kind === "side" ? whole.flatMap((id) => {
    const own = kind === "side" ? within(place, id, "side") : findIn(place.parts, id)!.kind === "point" ? [] : within(place, id, need);
    return own.filter((ref) => !(findIn(place.parts, id)!.kind === "image" && need === "angle" && ref !== id));
  }) : whole;
  const found = [...new Set(refs)].filter((ref) => fits(place, ref, need) && isKind(place, ref, kind));
  // “The square” is a rectangle too, if there is no other.
  if (found.length === 0 && kind === "rectangle") return pool(place, need, "square");
  return kind === "line" && found.some((ref) => sideIn(ref) === null) ? found.filter((ref) => sideIn(ref) === null) : found;
}

/** The point with a letter, made of its own if it is only the corner of an image so far. */
export function pointCalled({ parts }: Pick<Place, "parts">, letter: string): string | null {
  return parts.objects.find((o) => o.kind === "point" && o.name === letter)?.id ?? null;
}
const sameLetters = (a: readonly string[], b: readonly string[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

function called(place: Place, { kind, name }: Extract<Target, { ref: "named" }>, need: Need): Found {
  const { parts } = place;
  const { objects } = parts;
  const letters = lettersOf(name);
  const points = letters.map((letter) => pointCalled(place, letter));
  const found = (refs: string[]): Found => (refs.length === 1 ? { refs } : refs.length === 0 ? { missing: missingName(kind, name) } : { among: refs });
  if (letters.length === 1) {
    const own = objects.filter((o) => o.kind !== "point" && o.name === letters[0] && isKind(place, o.id, kind)).map((o) => o.id);
    const [id] = points;
    if (kind === "circle" || need === "circle" || (need === "shape" && kind === null)) {
      const round = objects.filter((o) => (o.kind === "circle" || o.kind === "ellipse") && o.centre === id).map((o) => o.id);
      if (own.length + round.length > 0) return found([...own, ...round]);
      if (kind === "circle") return found([]);
    }
    if (id && need === "angle") return found(anglesAt(place, id));
    if (id && kind !== "side") return found(["any", "object", "point"].includes(need) ? [id] : within(place, id, need));
    return found(own.filter((one) => fits(place, one, need)));
  }
  const isWhole = letters.length > 3 || (letters.length === 3 && need !== "angle" && kind !== "angle");
  if (isWhole) {
    const same = objects.filter((o) => (o.kind === "polygon" && sameLetters(o.points.map((id) => findIn(parts, id)?.name ?? ""), letters)) || (o.kind === "image" && sameLetters(imageNames(parts, o), letters)) || (o.kind === "arc" && letters.length === 3 && sameLetters(o.of.map((id) => findIn(parts, id)?.name ?? ""), letters)));
    const first = same.filter((o) => o.kind === "polygon");
    const refs = (first.length > 0 ? first : same).map((o) => o.id);
    if (refs.length > 0 || letters.length > 3 || kind !== null) return found(refs.slice(0, 1).flatMap((id) => (["side", "angle"].includes(need) ? within(place, id, need) : [id])));
  }
  if (letters.length === 3) {
    const [a, v, b] = points;
    if (!a || !v || !b) return found([]);
    const corner = objects.find((o) => {
      if (o.kind !== "polygon" || !o.points.includes(v)) return false;
      const n = o.points.indexOf(v);
      return sameLetters([o.points.at(n - 1)!, o.points[(n + 1) % o.points.length]!], [a, b]);
    });
    if (corner?.kind === "polygon") return found([angleRef(corner.id, corner.points.indexOf(v))]);
    return found(objects.filter((o) => o.kind === "angle" && o.of[1] === v && o.of.includes(a) && o.of.includes(b)).map((o) => o.id));
  }
  // Two letters are a side, or a line that was drawn between the points.
  const line = objects.filter((o) => (o.kind === "line" && o.course.by === "points" && sameLetters(o.course.of, points.map((id) => id ?? ""))) || (o.kind !== "point" && o.name === name)).map((o) => o.id);
  const sides = objects.flatMap((o) => every(cornersOf(place, o.id), (n) => sideRef(o.id, n)).filter((ref) => {
    const said = o.kind === "polygon" ? [o.points[sideIn(ref)!]!, o.points[(sideIn(ref)! + 1) % o.points.length]!].map((id) => findIn(parts, id)?.name ?? "") : lettersOf(shortName(parts, ref));
    return sameLetters(said, letters);
  }));
  // The same side of two shapes is one line, so either will do.
  const refs = need === "object" || need === "any" ? [...line, ...sides] : [...sides, ...line];
  return found(refs.slice(0, 1).flatMap((ref) => (fits(place, ref, need) ? [ref] : within(place, ref, need))));
}
const missingName = (kind: Kind | null, name: string): string => {
  const letters = lettersOf(name).length;
  const word = kind ?? (letters === 1 ? "point" : letters === 2 ? "side" : letters === 3 ? "triangle or angle" : "shape");
  return `There is no ${word} ${name} on this diagram.`;
};

/** The hypotenuse, the base and other sides that are known by where they are. */
function sideCalled(place: Place, which: Extract<Target, { ref: "side" }>["which"]): Found {
  const chosen = [...place.selection, ...place.recent].flatMap((ref) => within(place, ref, "polygon"));
  const all = [...new Set(chosen.length > 0 ? chosen.slice(0, 1) : pool(place, "polygon", null))];
  const sides = all.flatMap((id) => {
    const lines = sidesOf(place.resolved.get(id));
    const long = lines.map(([a, b]) => distance(a, b));
    if (which === "hypotenuse") {
      const longest = long.indexOf(Math.max(...long));
      const [a, b] = lines[longest]!;
      const far = lines[(longest + 1) % 3]![1];
      return lines.length === 3 && Math.abs(distance(a, far) ** 2 + distance(b, far) ** 2 - long[longest]! ** 2) < long[longest]! ** 2 * 1e-6 ? [sideRef(id, longest)] : [];
    }
    if (which === "base") return [sideRef(id, baseOf(lines))];
    return [sideRef(id, long.indexOf((which === "longest" ? Math.max : Math.min)(...long)))];
  });
  if (sides.length === 1) return { refs: sides };
  return sides.length > 1 ? { among: sides } : { missing: which === "hypotenuse" ? "Only a right-angled triangle has a hypotenuse, and there isn’t one here." : "There is no shape on this diagram to find that side of." };
}
/** The side that a shape seems to stand on: the lowest of those that are nearly level. */
export function baseOf(sides: readonly (readonly [Pt, Pt])[]): number {
  const score = sides.map(([a, b]) => (a[1] + b[1]) / 2 + (3 * Math.abs(a[1] - b[1])));
  return score.indexOf(Math.min(...score));
}

/** The angle between two sides that are both chosen. */
function between(place: Place): string | null {
  const [one, other, ...rest] = place.selection;
  if (!one || !other || rest.length > 0 || sideIn(one) === null || sideIn(other) === null || idIn(one) !== idIn(other)) return null;
  const n = cornersOf(place, idIn(one));
  const [i, j] = [sideIn(one)!, sideIn(other)!];
  return (i + 1) % n === j ? angleRef(idIn(one), j) : (j + 1) % n === i ? angleRef(idIn(one), i) : null;
}

const NOUNS: Partial<Record<Need, string>> = { any: "thing", object: "object", divisible: "shape", divided: "shape divided into parts", "number-line": "number line", curve: "line or curve" };
export const nounFor = (need: Need, kind: Kind | null): string => (kind && kind !== "thing" ? kind.replace(/-/g, " ").replace("venn", "Venn diagram") : (NOUNS[need] ?? need));

const isImage = (place: Place, ref: string) => findIn(place.parts, ownerOf(ref))?.kind === "image";
/** Finds what some words are about. `need` is what can be used, such as a side for "make this 5 cm long". */
export function find(target: Target, place: Place, need: Need): Found {
  if (target.ref === "exact") return { refs: target.refs };
  if (target.ref === "named") return called(place, target, need);
  if (target.ref === "side") return ["side", "curve", "any", "object"].includes(need) ? sideCalled(place, target.which) : { missing: "That needs something other than a side." };
  const { kind, isMany, isIt, which, isEvery } = target;
  // Sides and corners are parts of a shape, so they are looked for as themselves even when anything would do.
  const want: Need = need === "any" || need === "object" ? (kind === "side" ? "side" : kind === "angle" ? "angle" : need) : need;
  const kindOf = (refs: string[]) => [...new Set(refs)].filter((ref) => isKind(place, ref, kind) || (kind === "corner" && want === "angle"));
  const near = (refs: readonly string[]) => kindOf(refs.flatMap((ref) => within(place, ref, want)));
  if (want === "angle" && !isEvery) {
    const one = between(place);
    if (one) return { refs: [one] };
  }
  const all = pool(place, want, kind);
  // Once a triangle has been reflected, "the triangle" is still the one that was drawn. "This" is the image.
  const isFirst = kind !== null && !isIt && all.some((ref) => !isImage(place, ref));
  const usable = isFirst ? all.filter((ref) => !isImage(place, ref)) : all;
  const wanted = (refs: string[]) => (isFirst && place.recent.length > 0 ? refs.filter((ref) => !place.recent.includes(ownerOf(ref)) || !isImage(place, ref)) : refs);
  const chosen = wanted(near(place.selection));
  const isDirect = place.selection.length > 0 && place.selection.every((ref) => fits(place, ref, want));
  if (isEvery) {
    if (kind === null) return { refs: pool(place, need, null) };
    const inside = chosen.length > 0 && (kind === "side" || kind === "angle" || kind === "corner") ? chosen : all;
    return inside.length > 0 ? { refs: inside } : { missing: `There is no ${nounFor(want, kind)} on this diagram.` };
  }
  if (which !== null) {
    const one = which === "last" ? all.at(-1) : all[which];
    return one ? { refs: [one] } : { missing: all.length === 0 ? `There is no ${nounFor(want, kind)} on this diagram.` : `There ${all.length === 1 ? "is only one" : `are only ${all.length}`} on this diagram.` };
  }
  // "The circles" means every one, unless more than one of them is chosen.
  if (isMany && kind !== null && chosen.length < 2 && usable.length > 1 && (!isIt || usable.length === 2)) return { refs: usable };
  if (chosen.length === 1 || (chosen.length > 1 && isDirect)) return { refs: chosen };
  if (chosen.length > 1) return isMany && place.selection.length > 1 ? { refs: chosen } : { among: chosen };
  const latest = wanted(near(place.recent));
  if (isMany) return usable.length > 1 || (usable.length === 1 && !isIt) ? { refs: usable } : latest.length > 0 ? { refs: latest } : all.length === 1 ? { missing: `There is only one ${nounFor(want, kind)} on this diagram.` } : { missing: noneOf(place, want, kind) };
  if (latest.length === 1) return { refs: latest };
  if (latest.length > 1) return { among: latest };
  return usable.length === 1 ? { refs: usable } : usable.length === 0 ? { missing: noneOf(place, want, kind) } : { among: usable };
}
const noneOf = ({ parts }: Place, need: Need, kind: Kind | null): string => {
  if (parts.objects.length === 0) return "There is nothing on this diagram yet. Draw something first.";
  const noun = nounFor(need, kind);
  return `There is no ${noun} on this diagram${noun === "thing" || noun === "object" ? " that this can be done to" : ""}.`;
};

/** What to call something when it is offered as a choice, or in an answer. */
export function nameFor(parts: Parts, ref: string): string {
  const angle = angleIn(ref);
  const object: DiagramObject | undefined = findIn(parts, ownerOf(ref));
  if (!object) return "";
  if (angle) {
    const names = object.kind === "polygon" ? [object.points.at(angle.n - 1)!, object.points[angle.n]!, object.points[(angle.n + 1) % object.points.length]!].map((id) => findIn(parts, id)?.name ?? "") : [];
    return names.every(Boolean) && names.length === 3 ? `angle ${names.join("")}` : `angle ${angle.n + 1}`;
  }
  return sideIn(ref) !== null ? shortName(parts, ref) : titleOf(parts, object);
}

/** The corner across from a side of a triangle, and the side across from a corner. */
export const acrossFrom = (n: number, isSide: boolean): number => (n + (isSide ? 2 : 1)) % 3;
/** Whether a point is on the line through a side. */
export function isOnLine({ resolved }: Pick<Place, "resolved">, p: Pt, ref: string): boolean {
  const line = lineAt(resolved.get, ref);
  return line !== null && distance(p, foot(p, line.a, line.b)) < 1e-6 * Math.max(1, distance(line.a, line.b));
}
