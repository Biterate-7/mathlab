import { createPlot, type Plot } from "@/lib/math/plot";
import type { MathJson } from "@/lib/math/types";
import {
  TINY, TURN, along, areaOf, chordsIn, circlesMeet, convexPieces, crossing, distance, ellipseAt, enlarged, foot, halfOf, heading, insideAngles,
  intersect, lineMeetsCircle, middle, minus, plus, polar, positive, quarter, radians, reflected, ring, rotated, signedArea, size, sweep, times, triangulated, unit, without,
  centroid, type Pieces, type Pt,
} from "./geometry";
import { idIn, isModel, needs, sideIn, type CentreKind, type DiagramObject, type Division, type Extent, type Move } from "./model";

/** An object as it is on the plane: where all of it is, worked out from what it stands on. */
export type Shown =
  | { kind: "point"; at: Pt }
  | { kind: "line"; a: Pt; b: Pt; extent: Extent }
  | { kind: "circle"; c: Pt; r: number }
  | { kind: "ellipse"; c: Pt; rx: number; ry: number; tilt: number }
  /** Anticlockwise by `by` radians. */
  | { kind: "arc"; c: Pt; r: number; from: number; by: number; form: "arc" | "sector" | "segment" }
  | { kind: "polygon"; points: readonly Pt[] }
  | { kind: "angle"; v: Pt; from: number; by: number }
  | { kind: "curve"; plot: Plot }
  | { kind: "path"; dots: readonly (readonly [number, number, number])[] }
  | { kind: "text"; at: Pt }
  | { kind: "area"; pieces: Pieces }
  | { kind: "cells"; cells: readonly Pieces[]; cuts: readonly (readonly [Pt, Pt])[] }
  | { kind: "box"; x: number; y: number; width: number; height: number };
type ShownLine = Extract<Shown, { kind: "line" }>;

interface Entry {
  object: DiagramObject;
  from: readonly (Shown | null)[];
  shown: Shown | null;
}
/** What every object looks like. An object that can't exist as things are, such as where two circles met before they were pulled apart, has null. */
export interface Resolved {
  get(id: string): Shown | null;
  objects: readonly DiagramObject[];
  entries: ReadonlyMap<string, Entry>;
}

const isSame = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * Works out every object. Given an earlier result, whatever hasn't changed keeps
 * the very same value, so that only what moved has to be drawn again.
 */
export function resolve(objects: readonly DiagramObject[], before?: Resolved): Resolved {
  const byId = new Map(objects.map((object) => [object.id, object]));
  const entries = new Map<string, Entry>();
  const busy = new Set<string>();
  const get = (id: string): Shown | null => {
    const known = entries.get(id);
    if (known) return known.shown;
    const object = byId.get(id);
    // Nothing the tools make can stand on itself, but a damaged file might.
    if (!object || busy.has(id)) return null;
    busy.add(id);
    const from = needs(object).map(get);
    const old = before?.entries.get(id);
    const shown = old && old.object === object && isSame(old.from, from) ? old.shown : showing(object, get);
    busy.delete(id);
    entries.set(id, { object, from, shown: old && alike(old.shown, shown) ? old.shown : shown });
    return entries.get(id)!.shown;
  };
  for (const object of objects) get(object.id);
  return { get, objects, entries };
}

/** The same place, though worked out afresh: renaming a point moves nothing. */
function alike(a: Shown | null, b: Shown | null): boolean {
  if (a === b) return true;
  if (!a || !b || a.kind !== b.kind) return false;
  if (a.kind === "point" && b.kind === "point") return a.at[0] === b.at[0] && a.at[1] === b.at[1];
  return a.kind !== "curve" && a.kind !== "path" && a.kind !== "cells" && a.kind !== "area" && JSON.stringify(a) === JSON.stringify(b);
}

type Get = (id: string) => Shown | null;

