import { drawPlot } from "@/lib/visualisation/plot-scene";
import { PALETTE, PAPER, type SceneItem, type Spot } from "@/lib/visualisation/scene";
import type { GraphColor } from "@/lib/notebook/colors";
import {
  TURN, along, areaOf, boxAround, centroid, chordsIn, distance, heading, insideAngles, middle, minus, plus, polar, quarter, ring, share, signedArea, size, sweep, times, unit,
  type Box, type Pieces, type Pt,
} from "./geometry";
import { idIn, isModel, sideIn, sideRef, type Diagram, type DiagramObject, type DiagramSettings, type Label, type Parts, type Pattern } from "./model";
import { imageNames } from "./describe";
import { measuresOf, valueText } from "./measure";
import { drawModel, textSize } from "./models";
import { cornersOf, hasInside, lineAt, mirrorOf, piecesOf, placeOf, sidesOf, type Resolved, type Shown } from "./resolve";
import { signed } from "./terms";

/**
 * Turns objects into drawings, in pixels from the origin with y going down. The
 * canvas, the page, earlier versions and exported documents all draw the same.
 */

export const spot = ([x, y]: Pt, scale: number): Spot => [x * scale, -y * scale];
const spots = (points: readonly Pt[], scale: number): Spot[] => points.map((p) => spot(p, scale));

interface DrawnStyle {
  color: GraphColor | "ink";
  width: number;
  isDashed: boolean;
  fill: GraphColor | null;
  opacity: number;
  pattern: Pattern;
}
/** What an object looks like, with what its kind looks like until its style is changed. */
export function styleOf({ kind, style = {} }: Pick<DiagramObject, "kind" | "style">): DrawnStyle {
  return {
    color: style.color ?? (kind === "image" ? "violet" : kind === "curve" ? "blue" : "ink"),
    width: style.width ?? (kind === "stroke" ? 2.4 : 1.8),
    isDashed: style.isDashed ?? false,
    fill: style.fill ?? (kind === "region" || kind === "partition" ? "blue" : null),
    opacity: style.opacity ?? 0.22,
    pattern: style.pattern ?? "solid",
  };
}
const inkOf = (color: GraphColor | "ink"): string => PALETTE[color];

/** The marks that show relations: equal sides have the same number of ticks, and parallel ones of arrows. */
export interface Marks {
  ticks: ReadonlyMap<string, number>;
  arrows: ReadonlyMap<string, number>;
}
export function marksOf({ constraints }: Pick<Parts, "constraints">): Marks {
  const count = (kind: "equal" | "parallel") => {
    const sets: Set<string>[] = [];
    for (const c of constraints) {
      if (c.kind !== kind) continue;
      const joined = sets.filter((set) => c.of.some((ref) => set.has(ref)));
      const all = new Set([...joined.flatMap((set) => [...set]), ...c.of]);
      for (const set of joined) sets.splice(sets.indexOf(set), 1);
      sets.push(all);
    }
    return new Map(sets.flatMap((set, i) => [...set].map((ref): [string, number] => [ref, i + 1])));
  };
  return { ticks: count("equal"), arrows: count("parallel") };
}

export interface Setting {
  scale: number;
  settings: DiagramSettings;
  parts: Parts;
  resolved: Resolved;
  marks: Marks;
  /** How far lines and graphs that go on for ever are drawn. */
  reach: Box;
}

// ------------------------------------------------------------ the objects

