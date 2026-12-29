import { EVEN_WITHIN, LEVEL_WITHIN, boxFrom, cornersOfBox, leaningThrough, offSides, onLeaning, straightSides } from "@/lib/sketch/closed";
import { SMALLEST } from "@/lib/sketch/reconstruct";
import { apart, lengthOf, prepare, resampled, sizeOf, smoothed, type Prepared, type Stroke } from "@/lib/sketch/stroke";
import { TURN, along, awayFromSegment, degrees, distance, heading, insideAngles, isSimple, middle, minus, plus, polar, positive, quarter, radians, rotated, share, signedArea, times, unit, type Pt } from "./geometry";
import { Draft } from "./edit";
import type { ObjectOf, Parts } from "./model";
import { placeOf, resolve } from "./resolve";

/**
 * What a rough drawing is of. The likeliest reading comes first, and it takes
 * nothing for granted that the hand didn't show: a triangle that is nearly
 * right-angled stays as it was drawn, and being made exactly so is only offered.
 */
export type Reading =
  | { kind: "line"; a: Pt; b: Pt; extent: "segment" | "line" | "vector" }
  | { kind: "path"; points: Pt[] }
  | { kind: "polygon"; points: Pt[]; shape?: "rectangle" | "square" | "regular" }
  | { kind: "right-angled" | "isosceles"; points: Pt[]; corner: number }
  | { kind: "circle"; c: Pt; r: number }
  | { kind: "ellipse"; c: Pt; rx: number; ry: number; tilt: number }
  | { kind: "arc"; c: Pt; start: Pt; end: Pt };
export interface ReadingOption {
  name: string;
  reading: Reading;
}

const SIDED = ["Triangle", "Quadrilateral", "Pentagon", "Hexagon", "Heptagon", "Octagon"];
const pt = (dot: readonly number[]): Pt => [dot[0]!, dot[1]!];

/** Further from what it is taken for than this share of its size, a drawing is left alone. */
const WITHIN = 0.045;

/** Reads one stroke on the plane. `pixel` is how long one is there. Gives nothing for a drawing that isn't of any of these. */
export function readStroke(dots: readonly (readonly [number, number, number])[], pixel: number): ReadingOption[] {
  const raw: Stroke = dots.map(([x, y]) => [x, y]);
  const ready = prepare(raw, SMALLEST * pixel);
  if (!ready) return [];
  const arrow = ready.isClosed ? null : readArrow(raw);
  if (arrow) return [arrow, { name: "Segment", reading: { ...arrow.reading, extent: "segment" } as Reading }];
  return ready.isClosed ? readClosed(ready) : readOpen(ready);
}

// ------------------------------------------------------------- closed shapes

function readClosed({ dots, corners }: Prepared): ReadingOption[] {
  const outline = dots.slice(0, -1);
  const size = sizeOf(outline);
  const found: { off: number; options: ReadingOption[] }[] = [];

  const round = leaningThrough(outline);
  if (round && round.radii[1] > round.radii[0] * 0.12) {
    const off = Math.sqrt(outline.reduce((sum, dot) => sum + apart(dot, onLeaning(dot, round)) ** 2, 0) / outline.length) / size;
    const [long, short] = round.radii;
    const circle: ReadingOption = { name: "Circle", reading: { kind: "circle", c: round.center, r: Math.sqrt(long * short) } };
    const isLevel = Math.abs(Math.sin(radians(2 * round.tilt))) < Math.sin(radians(2 * LEVEL_WITHIN));
    const tilt = isLevel ? Math.round(round.tilt / 90) * 90 : round.tilt;
    const ellipse: ReadingOption = { name: "Ellipse", reading: { kind: "ellipse", c: round.center, ...(Math.abs(tilt) === 90 ? { rx: short, ry: long, tilt: 0 } : { rx: long, ry: short, tilt: radians(tilt) }) } };
    found.push({ off, options: short > long * 0.8 ? [circle, ellipse] : [ellipse, circle] });
  }
  const three = straightSides(outline, 3);
  if (three) found.push({ off: three.typical / size + 0.002, options: triangles(three.corners.map(pt)) });
  const four = straightSides(outline, 4);
  if (four && isSimple(four.corners)) found.push({ off: four.typical / size + 0.004, options: quadrilaterals(four.corners.map(pt)) });
  if (corners.length >= 5 && corners.length <= 12) {
    const points = sharpened(outline, corners);
    if (points) found.push({ off: offSides(outline, points).typical / size + 0.001 * points.length, options: many(points) });
  }
  const best = found.toSorted((a, b) => a.off - b.off)[0];
  return best && best.off < WITHIN ? best.options : [];
}