/** The place of a point. */
export const placeOf = (get: Get, id: string): Pt | null => {
  const shown = get(id);
  return shown?.kind === "point" ? shown.at : null;
};
const placesOf = (get: Get, ids: readonly string[]): Pt[] | null => {
  const found = ids.map((id) => placeOf(get, id));
  return found.every((p) => p !== null) ? found : null;
};

/** The sides of anything that has straight ones. */
export function sidesOf(shown: Shown | null): [Pt, Pt][] {
  if (shown?.kind === "polygon") return shown.points.map((p, i) => [p, shown.points[(i + 1) % shown.points.length]!]);
  if (shown?.kind === "line") return [[shown.a, shown.b]];
  return [];
}

/** A line, or one side of a shape. */
export function lineAt(get: Get, ref: string): ShownLine | null {
  const shown = get(idIn(ref));
  if (shown?.kind === "line") return shown;
  const side = sidesOf(shown)[sideIn(ref) ?? 0];
  return side ? { kind: "line", a: side[0], b: side[1], extent: "segment" } : null;
}
/** What a reference is to: the object, or one side of it as a line of its own. */
export const shownAt = (get: Get, ref: string): Shown | null => (sideIn(ref) === null ? get(ref) : lineAt(get, ref));

function showing(object: DiagramObject, get: Get): Shown | null {
  switch (object.kind) {
    case "point": {
      const at = pointAt(object.at, get);
      return at && Number.isFinite(at[0]) && Number.isFinite(at[1]) ? { kind: "point", at } : null;
    }
    case "line": {
      const ends = courseOf(object.course, get);
      return ends && distance(...ends) > TINY ? { kind: "line", a: ends[0], b: ends[1], extent: object.extent } : null;
    }
    case "circle": {
      const c = placeOf(get, object.centre);
      if (!c) return null;
      const { radius } = object;
      if (radius.by === "length") return { kind: "circle", c, r: radius.value };
      const to = radius.by === "point" ? placeOf(get, radius.id) : nearestOn(get, radius.to, c);
      return to && distance(c, to) > TINY ? { kind: "circle", c, r: distance(c, to) } : null;
    }
    case "ellipse": {
      const c = placeOf(get, object.centre);
      return c && { kind: "ellipse", c, rx: object.rx, ry: object.ry, tilt: object.tilt };
    }
    case "arc": {
      const places = placesOf(get, object.of);
      if (!places) return null;
      const [c, start, end] = places as [Pt, Pt, Pt];
      if (distance(c, start) < TINY || distance(c, end) < TINY) return null;
      const from = heading(c, start);
      return { kind: "arc", c, r: distance(c, start), from, by: positive(heading(c, end) - from) || TURN, form: object.form };
    }
    case "polygon": {
      const points = placesOf(get, object.points);
      return points && { kind: "polygon", points };
    }
    case "angle": {
      const places = placesOf(get, object.of);
      if (!places) return null;
      const [a, v, b] = places as [Pt, Pt, Pt];
      if (distance(a, v) < TINY || distance(b, v) < TINY) return null;
      return angleShown(a, v, b, object.isReflex);
    }
    case "curve": {
      const result = createPlot(object.json as MathJson);
      return result.status === "plot" ? { kind: "curve", plot: result.plot } : null;
    }
    case "stroke": return { kind: "path", dots: object.dots };
    case "text": return { kind: "text", at: [object.x, object.y] };
    case "region": {
      const inside = object.inside.map((id) => piecesOf(get(id)));
      const outside = object.outside.map((id) => piecesOf(get(id)));
      if (inside.some((pieces) => pieces.length === 0)) return null;
      return { kind: "area", pieces: outside.reduce(without, inside.reduce(intersect)) };
    }
    case "partition": return cellsOf(object.division, get(object.of), get);
    case "image": {
      const shown = get(object.of);
      const map = mapOf(object.move, get);
      return shown && map && moved(shown, map);
    }
    default:
      return isModel(object) ? { kind: "box", x: object.x, y: object.y, width: object.width, height: object.height } : null;
  }
}