export function drawObject(object: DiagramObject, { scale, resolved, marks, reach }: Setting): SceneItem[] {
  const shown = resolved.get(object.id);
  if (!shown) return [];
  if (isModel(object)) return drawModel(object, scale).items;
  const style = styleOf(object);
  const line = { stroke: inkOf(style.color), strokeWidth: style.width, ...(style.isDashed ? { dash: [style.width * 3.5, style.width * 2.5] } : {}) };
  const items: SceneItem[] = [];

  if (object.kind === "image" && object.hasWorking) items.push(...working(object, resolved, scale));
  const paint = { fill: style.fill ?? "blue", opacity: style.opacity, pattern: style.pattern };
  if (style.fill && hasInside(shown) && shown.kind !== "cells") items.push(...filled(piecesOf(shown), paint, scale, object.kind === "region"));

  switch (shown.kind) {
    case "point":
      if (object.kind !== "point" || object.isDot) items.push({ kind: "circle", ...at(spot(shown.at, scale)), radius: 3.4, fill: inkOf(style.color), stroke: PAPER, strokeWidth: 1.2 });
      break;
    case "line": {
      const [a, b] = drawnEnds(shown, reach);
      if (shown.extent === "vector") items.push(...arrow(spot(a, scale), spot(b, scale), line));
      else items.push({ kind: "path", lines: [spots([a, b], scale)], ...line });
      items.push(...sideMarks([shown.a, shown.b], object.id, marks, scale, line.stroke));
      if (object.kind === "line" && (object.course.by === "perpendicular" || object.course.by === "perpendicular-bisector")) items.push(...squareAtFoot(object, resolved, scale));
      break;
    }
    case "polygon":
      items.push({ kind: "path", lines: [spots(shown.points, scale)], closed: true, ...line });
      sidesOf(shown).forEach((side, i) => items.push(...sideMarks(side, sideRef(object.id, i), marks, scale, line.stroke)));
      for (const part of Object.keys(object.labels)) {
        const n = part.startsWith("angle:") ? Number(part.slice(6)) : -1;
        if (n >= 0 && n < shown.points.length) items.push(...angleMark(cornerAngle(shown.points, n), scale, PALETTE.muted, 1.3, cornerRoom(shown.points, n, scale)));
      }
      break;
    case "circle": items.push({ kind: "path", lines: [spots(ring(shown.c, shown.r, shown.r, 0, roundness(shown.r * scale)), scale)], closed: true, ...line }); break;
    case "ellipse": items.push({ kind: "path", lines: [spots(ring(shown.c, shown.rx, shown.ry, shown.tilt, roundness(Math.max(shown.rx, shown.ry) * scale)), scale)], closed: true, ...line }); break;
    case "arc": {
      const path = sweep(shown.c, shown.r, shown.from, shown.by, Math.max(8, Math.ceil((roundness(shown.r * scale) * shown.by) / TURN)));
      items.push({ kind: "path", lines: [spots(shown.form === "sector" ? [shown.c, ...path] : path, scale)], closed: shown.form !== "arc", ...line });
      break;
    }
    case "angle": items.push(...angleMark(shown, scale, line.stroke, 1.4, 24)); break;
    case "curve": items.push(...graphItems(shown, line.stroke, reach, scale)); break;
    case "path": items.push(...inked(shown.dots, line.stroke, style.width, scale)); break;
    case "text":
      if (object.kind === "text") {
        const fontSize = textSize(scale, object.size);
        const [x, y] = spot(shown.at, scale);
        object.text.split("\n").forEach((text, i) => items.push({ kind: "text", x, y: y + fontSize * (0.35 + i * 1.3), text: signed(text), size: fontSize, color: line.stroke }));
      }
      break;
    case "area": break;
    case "cells": {
      if (object.kind === "partition") for (const i of object.shaded) if (shown.cells[i]) items.push(...filled(shown.cells[i], { ...paint, opacity: object.style?.opacity ?? 0.3 }, scale, false));
      if (shown.cuts.length > 0) items.push({ kind: "path", lines: shown.cuts.map((cut) => spots(cut, scale)), ...line, strokeWidth: Math.min(style.width, 1.4) });
      break;
    }
    case "box": break;
  }
  return items;
}

const at = ([x, y]: Spot) => ({ x, y });
/** Sides enough that none can be seen at this size. */
const roundness = (radius: number) => Math.min(360, Math.max(24, Math.ceil(TURN / Math.acos(1 - Math.min(0.5, 0.08 / Math.max(1, radius))))));

/** Where a line leaves what is drawn, for one that goes on. */
function drawnEnds({ a, b, extent }: Extract<Shown, { kind: "line" }>, reach: Box): [Pt, Pt] {
  if (extent === "segment" || extent === "vector") return [a, b];
  const way = minus(b, a);
  let [low, high] = [-Infinity, Infinity];
  for (const [from, by, least, most] of [[a[0], way[0], reach.left, reach.right], [a[1], way[1], reach.bottom, reach.top]] as const) {
    if (Math.abs(by) < 1e-12) continue;
    const [p, q] = [(least - from) / by, (most - from) / by];
    [low, high] = [Math.max(low, Math.min(p, q)), Math.min(high, Math.max(p, q))];
  }
  if (extent === "ray") low = Math.max(0, low);
  return high > low ? [along(a, b, low), along(a, b, high)] : [a, extent === "ray" ? a : b];
}

function arrow(a: Spot, b: Spot, line: { stroke: string; strokeWidth: number; dash?: number[] }): SceneItem[] {
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const [ux, uy] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
  const head = Math.min(long * 0.6, 7 + line.strokeWidth * 2);
  const base: Spot = [b[0] - ux * head, b[1] - uy * head];
  const half = head * 0.36;
  return [
    { kind: "path", lines: [[a, [b[0] - ux * head * 0.8, b[1] - uy * head * 0.8]]], ...line },
    { kind: "path", lines: [[b, [base[0] - uy * half, base[1] + ux * half], [base[0] + uy * half, base[1] - ux * half]]], closed: true, fill: line.stroke },
  ];
}