/** Corners put where the straight runs between them would meet, since a hand rounds them off. */
function sharpened(outline: Stroke, corners: readonly number[]): Pt[] | null {
  const n = outline.length;
  const sides = corners.map((from, i) => {
    const to = i + 1 < corners.length ? corners[i + 1]! : corners[0]! + n;
    const spare = Math.max(1, Math.round((to - from) * 0.16));
    return bestLine(Array.from({ length: Math.max(2, to - from - 2 * spare + 1) }, (_, k) => pt(outline[(from + spare + k) % n]!)));
  });
  const size = sizeOf(outline);
  const points = sides.map((side, i): Pt => {
    const before = sides[(i + sides.length - 1) % sides.length]!;
    const seen = pt(outline[corners[i]! % n]!);
    const turn = before.way[0] * side.way[1] - before.way[1] * side.way[0];
    if (Math.abs(turn) < 0.15) return seen;
    const away = minus(side.at, before.at);
    const at = plus(before.at, times(before.way, (away[0] * side.way[1] - away[1] * side.way[0]) / turn));
    return distance(at, seen) > size * 0.12 ? seen : at;
  });
  return isSimple(points) ? points : null;
}

/** The straight line nearest to some places, measured square to itself. */
function bestLine(points: readonly Pt[]): { at: Pt; way: Pt } {
  const at = times(points.reduce(plus, [0, 0]), 1 / points.length);
  let [xx, xy, yy] = [0, 0, 0];
  for (const p of points) {
    const [x, y] = minus(p, at);
    [xx, xy, yy] = [xx + x * x, xy + x * y, yy + y * y];
  }
  const angle = Math.atan2(2 * xy, xx - yy) / 2;
  return { at, way: [Math.cos(angle), Math.sin(angle)] };
}

function triangles(corners: Pt[]): ReadingOption[] {
  const points = straightened(corners);
  const options: ReadingOption[] = [{ name: "Triangle", reading: { kind: "polygon", points } }];
  const angles = insideAngles(points).map(degrees);
  const right = angles.findIndex((angle) => Math.abs(angle - 90) < 8);
  if (right >= 0) options.push({ name: "Right-angled", reading: { kind: "right-angled", points, corner: right } });
  const sides = points.map((p, i) => distance(p, points[(i + 1) % 3]!));
  const [low, high] = [Math.min(...sides), Math.max(...sides)];
  // The corner between the two sides that are nearest to equal.
  const apex = [0, 1, 2].toSorted((a, b) => Math.abs(sides[a]! - sides[(a + 2) % 3]!) - Math.abs(sides[b]! - sides[(b + 2) % 3]!))[0]!;
  if (low > high * (1 - EVEN_WITHIN)) options.push({ name: "Equilateral", reading: { kind: "polygon", points: evened(points), shape: "regular" } });
  if (Math.abs(sides[apex]! - sides[(apex + 2) % 3]!) < high * 0.12) options.push({ name: "Isosceles", reading: { kind: "isosceles", points, corner: apex } });
  return options;
}

function quadrilaterals(corners: Pt[]): ReadingOption[] {
  const plain: ReadingOption = { name: "Quadrilateral", reading: { kind: "polygon", points: straightened(corners) } };
  const box = boxFrom(corners);
  if (!box) return [plain];
  const level = Math.abs(box.tilt) < LEVEL_WITHIN ? { ...box, tilt: 0 } : box;
  const even = Math.sqrt(box.width * box.height);
  const rectangle: ReadingOption = { name: "Rectangle", reading: { kind: "polygon", points: cornersOfBox(level), shape: "rectangle" } };
  const square: ReadingOption = { name: "Square", reading: { kind: "polygon", points: cornersOfBox({ ...level, width: even, height: even }), shape: "square" } };
  const [low, high] = [Math.min(box.width, box.height), Math.max(box.width, box.height)];
  return low > high * 0.92 ? [square, rectangle, plain] : low > high * (1 - EVEN_WITHIN * 1.6) ? [rectangle, square, plain] : [rectangle, plain];
}