function angleShown(a: Pt, v: Pt, b: Pt, isReflex: boolean): Extract<Shown, { kind: "angle" }> {
  const [from, to] = [heading(v, a), heading(v, b)];
  const by = positive(to - from);
  // The side asked for, whichever way round the points were chosen.
  return by > Math.PI === isReflex ? { kind: "angle", v, from, by } : { kind: "angle", v, from: to, by: TURN - by };
}

// ----------------------------------------------------------------- places

function pointAt(at: Extract<DiagramObject, { kind: "point" }>["at"], get: Get): Pt | null {
  switch (at.by) {
    case "free": return [at.x, at.y];
    case "midpoint": {
      const ends = placesOf(get, at.of);
      return ends && middle(ends[0]!, ends[1]!);
    }
    case "meet": return meetings(shownAt(get, at.of[0]), shownAt(get, at.of[1]))[at.n] ?? null;
    case "on": return placeOn(shownAt(get, at.of), at.t);
    case "foot": {
      const [from, line] = [placeOf(get, at.from), lineAt(get, at.to)];
      return from && line && foot(from, line.a, line.b);
    }
    case "corner": return cornersOf(get(at.of))[at.n] ?? null;
    case "centre": return centreOf(get(at.of), at.which);
  }
}

/** The places that make an object: a polygon's corners, a line's ends, a circle's centre. */
export function cornersOf(shown: Shown | null): Pt[] {
  switch (shown?.kind) {
    case "point": case "text": return [shown.at];
    case "line": return [shown.a, shown.b];
    case "circle": case "ellipse": return [shown.c];
    case "arc": return [shown.c, polar(shown.c, shown.r, shown.from), polar(shown.c, shown.r, shown.from + shown.by)];
    case "polygon": return [...shown.points];
    case "angle": return [shown.v];
    default: return [];
  }
}

export function centreOf(shown: Shown | null, which: CentreKind): Pt | null {
  if (shown?.kind === "circle" || shown?.kind === "ellipse" || shown?.kind === "arc") return shown.c;
  if (shown?.kind !== "polygon") return null;
  if (which === "centre" || which === "centroid") return centroid(shown.points);
  if (shown.points.length !== 3 || areaOf(shown.points) < TINY) return null;
  const [a, b, c] = shown.points as [Pt, Pt, Pt];
  if (which === "incentre") {
    const [x, y, z] = [distance(b, c), distance(c, a), distance(a, b)];
    return times(plus(plus(times(a, x), times(b, y)), times(c, z)), 1 / (x + y + z));
  }
  const [m, n] = [middle(a, b), middle(b, c)];
  const at = crossing(m, plus(m, quarter(minus(b, a))), n, plus(n, quarter(minus(c, b))));
  if (!at) return null;
  const round = along(m, plus(m, quarter(minus(b, a))), at.t);
  // The three heights meet twice as far beyond the centroid as the circumcentre is before it.
  return which === "circumcentre" ? round : minus(times(centroid(shown.points), 3), times(round, 2));
}

/** The place on a line or curve that `t` stands for. */
export function placeOn(shown: Shown | null, t: number): Pt | null {
  switch (shown?.kind) {
    case "line": return along(shown.a, shown.b, within(t, shown.extent));
    case "circle": return polar(shown.c, shown.r, t);
    case "ellipse": return ellipseAt(t, shown.c, shown.rx, shown.ry, shown.tilt);
    case "arc": return polar(shown.c, shown.r, shown.from + shown.by * Math.min(1, Math.max(0, t)));
    case "curve": return shown.plot.kind === "y-of-x" ? [t, shown.plot.f(t)] : shown.plot.kind === "x-of-y" ? [shown.plot.f(t), t] : null;
    default: return null;
  }
}
export const within = (t: number, extent: Extent): number => (extent === "line" ? t : extent === "ray" ? Math.max(0, t) : Math.min(1, Math.max(0, t)));

