import { areaOf, areaOfPieces, around, centroid, degrees, distance, foot, heading, insideAngles, isSimple, middle, minus, positive, roundEllipse, size, TURN, type Pt } from "./geometry";
import { findIn, imageNames } from "./describe";
import { pointMoved, withAngle, withEllipse, withLength, withRadius, withScale } from "./edit";
import { isModel, sideRef, type DiagramObject, type DiagramSettings, type Parts } from "./model";
import { placeOf, resolve, sidesOf, type Resolved, type Shown } from "./resolve";
import { modelMeasures } from "./models";
import { cleanNumber, closedForm, rounded, tidyNumber } from "./numbers";

type Quantity = "length" | "area" | "angle" | "number";

/** One thing that can be read off an object. It is worked out from the object each time, and never kept. */
export interface Measure {
  /** Which part of the object it is about, such as "side:0". Its label on the drawing has the same key. */
  part: string;
  /** In words or letters: "AB", "∠ABC", "Area". */
  name: string;
  /** A letter or letters to call it by in a calculation. */
  symbol: string;
  value: number;
  of: Quantity;
  /** What it is exactly, when that isn't a plain number: a number of times π. */
  isTimesPi?: boolean;
  /** Written instead of the value: a pair of coordinates, or the equation of a line. */
  latex?: string;
  /** Left out of the short list. */
  isExtra?: boolean;
  /** Changes the object until this has another value. Null if it can't. */
  set?(parts: Parts, value: number): Parts | null;
}

const UPRIGHT = 1e-9;

/** Everything that can be measured on an object. */
export function measuresOf(parts: Parts, resolved: Resolved, id: string): Measure[] {
  const object = findIn(parts, id);
  const shown = resolved.get(id);
  if (!object || !shown) return [];
  if (isModel(object)) return modelMeasures(object);
  const nameOf = (point: string) => findIn(parts, point)?.name ?? "";
  switch (object.kind) {
    case "point": return shown.kind === "point" ? pointMeasures(object, shown.at) : [];
    case "line": {
      const ends = object.course.by === "points" ? object.course.of.map(nameOf).join("") : "";
      return lineMeasures(id, shown, ends, object.extent, object.course.by === "points");
    }
    case "polygon": return shown.kind === "polygon" ? polygonMeasures(id, shown.points, object.points.map(nameOf), object.points) : [];
    case "circle": case "ellipse": case "arc": return roundMeasures(id, shown, object.kind === "arc" ? object.of : null);
    case "angle": {
      if (shown.kind !== "angle") return [];
      const { of, isReflex } = object;
      return [{ part: "angle", name: `∠${of.map(nameOf).join("")}`, symbol: "\\theta", value: degrees(shown.by), of: "angle", set: isReflex ? (p, v) => (v > 180 ? withAngle(p, of, v) : null) : (p, v) => (v < 180 ? withAngle(p, of, v) : null) }];
    }
    case "region": return shown.kind === "area" ? [{ part: "area", name: "Area", symbol: "A", value: areaOfPieces(shown.pieces), of: "area" }] : [];
    case "partition": {
      if (shown.kind !== "cells") return [];
      const areas = shown.cells.map(areaOfPieces);
      const whole = areas.reduce((sum, a) => sum + a, 0);
      const shaded = areas.reduce((sum, a, i) => sum + (object.shaded.includes(i) ? a : 0), 0);
      return [
        { part: "parts", name: "Parts", symbol: "n", value: areas.length, of: "number" },
        { part: "shaded", name: "Shaded", symbol: "p", value: shaded / whole, of: "number" },
        { part: "shaded-area", name: "Shaded area", symbol: "A", value: shaded, of: "area", isExtra: true },
        { part: "area", name: "Whole area", symbol: "W", value: whole, of: "area", isExtra: true },
      ];
    }
    case "image": {
      if (shown.kind === "polygon") {
        const corners = imageNames(parts, object);
        return polygonMeasures(id, shown.points, corners, null);
      }
      if (shown.kind === "point") return pointMeasures(null, shown.at);
      if (shown.kind === "line") return lineMeasures(id, shown, imageNames(parts, object).join(""), shown.extent, false);
      return roundMeasures(id, shown, null).map((m) => ({ ...m, set: undefined }));
    }
    default: return [];
  }
}