function many(points: Pt[]): ReadingOption[] {
  const name = SIDED[points.length - 3] ?? `${points.length}-sided shape`;
  const options: ReadingOption[] = [{ name, reading: { kind: "polygon", points } }];
  const sides = points.map((p, i) => distance(p, points[(i + 1) % points.length]!));
  if (Math.min(...sides) > Math.max(...sides) * 0.65) options.push({ name: `Regular ${name.toLowerCase()}`, reading: { kind: "polygon", points: evened(points), shape: "regular" } });
  return options;
}

/** The regular shape nearest to some corners. */
function evened(points: readonly Pt[]): Pt[] {
  const n = points.length;
  const c = times(points.reduce(plus, [0, 0]), 1 / n);
  const step = ((signedArea(points) < 0 ? -1 : 1) * TURN) / n;
  const first = times(points.reduce((sum, p, i) => plus(sum, rotated(minus(p, c), [0, 0], -step * i)), [0, 0] as Pt), 1 / n);
  const level = straightened([first, rotated(first, [0, 0], step)]);
  const turned = heading(first, rotated(first, [0, 0], step)) - heading(level[0]!, level[1]!);
  return points.map((_, i) => plus(c, rotated(first, [0, 0], step * i - turned)));
}

/** How far from level or upright a side can be, in degrees, and still have been meant to be. */
const LEANS = 4;
/** Makes level and upright what nearly is, which is a matter of a hand's wobble and not of what was drawn. */
function straightened(points: readonly Pt[], isOpen = points.length === 2): Pt[] {
  const next = points.map((p) => [...p] as [number, number]);
  const count = isOpen ? points.length - 1 : points.length;
  for (let i = 0; i < count; i += 1) {
    const [a, b] = [next[i]!, next[(i + 1) % next.length]!];
    const lean = degrees(heading(a, b));
    if (Math.abs(lean - Math.round(lean / 90) * 90) > LEANS) continue;
    const axis = Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1]) ? 1 : 0;
    a[axis] = b[axis] = (a[axis] + b[axis]) / 2;
  }
  return next;
}

// --------------------------------------------------------------- open strokes

function readOpen({ dots, corners }: Prepared): ReadingOption[] {
  const points = dots.map(pt);
  const [a, b] = [points[0]!, points.at(-1)!];
  const [size, long] = [sizeOf(dots), lengthOf(dots)];
  const off = Math.max(...points.map((p) => awayFromSegment(p, a, b)));
  if (off < size * 0.05) {
    const [from, to] = straightened([a, b]) as [Pt, Pt];
    return (["segment", "line", "vector"] as const).map((extent) => ({ name: { segment: "Segment", line: "Line", vector: "Arrow" }[extent], reading: { kind: "line", a: from, b: to, extent } }));
  }
  const marks = corners.filter((c) => c > 4 && c < dots.length - 5);
  if (marks.length > 0 && marks.length <= 8) {
    const path = [a, ...marks.map((i) => points[i]!), b];
    const strays = Math.max(...points.map((p) => Math.min(...path.slice(1).map((q, i) => awayFromSegment(p, path[i]!, q)))));
    if (strays < size * 0.05) {
      const options: ReadingOption[] = [{ name: path.length === 3 ? "Two sides" : "Joined segments", reading: { kind: "path", points: straightened(path, true) } }];
      // The ends of a shape can stop short of each other by more than a hand would leave by accident.
      if (path.length > 3 && distance(a, b) < long * 0.22) options.push({ name: SIDED[path.length - 4] ?? "Closed shape", reading: { kind: "polygon", points: straightened([...path.slice(1, -1), middle(a, b)]) } });
      return options;
    }
  }
  if (marks.length > 0) return [];
  const arc = arcThrough(points);
  return arc && arc.off < size * 0.03 ? [{ name: "Arc", reading: arc.reading }] : [];
}