function sideMarks([a, b]: readonly [Pt, Pt], ref: string, { ticks, arrows }: Marks, scale: number, stroke: string): SceneItem[] {
  const [equal, parallel] = [ticks.get(ref) ?? 0, arrows.get(ref) ?? 0];
  if (equal + parallel === 0) return [];
  const [p, q] = [spot(a, scale), spot(b, scale)];
  const long = Math.hypot(q[0] - p[0], q[1] - p[1]);
  if (long < 16) return [];
  // Parallel sides that are drawn opposite ways have their arrows point the same way.
  const isBack = q[0] < p[0] - 1e-6 || (Math.abs(q[0] - p[0]) <= 1e-6 && q[1] > p[1]);
  const [ux, uy] = [((q[0] - p[0]) / long) * (isBack ? -1 : 1), ((q[1] - p[1]) / long) * (isBack ? -1 : 1)];
  const [mx, my] = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  const lines: Spot[][] = [];
  const shift = parallel > 0 && equal > 0 ? 9 : 0;
  for (let i = 0; i < equal; i += 1) {
    const s = (i - (equal - 1) / 2) * 4 - shift;
    lines.push([[mx + ux * s - uy * 5, my + uy * s + ux * 5], [mx + ux * s + uy * 5, my + uy * s - ux * 5]]);
  }
  for (let i = 0; i < parallel; i += 1) {
    const s = (i - (parallel - 1) / 2) * 6 + shift;
    const [tx, ty] = [mx + ux * (s + 3), my + uy * (s + 3)];
    lines.push([[tx - ux * 6 - uy * 4.5, ty - uy * 6 + ux * 4.5], [tx, ty], [tx - ux * 6 + uy * 4.5, ty - uy * 6 - ux * 4.5]]);
  }
  return [{ kind: "path", lines, stroke, strokeWidth: 1.4 }];
}

type ShownAngle = Pick<Extract<Shown, { kind: "angle" }>, "v" | "from" | "by">;
function cornerAngle(points: readonly Pt[], n: number): ShownAngle {
  const [before, v, after] = [points[(n + points.length - 1) % points.length]!, points[n]!, points[(n + 1) % points.length]!];
  const by = insideAngles(points)[n]!;
  return { v, by, from: signedArea(points) >= 0 ? heading(v, after) : heading(v, before) };
}
/** How large a mark fits in a corner. */
function cornerRoom(points: readonly Pt[], n: number, scale: number): number {
  const [before, v, after] = [points[(n + points.length - 1) % points.length]!, points[n]!, points[(n + 1) % points.length]!];
  return Math.min(22, Math.min(distance(before, v), distance(v, after)) * scale * 0.4);
}

function angleMark({ v, from, by }: ShownAngle, scale: number, stroke: string, strokeWidth: number, radius: number): SceneItem[] {
  const r = radius / scale;
  if (Math.abs(by - Math.PI / 2) < 1e-6) {
    const s = r * 0.52;
    const [p, q] = [polar(v, s, from), polar(v, s, from + by)];
    return [{ kind: "path", lines: [spots([p, plus(p, minus(q, v)), q], scale)], stroke, strokeWidth }];
  }
  return [{ kind: "path", lines: [spots(sweep(v, r, from, by, Math.max(6, Math.ceil(by * 10))), scale)], stroke, strokeWidth }];
}

/** The little square that says a line was drawn at right angles to another. */
function squareAtFoot(object: Extract<DiagramObject, { kind: "line" }>, resolved: Resolved, scale: number): SceneItem[] {
  const { course } = object;
  const own = lineAt(resolved.get, object.id);
  if (!own) return [];
  let [meets, way]: [Pt | null, Pt] = [null, [1, 0]];
  if (course.by === "perpendicular") {
    const to = lineAt(resolved.get, course.to);
    if (!to) return [];
    meets = along(to.a, to.b, share(own.a, to.a, to.b));
    way = unit(minus(to.b, to.a));
    const t = share(own.a, to.a, to.b);
    if (to.extent === "segment" && (t < -1e-6 || t > 1 + 1e-6)) return [];
  } else if (course.by === "perpendicular-bisector") {
    meets = own.a;
    way = unit(quarter(minus(own.a, own.b)));
  }
  if (!meets) return [];
  const [s, up] = [9 / scale, unit(minus(own.b, own.a))];
  const [p, q] = [plus(meets, times(way, s)), plus(meets, times(up, s))];
  return [{ kind: "path", lines: [spots([p, plus(p, minus(q, meets)), q], scale)], stroke: PALETTE.muted, strokeWidth: 1.1 }];
}