const coordinates = ([x, y]: Pt) => `(${tidyNumber(x)},\\;${tidyNumber(y)})`;

function pointMeasures(object: DiagramObject | null, at: Pt): Measure[] {
  const isFree = object?.kind === "point" && object.at.by === "free";
  const move = (to: (value: number) => Pt) => (isFree ? (parts: Parts, value: number) => pointMoved(parts, object.id, to(value)) : undefined);
  return [
    { part: "coordinates", name: "Position", symbol: "P", value: 0, of: "number", latex: coordinates(at) },
    { part: "x", name: "x", symbol: "x", value: at[0], of: "number", set: move((x) => [x, at[1]]) },
    { part: "y", name: "y", symbol: "y", value: at[1], of: "number", set: move((y) => [at[0], y]) },
  ];
}

function lineMeasures(id: string, shown: Shown, name: string, extent: string, isBetweenPoints: boolean): Measure[] {
  if (shown.kind !== "line") return [];
  const way = minus(shown.b, shown.a);
  const slope = Math.abs(way[0]) < UPRIGHT * size(way) ? null : way[1] / way[0];
  const turn = positive(heading(shown.a, shown.b));
  const isLong = extent === "segment" || extent === "vector";
  const found: Measure[] = [];
  if (isLong) found.push({ part: "length", name: extent === "vector" ? "Magnitude" : name || "Length", symbol: name && name.length > 1 ? name : "d", value: size(way), of: "length", set: isBetweenPoints ? (parts, value) => withLength(parts, id, value) : undefined });
  if (extent === "vector") {
    found.push({ part: "components", name: "Components", symbol: "v", value: 0, of: "number", latex: `\\begin{pmatrix}${tidyNumber(way[0])}\\\\${tidyNumber(way[1])}\\end{pmatrix}` });
    found.push({ part: "direction", name: "Direction", symbol: "\\theta", value: degrees(turn), of: "angle" });
  }
  found.push({ part: "gradient", name: "Gradient", symbol: "m", value: slope ?? Infinity, of: "number", isExtra: extent === "vector", ...(slope === null ? { latex: "\\text{none (vertical)}" } : {}) });
  found.push({ part: "equation", name: "Equation", symbol: "y", value: 0, of: "number", latex: lineEquation(shown.a, shown.b), isExtra: isLong });
  if (extent !== "vector") found.push({ part: "direction", name: "Angle to the x-axis", symbol: "\\theta", value: degrees(turn) % 180, of: "angle", isExtra: true });
  if (isLong) found.push({ part: "midpoint", name: "Midpoint", symbol: "M", value: 0, of: "number", latex: coordinates(middle(shown.a, shown.b)), isExtra: true });
  return found;
}

/** The equation of the line through two places, solved for y where that can be done. */
export function lineEquation(a: Pt, b: Pt): string {
  const way = minus(b, a);
  if (Math.abs(way[0]) < UPRIGHT * size(way)) return `x=${tidyNumber(a[0])}`;
  const m = way[1] / way[0];
  const c = a[1] - m * a[0];
  const isLevel = Math.abs(m) < UPRIGHT;
  const slope = isLevel ? "" : Math.abs(m - 1) < UPRIGHT ? "x" : Math.abs(m + 1) < UPRIGHT ? "-x" : `${tidyNumber(m)}x`;
  const up = tidyNumber(c);
  if (up === "0") return `y=${slope || "0"}`;
  return `y=${slope}${slope && !up.startsWith("-") ? "+" : ""}${up}`;
}