function courseOf(course: Extract<DiagramObject, { kind: "line" }>["course"], get: Get): [Pt, Pt] | null {
  switch (course.by) {
    case "points": return placesOf(get, course.of) as [Pt, Pt] | null;
    case "parallel": case "perpendicular": {
      const [at, line] = [placeOf(get, course.point), lineAt(get, course.to)];
      if (!at || !line) return null;
      const way = minus(line.b, line.a);
      return [at, plus(at, course.by === "parallel" ? way : quarter(way))];
    }
    case "bisector": {
      const places = placesOf(get, course.of);
      if (!places) return null;
      const [a, v, b] = places as [Pt, Pt, Pt];
      if (distance(a, v) < TINY || distance(b, v) < TINY) return null;
      const both = plus(unit(minus(a, v)), unit(minus(b, v)));
      const reach = Math.min(distance(a, v), distance(b, v));
      return [v, plus(v, times(size(both) < 1e-7 ? quarter(unit(minus(a, v))) : unit(both), reach))];
    }
    case "perpendicular-bisector": {
      const ends = placesOf(get, course.of);
      if (!ends) return null;
      const m = middle(ends[0]!, ends[1]!);
      return [m, plus(m, times(quarter(minus(ends[1]!, ends[0]!)), 0.5))];
    }
    case "tangent": {
      const [p, to] = [placeOf(get, course.point), get(course.to)];
      if (!p || (to?.kind !== "circle" && to?.kind !== "arc")) return null;
      const away = distance(p, to.c);
      if (away < to.r * (1 - 1e-6)) return null;
      // From a place on the circle there is one, at right angles to the radius.
      if (away < to.r * (1 + 1e-6)) return [p, plus(p, quarter(minus(p, to.c)))];
      const half = Math.acos(to.r / away);
      return [p, polar(to.c, to.r, heading(to.c, p) + (course.n === 0 ? half : -half))];
    }
  }
}

function nearestOn(get: Get, ref: string, p: Pt): Pt | null {
  const line = lineAt(get, ref);
  return line && foot(p, line.a, line.b);
}

// ------------------------------------------------------------ where they meet

const reaches = (t: number, extent: Extent) => (extent === "line" || t > -1e-7) && (extent === "line" || extent === "ray" || t < 1 + 1e-7);

/** How far to either side of the origin a graph is searched for crossings, and in how many steps. */
const SEARCH = { reach: 60, steps: 2400 };

/**
 * Where two objects meet. Each meeting keeps its place in the list while the
 * objects move, and is null where one of them stops short of it.
 */
export function meetings(one: Shown | null, other: Shown | null): (Pt | null)[] {
  if (!one || !other) return [];
  if (one.kind === "polygon" || other.kind === "polygon") return sidesAsLines(one).flatMap((a) => sidesAsLines(other).flatMap((b) => meetings(a, b).filter((p) => p !== null)));
  if (one.kind === "line" && other.kind === "line") {
    const at = crossing(one.a, one.b, other.a, other.b);
    return at ? [reaches(at.t, one.extent) && reaches(at.u, other.extent) ? along(one.a, one.b, at.t) : null] : [];
  }
  if (one.kind === "line") return onLine(one, other);
  if (other.kind === "line") return onLine(other, one);
  if (isRound(one) && isRound(other)) return circlesMeet(one.c, one.r, other.c, other.r).map((p) => (isOnArc(one, p) && isOnArc(other, p) ? p : null));
  if (one.kind === "curve" && one.plot.kind === "y-of-x" && other.kind === "curve" && other.plot.kind === "y-of-x") {
    const [f, g] = [one.plot.f, other.plot.f];
    return roots((x) => f(x) - g(x)).map((x) => [x, f(x)]);
  }
  if (one.kind === "curve") return onCurve(one, other);
  if (other.kind === "curve") return onCurve(other, one);
  return ellipseMeets(one, other) ?? ellipseMeets(other, one) ?? [];
}
const sidesAsLines = (shown: Shown): Shown[] => (shown.kind === "polygon" ? sidesOf(shown).map(([a, b]) => ({ kind: "line", a, b, extent: "segment" })) : [shown]);