function graphItems(shown: Extract<Shown, { kind: "curve" }>, stroke: string, { left, right, bottom, top }: Box, scale: number): SceneItem[] {
  const [width, height] = [(right - left) * scale, (top - bottom) * scale];
  const drawn = drawPlot(shown.plot, stroke, { xMin: left, xMax: right, yMin: bottom, yMax: top }, width, height, (x) => (x - left) * scale, (y) => (top - y) * scale);
  const [dx, dy] = [left * scale, -top * scale];
  return drawn.map((item) => (item.kind === "path" ? { ...item, lines: item.lines.map((line) => line.map(([x, y]): Spot => [x + dx, y + dy])) } : item.kind === "circle" ? { ...item, x: item.x + dx, y: item.y + dy } : item));
}

// ----------------------------------------------------------- ink and shading

/** A drawn line, as thick at each place as the pen was pressed there. */
export function inked(dots: readonly (readonly [number, number, number])[], stroke: string, width: number, scale: number): SceneItem[] {
  if (dots.length === 1) return [{ kind: "circle", ...at(spot([dots[0]![0], dots[0]![1]], scale)), radius: width * 0.75, fill: stroke }];
  const path = curved(dots.map(([x, y, p]) => [...spot([x, y], scale), p] as const));
  const pressures = dots.map((dot) => dot[2]);
  if (Math.max(...pressures) - Math.min(...pressures) < 0.06) return [{ kind: "path", lines: [path.map(([x, y]): Spot => [x, y])], stroke, strokeWidth: width, hasRoundEnds: true }];
  const half = (p: number) => (width * (0.45 + 1.1 * p)) / 2;
  const [left, right]: [Spot[], Spot[]] = [[], []];
  path.forEach(([x, y, p], i) => {
    const [a, b] = [path[Math.max(0, i - 1)]!, path[Math.min(path.length - 1, i + 1)]!];
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const [nx, ny] = [(-(b[1] - a[1]) / long) * half(p), ((b[0] - a[0]) / long) * half(p)];
    left.push([x + nx, y + ny]);
    right.push([x - nx, y - ny]);
  });
  const [first, last] = [path[0]!, path.at(-1)!];
  return [
    { kind: "path", lines: [[...left, ...right.reverse()]], closed: true, fill: stroke },
    ...[first, last].map(([x, y, p]): SceneItem => ({ kind: "circle", x, y, radius: half(p), fill: stroke })),
  ];
}

type Inked = readonly [x: number, y: number, pressure: number];
/** More places between the ones that were seen, along a smooth curve through them all. */
function curved(dots: readonly Inked[]): Inked[] {
  if (dots.length < 3) return [...dots];
  const path: Inked[] = [dots[0]!];
  for (let i = 0; i + 1 < dots.length; i += 1) {
    const [p, a, b, q] = [dots[Math.max(0, i - 1)]!, dots[i]!, dots[i + 1]!, dots[Math.min(dots.length - 1, i + 2)]!];
    const count = Math.min(8, Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4)));
    for (let k = 1; k <= count; k += 1) {
      const t = k / count;
      const blend = (n: 0 | 1 | 2) => 0.5 * (2 * a[n] + (b[n] - p[n]) * t + (2 * p[n] - 5 * a[n] + 4 * b[n] - q[n]) * t * t + (3 * a[n] - p[n] - 3 * b[n] + q[n]) * t * t * t);
      path.push([blend(0), blend(1), a[2] + (b[2] - a[2]) * t]);
    }
  }
  return path;
}

/** Inside a shape: a tint, or lines or dots that also show without colour. */
function filled(pieces: Pieces, style: { fill: GraphColor; opacity: number; pattern: Pattern }, scale: number, hasEdge: boolean): SceneItem[] {
  const color = inkOf(style.fill);
  const lines = pieces.map((piece) => spots(piece, scale));
  const tint: SceneItem = { kind: "path", lines, closed: true, fill: color, fillOpacity: style.pattern === "solid" ? style.opacity : style.opacity * 0.3, ...(hasEdge ? { stroke: color, strokeWidth: 0.6 } : {}) };
  if (style.pattern === "solid") return [tint];
  const around = boxAround(pieces.flat());
  if (!around) return [tint];
  if (style.pattern === "dots") {
    const step = 9 / scale;
    const dots: Spot[][] = [];
    // Each dot is a very short line, so that hundreds of them are still one path.
    for (let j = Math.ceil(around.bottom / step); j * step < around.top; j += 1) {
      const y = j * step;
      for (const [from, to] of chordsIn(pieces, [0, y], [1, y])) for (let i = Math.ceil(from / step - (j % 2) / 2); (i + (j % 2) / 2) * step < to; i += 1) dots.push([spot([(i + (j % 2) / 2) * step - 0.01 / scale, y], scale), spot([(i + (j % 2) / 2) * step + 0.01 / scale, y], scale)]);
    }
    return [tint, { kind: "path", lines: dots, stroke: color, strokeWidth: 2.2, hasRoundEnds: true }];
  }
  const hatch = (way: Pt): Spot[][] => {
    const found: Spot[][] = [];
    const [step, side] = [8 / scale, quarter(way)];
    const reaches = [[around.left, around.bottom], [around.right, around.bottom], [around.left, around.top], [around.right, around.top]].map(([x, y]) => x! * side[0] + y! * side[1]);
    for (let k = Math.ceil(Math.min(...reaches) / step); k * step < Math.max(...reaches) && found.length < 1500; k += 1) {
      const from = times(side, k * step);
      for (const [p, q] of chordsIn(pieces, from, plus(from, way))) found.push(spots([along(from, plus(from, way), p), along(from, plus(from, way), q)], scale));
    }
    return found;
  };
  const slant = Math.SQRT1_2;
  return [tint, { kind: "path", lines: [...hatch([slant, slant]), ...(style.pattern === "cross" ? hatch([slant, -slant]) : [])], stroke: color, strokeWidth: 1 }];
}