function polygonMeasures(id: string, points: readonly Pt[], names: readonly string[], ids: readonly string[] | null): Measure[] {
  const n = points.length;
  const at = (i: number) => (i + n) % n;
  const whole = areaOf(points);
  const isNamed = names.every(Boolean);
  const isPlain = isSimple(points);
  const found: Measure[] = sidesOf({ kind: "polygon", points }).map(([a, b], i) => {
    const name = isNamed ? `${names[i]}${names[at(i + 1)]}` : `Side ${i + 1}`;
    return { part: `side:${i}`, name, symbol: isNamed ? name : `s_${i + 1}`, value: distance(a, b), of: "length", set: ids ? (parts, value) => withLength(parts, sideRef(id, i), value) : undefined };
  });
  // Where sides cross there is no one inside to measure.
  if (isPlain) {
    insideAngles(points).forEach((angle, i) => {
      const three = [at(i - 1), i, at(i + 1)] as const;
      const name = isNamed ? three.map((k) => names[k]).join("") : `${i + 1}`;
      found.push({ part: `angle:${i}`, name: `∠${name}`, symbol: isNamed ? `\\angle ${name}` : `\\theta_${i + 1}`, value: degrees(angle), of: "angle", set: ids ? (parts, value) => (value > 180 === angle > Math.PI ? withAngle(parts, [ids[three[0]]!, ids[i]!, ids[three[2]]!], value) : null) : undefined });
    });
    found.push({ part: "area", name: "Area", symbol: "A", value: whole, of: "area", set: ids ? (parts, value) => withScale(parts, id, Math.sqrt(value / whole)) : undefined });
  }
  const round = around(points);
  found.push({ part: "perimeter", name: "Perimeter", symbol: "P", value: round, of: "length", set: ids ? (parts, value) => withScale(parts, id, value / round) : undefined });
  if (n === 3) {
    points.forEach((p, i) => {
      const [a, b] = [points[at(i + 1)]!, points[at(i + 2)]!];
      const from = isNamed ? names[i]! : `corner ${i + 1}`;
      found.push({ part: `height:${i}`, name: `Height from ${from}`, symbol: "h", value: distance(p, foot(p, a, b)), of: "length", isExtra: true });
      found.push({ part: `median:${i}`, name: `Median from ${from}`, symbol: "m", value: distance(p, middle(a, b)), of: "length", isExtra: true });
    });
  } else if (n === 4) {
    [0, 1].forEach((i) => found.push({ part: `diagonal:${i}`, name: isNamed ? `Diagonal ${names[i]}${names[i + 2]}` : `Diagonal ${i + 1}`, symbol: isNamed ? `${names[i]}${names[i + 2]}` : `d_${i + 1}`, value: distance(points[i]!, points[i + 2]!), of: "length", isExtra: true }));
  }
  if (isPlain) found.push({ part: "angle-sum", name: "Sum of angles", symbol: "S", value: (n - 2) * 180, of: "angle", isExtra: true });
  found.push({ part: "centroid", name: "Centroid", symbol: "G", value: 0, of: "number", latex: coordinates(centroid(points)), isExtra: true });
  return found;
}

