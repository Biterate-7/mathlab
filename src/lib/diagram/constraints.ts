import { TINY, TURN, cross, distance, dot, heading, minus, positive, quarter, radians, rotated, share, signedArea, size, times, unit, type Pt } from "./geometry";
import { boundBy, needs, type Constraint, type DiagramObject, type Parts } from "./model";
import { lineAt, placeOf, resolve, shownAt, type Resolved } from "./resolve";

/**
 * Keeps what has to stay true true. Each relation is a few numbers that are zero
 * while it holds, and the points it depends on are moved as little as possible
 * until they all are.
 */

/** The length a relation is about: a side's, a circle's radius, or an angle's size in radians. */
function lengthAt(resolved: Resolved, ref: string): number | null {
  const shown = shownAt(resolved.get, ref);
  if (shown?.kind === "line") return distance(shown.a, shown.b);
  if (shown?.kind === "circle" || shown?.kind === "arc") return shown.r;
  return shown?.kind === "angle" ? shown.by : null;
}

/** By how much a relation doesn't hold, in the units of the plane. Empty if one of its objects isn't there. */
function errorsOf(constraint: Constraint, resolved: Resolved, reach: number): number[] {
  const { get } = resolved;
  const wayOf = (ref: string): Pt | null => {
    const line = lineAt(get, ref);
    return line && unit(minus(line.b, line.a));
  };
  switch (constraint.kind) {
    case "shape": {
      const shown = get(constraint.of);
      if (shown?.kind !== "polygon") return [];
      const { points } = shown;
      if (constraint.shape === "regular") {
        const n = points.length;
        const turn = (signedArea(points) < 0 ? -1 : 1) * (TURN / n);
        return points.slice(0, n - 2).flatMap((a, i) => {
          const [b, c] = [points[i + 1]!, points[i + 2]!];
          return [...minus(minus(c, b), rotated(minus(b, a), [0, 0], turn))];
        });
      }
      if (points.length !== 4) return [];
      const [a, b, c, d] = points as [Pt, Pt, Pt, Pt];
      const [along, up] = [minus(b, a), minus(d, a)];
      const errors: number[] = [...minus(minus(c, b), minus(d, a))];
      if (constraint.shape === "rectangle" || constraint.shape === "square") errors.push(dot(unit(along), unit(up)) * reach);
      if (constraint.shape === "rhombus" || constraint.shape === "square") errors.push(size(along) - size(up));
      return errors;
    }
    case "equal": {
      const [one, other] = constraint.of.map((ref) => lengthAt(resolved, ref)) as [number | null, number | null];
      if (one === null || other === null) return [];
      return [(one - other) * (get(constraint.of[0])?.kind === "angle" ? reach : 1)];
    }
    case "parallel": case "perpendicular": {
      const [one, other] = constraint.of.map(wayOf) as [Pt | null, Pt | null];
      return one && other ? [(constraint.kind === "parallel" ? cross(one, other) : dot(one, other)) * reach] : [];
    }
    case "horizontal": case "vertical": {
      const way = wayOf(constraint.of);
      return way ? [way[constraint.kind === "horizontal" ? 1 : 0] * reach] : [];
    }
    case "length": case "radius": {
      const long = lengthAt(resolved, constraint.of);
      return long === null ? [] : [long - constraint.value];
    }
    case "angle": {
      const [a, v, b] = constraint.of.map((id) => placeOf(get, id));
      if (!a || !v || !b) return [];
      const turn = positive(heading(v, b) - heading(v, a));
      const wanted = radians(constraint.value > 180 ? 360 - constraint.value : constraint.value);
      return [((turn > Math.PI ? TURN - turn : turn) - wanted) * reach];
    }
  }
}

/** One number that can be changed: a coordinate, a radius, or how far along something a point is. */
interface Dial {
  id: string;
  /** By how much a change of one unit on the plane changes it. */
  gear: number;
  read(object: DiagramObject): number;
  turn(object: DiagramObject, value: number): DiagramObject;
}