type Round = Extract<Shown, { kind: "circle" | "arc" }>;
const isRound = (shown: Shown): shown is Round => shown.kind === "circle" || shown.kind === "arc";
const isOnArc = (round: Round, p: Pt): boolean => {
  if (round.kind === "circle") return true;
  const at = positive(heading(round.c, p) - round.from);
  return at < round.by + 1e-7 || at > TURN - 1e-7;
};

function onLine(line: ShownLine, other: Shown): (Pt | null)[] {
  if (isRound(other)) {
    return lineMeetsCircle(line.a, line.b, other.c, other.r).map((t) => {
      const p = along(line.a, line.b, t);
      return reaches(t, line.extent) && isOnArc(other, p) ? p : null;
    });
  }
  if (other.kind === "ellipse") {
    // Squeezed so that the ellipse is a circle, a line is still a line.
    const squeeze = (p: Pt): Pt => {
      const [x, y] = rotated(p, other.c, -other.tilt);
      return [(x - other.c[0]) / other.rx, (y - other.c[1]) / other.ry];
    };
    return lineMeetsCircle(squeeze(line.a), squeeze(line.b), [0, 0], 1).map((t) => (reaches(t, line.extent) ? along(line.a, line.b, t) : null));
  }
  if (other.kind === "curve" && other.plot.kind === "y-of-x") {
    const { f } = other.plot;
    const way = minus(line.b, line.a);
    if (Math.abs(way[0]) < 1e-9) return [[line.a[0], f(line.a[0])]];
    return roots((x) => f(x) - (line.a[1] + (way[1] * (x - line.a[0])) / way[0])).map((x) => (reaches((x - line.a[0]) / way[0], line.extent) ? [x, f(x)] : null));
  }
  return [];
}

function onCurve(curve: Extract<Shown, { kind: "curve" }>, other: Shown): Pt[] {
  if (curve.plot.kind !== "y-of-x") return [];
  const { f } = curve.plot;
  if (isRound(other)) return roots((x) => Math.hypot(x - other.c[0], f(x) - other.c[1]) - other.r, other.c[0], other.r).map((x): Pt => [x, f(x)]).filter((p) => isOnArc(other, p));
  if (other.kind === "ellipse") return roots((x) => outsideEllipse([x, f(x)], other), other.c[0], Math.max(other.rx, other.ry)).map((x) => [x, f(x)]);
  return [];
}

const outsideEllipse = (p: Pt, e: Extract<Shown, { kind: "ellipse" }>) => {
  const [x, y] = rotated(p, e.c, -e.tilt);
  return Math.hypot((x - e.c[0]) / e.rx, (y - e.c[1]) / e.ry) - 1;
};
function ellipseMeets(one: Shown, other: Shown): Pt[] | null {
  if (one.kind !== "ellipse" || (other.kind !== "ellipse" && !isRound(other))) return null;
  const off = (t: number) => {
    const p = ellipseAt(t, one.c, one.rx, one.ry, one.tilt);
    return other.kind === "ellipse" ? outsideEllipse(p, other) : distance(p, other.c) - other.r;
  };
  return roots(off, Math.PI, Math.PI, 720).map((t) => ellipseAt(t, one.c, one.rx, one.ry, one.tilt)).filter((p) => !isRound(other) || isOnArc(other, p));
}