function roundMeasures(id: string, shown: Shown, arms: readonly [string, string, string] | null): Measure[] {
  if (shown.kind === "circle") {
    const { r, c } = shown;
    return [
      { part: "radius", name: "Radius", symbol: "r", value: r, of: "length", set: (parts, value) => withRadius(parts, id, value) },
      { part: "diameter", name: "Diameter", symbol: "d", value: 2 * r, of: "length", set: (parts, value) => withRadius(parts, id, value / 2) },
      { part: "circumference", name: "Circumference", symbol: "C", value: TURN * r, of: "length", isTimesPi: true, set: (parts, value) => withRadius(parts, id, value / TURN) },
      { part: "area", name: "Area", symbol: "A", value: Math.PI * r * r, of: "area", isTimesPi: true, set: (parts, value) => withRadius(parts, id, Math.sqrt(value / Math.PI)) },
      { part: "centre", name: "Centre", symbol: "O", value: 0, of: "number", latex: coordinates(c), isExtra: true },
      { part: "equation", name: "Equation", symbol: "y", value: 0, of: "number", latex: circleEquation(c, r), isExtra: true },
    ];
  }
  if (shown.kind === "ellipse") {
    const { rx, ry } = shown;
    return [
      { part: "rx", name: "Half-width", symbol: "a", value: rx, of: "length", set: (parts, value) => withEllipse(parts, id, { rx: value }) },
      { part: "ry", name: "Half-height", symbol: "b", value: ry, of: "length", set: (parts, value) => withEllipse(parts, id, { ry: value }) },
      { part: "area", name: "Area", symbol: "A", value: Math.PI * rx * ry, of: "area", isTimesPi: true },
      { part: "circumference", name: "Circumference", symbol: "C", value: roundEllipse(rx, ry), of: "length" },
    ];
  }
  if (shown.kind !== "arc") return [];
  const { r, by, form } = shown;
  const sector = (r * r * by) / 2;
  return [
    { part: "radius", name: "Radius", symbol: "r", value: r, of: "length", set: arms ? (parts, value) => scaledArc(parts, arms, value / r) : undefined },
    { part: "angle", name: "Angle", symbol: "\\theta", value: degrees(by), of: "angle", set: arms ? (parts, value) => (value > 180 === by > Math.PI ? withAngle(parts, [arms[1], arms[0], arms[2]], value) : null) : undefined },
    { part: "length", name: "Arc length", symbol: "s", value: r * by, of: "length", isTimesPi: true },
    ...(form === "sector" ? [{ part: "area", name: "Area", symbol: "A", value: sector, of: "area", isTimesPi: true } as const] : []),
    ...(form === "segment" ? [{ part: "area", name: "Area", symbol: "A", value: sector - (r * r * Math.sin(by)) / 2, of: "area" } as const] : []),
    { part: "chord", name: "Chord", symbol: "c", value: 2 * r * Math.sin(by / 2), of: "length", isExtra: form !== "segment" },
  ];
}

/** Moves the start of an arc in or out. Its end only sets how far round it goes. */
function scaledArc(parts: Parts, arms: readonly [string, string, string], factor: number): Parts | null {
  if (!(factor > 0)) return null;
  const { get } = resolve(parts.objects);
  const [c, start, end] = arms.map((id) => placeOf(get, id));
  if (!c || !start || !end) return null;
  const out = (p: Pt): Pt => [c[0] + (p[0] - c[0]) * factor, c[1] + (p[1] - c[1]) * factor];
  const next = pointMoved(parts, arms[1], out(start));
  return next && (pointMoved(next, arms[2], out(end)) ?? next);
}

export function circleEquation([a, b]: Pt, r: number): string {
  const part = (letter: string, by: number) => {
    const text = tidyNumber(Math.abs(by));
    return text === "0" ? `${letter}^2` : `(${letter}${by > 0 ? "-" : "+"}${text})^2`;
  };
  return `${part("x", a)}+${part("y", b)}=${closedForm(r * r) ?? tidyNumber(r * r)}`;
}

// ------------------------------------------------------------ in words

