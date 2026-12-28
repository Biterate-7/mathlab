import { placeIn, wants3d } from "@/lib/form/build";
import { pathLatex } from "@/lib/form/from-drawing";
import { placesAlong, pointsOf, type FormPath } from "@/lib/form/read";
import { heldPath } from "@/lib/form/shape";
import type { Grip, Handle } from "@/lib/hands/handles";
import type { Spot } from "@/lib/hands/types";
import { significant } from "@/lib/math/formula";
import { SIZE, type Form, type Vector } from "@/lib/notebook/figures";
import { snap } from "@/lib/shape";
import { INSIDE } from "@/lib/space/hull";
import { subtract, upright, type Mesh } from "@/lib/space/geometry";
import type { Sight } from "@/lib/space/sight";
import type { Hold } from "./change";
import { pulledAlong, pulledFrom, pulledRound, type Hands } from "./pull";
import { PALETTE, label as short } from "./scene";
import { formChange, legal, middleOfPaths, stretchedPaths } from "./stretch";

/** What a drawn shape becomes while something of it is held. */
export interface FormChange {
  patch: Partial<Pick<Form, "paths" | "height" | "radius" | "angle" | "placement">>;
  paths: FormPath[];
}
const EAST: Vector = [1, 0, 0];
const NORTH: Vector = [0, 1, 0];
const UP: Vector = [0, 0, 1];
const sized = (v: number, span: number) => Math.min(SIZE.max, Math.max(span * 0.01, SIZE.min, snap(v, span)));