/** Where a function is zero, in order. */
function roots(f: (x: number) => number, about = 0, reach: number = SEARCH.reach, steps: number = SEARCH.steps): number[] {
  const found: number[] = [];
  let [x, y] = [about - reach, f(about - reach)];
  for (let i = 1; i <= steps; i += 1) {
    const next = about - reach + (2 * reach * i) / steps;
    const then = f(next);
    if (y === 0) found.push(x);
    else if (y * then < 0) {
      let [low, high, below] = [x, next, y];
      for (let k = 0; k < 60 && high - low > 1e-14 * reach; k += 1) {
        const mid = (low + high) / 2;
        const value = f(mid);
        if (below * value <= 0) high = mid;
        else [low, below] = [mid, value];
      }
      // The sign also changes across a pole, where the function is large instead of small.
      const at = (low + high) / 2;
      if (Math.abs(f(at)) < Math.min(Math.abs(y), Math.abs(then)) + 1e-9) found.push(at);
    }
    [x, y] = [next, then];
  }
  return found;
}

// ---------------------------------------------------------------- insides

/** Sides enough that a circle's edge shows no corners. */
const ROUND = 180;
/** Just large enough that the many-sided shape standing in for a circle has the circle's own area. */
const FULL = Math.sqrt(TURN / (ROUND * Math.sin(TURN / ROUND)));

/** Whether an object has an inside that can be shaded and measured. */
export const hasInside = (shown: Shown | null): boolean => shown !== null && (["circle", "ellipse", "polygon", "area", "cells"].includes(shown.kind) || (shown.kind === "arc" && shown.form !== "arc"));

export function piecesOf(shown: Shown | null): Pieces {
  switch (shown?.kind) {
    case "circle": return [ring(shown.c, shown.r * FULL, shown.r * FULL, 0, ROUND)];
    case "ellipse": return [ring(shown.c, shown.rx * FULL, shown.ry * FULL, shown.tilt, ROUND)];
    case "polygon": return convexPieces(shown.points);
    case "area": return shown.pieces;
    case "cells": return shown.cells.flat();
    case "arc": {
      const count = Math.max(8, Math.ceil((shown.by / TURN) * ROUND));
      if (shown.form === "segment") return [sweep(shown.c, shown.r, shown.from, shown.by, count)];
      if (shown.form === "arc") return [];
      const half = shown.by > Math.PI ? 2 : 1;
      return Array.from({ length: half }, (_, i) => [shown.c, ...sweep(shown.c, shown.r, shown.from + (shown.by * i) / half, shown.by / half, count)]);
    }
    default: return [];
  }
}