// ---------------------------------------------------------- transformations

/** Thin lines that show how each corner got to where its image is. */
function working(object: Extract<DiagramObject, { kind: "image" }>, resolved: Resolved, scale: number): SceneItem[] {
  const [from, to] = [cornersOf(resolved.get(object.of)), cornersOf(resolved.get(object.id))];
  const line = { stroke: PALETTE.muted, strokeWidth: 1, dash: [4, 3] };
  const { move } = object;
  const items: SceneItem[] = [];
  if (move.by === "translate") return from.flatMap((p, i) => (to[i] ? arrow(spot(p, scale), spot(to[i], scale), { stroke: PALETTE.muted, strokeWidth: 1, dash: [4, 3] }) : []));
  if (move.by === "reflect") {
    const mirror = mirrorOf(move.line, resolved.get);
    if (!mirror) return [];
    for (const [i, p] of from.entries()) if (to[i] && distance(p, to[i]) > 1e-9) items.push({ kind: "path", lines: [spots([p, to[i]], scale)], ...line });
    // The mirror itself, a little further than the shapes on either side of it.
    const shares = [...from, ...to].map((p) => share(p, ...mirror));
    const extra = 24 / scale / distance(...mirror);
    items.push({ kind: "path", lines: [spots([along(...mirror, Math.min(...shares) - extra), along(...mirror, Math.max(...shares) + extra)], scale)], stroke: PALETTE.red, strokeWidth: 1.2, dash: [7, 4] });
    return items;
  }
  const centre: Pt | null = move.centre === null ? [0, 0] : placeOf(resolved.get, move.centre);
  if (!centre) return [];
  for (const [i, p] of from.entries()) {
    if (!to[i] || distance(p, centre) < 1e-9) continue;
    if (move.by === "enlarge") {
      const ends = [centre, p, to[i]].toSorted((a, b) => share(a, centre, p) - share(b, centre, p));
      items.push({ kind: "path", lines: [spots([ends[0]!, ends[2]!], scale)], ...line });
    } else {
      const turn = (move.degrees * Math.PI) / 180;
      items.push({ kind: "path", lines: [spots(sweep(centre, distance(centre, p), heading(centre, p), turn, Math.max(8, Math.ceil(Math.abs(turn) * 24))), scale)], ...line });
    }
  }
  if (move.by === "rotate" && from[0] && to[0]) items.push({ kind: "path", lines: [spots([from[0], centre, to[0]], scale)], ...line });
  items.push({ kind: "path", lines: [[-4, 4], [4, 4]].map(([dx, dy]) => [[spot(centre, scale)[0] - dx!, spot(centre, scale)[1] - dy!], [spot(centre, scale)[0] + dx!, spot(centre, scale)[1] + dy!]]), stroke: PALETTE.red, strokeWidth: 1.6 });
  return items;
}

// ------------------------------------------------------------------ labels

export interface DrawnLabel {
  id: string;
  part: string;
  text: string;
  /** The middle of the writing. */
  x: number;
  y: number;
  size: number;
  color: string;
  isItalic: boolean;
}

