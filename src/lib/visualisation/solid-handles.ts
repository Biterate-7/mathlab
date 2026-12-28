import { hull } from "@/lib/space/hull";
import type { Grip, Handle } from "@/lib/hands/handles";
import { DIMENSIONS, topOf, type Dimension } from "@/lib/math/solids";
import { SIZE, type Solid, type Vector } from "@/lib/notebook/figures";
import { snap } from "@/lib/shape";
import { add, cross, dot, placed, scaled, size, solidMesh, subtract, unit } from "@/lib/space/geometry";
import { anglesOf } from "@/lib/space/placement";
import type { Sight } from "@/lib/space/sight";
import type { Hold } from "./change";
import { pulledAlong, pulledFrom, pulledRound, type Hands } from "./pull";
import { PALETTE, label as short } from "./scene";

/** What a solid becomes while something of it is held. */
export type SolidChange = Partial<Pick<Solid, Dimension | "position" | "rotation" | "section">>;

const AXES: Vector[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
/** Which way each dimension of a box is measured. */
const ALONG: Partial<Record<Dimension, 0 | 1 | 2>> = { length: 0, width: 1, height: 2 };
const legal = (v: number) => Math.min(SIZE.max, Math.max(SIZE.min, Number(v.toPrecision(4))));

/** The solid with another size. A cut keeps its place in proportion when the solid grows or shrinks, as it does for the sliders. */
export function resized(solid: Solid, sizes: Partial<Record<Dimension, number>>): SolidChange {
  const [before, after] = [topOf(solid), topOf({ ...solid, ...sizes })];
  return { ...sizes, ...(solid.section === null || before === 0 ? {} : { section: Number(((solid.section / before) * after).toPrecision(6)) }) };
}

/** Everything on a solid that can be taken hold of: itself, its sizes, how it is turned, and the cut across it. */
export function solidHandles(solid: Solid, sight: Sight, hold: Hold<SolidChange>): Handle[] {
  const { position: centre, shape } = solid;
  const move = placed(centre, solid.rotation);
  const turn = placed([0, 0, 0], solid.rotation);
  const [ownX, ownY, ownZ] = AXES.map(turn) as [Vector, Vector, Vector];
  const mesh = solidMesh(solid);
  const reach = Math.max(...mesh.points.map(size));
  const handles: Handle[] = [];
  /** Coordinates are rounded to what a hand can aim at in the picture as it is now. */
  const span = sight.unitAt(centre) * sight.height;

  // -------------------------------------------------------------- its sizes
  const towardsViewer = (way: Vector) => (dot(way, sight.back) < 0 ? scaled(way, -1) : way);
  for (const { key, label, symbol } of DIMENSIONS[shape]) {
    let [way, from] = [ownZ, centre];
    /** How much of the size lies between the middle and the mark. */
    let share = 0.5;
    if (key === "radius") {
      share = 1;
      if (shape === "sphere") way = sight.right;
      else {
        // Outwards from the axis, to the right of the picture.
        const flat = subtract(sight.right, scaled(ownZ, dot(sight.right, ownZ)));
        way = size(flat) > 0.05 ? unit(flat) : ownX;
        from = move([0, 0, -solid.height / 2]);
      }
    } else if (shape === "cube") way = [ownX, ownY].map(towardsViewer).sort((a, b) => dot(b, sight.right) - dot(a, sight.right))[0]!;
    else if (shape === "cone") way = ownZ;
    else way = towardsViewer([ownX, ownY, ownZ][ALONG[key]!]!);
    const place = add(from, scaled(way, solid[key] * share));
    if (!sight.canFollow(place, way)) continue;
    handles.push({
      id: key, label, value: `${symbol} = ${short(solid[key])}`, color: PALETTE.red, spot: sight.shown(place),
      track: [sight.spot(from), sight.spot(place)],
      grab: (at) => {
        const pulled = pulledFrom(sight.spot(place), at);
        return hold(`${label} changed`, (to) => {
          const far = sight.onLine(pulled(to), from, way);
          return far === null || far <= 0 ? null : resized(solid, { [key]: legal(snap(far / share, span)) });
        });
      },
    });
  }

  // ------------------------------------------------------------- how it lies
  if (shape !== "sphere") {
    const long = Math.max(topOf(solid) / 2, reach * 0.35) + reach * 0.35;
    const pole = add(centre, scaled(ownZ, long));
    handles.push({
      id: "tilt", label: "Tilt", value: tiltOf(ownZ), look: "ring", color: PALETTE.blue, spot: sight.shown(pole), track: [sight.spot(centre), sight.spot(pole)],
      grab: (at) => {
        const pulled = pulledFrom(sight.spot(pole), at);
        const isInFront = dot(ownZ, sight.back) >= 0;
        return hold("Tilted", (to) => ({ rotation: anglesOf([ownX, ownY, ownZ].map(turning(ownZ, upright(sight.onBall(pulled(to), centre, long, isInFront)))) as [Vector, Vector, Vector]) }));
      },
    });
    if (shape === "cube" || shape === "cuboid" || shape === "plane") {
      const radius = reach * 1.12;
      const at = (degrees: number) => add(centre, add(scaled(ownX, radius * Math.cos((degrees * Math.PI) / 180)), scaled(ownY, radius * Math.sin((degrees * Math.PI) / 180))));
      const start = at(0);
      if (sight.faces(centre, ownZ)) {
        handles.push({
          id: "spin", label: "Turn", value: `${short(solid.rotation[2])}°`, look: "ring", color: PALETTE.blue, spot: sight.shown(start), track: Array.from({ length: 61 }, (_, i) => sight.spot(at(i * 6))),
          grab: (from) => {
            const pulled = pulledFrom(sight.spot(start), from);
            return hold("Turned", (to) => {
              const hit = sight.onPlane(pulled(to), centre, ownZ);
              if (!hit) return null;
              const out = subtract(hit, centre);
              const angle = caught((Math.atan2(dot(out, ownY), dot(out, ownX)) * 180) / Math.PI);
              const [c, s] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
              return { rotation: anglesOf([add(scaled(ownX, c), scaled(ownY, s)), add(scaled(ownX, -s), scaled(ownY, c)), ownZ]) };
            });
          },
        });
      }
    }
  }

  // ---------------------------------------------------------------- the cut
  if (solid.section !== null && shape !== "plane") {
    const base = move([0, 0, -topOf(solid) / 2]);
    const place = add(base, scaled(ownZ, solid.section));
    if (sight.canFollow(place, ownZ)) {
      handles.push({
        id: "section", label: "Cut", value: `${short(solid.section)} above the base`, color: PALETTE.ochre, spot: sight.shown(place), track: [sight.spot(base), sight.spot(add(base, scaled(ownZ, topOf(solid))))],
        grab: (at) => {
          const pulled = pulledFrom(sight.spot(place), at);
          return hold("Cut moved", (to) => {
            const far = sight.onLine(pulled(to), base, ownZ);
            return far === null ? null : { section: Math.min(topOf(solid), Math.max(0, Number(snap(far, topOf(solid)).toPrecision(5)))) };
          });
        },
      });
    }
  }

  // -------------------------------------------------------------- the solid
  const moving = (place: Vector) => (from: Spotted): Grip => {
    const pulled = pulledFrom(sight.spot(place), from);
    return hold("Solid moved", (to) => {
      const by = subtract(sight.beside(pulled(to), place), place);
      const next = add(centre, by).map((v, i) => (Math.abs(by[i]!) < 1e-9 ? centre[i]! : snap(v, span)));
      return next.every((v) => Math.abs(v) <= 1000) ? { position: next as Vector } : null;
    });
  };
  handles.push({ id: "centre", label: "Centre", value: `(${centre.map((v) => short(v)).join(", ")})`, look: "ring", color: PALETTE.graphite, spot: sight.shown(centre), grab: moving(centre) });
  const outline = hull(mesh.points.map((p) => sight.spot(move(p))));
  handles.push({
    id: "solid:body", label: "Solid", look: "body", color: PALETTE.blue, spot: null,
    distance: (at) => outline.distance(at),
    grab: moving(centre),
  });
  return handles;
}
type Spotted = Parameters<Handle["grab"]>[0];

/** Both hands draw it out the way they lie: along one of its sides, along its axis, or out from that. In between, all of it grows. */
export function gatherSolid(solid: Solid, sight: Sight, hands: Hands, hold: Hold<SolidChange>): Grip {
  const all = DIMENSIONS[solid.shape];
  const own = AXES.map(placed([0, 0, 0], solid.rotation));
  let only: Dimension | null = null;
  if (solid.shape === "cylinder" || solid.shape === "cone") only = { along: "height" as const, out: "radius" as const, none: null }[pulledRound(sight, hands, solid.position, own[2]!) ?? "none"];
  else if (all.length > 1) only = pulledAlong(sight, hands, solid.position, all.map(({ key }) => ({ what: key, way: own[ALONG[key]!]! })));
  const pulled = all.filter(({ key }) => only === null || key === only);
  return hold(only ? `${pulled[0]!.label} changed` : "Size changed", () => null, ({ factor: by }) => resized(solid, Object.fromEntries(pulled.map(({ key }) => [key, legal(Number((solid[key] * by).toPrecision(3)))]))));
}

/** The volume and the area of its surface, by the usual formulas. */
export function quickSolid({ shape, radius: r, height: h, width: w, length: l }: Solid): { volume: number | null; surface: number } {
  switch (shape) {
    case "cube": return { volume: w ** 3, surface: 6 * w * w };
    case "cuboid": return { volume: l * w * h, surface: 2 * (l * w + l * h + w * h) };
    case "sphere": return { volume: (4 / 3) * Math.PI * r ** 3, surface: 4 * Math.PI * r * r };
    case "cylinder": return { volume: Math.PI * r * r * h, surface: 2 * Math.PI * r * (r + h) };
    case "cone": return { volume: (Math.PI * r * r * h) / 3, surface: Math.PI * r * (r + Math.hypot(r, h)) };
    case "plane": return { volume: null, surface: l * w };
  }
}

// ---------------------------------------------------------------- turning

/** Degrees, catching on every 15. */
const caught = (degrees: number) => {
  const near = Math.round(degrees / 15) * 15;
  return Math.abs(degrees - near) < 2.5 ? near : Math.round(degrees * 2) / 2;
};
const tiltOf = (axis: Vector) => `${short((Math.acos(Math.min(1, Math.max(-1, axis[2]))) * 180) / Math.PI, 3)}° from upright`;

/** Catches on the directions of the axes. */
function upright(direction: Vector): Vector {
  const near = AXES.flatMap((axis) => [axis, scaled(axis, -1)]).find((axis) => dot(axis, direction) > Math.cos((5 * Math.PI) / 180));
  return near ?? direction;
}

/** The shortest turn that takes one direction to another. */
function turning(from: Vector, to: Vector): (p: Vector) => Vector {
  const [axis, c] = [cross(from, to), dot(from, to)];
  const s = size(axis);
  if (s < 1e-9) {
    if (c > 0) return (p) => p;
    // Straight over: about anything square to it.
    const k = unit(cross(from, Math.abs(from[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]));
    return (p) => subtract(scaled(k, 2 * dot(k, p)), p);
  }
  const k = scaled(axis, 1 / s);
  return (p) => add(add(scaled(p, c), scaled(cross(k, p), s)), scaled(k, dot(k, p) * (1 - c)));
}
