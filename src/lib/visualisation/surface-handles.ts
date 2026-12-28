import type { Grip, Handle } from "@/lib/hands/handles";
import { compile } from "@/lib/math/compile";
import { significant } from "@/lib/math/formula";
import type { MathJson } from "@/lib/math/types";
import type { Surface, Vector } from "@/lib/notebook/figures";
import { snap } from "@/lib/shape";
import { planeThrough, readSurfaceForm, surfaceJson, type Bump, type SurfaceForm } from "@/lib/shape/surface";
import type { Mesh } from "@/lib/space/geometry";
import { INSIDE } from "@/lib/space/hull";
import type { Sight } from "@/lib/space/sight";
import type { Hold } from "./change";
import { writtenAs } from "./profile";
import { pulledAlong, pulledFrom, pulledRound, type Hands } from "./pull";
import { PALETTE, label as short } from "./scene";
import { stretchedSurface } from "./stretch";

/** What a surface becomes while something of it is held. */
export interface SurfaceChange {
  patch: Partial<Pick<Surface, "expression" | "xRange" | "yRange" | "slice" | "placement">>;
  /** The right-hand side, to draw it from until what was saved has been read. */
  json: MathJson;
  /** Heights stay drawn at the same multiple of their size while a hand holds one of them. */
  stretch: number;
}
export interface SurfaceNow {
  json: MathJson;
  stretch: number;
  /** As it is drawn, to find what is under a hand. */
  mesh: Mesh;
}

const EAST: Vector = [1, 0, 0];
const NORTH: Vector = [0, 1, 0];
const UP: Vector = [0, 0, 1];
const MOST_BUMPS = 8;
const LIMIT = 1000;