/** The way that is clear of the lines at each point, so that its name doesn't lie on one. */
export function clearWays(parts: Pick<Parts, "objects">, resolved: Resolved): Map<string, Pt> {
  const pulls = new Map<string, Pt>();
  const pull = (id: string, to: Pt | null) => {
    const from = placeOf(resolved.get, id);
    if (!from || !to || distance(from, to) < 1e-9) return;
    pulls.set(id, plus(pulls.get(id) ?? [0, 0], unit(minus(to, from))));
  };
  const place = (id: string) => placeOf(resolved.get, id);
  for (const object of parts.objects) {
    if (object.kind === "polygon") {
      object.points.forEach((id, i) => {
        pull(id, place(object.points[(i + 1) % object.points.length]!));
        pull(id, place(object.points.at(i - 1)!));
      });
    } else if (object.kind === "line" && object.course.by === "points") {
      pull(object.course.of[0], place(object.course.of[1]));
      pull(object.course.of[1], place(object.course.of[0]));
    } else if (object.kind === "arc" && object.form === "sector") {
      const [c, a, b] = object.of;
      pull(c, place(a));
      pull(c, place(b));
      pull(a, place(c));
      pull(b, place(c));
    }
  }
  return new Map(parts.objects.flatMap((object): [string, Pt][] => {
    if (object.kind !== "point") return [];
    const sum = pulls.get(object.id);
    // Between two sides that go opposite ways there is no way out, so the name goes to one side of them.
    if (!sum) return [[object.id, [Math.SQRT1_2, Math.SQRT1_2]]];
    if (size(sum) > 0.15) return [[object.id, times(unit(sum), -1)]];
    return [[object.id, [0, 1]]];
  }));
}

/** What is written beside an object: its name, and the measurements it was asked to show. */
export function labelsOf(object: DiagramObject, { scale, settings, parts, resolved }: Setting, ways: ReadonlyMap<string, Pt>): DrawnLabel[] {
  const shown = resolved.get(object.id);
  if (!shown || isModel(object)) return [];
  const found: DrawnLabel[] = [];
  const write = (part: string, text: string, place: Pt, { color = PALETTE.ink as string, isItalic = false, fontSize = 13 } = {}) => {
    const label = object.labels[part];
    const [x, y] = spot(place, scale);
    if (text) found.push({ id: object.id, part, text: signed(text), x: x + (label?.dx ?? 0), y: y + (label?.dy ?? 0), size: fontSize, color, isItalic });
  };
  const away = (from: Pt, way: Pt, pixels: number): Pt => plus(from, times(unit(way), pixels / scale));

  if (settings.hasNames && object.name && shown.kind === "point") write("name", object.name, away(shown.at, ways.get(object.id) ?? [1, 1], object.kind === "point" && object.isDot ? 14 : 12), { isItalic: true, fontSize: 15 });
  else if (settings.hasNames && object.name && object.kind !== "text") {
    const middle_ = labelPlace(shown, "name", scale);
    if (middle_) write("name", object.name, middle_, { isItalic: true, fontSize: 15 });
  }
  if (settings.hasNames && object.kind === "image") {
    const corners = cornersOf(shown);
    const c = corners.length > 2 ? times(corners.reduce(plus, [0, 0]), 1 / corners.length) : null;
    // A corner that something is built on is a point, with its own name beside it.
    const isPoint = (n: number) => parts.objects.some((o) => o.kind === "point" && o.at.by === "corner" && o.at.of === object.id && o.at.n === n);
    imageNames(parts, object).forEach((name, i) => {
      if (corners[i] && !isPoint(i)) write(`corner:${i}`, name, away(corners[i], c ? minus(corners[i], c) : [1, 1], 13), { isItalic: true, fontSize: 15, color: inkOf(styleOf(object).color) });
    });
  }
  const wanted = Object.entries(object.labels).filter(([part, label]) => (label.hasValue || label.text !== "") && part !== "name" && !part.startsWith("corner:"));
  if (wanted.length === 0) return found;
  const measures = measuresOf(parts, resolved, object.id);
  for (const [part, label] of wanted) {
    const measure = measures.find((m) => m.part === part);
    const place = labelPlace(shown, part, scale);
    if (place) write(part, labelText(label, measure && (measure.latex ? plainOf(measure.latex) : valueText(measure, settings)), part), place, { isItalic: !label.hasValue && /^[a-zA-Zα-ω]$/.test(signed(label.text)) });
  }
  return found;
}

const CALLED: Record<string, string> = { area: "Area", perimeter: "Perimeter", "shaded-area": "Shaded", circumference: "C" };
function labelText(label: Label, value: string | undefined, part: string): string {
  if (!label.hasValue || value === undefined) return label.text;
  return label.text ? `${label.text} = ${value}` : CALLED[part] ? `${CALLED[part]} ${value}` : value;
}
/** The LaTeX of a pair of coordinates or an equation, without its commands. */
const plainOf = (latex: string): string =>
  latex.replace(/\\begin\{pmatrix\}(.*?)\\\\(.*?)\\end\{pmatrix\}/g, "($1, $2)").replace(/-?\\frac\{([^{}]*)\}\{([^{}]*)\}/g, (all, a: string, b: string) => `${all.startsWith("-") ? "-" : ""}${a}/${b}`).replace(/\\text\{([^{}]*)\}/g, "$1").replace(/\\sqrt\{([^{}]*)\}/g, "√$1").replace(/,\\;/g, ", ").replace(/\\pi/g, "π").replace(/\\[a-z]+|[{}]/g, "").replace(/-/g, "−").replace(/([=+])/g, " $1 ").replace(/([\dxy²)])−/g, "$1 − ");