export function formHandles(figure: Form, paths: FormPath[], mesh: Mesh | null, sight: Sight, hold: Hold<FormChange>): Handle[] {
  const { made, height, radius, axis, angle } = figure;
  const handles: Handle[] = [];
  const isFlat = !wants3d(made) || paths[0]!.parts.length === 2;
  const dots = paths.map((path) => placesAlong(path, 120).map(pointsOf(path)));
  const spans = [0, 1, 2].map((i) => { const c = dots.flat().map((p) => p[i] ?? 0); return Math.max(...c) - Math.min(...c); });
  const reach = Math.max(...spans, 1e-6);
  /** How finely places are rounded: by what is in the picture. */
  const view = spans.map(() => reach * 2);
  const normal: Vector = made === "revolve" ? [0, -1, 0] : UP;
  const become = (k: number, next: FormPath | null): FormChange | null => {
    if (!next) return null;
    const changed = paths.with(k, next);
    return { patch: { paths: figure.paths.with(k, pathLatex(next)) }, paths: changed };
  };
  /** An outline that is raised is held where it can be seen: on the face turned to the viewer. */
  const isOnTop = made === "extrude" && sight.back[2] > 0;

  paths.forEach((path, k) => {
    const place = placeIn(figure, k, paths.length);
    const shown = (dot: number[]): Vector => { const [x, y, z] = place(dot); return [x, y, isOnTop ? height : z]; };
    const held = heldPath(path, view);
    /** Where a spot is on the path’s own plane, or as deep as the point that is held if it has none. */
    const dotAt = (at: Spot, through: Vector): number[] | null => {
      if (!isFlat) return sight.beside(at, through);
      const hit = sight.onPlane(at, through, normal);
      return hit && (made === "revolve" ? [hit[0], hit[2]] : [hit[0], hit[1]]);
    };
    const line = dots[k]!.map(shown);
    const middle = line[Math.floor(line.length / 2)]!;
    if (isFlat && !sight.faces(middle, normal)) return;
    const name = paths.length > 1 ? ` of outline ${k + 1}` : "";
    for (const { id, label, at, axis } of held.points) {
      const through = shown(at);
      const way = axis === undefined ? null : subtract(shown(at.with(axis, at[axis]! + 1)), through);
      if (way && !sight.canFollow(through, way)) continue;
      const placeAt = (spot: Spot): number[] | null => {
        if (!way) return dotAt(spot, through);
        const by = sight.onLine(spot, through, way);
        return by === null ? null : at.with(axis!, at[axis!]! + by);
      };
      handles.push({
        id: `path:${k}:${id}`, label: `${label}${name}`, value: `(${at.map((v) => short(v)).join(", ")})`, color: PALETTE.green, spot: sight.shown(through),
        grab: (from) => {
          const pulled = pulledFrom(sight.spot(through), from);
          return hold(`${label} moved`, (to) => { const dot = placeAt(pulled(to)); return dot && become(k, held.drag(id, dot, view)); });
        },
      });
    }
    handles.push({
      id: `path:${k}:body`, label: made === "curve" || made === "tube" ? "Curve" : made === "revolve" ? "Profile" : `Outline${paths.length > 1 ? ` ${k + 1}` : ""}`, look: "body", color: PALETTE.green, spot: null,
      distance: (at) => sight.distanceTo(line, at),
      grab: (from) => {
        const nearest = line.reduce((a, b) => { const [p, q] = [sight.spot(a), sight.spot(b)]; return Math.hypot(p.left - from.left, p.top - from.top) <= Math.hypot(q.left - from.left, q.top - from.top) ? a : b; });
        const start = dotAt(from, nearest);
        return start && hold("Outline moved", (to) => {
          const end = dotAt(to, nearest);
          return end && become(k, held.shift(end.map((v, i) => v - start[i]!), view));
        });
      },
    });
  });

  const change = (patch: FormChange["patch"]): FormChange => ({ patch, paths });
  if (made === "extrude" || made === "blend") {
    const flat = dots.at(-1)!;
    const [cx, cy] = [0, 1].map((i) => (Math.max(...flat.map((p) => p[i]!)) + Math.min(...flat.map((p) => p[i]!))) / 2) as [number, number];
    const top: Vector = [cx, cy, height];
    if (sight.canFollow(top, UP)) {
      handles.push({
        id: "height", label: "Height", value: short(height), color: PALETTE.red, moves: "y", spot: sight.shown(top),
        grab: (from) => {
          const pulled = pulledFrom(sight.spot(top), from);
          return hold("Height changed", (to) => { const by = sight.onLine(pulled(to), top, UP); return by === null ? null : change({ height: sized(height + by, Math.max(height, reach) * 2) }); });
        },
      });
    }
  }
  if (made === "tube") {
    const line = dots[0]!.map(placeIn(figure, 0, 1));
    const at = line[Math.floor(line.length * 0.3)]!;
    const middle = sight.spot(at);
    const long = radius / sight.unitAt(at);
    // Away from the middle of the picture, where there is room to pull.
    const way = middle.left < sight.width / 2 ? -1 : 1;
    const mark = { left: middle.left + way * long, top: middle.top };
    handles.push({
      id: "radius", label: "Radius", value: short(radius), look: "ring", color: PALETTE.red, moves: "x", spot: mark.left > 0 && mark.left < sight.width ? mark : null,
      grab: (from) => hold("Radius changed", (to) => change({ radius: sized(radius + (to.left - from.left) * way * sight.unitAt(at), reach * 0.4) })),
    });
  }
  if (made === "revolve") handles.push(...turnHandle());
  if (mesh) {
    handles.push({
      id: "body", label: "Shape", look: "body", color: PALETTE.blue, spot: null,
      // Only what is by itself: moving a profile about its axis is done by the profile.
      distance: (at) => (isFlat && made !== "revolve" && sight.faces(line0(), UP) && sight.hit(mesh, at) ? INSIDE + 6 : Infinity),
      grab: (from) => {
        const hit = sight.hit(mesh, from);
        if (!hit) return null;
        const start = sight.onPlane(from, hit, UP);
        return start && hold("Shape moved", (to) => {
          const end = sight.onPlane(to, hit, UP);
          if (!end || Math.hypot(end[0] - start[0], end[1] - start[1]) > reach * 50) return null;
          const moved = paths.map((path) => heldPath(path, view).shift([end[0] - start[0], end[1] - start[1]], view));
          return { patch: { paths: moved.map(pathLatex) }, paths: moved };
        });
      },
    });
  }
  return handles;

  function line0(): Vector {
    return placeIn(figure, 0, paths.length)(dots[0]![0]!);
  }

  /** The place on the profile furthest from the axis, carried round to where the turn has got to. */
  function turnHandle(): Handle[] {
    const out = axis === "y" ? 0 : 1;
    const far = dots[0]!.reduce((a, b) => (Math.abs(b[out]!) > Math.abs(a[out]!) ? b : a));
    const [away, along] = [far[out]!, far[1 - out]!];
    if (away === 0) return [];
    // The places `build` turns a profile through, shown with y upwards.
    const placed = (degrees: number, r = away): Vector => {
      const s = (degrees * Math.PI) / 180;
      return axis === "y" ? [r * Math.cos(s), r * Math.sin(s), along] : [along, -r * Math.sin(s), r * Math.cos(s)];
    };
    const [centre, about]: [Vector, Vector] = axis === "y" ? [[0, 0, along], [0, 0, 1]] : [[along, 0, 0], [1, 0, 0]];
    const wide = away * 1.12;
    const mark = placed(angle, wide);
    if (!sight.faces(centre, about)) return [];
    const degreesAt = (at: Spot): number | null => {
      const hit = sight.onPlane(at, centre, about);
      if (!hit) return null;
      const [u, v] = axis === "y" ? [hit[0], hit[1]] : [hit[2], -hit[1]];
      const way = Math.sign(away);
      return (Math.atan2(v * way, u * way) * 180) / Math.PI;
    };
    return [{
      id: "turn", label: "Turn", value: `${Math.round(angle)}°`, look: "ring", color: PALETTE.ochre, spot: sight.shown(mark),
      track: Array.from({ length: 73 }, (_, i) => sight.spot(placed(i * 5, wide))),
      grab: (from): Grip => {
        const pulled = pulledFrom(sight.spot(mark), from);
        let [last, turned] = [angle, angle];
        return hold("Turned", (to) => {
          const now = degreesAt(pulled(to));
          if (now === null) return null;
          // The shorter way round from where it was, so that it can pass 180° and stop at both ends.
          turned += ((((now - last) % 360) + 540) % 360) - 180;
          last = now;
          const kept = Math.min(360, Math.max(5, turned));
          const caught = Math.round(kept / 15) * 15;
          return change({ angle: Math.abs(kept - caught) < 2 ? caught : Math.round(kept) });
        });
      },
    }];
  }
}