export function surfaceHandles(figure: Surface, { json, stretch, mesh }: SurfaceNow, sight: Sight, hold: Hold<SurfaceChange>): Handle[] {
  const { xRange: [x0, x1], yRange: [y0, y1] } = figure;
  const form = readSurfaceForm(json);
  const f = compile(json, ["x", "y"]);
  const [wide, deep] = [x1 - x0, y1 - y0];
  const at = (x: number, y: number): Vector => [x, y, (Number.isFinite(f(x, y)) ? f(x, y) : 0) * stretch];
  const middle: Vector = at((x0 + x1) / 2, (y0 + y1) / 2);
  /** As much height as fits in the picture, so that heights are rounded to what can be aimed at. */
  const tall = (sight.unitAt(middle) * sight.height) / stretch;
  const handles: Handle[] = [];

  const become = (next: SurfaceForm): SurfaceChange | null => {
    const made = surfaceJson(next);
    const g = compile(made, ["x", "y"]);
    // Something has to be left to see.
    const isThere = [0.2, 0.5, 0.8].some((s) => [0.2, 0.5, 0.8].some((t) => Number.isFinite(g(x0 + wide * s, y0 + deep * t))));
    return isThere ? { patch: { expression: writtenAs(figure.expression, made) }, json: made, stretch } : null;
  };
  /** Something that goes straight up and down. `next` is given the height it has been taken to. */
  const lifted = (place: Vector, label: string, next: (z: number) => SurfaceChange | null) => (from: Parameters<Handle["grab"]>[0]): Grip => {
    const pulled = pulledFrom(sight.spot(place), from);
    return hold(label, (to) => {
      const by = sight.onLine(pulled(to), place, UP);
      return by === null ? null : next((place[2] + by) / stretch);
    });
  };
  const canLift = sight.canFollow(middle, UP);
  const isIn = (x: number, y: number) => x >= x0 && x <= x1 && y >= y0 && y <= y1 && Number.isFinite(f(x, y));

  // ---------------------------------------------------------- the function
  if (form.plane) {
    const corners = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]] as const;
    corners.forEach(([x, y], i) => {
      const place = at(x, y);
      if (!canLift) return;
      handles.push({
        id: `corner:${i}`, label: "Corner", value: `z = ${short(f(x, y))}`, color: PALETTE.blue, moves: "y", spot: sight.shown(place),
        grab: lifted(place, "Plane tilted", (to) => {
          const z = snap(to, tall);
          // It turns about the line between the two corners beside the one that is held.
          const others = corners.filter((_, j) => j !== i && j !== 3 - i).map(([u, v]) => [u, v, base(form)(u, v)] as const);
          const found = planeThrough([[x, y, z - (f(x, y) - base(form)(x, y))], ...others]);
          return found && become({ ...form, plane: { p: found.p, q: found.q }, c: found.c });
        }),
      });
    });
    if (canLift) {
      handles.push({ id: "level", label: "Level", value: `z = ${short(f(middle[0], middle[1]))}`, color: PALETTE.blue, moves: "y", spot: sight.shown(middle), grab: lifted(middle, "Plane raised", (z) => become({ ...form, c: snap(form.c + z - f(middle[0], middle[1]), tall) })) });
    }
  } else {
    // Its own middle, such as the vertex of a paraboloid, if that is in the picture.
    const [cx, cy] = isIn(form.h, form.k) ? [form.h, form.k] : [middle[0], middle[1]];
    const heart = at(cx, cy);
    if (sight.faces(heart, UP)) {
      handles.push({
        id: "move", label: "Move", value: `(${short(cx)}, ${short(cy)}, ${short(f(cx, cy))})`, color: PALETTE.blue, spot: sight.shown(heart),
        grab: (from) => {
          const pulled = pulledFrom(sight.spot(heart), from);
          return hold("Surface moved", (to) => {
            const hit = sight.onPlane(pulled(to), heart, UP);
            return hit && Math.abs(hit[0]) < LIMIT && Math.abs(hit[1]) < LIMIT ? become({ ...form, h: significant(form.h + snap(hit[0] - cx, wide), 8), k: significant(form.k + snap(hit[1] - cy, deep), 8) }) : null;
          });
        },
      });
    }
    if (canLift) {
      const near = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => at(x!, y!)).filter((p) => Number.isFinite(f(p[0], p[1]))).sort((a, b) => sight.unitAt(a) - sight.unitAt(b))[0];
      if (near) {
        const z = f(near[0], near[1]);
        handles.push({ id: "level", label: "Raise", value: `${form.c < 0 ? "−" : "+"} ${short(Math.abs(form.c))}`, look: "ring", color: PALETTE.blue, moves: "y", spot: sight.shown(near), grab: lifted(near, "Surface raised", (to) => become({ ...form, c: snap(form.c + to - z, tall) })) });
      }
      const highest = tallest(form, figure);
      if (highest) {
        const [x, y] = highest;
        const own = base(form)(x, y) - form.c;
        const others = f(x, y) - own;
        handles.push({
          id: "stretch", label: "Height", value: `× ${short(form.a)}`, color: PALETTE.blue, moves: "y", spot: sight.shown(at(x, y)),
          grab: lifted(at(x, y), "Height changed", (z) => {
            const a = significant((form.a * (z - others)) / own, 3);
            return Number.isFinite(a) && a !== 0 && Math.abs(a) < 1e6 ? become({ ...form, a }) : null;
          }),
        });
      }
    }
  }

  // ---------------------------------------------------------- pulled places
  form.bumps.forEach((bump, i) => {
    const place = at(bump.x, bump.y);
    const changed = (next: Bump | null) => become({ ...form, bumps: next ? form.bumps.with(i, next) : form.bumps.toSpliced(i, 1) });
    if (canLift && isIn(bump.x, bump.y)) {
      const without = f(bump.x, bump.y) - bump.height;
      handles.push({ id: `bump:${i}`, label: "Pulled point", value: short(bump.height), color: PALETTE.ochre, moves: "y", spot: sight.shown(place), grab: lifted(place, "Point pulled", (z) => changed(Math.abs(z - without) < tall * 0.002 ? null : { ...bump, height: significant(z - without, 3) })) });
    }
    const edge = at(bump.x + bump.spread, bump.y);
    if (isIn(bump.x + bump.spread, bump.y) && sight.canFollow(edge, EAST)) {
      handles.push({
        id: `spread:${i}`, label: "Spread", value: short(bump.spread, 3), look: "ring", color: PALETTE.ochre, moves: "x", spot: sight.shown(edge),
        grab: (from) => {
          const pulled = pulledFrom(sight.spot(edge), from);
          return hold("Spread changed", (to) => {
            const by = sight.onLine(pulled(to), edge, EAST);
            return by === null ? null : changed({ ...bump, spread: significant(Math.max(wide * 0.02, Math.abs(bump.spread + by)), 3) });
          });
        },
      });
    }
  });
  if (canLift) {
    handles.push({
      id: "surface:body", label: "Surface", look: "body", color: PALETTE.blue, spot: null,
      distance: (spot) => (sight.hit(mesh, spot) ? INSIDE : Infinity),
      grab: (from) => {
        const hit = sight.hit(mesh, from);
        if (!hit) return null;
        const place: Vector = [snap(hit[0], wide * 4), snap(hit[1], deep * 4), hit[2]];
        const [x, y] = place;
        const near = form.bumps.findIndex((b) => Math.hypot(b.x - x, b.y - y) < b.spread * 0.6);
        if (near < 0 && form.bumps.length >= MOST_BUMPS) return null;
        const bump = form.bumps[near] ?? { x, y, height: 0, spread: significant(Math.min(wide, deep) * 0.16, 2) };
        const start = f(x, y);
        // How much of the bump there is at the place that was taken, which is less than all of it beside its middle.
        const share = Math.exp(-((x - bump.x) ** 2 + (y - bump.y) ** 2) / bump.spread ** 2);
        return lifted(place, "Point pulled", (z) => {
          const height = significant(bump.height + (z - start) / share, 3);
          if (!Number.isFinite(height) || height === 0) return null;
          const next = { ...bump, height };
          return become({ ...form, bumps: near < 0 ? [...form.bumps, next] : form.bumps.with(near, next) });
        })(from);
      },
    });
  }

  // ---------------------------------------------------- how far it is drawn
  const edges = [
    { key: "xRange", end: 0, label: "Least x", x: x0, y: middle[1], way: EAST }, { key: "xRange", end: 1, label: "Greatest x", x: x1, y: middle[1], way: EAST },
    { key: "yRange", end: 0, label: "Least y", x: middle[0], y: y0, way: NORTH }, { key: "yRange", end: 1, label: "Greatest y", x: middle[0], y: y1, way: NORTH },
  ] as const;
  for (const { key, end, label, x, y, way } of edges) {
    const place = at(x, y);
    if (!sight.canFollow(place, way)) continue;
    const range = figure[key];
    const span = range[1] - range[0];
    handles.push({
      id: `${key}:${end}`, label, value: short(range[end]), look: "ring", color: PALETTE.graphite, spot: sight.shown(place),
      grab: (from) => {
        const pulled = pulledFrom(sight.spot(place), from);
        return hold("Range changed", (to) => {
          const by = sight.onLine(pulled(to), place, way);
          if (by === null) return null;
          const v = snap(range[end] + by, span * 1.5);
          const next: [number, number] = end === 0 ? [Math.max(-LIMIT, Math.min(v, range[1] - span * 0.04)), range[1]] : [range[0], Math.min(LIMIT, Math.max(v, range[0] + span * 0.04))];
          return { patch: { [key]: next }, json, stretch };
        });
      },
    });
  }

  // ------------------------------------------------------------- the slice
  if (figure.slice) {
    const { axis, at: where } = figure.slice;
    const heights = mesh.points.map((p) => p[2]);
    const [low, high] = [Math.min(...heights), Math.max(...heights)];
    const way = { x: EAST, y: NORTH, z: UP }[axis];
    const outline: Vector[] = axis === "x" ? [[where, y0, low], [where, y1, low], [where, y1, high], [where, y0, high]] : axis === "y" ? [[x0, where, low], [x1, where, low], [x1, where, high], [x0, where, high]] : [[x0, y0, where * stretch], [x1, y0, where * stretch], [x1, y1, where * stretch], [x0, y1, where * stretch]];
    // The corner nearest to the viewer, where nothing is in front of it.
    const place = [...outline].sort((a, b) => sight.unitAt(a) - sight.unitAt(b))[0]!;
    if (sight.canFollow(place, way)) {
      const [least, most] = axis === "x" ? [x0, x1] : axis === "y" ? [y0, y1] : [low / stretch, high / stretch];
      const scale = axis === "z" ? stretch : 1;
      handles.push({
        id: "slice", label: "Slice", value: `${axis} = ${short(where)}`, color: PALETTE.ochre, spot: sight.shown(place),
        grab: (from) => {
          const pulled = pulledFrom(sight.spot(place), from);
          return hold("Slice moved", (to) => {
            const by = sight.onLine(pulled(to), place, way);
            return by === null ? null : { patch: { slice: { axis, at: Number(Math.min(most, Math.max(least, snap(where + by / scale, most - least || 1))).toPrecision(6)) } }, json, stretch };
          });
        },
      });
    }
  }
  return handles;
}