/** What kind of triangle or quadrilateral it happens to be at the moment. */
export function describe(points: readonly Pt[]): string {
  const sides = sidesOf({ kind: "polygon", points }).map(([a, b]) => distance(a, b));
  const angles = insideAngles(points).map(degrees);
  const reach = Math.max(...sides);
  const isEven = (a: number, b: number) => Math.abs(a - b) < reach * 1e-6;
  const isRight = (angle: number) => Math.abs(angle - 90) < 1e-4;
  if (points.length === 3) {
    const equal = [isEven(sides[0]!, sides[1]!), isEven(sides[1]!, sides[2]!), isEven(sides[2]!, sides[0]!)].filter(Boolean).length;
    if (equal >= 2) return "Equilateral";
    const corner = angles.some(isRight) ? "right-angled" : angles.some((angle) => angle > 90) ? "obtuse" : "acute";
    const text = `${corner} ${equal === 1 ? "isosceles" : "scalene"}`;
    return text[0]!.toUpperCase() + text.slice(1);
  }
  if (points.length === 4 && isSimple(points)) {
    const isParallel = [0, 1].map((i) => {
      const [p, q] = [minus(points[i + 1]!, points[i]!), minus(points[(i + 3) % 4]!, points[i + 2]!)];
      return Math.abs(p[0] * q[1] - p[1] * q[0]) < reach * reach * 1e-6;
    });
    const isSquareCornered = angles.every(isRight);
    const isEvenSided = sides.every((s) => isEven(s, sides[0]!));
    if (isSquareCornered) return isEvenSided ? "Square" : "Rectangle";
    if (isEvenSided) return "Rhombus";
    if (isParallel[0] && isParallel[1]) return "Parallelogram";
    if (isParallel[0] || isParallel[1]) return "Trapezium";
    if ((isEven(sides[0]!, sides[1]!) && isEven(sides[2]!, sides[3]!)) || (isEven(sides[1]!, sides[2]!) && isEven(sides[3]!, sides[0]!))) return "Kite";
    return "Quadrilateral";
  }
  const isRegular = sides.every((s) => isEven(s, sides[0]!)) && angles.every((a) => Math.abs(a - angles[0]!) < 1e-4);
  return isRegular ? "Regular" : angles.some((a) => a > 180 + 1e-6) ? "Concave" : "Irregular";
}

export function angleKind(size: number): string {
  if (Math.abs(size - 90) < 1e-4) return "Right angle";
  if (Math.abs(size - 180) < 1e-4) return "Straight angle";
  return size < 90 ? "Acute" : size < 180 ? "Obtuse" : "Reflex";
}

// -------------------------------------------------------------- as numbers

const unitText = (of: Quantity, { unit }: Pick<DiagramSettings, "unit">): string => (of === "angle" ? "°" : of === "number" || unit === "none" ? "" : ` ${unit}${of === "area" ? "²" : ""}`);

/** As it is written on the drawing: 5 cm, 36.9°. */
export function valueText(measure: Pick<Measure, "value" | "of">, settings: Pick<DiagramSettings, "unit" | "decimals">): string {
  const decimals = measure.of === "angle" ? Math.min(1, settings.decimals) : settings.decimals;
  return `${rounded(measure.value, decimals)}${unitText(measure.of, settings)}`;
}

/** As it is written in the panel, exactly where that is short: 3√2 ≈ 4.24. */
export function valueLatex(measure: Measure, settings: Pick<DiagramSettings, "unit" | "decimals">): string {
  if (measure.latex) return measure.latex;
  const { unit } = settings;
  const after = measure.of === "angle" ? "^{\\circ}" : measure.of === "number" || unit === "none" ? "" : `\\,\\mathrm{${unit}}${measure.of === "area" ? "^2" : ""}`;
  const short = Number(measure.value.toFixed(measure.of === "angle" ? Math.min(1, settings.decimals) : settings.decimals));
  if (Math.abs(short - measure.value) < 1e-8 * Math.max(1, Math.abs(measure.value))) return `${short}${after}`;
  const exact = measure.of === "angle" ? null : closedForm(measure.value, measure.isTimesPi);
  return exact ? `${exact}\\approx ${short}${after}` : `\\approx ${short}${after}`;
}

/** The value as the maths engine should be given it: exactly where it can be. */
export function engineLatex(measure: Pick<Measure, "value" | "of" | "isTimesPi">): string {
  const value = cleanNumber(measure.value);
  if (measure.of === "angle") return `${value}`;
  const exact = closedForm(measure.value, measure.isTimesPi);
  return exact ?? `${value}`;
}

/** Changes one measurement to a value, on whatever object it belongs to. */
export function measureSet(parts: Parts, id: string, part: string, value: number): Parts | null {
  const measure = measuresOf(parts, resolve(parts.objects), id).find((m) => m.part === part);
  return measure?.set?.(parts, value) ?? null;
}