/** Both hands draw a shape out the way they lie: its height, its length, or its outline along either axis. In between, all of it grows. */
export function gatherForm(figure: Form, paths: FormPath[], sight: Sight, hands: Hands, hold: Hold<FormChange>): Grip {
  const { made, height } = figure;
  const middle = middleOfPaths(paths);
  const [x = 0, y = 0, z = 0] = middle;
  const size = (by: number) => legal(height * by, 3);
  const pull = (label: string, next: (by: number) => FormChange) => hold(label, () => null, ({ factor }) => next(significant(factor, 3)));
  if (made === "revolve") {
    const way = pulledRound(sight, hands, figure.axis === "x" ? upright([x, 0, 0]) : upright([0, y, 0]), figure.axis === "x" ? EAST : UP);
    const [isAcross, isUp] = way === null ? [true, true] : (way === "along") === (figure.axis === "x") ? [true, false] : [false, true];
    // The axis it is turned about has to stay where it is.
    return pull(way === null ? "Size changed" : way === "along" ? "Length changed" : "Radius changed", (by) => formChange(stretchedPaths(paths, [isAcross ? by : 1, isUp ? by : 1], figure.axis === "x" ? [x, 0] : [0, y])));
  }
  const isRaised = made === "extrude" || made === "blend";
  const heart: Vector = [x, y, isRaised ? height / 2 : z];
  const lie = pulledRound(sight, hands, heart, UP);
  const upwards = lie === "along";
  if (isRaised && upwards) return pull("Height changed", (by) => ({ patch: { height: size(by) }, paths }));
  const isFlat = paths[0]!.parts.length === 2;
  const way = upwards ? (isFlat ? null : 2) : pulledAlong(sight, hands, heart, [{ what: 0, way: EAST }, { what: 1, way: NORTH }]);
  return pull(way === null ? "Size changed" : `Drawn out along ${"xyz"[way]}`, (by) => formChange(stretchedPaths(paths, [0, 1, 2].map((i) => (way === null || way === i ? by : 1)), middle), isRaised && way === null && lie === null ? { height: size(by) } : {}));
}