/** The surface without its bumps. */
const base = (form: SurfaceForm) => compile(surfaceJson({ ...form, bumps: [] }), ["x", "y"]);

/** Where the surface is furthest from its own level, away from its middle and its edges. */
function tallest(form: SurfaceForm, { xRange: [x0, x1], yRange: [y0, y1] }: Surface): [number, number] | null {
  const f = base(form);
  let [best, most]: [[number, number] | null, number] = [null, 0];
  for (let i = 2; i <= 18; i += 1) {
    for (let j = 2; j <= 18; j += 1) {
      const [x, y] = [x0 + ((x1 - x0) * i) / 20, y0 + ((y1 - y0) * j) / 20];
      const away = Math.abs(f(x, y) - form.c);
      if (Math.hypot(x - form.h, y - form.k) > (x1 - x0) * 0.12 && away > most * 1.0001 && away < 1e6) [best, most] = [[x, y], away];
    }
  }
  return most > 1e-6 ? best : null;
}

/** Both hands draw the surface out: upwards, along x, along y, or, held level but across both, along the two together. */
export function gatherSurface(figure: Surface, now: Pick<SurfaceNow, "json" | "stretch">, sight: Sight, hands: Hands, hold: Hold<SurfaceChange>): Grip {
  const { xRange: [x0, x1], yRange: [y0, y1] } = figure;
  const [x, y] = [(x0 + x1) / 2, (y0 + y1) / 2];
  const z = compile(now.json, ["x", "y"])(x, y);
  const middle: Vector = [x, y, (Number.isFinite(z) ? z : 0) * now.stretch];
  const upwards = pulledRound(sight, hands, middle, UP) === "along";
  const way = upwards ? "z" : pulledAlong(sight, hands, middle, [{ what: "x", way: EAST }, { what: "y", way: NORTH }] as const);
  return hold(upwards ? "Height changed" : way ? `Drawn out along ${way}` : "Drawn out", () => null, ({ factor }) => {
    const by = significant(factor, 3);
    const change = upwards ? stretchedSurface(figure, now, [1, 1], by) : stretchedSurface(figure, now, [way === "y" ? 1 : by, way === "x" ? 1 : by], 1);
    const { xRange = figure.xRange, yRange = figure.yRange } = change.patch;
    return [...xRange, ...yRange].every((v) => Math.abs(v) <= LIMIT) ? change : null;
  });
}