/** The part of a circle that a stroke goes along. */
function arcThrough(points: readonly Pt[]): { reading: Reading; off: number } | null {
  const m = times(points.reduce(plus, [0, 0]), 1 / points.length);
  // x² + y² = 2hx + 2ky + d is linear in what is looked for.
  let [xx, xy, yy, xz, yz, zz] = [0, 0, 0, 0, 0, 0];
  for (const p of points) {
    const [x, y] = minus(p, m);
    const z = x * x + y * y;
    [xx, xy, yy, xz, yz, zz] = [xx + x * x, xy + x * y, yy + y * y, xz + x * z, yz + y * z, zz + z];
  }
  const by = xx * yy - xy * xy;
  if (Math.abs(by) < 1e-9 * (xx + yy) ** 2) return null;
  const [h, k] = [(xz * yy - yz * xy) / by / 2, (yz * xx - xz * xy) / by / 2];
  const r = Math.sqrt(zz / points.length + h * h + k * k);
  const c = plus(m, [h, k]);
  const off = Math.max(...points.map((p) => Math.abs(distance(p, c) - r)));
  const turned = points.slice(1).reduce((sum, p, i) => {
    const step = positive(heading(c, p) - heading(c, points[i]!));
    return sum + (step > Math.PI ? step - TURN : step);
  }, 0);
  if (Math.abs(turned) < radians(20) || Math.abs(turned) > radians(345)) return null;
  const [start, end] = [points[0]!, points.at(-1)!].map((p) => polar(c, r, heading(c, p))) as [Pt, Pt];
  return { off, reading: { kind: "arc", c, ...(turned > 0 ? { start, end } : { start: end, end: start }) } };
}

/** A straight stroke that ends with one or two short ones going back from its tip. */
function readArrow(raw: Stroke): ReadingOption | null {
  const dots = smoothed(resampled(raw, 100), 2).map(pt);
  if (dots.length < 100) return null;
  const a = dots[0]!;
  const b = dots.reduce((far, p) => (distance(p, a) > distance(far, a) ? p : far), a);
  const long = distance(a, b);
  // A head drawn as two strokes goes through the tip twice, and the shaft ends at the first.
  const tip = dots.findIndex((p) => distance(p, a) >= long * 0.97);
  const head = dots.slice(tip);
  if (tip < 45 || head.length < 8) return null;
  if (Math.max(...dots.slice(0, tip).map((p) => awayFromSegment(p, a, b))) > long * 0.05) return null;
  const isNear = head.every((p) => distance(p, b) < long * 0.45);
  // Going straight back along the shaft is a line drawn twice, not a head.
  const strays = Math.max(...head.map((p) => awayFromSegment(p, a, b)));
  const goesBack = head.some((p) => share(p, a, b) < 0.96);
  if (!isNear || !goesBack || strays < long * 0.04) return null;
  const [from, to] = straightened([a, b]) as [Pt, Pt];
  return { name: "Arrow", reading: { kind: "line", a: from, b: to, extent: "vector" } };
}

// ------------------------------------------------------- putting it on the page

export interface Placing {
  /** Closer than this to a point that is there already, a corner is that point. */
  near: number;
  /** Puts a corner on the grid if it is nearly there. */
  catches(p: Pt): Pt;
  style?: ObjectOf<"stroke">["style"];
}