/** Where the label of one part of an object goes, until it is moved. */
function labelPlace(shown: Shown, part: string, scale: number): Pt | null {
  const [name, n] = [part.split(":")[0]!, Number(part.split(":")[1] ?? 0)];
  const beside = ([a, b]: readonly [Pt, Pt], inside: Pt | null, pixels = 14): Pt => {
    const m = middle(a, b);
    const out = quarter(unit(minus(b, a)));
    const isIn = inside ? out[0] * (inside[0] - m[0]) + out[1] * (inside[1] - m[1]) > 0 : out[1] < 0;
    // Writing is wider than it is tall, so it needs more room beside an upright line.
    const room = pixels + Math.abs(out[0]) * 8;
    return plus(m, times(out, ((isIn ? -1 : 1) * room) / scale));
  };
  switch (shown.kind) {
    case "point": return plus(shown.at, [0, -18 / scale]);
    case "line": return name === "equation" || name === "gradient" || name === "direction" || name === "components" ? beside([shown.a, along(shown.a, shown.b, shown.extent === "segment" || shown.extent === "vector" ? 1 : 1.6)], null, name === "gradient" ? 30 : 18) : beside([shown.a, shown.b], null);
    case "polygon": {
      const { points } = shown;
      const c = centroid(points);
      const side = sidesOf(shown)[n];
      if (name === "side" && side) return beside(side, plus(middle(...side), times(quarter(minus(side[1], side[0])), signedArea(points) >= 0 ? 0.01 : -0.01)));
      if (name === "angle" && points[n]) return anglePlace(cornerAngle(points, n), scale, cornerRoom(points, n, scale));
      if (name === "height" && points[n]) return middle(points[n], c);
      if (name === "diagonal") return points[n + 2] ? middle(points[n]!, points[n + 2]!) : null;
      return plus(c, [0, ({ area: 0, perimeter: -18, centroid: -36 }[name] ?? 0) / scale]);
    }
    case "circle": case "ellipse": {
      const r = shown.kind === "circle" ? shown.r : shown.ry;
      if (name === "radius" || name === "rx") return plus(shown.c, [(shown.kind === "circle" ? shown.r : shown.rx) / 2, 11 / scale]);
      if (name === "diameter" || name === "ry") return plus(shown.c, [0, -14 / scale]);
      if (name === "area") return plus(shown.c, [0, -r / 2]);
      return plus(shown.c, [0, r + 14 / scale]);
    }
    case "arc": {
      const mid = shown.from + shown.by / 2;
      if (name === "angle") return anglePlace({ v: shown.c, from: shown.from, by: shown.by }, scale, 20);
      if (name === "area") return polar(shown.c, shown.r * (shown.form === "segment" ? 0.85 : 0.6), mid);
      if (name === "radius") return plus(polar(shown.c, shown.r / 2, shown.from), [0, -13 / scale]);
      return polar(shown.c, shown.r + 18 / scale, mid);
    }
    case "angle": return anglePlace(shown, scale, 24);
    case "area": return shown.pieces.length === 0 ? null : largest(shown.pieces);
    case "cells": return largest(shown.cells.flat());
    default: return null;
  }
}
const largest = (pieces: Pieces): Pt => centroid(pieces.toSorted((a, b) => areaOf(b) - areaOf(a))[0]!);
function anglePlace({ v, from, by }: ShownAngle, scale: number, radius: number): Pt {
  // Beside a sharp corner there is less room, so the number goes further out.
  const out = radius + 13 + Math.max(0, 0.9 - by) * 22;
  return polar(v, out / scale, from + by / 2);
}

export const labelItem = ({ x, y, text, size: fontSize, color, isItalic }: DrawnLabel): SceneItem => ({ kind: "text", x, y: y + fontSize * 0.35, text, size: fontSize, color, anchor: "middle", italic: isItalic, halo: true });

// ----------------------------------------------------------- grid and axes

/** How many units there are between the darker lines, so that they stay about as far apart at any zoom. */
export function gridStep(scale: number): { major: number; minor: number } {
  const rough = 64 / scale;
  const power = 10 ** Math.floor(Math.log10(rough));
  const lead = [1, 2, 5, 10].find((m) => m * power >= rough * 0.62)!;
  const major = Number((lead * power).toPrecision(6));
  return { major, minor: lead === 2 ? major / 4 : major / 5 };
}