function cellsOf(division: Division, whole: Shown | null, get: Get): Shown | null {
  if (!hasInside(whole)) return null;
  const pieces = piecesOf(whole);
  if (pieces.length === 0) return null;
  const cuts: [Pt, Pt][] = [];
  const done = (cells: Pieces[]): Shown | null => (cells.length === 0 ? null : { kind: "cells", cells, cuts });
  const across = (a: Pt, b: Pt) => cuts.push(...chordsIn(pieces, a, b).map(([from, to]): [Pt, Pt] => [along(a, b, from), along(a, b, to)]));
  switch (division.by) {
    case "grid": {
      if (whole!.kind !== "polygon" || whole!.points.length !== 4) return null;
      const [a, b, c, d] = whole!.points as [Pt, Pt, Pt, Pt];
      const { columns, rows } = division;
      const at = (i: number, j: number) => along(along(a, b, i / columns), along(d, c, i / columns), j / rows);
      for (let i = 1; i < columns; i += 1) cuts.push([at(i, 0), at(i, rows)]);
      for (let j = 1; j < rows; j += 1) cuts.push([at(0, j), at(columns, j)]);
      // Counted as they are read, from the row that looks like the top one.
      const isTopLast = (c[1] + d[1]) >= (a[1] + b[1]);
      const isLeftFirst = (a[0] + d[0]) <= (b[0] + c[0]);
      return done(Array.from({ length: columns * rows }, (_, k) => {
        const [i, j] = [isLeftFirst ? k % columns : columns - 1 - (k % columns), isTopLast ? rows - 1 - Math.floor(k / columns) : Math.floor(k / columns)];
        return convexPieces([at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)]);
      }));
    }
    case "sectors": {
      if (whole!.kind !== "circle" && whole!.kind !== "ellipse" && !(whole!.kind === "arc" && whole!.form === "sector")) return null;
      const { parts } = division;
      const isWhole = whole!.kind !== "arc";
      const by = whole!.kind === "arc" ? whole!.by / parts : -TURN / parts;
      const from = whole!.kind === "arc" ? whole!.from : Math.PI / 2;
      const { c } = whole as { c: Pt };
      const edge = (angle: number, grow = 1): Pt => (whole!.kind === "ellipse" ? ellipseAt(angle, c, whole!.rx * grow, whole!.ry * grow, whole!.tilt) : polar(c, (whole as Round).r * grow, angle));
      for (let i = isWhole ? 0 : 1; i < parts; i += 1) cuts.push([c, edge(from + by * i)]);
      const count = Math.max(4, Math.ceil(ROUND / parts));
      const grow = Math.sqrt(Math.abs(by) / count / Math.sin(Math.abs(by) / count));
      return done(Array.from({ length: parts }, (_, i) => {
        // Half a circle or more isn't convex with its centre as a corner, unless it is cut once more.
        const halves = Math.abs(by) >= Math.PI ? 2 : 1;
        return Array.from({ length: halves }, (_, h) => {
          const start = from + by * (i + h / halves);
          const cell = [c, ...Array.from({ length: count + 1 }, (_, k) => edge(start + ((by / halves) * k) / count, grow))];
          return by < 0 ? cell.toReversed() : cell;
        });
      }));
    }
    case "triangles": {
      if (whole!.kind !== "polygon") return null;
      const { points } = whole!;
      const n = points.length;
      const isLeft = signedArea(points) >= 0;
      const isBent = insideAngles(points).some((angle) => angle > Math.PI + 1e-9);
      const threes = !isBent
        ? Array.from({ length: n - 2 }, (_, i): [number, number, number] => [0, i + 1, i + 2])
        : triangulated(isLeft ? points : points.toReversed()).map((three) => (isLeft ? three : three.map((i) => n - 1 - i)));
      const known = new Set(points.map((_, i) => `${Math.min(i, (i + 1) % n)}-${Math.max(i, (i + 1) % n)}`));
      for (const three of threes) {
        three.forEach((i, k) => {
          const j = three[(k + 1) % 3]!;
          const name = `${Math.min(i, j)}-${Math.max(i, j)}`;
          if (!known.has(name)) cuts.push([points[i]!, points[j]!]);
          known.add(name);
        });
      }
      return done(threes.map((three) => convexPieces(three.map((i) => points[i]!))));
    }
    case "strips": return strips(pieces, division.parts, cuts, done);
    case "cuts": {
      let cells: Pieces[] = [pieces];
      for (const ref of division.lines) {
        const line = lineAt(get, ref);
        if (!line) return null;
        across(line.a, line.b);
        cells = cells.flatMap((cell) => [halfOf(cell, line.a, line.b), halfOf(cell, line.b, line.a)]).filter((cell) => cell.length > 0);
      }
      return done(cells);
    }
  }
}

/** Upright strips, each with the same share of the area. */
function strips(pieces: Pieces, parts: number, cuts: [Pt, Pt][], done: (cells: Pieces[]) => Shown | null): Shown | null {
  const xs = pieces.flatMap((piece) => piece.map(([x]) => x));
  const [left, right] = [Math.min(...xs), Math.max(...xs)];
  const total = pieces.reduce((sum, piece) => sum + areaOf(piece), 0);
  const upTo = (x: number) => halfOf(pieces, [x, 0], [x, 1]);
  const at = [left];
  for (let i = 1; i < parts; i += 1) {
    let [low, high] = [at.at(-1)!, right];
    for (let k = 0; k < 50; k += 1) {
      const mid = (low + high) / 2;
      if (upTo(mid).reduce((sum, piece) => sum + areaOf(piece), 0) < (total * i) / parts) low = mid;
      else high = mid;
    }
    at.push((low + high) / 2);
  }
  for (const x of at.slice(1)) cuts.push(...chordsIn(pieces, [x, 0], [x, 1]).map(([from, to]): [Pt, Pt] => [[x, from], [x, to]]));
  return done(at.map((x, i) => {
    const from = i === 0 ? pieces : halfOf(pieces, [x, 1], [x, 0]);
    return i === parts - 1 ? from : halfOf(from, [at[i + 1]!, 0], [at[i + 1]!, 1]);
  }));
}