/** Adds what a drawing was read as. Its ends join points they nearly touch. */
export function drawnAs(parts: Parts, reading: Reading, { near, catches, style }: Placing): { parts: Parts; ids: string[] } {
  const draft = new Draft(parts);
  const resolved = resolve(parts.objects);
  const known = parts.objects.flatMap((object) => (object.kind === "point" ? [{ id: object.id, at: placeOf(resolved.get, object.id) }] : []));
  const taken = new Set<string>();
  const joins = (p: Pt): string | null => {
    const close = known.filter((k) => k.at && !taken.has(k.id) && distance(k.at, p) < near).toSorted((k, l) => distance(k.at!, p) - distance(l.at!, p))[0];
    if (close) taken.add(close.id);
    return close?.id ?? null;
  };
  const corner = (p: Pt) => joins(p) ?? draft.point(catches(p));
  const isUpright = (points: readonly Pt[]) => points.every((p, i) => [0, 1].some((axis) => Math.abs(p[axis]! - points[(i + 1) % points.length]![axis]!) < near * 0.05));
  const dress = (id: string) => {
    if (style) draft.objects = draft.objects.map((object) => (object.id === id ? { ...object, style } : object));
    return id;
  };

  switch (reading.kind) {
    case "line": return { ids: [dress(draft.segment(corner(reading.a), corner(reading.b), reading.extent))], parts: draft.parts };
    case "path": {
      const points = reading.points.map(corner);
      const ids = points.slice(1).map((p, i) => dress(draft.segment(points[i]!, p)));
      return { ids, parts: draft.parts };
    }
    case "circle": {
      const centre = joins(reading.c) ?? draft.point(catches(reading.c), { isDot: true, ...(parts.objects.some((o) => o.name === "O") ? {} : { name: "O" }) });
      const at = placeOf(resolve(draft.objects).get, centre)!;
      const edge = catches([at[0] + reading.r, at[1]]);
      return { ids: [dress(draft.add({ kind: "circle", centre, radius: { by: "length", value: Math.max(near * 0.1, edge[0] - at[0]) } }))], parts: draft.parts };
    }
    case "ellipse": {
      const centre = draft.point(catches(reading.c), { name: "" });
      return { ids: [dress(draft.add({ kind: "ellipse", centre, rx: reading.rx, ry: reading.ry, tilt: reading.tilt }))], parts: draft.parts };
    }
    case "arc": {
      const centre = draft.point(catches(reading.c));
      const at = placeOf(resolve(draft.objects).get, centre)!;
      const start = draft.point(plus(at, minus(reading.start, reading.c)));
      return { ids: [dress(draft.add({ kind: "arc", form: "arc", of: [centre, start, draft.point(plus(at, minus(reading.end, reading.c)))] }))], parts: draft.parts };
    }
    case "polygon": {
      // Moving the corners of an exact shape one by one would spoil it, so it is moved as a whole.
      let points = reading.points;
      if (reading.shape === "rectangle" && isUpright(points)) {
        const [low, high] = [catches(points[0]!), catches(points[2]!)];
        points = [low, [high[0], low[1]], high, [low[0], high[1]]];
      } else if (reading.shape === "square" && isUpright(points)) {
        const low = catches(points[0]!);
        const long = Math.max(near * 0.2, catches([low[0] + points[1]![0] - points[0]![0], low[1]])[0] - low[0]);
        points = [low, [low[0] + long, low[1]], [low[0] + long, low[1] + long], [low[0], low[1] + long]];
      } else if (reading.shape) {
        const by = minus(catches(points[0]!), points[0]!);
        points = points.map((p) => plus(p, by));
      }
      const ids = reading.shape ? points.map((p) => draft.point(p)) : points.map(corner);
      return { ids: [dress(draft.polygon(ids, reading.shape))], parts: draft.parts };
    }
    case "right-angled": case "isosceles": {
      const points = [...reading.points];
      const n = reading.corner;
      const [next, last] = [(n + 1) % 3, (n + 2) % 3];
      const v = points[n]!;
      if (reading.kind === "right-angled") {
        // The shorter arm is turned about the right angle.
        const [still, turning] = distance(points[next]!, v) > distance(points[last]!, v) ? [next, last] : [last, next];
        const way = quarter(unit(minus(points[still]!, v)));
        const side = minus(points[turning]!, v);
        points[turning] = plus(v, times(way, Math.hypot(...side) * (way[0] * side[0] + way[1] * side[1] < 0 ? -1 : 1)));
      } else {
        const foot = middle(points[next]!, points[last]!);
        const base = [points[next]!, points[last]!] as const;
        points[n] = plus(foot, minus(v, along(base[0], base[1], share(v, ...base))));
      }
      const ids = points.map((p) => draft.point(p));
      const id = dress(draft.polygon(ids));
      if (reading.kind === "right-angled") {
        draft.bind({ kind: "angle", of: [ids[last]!, ids[n]!, ids[next]!], value: 90 });
        draft.change(id, "polygon", (o) => ({ ...o, labels: { ...o.labels, [`angle:${n}`]: { hasValue: false, text: "", dx: 0, dy: 0 } } }));
      } else draft.bind({ kind: "equal", of: [`${id}#${n}`, `${id}#${last}`] });
      return { ids: [id], parts: draft.parts };
    }
  }
}