function dialsOf(object: DiagramObject, resolved: Resolved): Dial[] {
  const { id } = object;
  if (object.isLocked) return [];
  if (object.kind === "circle" && object.radius.by === "length") {
    return [{ id, gear: 1, read: (o) => (o.kind === "circle" && o.radius.by === "length" ? o.radius.value : 0), turn: (o, value) => (o.kind === "circle" ? { ...o, radius: { by: "length", value: Math.max(TINY, value) } } : o) }];
  }
  if (object.kind !== "point") return [];
  if (object.at.by === "free") {
    return (["x", "y"] as const).map((axis): Dial => ({
      id, gear: 1,
      read: (o) => (o.kind === "point" && o.at.by === "free" ? o.at[axis] : 0),
      turn: (o, value) => (o.kind === "point" && o.at.by === "free" ? { ...o, at: { ...o.at, [axis]: value } } : o),
    }));
  }
  if (object.at.by !== "on") return [];
  const on = shownAt(resolved.get, object.at.of);
  const gear = on?.kind === "line" ? 1 / Math.max(TINY, distance(on.a, on.b)) : on?.kind === "circle" ? 1 / on.r : on?.kind === "arc" ? 1 / (on.r * on.by) : on?.kind === "ellipse" ? 1 / on.rx : 1;
  return [{
    id, gear,
    read: (o) => (o.kind === "point" && o.at.by === "on" ? o.at.t : 0),
    turn: (o, value) => (o.kind === "point" && o.at.by === "on" ? { ...o, at: { ...o.at, t: value } } : o),
  }];
}

/** Some objects with all that they stand on. */
function under(ids: Iterable<string>, byId: ReadonlyMap<string, DiagramObject>): Set<string> {
  const found = new Set<string>();
  const queue = [...ids];
  while (queue.length > 0) {
    const id = queue.pop()!;
    const object = byId.get(id);
    if (!object || found.has(id)) continue;
    found.add(id);
    queue.push(...needs(object));
  }
  return found;
}

interface Problem {
  /** Only the objects the relations depend on. */
  objects: DiagramObject[];
  constraints: Constraint[];
  dials: Dial[];
  /** About how large the figure is. */
  reach: number;
}

const TOLERANCE = 1e-9;
const holds = (errors: readonly number[], reach: number, slack = TOLERANCE) => errors.every((e) => Math.abs(e) <= reach * slack);

/** Turns some dials until every relation holds, by the smallest movement that does it. */
function solve({ objects, constraints, dials, reach }: Problem, weightOf: (dial: Dial) => number): DiagramObject[] | null {
  const used = dials.filter((dial) => weightOf(dial) > 0);
  if (used.length === 0) return null;
  const place = new Map(objects.map((object, i) => [object.id, i]));
  let now = objects;
  let resolved = resolve(now);
  const errorsIn = (r: Resolved) => constraints.flatMap((c) => errorsOf(c, r, reach));
  let errors = errorsIn(resolved);
  const count = errors.length;
  const turned = (from: DiagramObject[], changes: readonly number[]) => {
    const next = [...from];
    used.forEach((dial, k) => {
      const i = place.get(dial.id)!;
      next[i] = dial.turn(next[i]!, dial.read(next[i]!) + changes[k]! * dial.gear);
    });
    return next;
  };
  const worst = (list: readonly number[]) => Math.max(0, ...list.map(Math.abs));
  for (let round = 0; round < 40 && !holds(errors, reach); round += 1) {
    const h = reach * 1e-6;
    // By how much each error changes with each dial, looking both ways. Looking one way only would push things
    // a little off a level line that they should stay on.
    const slopes = used.map((_, k) => {
      const [up, down] = [h, -h].map((by) => errorsIn(resolve(turned(now, used.map((__, i) => (i === k ? by : 0))), resolved))) as [number[], number[]];
      return up.length === count && down.length === count ? up.map((e, i) => (e - down[i]!) / (2 * h)) : null;
    });
    if (slopes.some((s) => s === null)) return null;
    const weights = used.map((dial) => weightOf(dial) ** 2);
    const square = Array.from({ length: count }, (_, i) => Array.from({ length: count }, (__, j) => slopes.reduce((sum, s, k) => sum + s![i]! * s![j]! * weights[k]!, i === j ? 1e-10 : 0)));
    const pulls = linear(square, errors.map((e) => -e));
    if (!pulls) return null;
    let change = slopes.map((s, k) => weights[k]! * s!.reduce((sum, slope, i) => sum + slope * pulls[i]!, 0));
    const most = worst(change);
    // A long step would trust the slopes far from where they were measured.
    if (most > reach * 0.6) change = change.map((c) => (c * reach * 0.6) / most);
    const before = worst(errors);
    let better = false;
    for (let half = 0; half < 6 && !better; half += 1) {
      const next = turned(now, change);
      const then = resolve(next, resolved);
      const after = errorsIn(then);
      better = after.length === count && worst(after) < before;
      if (better) [now, resolved, errors] = [next, then, after];
      else change = change.map((c) => c / 2);
    }
    if (!better) break;
  }
  if (!holds(errors, reach, 1e-7)) return null;
  // 7.99999999994 is 8.
  const digits = 7 - Math.floor(Math.log10(reach));
  const tidy = turned(now, used.map((dial) => {
    const value = dial.read(now[place.get(dial.id)!]!);
    return (Number(value.toFixed(Math.min(20, Math.max(0, digits)))) - value) / dial.gear;
  }));
  return holds(errorsIn(resolve(tidy, resolved)), reach) ? tidy : now;
}