// -------------------------------------------------------- transformations

/** A movement of the whole plane that keeps every shape's proportions. */
interface PlaneMap {
  at(p: Pt): Pt;
  /** By how much lengths grow. */
  factor: number;
  isFlipped: boolean;
}

const MIRRORS: Record<string, [Pt, Pt]> = { "x-axis": [[0, 0], [1, 0]], "y-axis": [[0, 0], [0, 1]], "y=x": [[0, 0], [1, 1]], "y=-x": [[0, 0], [1, -1]] };
export const mirrorOf = (line: string, get: Get): [Pt, Pt] | null => {
  if (MIRRORS[line]) return MIRRORS[line];
  const shown = lineAt(get, line);
  return shown && [shown.a, shown.b];
};

function mapOf(move: Move, get: Get): PlaneMap | null {
  if (move.by === "translate") return { at: ([x, y]) => [x + move.x, y + move.y], factor: 1, isFlipped: false };
  if (move.by === "reflect") {
    const mirror = mirrorOf(move.line, get);
    return mirror && { at: (p) => reflected(p, ...mirror), factor: 1, isFlipped: true };
  }
  const centre: Pt | null = move.centre === null ? [0, 0] : placeOf(get, move.centre);
  if (!centre) return null;
  if (move.by === "rotate") return { at: (p) => rotated(p, centre, radians(move.degrees)), factor: 1, isFlipped: false };
  return { at: (p) => enlarged(p, centre, move.factor), factor: Math.abs(move.factor), isFlipped: false };
}

/** Kinds that a transformation can be used on. A graph isn't one: its image needn't be the graph of a function. */
export const canMap = (shown: Shown | null): boolean => shown !== null && !["curve", "box", "text"].includes(shown.kind);

function moved(shown: Shown, map: PlaneMap): Shown | null {
  const { at } = map;
  const turnOf = (c: Pt, angle: number) => heading(at(c), at(polar(c, 1, angle)));
  switch (shown.kind) {
    case "point": return { kind: "point", at: at(shown.at) };
    case "line": return { ...shown, a: at(shown.a), b: at(shown.b) };
    case "circle": return { kind: "circle", c: at(shown.c), r: shown.r * map.factor };
    case "ellipse": return { kind: "ellipse", c: at(shown.c), rx: shown.rx * map.factor, ry: shown.ry * map.factor, tilt: turnOf(shown.c, shown.tilt) };
    case "arc": return { ...shown, c: at(shown.c), r: shown.r * map.factor, from: turnOf(shown.c, map.isFlipped ? shown.from + shown.by : shown.from) };
    case "polygon": return { kind: "polygon", points: shown.points.map(at) };
    case "angle": return { ...shown, v: at(shown.v), from: turnOf(shown.v, map.isFlipped ? shown.from + shown.by : shown.from) };
    case "path": return { kind: "path", dots: shown.dots.map(([x, y, p]) => [...at([x, y]), p]) };
    case "area": return { kind: "area", pieces: mapped(shown.pieces, map) };
    case "cells": return { kind: "cells", cells: shown.cells.map((cell) => mapped(cell, map)), cuts: shown.cuts.map(([a, b]) => [at(a), at(b)]) };
    default: return null;
  }
}
/** Pieces go anticlockwise, and a reflection turns them the other way round. */
const mapped = (pieces: Pieces, { at, isFlipped }: PlaneMap): Pieces => pieces.map((piece) => (isFlipped ? piece.map(at).toReversed() : piece.map(at)));