/** Lines and numbers behind the drawing, for the part of the plane in view. In pixels from the origin, as everything else. */
export function drawGrid({ left, right, bottom, top }: Box, scale: number, { hasGrid, hasAxes }: Pick<DiagramSettings, "hasGrid" | "hasAxes">): SceneItem[] {
  const { major, minor } = gridStep(scale);
  const items: SceneItem[] = [];
  const rules = (step: number, skips: number | null) => {
    const lines: Spot[][] = [];
    const isSkipped = (v: number) => skips !== null && Math.abs(v / skips - Math.round(v / skips)) < 1e-6;
    for (let i = Math.ceil(left / step); i * step <= right; i += 1) if (!isSkipped(i * step)) lines.push(spots([[i * step, bottom], [i * step, top]], scale));
    for (let i = Math.ceil(bottom / step); i * step <= top; i += 1) if (!isSkipped(i * step)) lines.push(spots([[left, i * step], [right, i * step]], scale));
    return lines;
  };
  if (hasGrid) {
    items.push({ kind: "path", lines: rules(minor, major), stroke: PALETTE.gridMinor, strokeWidth: 1 });
    items.push({ kind: "path", lines: rules(major, null), stroke: PALETTE.gridMajor, strokeWidth: 1 });
  }
  if (!hasAxes) return items;
  // An axis that is out of view is drawn along the edge it is beyond.
  const pad = 1 / scale;
  const [ax, ay] = [Math.min(right - pad, Math.max(left + pad, 0)), Math.min(top - pad, Math.max(bottom + pad, 0))];
  items.push({ kind: "path", lines: [spots([[ax, bottom], [ax, top]], scale), spots([[left, ay], [right, ay]], scale)], stroke: PALETTE.axis, strokeWidth: 1.2 });
  const [isLow, isLeft] = [(ay - bottom) * scale < 20, (ax - left) * scale < 30];
  const text = (v: number) => String(Number(v.toPrecision(8))).replace("-", "−");
  for (let i = Math.ceil(left / major); i * major <= right; i += 1) if (i !== 0) items.push({ kind: "text", x: i * major * scale, y: -ay * scale + (isLow ? -6 : 14), text: text(i * major), size: 11, color: PALETTE.muted, anchor: "middle", halo: true });
  for (let i = Math.ceil(bottom / major); i * major <= top; i += 1) if (i !== 0) items.push({ kind: "text", x: ax * scale + (isLeft ? 6 : -6), y: -i * major * scale + 4, text: text(i * major), size: 11, color: PALETTE.muted, anchor: isLeft ? "start" : "end", halo: true });
  if (!isLow && !isLeft) items.push({ kind: "text", x: ax * scale - 6, y: -ay * scale + 14, text: "0", size: 11, color: PALETTE.muted, anchor: "end", halo: true });
  if ((right - ax) * scale > 40 && (top - ay) * scale > 40) {
    items.push({ kind: "text", x: right * scale - 10, y: -ay * scale - 7, text: "x", size: 14, color: PALETTE.axis, anchor: "end", italic: true, halo: true });
    items.push({ kind: "text", x: ax * scale + 8, y: -top * scale + 15, text: "y", size: 14, color: PALETTE.axis, anchor: "start", italic: true, halo: true });
  }
  return items;
}

/** The part of the plane that a view shows. */
export function windowOf({ x, y, scale }: Diagram["view"], width: number, height: number): Box {
  return { left: x - width / 2 / scale, right: x + width / 2 / scale, bottom: y - height / 2 / scale, top: y + height / 2 / scale };
}

/** Which object a side belongs to and where it is, for highlighting it. */
export function outlineOf(resolved: Resolved, ref: string, reach: Box): readonly (readonly Pt[])[] {
  const n = sideIn(ref);
  const shown = resolved.get(idIn(ref));
  if (!shown) return [];
  if (n !== null) {
    const side = sidesOf(shown)[n];
    return side ? [side] : [];
  }
  switch (shown.kind) {
    case "line": return [drawnEnds(shown, reach)];
    case "polygon": return [[...shown.points, shown.points[0]!]];
    case "circle": return [closed(ring(shown.c, shown.r, shown.r, 0, 120))];
    case "ellipse": return [closed(ring(shown.c, shown.rx, shown.ry, shown.tilt, 120))];
    case "arc": {
      const path = sweep(shown.c, shown.r, shown.from, shown.by, 90);
      return [shown.form === "arc" ? path : closed(shown.form === "sector" ? [shown.c, ...path] : path)];
    }
    case "path": return [shown.dots.map(([x, y]): Pt => [x, y])];
    default: return [];
  }
}
const closed = (points: readonly Pt[]): Pt[] => [...points, points[0]!];