/** Solves a square system by elimination. */
function linear(matrix: number[][], right: number[]): number[] | null {
  const n = right.length;
  const rows = matrix.map((row, i) => [...row, right[i]!]);
  for (let c = 0; c < n; c += 1) {
    let best = c;
    for (let r = c + 1; r < n; r += 1) if (Math.abs(rows[r]![c]!) > Math.abs(rows[best]![c]!)) best = r;
    if (Math.abs(rows[best]![c]!) < 1e-14) return null;
    [rows[c], rows[best]] = [rows[best]!, rows[c]!];
    for (let r = c + 1; r < n; r += 1) {
      const k = rows[r]![c]! / rows[c]![c]!;
      if (k !== 0) for (let j = c; j <= n; j += 1) rows[r]![j]! -= k * rows[c]![j]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r -= 1) {
    let sum = rows[r]![n]!;
    for (let j = r + 1; j < n; j += 1) sum -= rows[r]![j]! * x[j]!;
    x[r] = sum / rows[r]![r]!;
  }
  return x.every(Number.isFinite) ? x : null;
}

/** Whether a relation has squashed a side to nothing or turned a shape into a line, which would make it true for the wrong reason. */
function isCrushed(before: Resolved, after: Resolved, constraints: readonly Constraint[]): boolean {
  const isArmLost = constraints.some((constraint) => {
    if (constraint.kind !== "angle") return false;
    const [a, v, b] = constraint.of;
    return [a, b].some((arm) => {
      const long = ({ get }: Resolved) => distance(placeOf(get, arm) ?? [0, 0], placeOf(get, v) ?? [0, 0]);
      return long(after) < long(before) * 0.02;
    });
  });
  return isArmLost || constraints.flatMap(boundBy).some((id) => {
    const [was, is] = [before.get(id), after.get(id)];
    if (was === null) return false;
    if (is === null || was.kind !== is.kind) return true;
    if (was.kind === "line" && is.kind === "line") return distance(is.a, is.b) < distance(was.a, was.b) * 0.02;
    if (was.kind === "circle" && is.kind === "circle") return is.r < was.r * 0.02;
    if (was.kind !== "polygon" || is.kind !== "polygon") return false;
    const [then, now] = [signedArea(was.points), signedArea(is.points)];
    return Math.abs(now) < Math.abs(then) * 1e-3;
  });
}

export interface Settling {
  /** Points to leave where they are if that is at all possible. */
  held?: ReadonlySet<string>;
  /** Tries to get by with moving a single point first, as when a relation is being added. */
  isAdding?: boolean;
}

/** Moves points until every relation holds again. Null if they can't all hold. */
export function settle(parts: Parts, { held = new Set(), isAdding = false }: Settling = {}): Parts | null {
  if (parts.constraints.length === 0) return parts;
  const byId = new Map(parts.objects.map((object) => [object.id, object]));
  const resolved = resolve(parts.objects);
  const known = parts.constraints.map((constraint) => {
    const objects = under(boundBy(constraint), byId);
    const reach = reachOf(objects, resolved);
    return { constraint, objects, reach, isBroken: !holds(errorsOf(constraint, resolved, reach), reach, 1e-8) };
  });
  if (!known.some((k) => k.isBroken)) return parts;
  // Whatever shares a point with a broken relation, however far along the chain, may have to move too.
  const joined = new Set(known.filter((k) => k.isBroken));
  const touched = new Set([...joined].flatMap((k) => [...k.objects]));
  for (let grew = true; grew;) {
    grew = false;
    for (const k of known) {
      if (joined.has(k) || ![...k.objects].some((id) => touched.has(id))) continue;
      joined.add(k);
      for (const id of k.objects) touched.add(id);
      grew = true;
    }
  }
  const objects = parts.objects.filter((object) => touched.has(object.id));
  const problem: Problem = {
    objects,
    constraints: known.filter((k) => joined.has(k)).map((k) => k.constraint),
    dials: objects.flatMap((object) => dialsOf(object, resolved)),
    reach: Math.max(...[...joined].map((k) => k.reach)),
  };
  const accept = (solved: DiagramObject[] | null): Parts | null => {
    if (!solved || isCrushed(resolved, resolve(solved), problem.constraints)) return null;
    const moved = new Map(solved.map((object) => [object.id, object]));
    return { ...parts, objects: parts.objects.map((object) => moved.get(object.id) ?? object) };
  };
  const free = [...new Set(problem.dials.map((dial) => dial.id))].filter((id) => !held.has(id));
  if (isAdding) {
    const near = new Set([...joined].filter((k) => k.isBroken).flatMap((k) => [...k.objects]));
    for (const id of free.filter((one) => near.has(one)).toReversed().slice(0, 8)) {
      const done = accept(solve(problem, (dial) => (dial.id === id ? 1 : 0)));
      if (done) return done;
    }
    const first = free[0];
    const done = accept(solve(problem, (dial) => (held.has(dial.id) || dial.id === first ? 0 : 1)));
    if (done) return done;
  }
  return accept(solve(problem, (dial) => (held.has(dial.id) ? 0 : 1))) ?? accept(solve(problem, (dial) => (held.has(dial.id) ? 0.05 : 1)));
}

function reachOf(ids: ReadonlySet<string>, resolved: Resolved): number {
  let [low, high] = [[Infinity, Infinity], [-Infinity, -Infinity]];
  let most = 0;
  for (const id of ids) {
    const shown = resolved.get(id);
    if (shown?.kind === "circle") most = Math.max(most, shown.r);
    if (shown?.kind !== "point") continue;
    low = low.map((v, i) => Math.min(v, shown.at[i]!));
    high = high.map((v, i) => Math.max(v, shown.at[i]!));
  }
  const across = Math.hypot(high[0]! - low[0]!, high[1]! - low[1]!);
  return Math.max(most, Number.isFinite(across) ? across : 0, 1e-6);
}

/** Whether a relation holds in the diagram as it is. */
export function isTrue(constraint: Constraint, resolved: Resolved): boolean {
  const reach = reachOf(under(boundBy(constraint), new Map(resolved.objects.map((o) => [o.id, o]))), resolved);
  const errors = errorsOf(constraint, resolved, reach);
  return errors.length > 0 && holds(errors, reach, 1e-6);
}

/**
 * Where a shape's corners go when one of them is pulled, so that it stays the
 * kind of shape it is: a rectangle grows from the opposite corner, and a regular
 * polygon about its middle.
 */
export function pulled(shape: Extract<Constraint, { kind: "shape" }>["shape"], points: readonly Pt[], n: number, to: Pt): Pt[] {
  const count = points.length;
  if (shape === "regular") {
    const c = times(points.reduce((sum, p): Pt => [sum[0] + p[0], sum[1] + p[1]], [0, 0]), 1 / count);
    const [was, is] = [minus(points[n]!, c), minus(to, c)];
    if (size(is) < TINY) return [...points];
    const [grow, turn] = [size(is) / size(was), Math.atan2(cross(was, is), dot(was, is))];
    return points.map((p) => rotated([c[0] + (p[0] - c[0]) * grow, c[1] + (p[1] - c[1]) * grow], c, turn));
  }
  const at = (i: number) => points[(n + i) % 4]!;
  const [next, far, last] = [at(1), at(2), at(3)];
  const put = (p: Pt, q: Pt, r: Pt, s: Pt): Pt[] => {
    const placed: Pt[] = [];
    [p, q, r, s].forEach((one, i) => { placed[(n + i) % 4] = one; });
    return placed;
  };
  if (shape === "parallelogram") return put(to, next, far, minus([to[0] + far[0], to[1] + far[1]], next));
  if (shape === "rhombus") {
    const [m, half] = [[(to[0] + far[0]) / 2, (to[1] + far[1]) / 2] as Pt, distance(next, last) / 2];
    const up = times(unit(quarter(minus(to, far))), half * (cross(minus(at(0), far), minus(next, far)) > 0 ? 1 : -1));
    return put(to, [m[0] + up[0], m[1] + up[1]], far, minus(m, up));
  }
  // The opposite corner stays, and so does the way the sides run.
  let corner = to;
  const [one, other] = [unit(minus(next, far)), unit(minus(last, far))];
  if (shape === "square") {
    const across = minus(to, far);
    const [u, v] = [dot(across, one), dot(across, other)];
    const long = Math.max(Math.abs(u), Math.abs(v));
    corner = [far[0] + long * ((u < 0 ? -1 : 1) * one[0] + (v < 0 ? -1 : 1) * other[0]), far[1] + long * ((u < 0 ? -1 : 1) * one[1] + (v < 0 ? -1 : 1) * other[1])];
  }
  const part = (way: Pt): Pt => {
    const t = share(corner, far, [far[0] + way[0], far[1] + way[1]]);
    return [far[0] + way[0] * t, far[1] + way[1] * t];
  };
  return put(corner, part(one), far, part(other));
}
