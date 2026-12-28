import type { FunctionValue } from "@/lib/math/area";
import { compile } from "@/lib/math/compile";
import { DIMENSIONS, topOf } from "@/lib/math/solids";
import type { Placement, Revolution, Solid, Surface, Vector } from "@/lib/notebook/figures";
import { PALETTE, label, ticks } from "@/lib/visualisation/scene";
import type { Bounds } from "./camera";
import { crossSection } from "./section";
import {
  add, areaOf, baseBelow, creases, cutAcross, mapped, revolved, scaled, size, solidMesh, subtract, surfaceMesh, sweptSlice, upright, type Mesh,
} from "./geometry";
import { fromAngles, isInPlace, placer } from "./placement";

/** A three-dimensional picture as data. A WebGL view and a flat drawing are both made from it. */
export interface Body {
  id: string;
  mesh: Mesh;
  color: string;
  opacity: number;
}
export interface SpaceLine {
  points: Vector[];
  color: string;
  width: number;
  /** Drawn even where something is in front of it. */
  onTop?: boolean;
  /** Part of the axes or the grid, which stay where they are when the object is moved. */
  isGround?: true;
}
export interface SpaceLabel {
  at: Vector;
  text: string;
  color: string;
  isGround?: true;
}
export interface SpaceScene {
  bodies: Body[];
  lines: SpaceLine[];
  labels: SpaceLabel[];
  bounds: Bounds;
  /** The object’s surface, whole even where it is cut open. In its own coordinates. */
  whole: Mesh;
  /** Where the object lies. Everything but the ground is in its own coordinates, so that moving it changes nothing else. */
  placement?: Placement | null;
}
/** The scene with everything where it is seen, for what can’t place things itself. */
export function settled(scene: SpaceScene, placement: (Placement & { scale?: number }) | null | undefined = scene.placement): SpaceScene {
  if (!placement || (isInPlace(placement) && (placement.scale ?? 1) === 1)) return scene;
  const move = placer(placement);
  return {
    bodies: scene.bodies.map((body) => ({ ...body, mesh: mapped(body.mesh, move) })),
    lines: scene.lines.map((line) => (line.isGround ? line : { ...line, points: line.points.map(move) })),
    labels: settledLabels(scene, placement),
    bounds: scene.bounds,
    whole: scene.whole,
  };
}
export const settledLabels = ({ labels, placement: own }: Pick<SpaceScene, "labels" | "placement">, placement: (Placement & { scale?: number }) | null | undefined = own): SpaceLabel[] =>
  placement ? labels.map((label) => (label.isGround ? label : { ...label, at: placer(placement)(label.at) })) : labels;

type Extent = [Vector, Vector];
function extentOf(points: Iterable<Vector>, [low, high]: Extent = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]]): Extent {
  const [least, most]: Extent = [[...low], [...high]];
  for (const p of points) {
    for (let i = 0; i < 3; i += 1) {
      const v = p[i]!;
      if (v < least[i]!) least[i] = v;
      if (v > most[i]!) most[i] = v;
    }
  }
  return [least, most];
}
const boundsOf = ([low, high]: Extent): Bounds => ({ center: scaled(add(low, high), 0.5), radius: Math.max(size(subtract(high, low)) / 2, 1e-3) });

/** What was made for the last few questions. Dragging asks for the same thing over and over. */
function remembering<T>(most: number): (key: string, make: () => T) => T {
  const known = new Map<string, T>();
  return (key, make) => {
    const found = known.get(key) ?? make();
    // Taken out and put back, so that the oldest is always the one longest unused.
    known.delete(key);
    known.set(key, found);
    if (known.size > most) known.delete(known.keys().next().value!);
    return found;
  };
}

interface Frame {
  showAxes: boolean;
  showGrid: boolean;
}
/**
 * Axes through the origin, with a grid beneath everything and numbers along
 * its edges, where the solid doesn't hide them. `stretch` is how far heights
 * are drawn from their true size.
 */
export function surroundings(frame: Frame, mesh: Mesh, { turnedUp = false, stretch = 1, placement = null as Placement | null } = {}): Pick<SpaceScene, "lines" | "labels" | "bounds"> {
  const known = grounds.get(mesh);
  const key = JSON.stringify([frame.showAxes, frame.showGrid, turnedUp, stretch, placement]);
  if (known?.key === key) return known.ground;
  const ground = groundFor(frame, extentOf(isInPlace(placement) ? mesh.points : mesh.points.map(placer(placement!))), turnedUp, stretch);
  grounds.set(mesh, { key, ground });
  return ground;
}
/** Moving a slice through a shape changes nothing around it. */
const grounds = new WeakMap<Mesh, { key: string; ground: Pick<SpaceScene, "lines" | "labels" | "bounds"> }>();

function groundFor({ showAxes, showGrid }: Frame, own: Extent, turnedUp: boolean, stretch: number): Pick<SpaceScene, "lines" | "labels" | "bounds"> {
  const whole = extentOf([[0, 0, 0]], own);
  const extent = boundsOf(showAxes ? whole : own);
  const [[x0, y0, floor], [x1, y1, top]] = whole;
  const steps = ticks(0, Math.max(x1 - x0, y1 - y0) || 1, 6);
  const step = (steps[1] ?? 1) - (steps[0] ?? 0);
  // Whole squares, with some ground showing on every side.
  const below = (v: number) => Math.floor(v / step - 0.15) * step;
  const above = (v: number) => Math.ceil(v / step + 0.15) * step;
  const [west, east, south, north] = [below(x0), above(x1), below(y0), above(y1)];
  const lines: SpaceLine[] = [];
  const labels: SpaceLabel[] = [];
  const count = (from: number, to: number) => Math.round((to - from) / step);
  if (showGrid) {
    for (let i = 0; i <= count(south, north); i += 1) lines.push({ points: [[west, south + i * step, floor], [east, south + i * step, floor]], color: PALETTE.grid, width: 1 });
    for (let i = 0; i <= count(west, east); i += 1) lines.push({ points: [[west + i * step, south, floor], [west + i * step, north, floor]], color: PALETTE.grid, width: 1 });
  }
  if (showAxes) {
    const past = (top - floor) * 0.2 + step * 0.2;
    // With y upwards, z comes towards the viewer.
    const axes: [Vector, Vector, string][] = [
      [[west, 0, 0], [east, 0, 0], "x"],
      turnedUp ? [[0, north, 0], [0, south, 0], "z"] : [[0, south, 0], [0, north, 0], "y"],
      [[0, 0, floor], [0, 0, top + past], turnedUp ? "y" : "z"],
    ];
    for (const [from, to, name] of axes) {
      lines.push({ points: [from, to], color: PALETTE.axis, width: 1.2 });
      labels.push({ at: add(to, scaled(subtract(to, from), 0.03)), text: name, color: PALETTE.ink });
    }
    const out = step * 0.3;
    for (const t of ticks(west, east, 6)) labels.push({ at: [t, south - out, floor], text: label(t), color: PALETTE.muted });
    for (const t of ticks(south, north, 6)) if (t !== south) labels.push({ at: [east + out, t, floor], text: label(turnedUp ? -t : t), color: PALETTE.muted });
    if (top > floor) lines.push({ points: [[west, south, floor], [west, south, top]], color: PALETTE.line, width: 1 });
    for (const t of ticks(floor / stretch, top / stretch, 5)) {
      const z = t * stretch;
      lines.push({ points: [[west, south, z], [west - out / 2, south - out / 2, z]], color: PALETTE.line, width: 1 });
      if (z - floor > (top - floor) * 0.04) labels.push({ at: [west - out, south - out, z], text: label(t), color: PALETTE.muted });
    }
  }
  const ground = showGrid || showAxes ? boundsOf(extentOf([[west, south, floor], [east, north, floor]], own)) : extent;
  for (const part of [...lines, ...labels]) part.isGround = true;
  // The far corners of the ground may run off the edge a little: the solid is what matters.
  return { lines, labels, bounds: { center: ground.center, radius: Math.max(extent.radius, ground.radius * 0.8) } };
}

export const edgesOf = (mesh: Mesh, wires: boolean, color: string): SpaceLine[] => [
  ...creases(mesh).map((points) => ({ points, color, width: 1.2 })),
  ...(wires ? mesh.wires.map((points) => ({ points, color, width: 0.8 })) : []),
];

type Look = Omit<SpaceScene, "bounds" | "placement">;
const lookOf = remembering<Look>(8);

export function solidScene(solid: Solid): SpaceScene {
  const { shape, radius, height, width, length, section, showEdges } = solid;
  const { whole, bodies, lines, labels } = lookOf(JSON.stringify([shape, radius, height, width, length, section, showEdges]), () => solidLook(solid));
  const placement: Placement = { position: solid.position, turn: fromAngles(solid.rotation) };
  const ground = surroundings(solid, whole, { placement });
  return { bodies, lines: [...ground.lines, ...lines], labels: [...ground.labels, ...labels], bounds: ground.bounds, whole, placement };
}

/** A solid by itself, as if it lay at the origin. */
function solidLook(solid: Solid): Look {
  const whole = solidMesh(solid);
  const below = baseBelow(solid);
  const cut = solid.section !== null && solid.shape !== "plane" && solid.section > 0 && solid.section < topOf(solid) ? cutAcross(whole, solid.section - below) : null;
  const bodies: Body[] = [];
  const lines: SpaceLine[] = [];
  const labels: SpaceLabel[] = [];
  if (cut) {
    bodies.push({ id: "body", mesh: cut.below, color: PALETTE.blue, opacity: 1 }, { id: "face", mesh: cut.face, color: PALETTE.ochre, opacity: 1 }, { id: "rest", mesh: cut.above, color: PALETTE.blue, opacity: 0.13 });
    lines.push({ points: [...cut.outline, cut.outline[0]!], color: PALETTE.ochre, width: 2 });
    lines.push(...edgesOf(cut.below, solid.showEdges, "#0f3a6b"), ...edgesOf(cut.above, false, "#8fa9c8"));
  } else {
    bodies.push({ id: "body", mesh: whole, color: PALETTE.blue, opacity: solid.shape === "plane" ? 0.75 : 1 });
    lines.push(...edgesOf(whole, solid.showEdges, "#0f3a6b"));
  }
  for (const { from, to, text } of measures(solid, below)) {
    lines.push({ points: [from, to], color: PALETTE.red, width: 1.8, onTop: true });
    labels.push({ at: scaled(add(from, to), 0.5), text, color: PALETTE.red });
  }
  return { whole, bodies, lines, labels };
}

/** Lines that mark the dimensions on the solid itself. */
function measures(s: Solid, below: number): { from: Vector; to: Vector; text: string }[] {
  const texts = Object.fromEntries(DIMENSIONS[s.shape].map(({ key, symbol }) => [key, `${symbol} = ${label(s[key], 5)}`]));
  const gap = 1.06;
  // Towards the usual viewpoint, and clear of the axes.
  const outwards = (z: number): Vector => [s.radius * Math.cos(-0.55), s.radius * Math.sin(-0.55), z];
  switch (s.shape) {
    case "sphere": return [{ from: [0, 0, 0], to: outwards(0), text: texts.radius! }];
    case "cylinder":
    case "cone":
      return [{ from: [0, 0, -below], to: outwards(-below), text: texts.radius! }, { from: [0, 0, -below], to: [0, 0, below], text: texts.height! }];
    case "cube": return [{ from: [-s.width / 2, (-s.width / 2) * gap, -below], to: [s.width / 2, (-s.width / 2) * gap, -below], text: texts.width! }];
    case "plane":
    case "cuboid": {
      const [x, y] = [s.length / 2, s.width / 2];
      const sides = [
        { from: [-x, -y * gap, -below] as Vector, to: [x, -y * gap, -below] as Vector, text: texts.length! },
        { from: [x * gap, -y, -below] as Vector, to: [x * gap, y, -below] as Vector, text: texts.width! },
      ];
      return s.shape === "plane" ? sides : [...sides, { from: [x * gap, -y * gap, -below], to: [x * gap, -y * gap, below], text: texts.height! }];
    }
  }
}

type Turning = Partial<FunctionValue> & Pick<FunctionValue, "json" | "variable"> & { low: number; high: number };
/** Solids made lately. Moving a slice through one, or turning it, needn’t build it again. */
const solids = remembering<{ mesh: Mesh; edges: SpaceLine[]; wires: SpaceLine[] }>(6);
const solidOf = ({ json, variable, low, high }: Turning, axis: Revolution["axis"], angle: number) =>
  solids(JSON.stringify([json, variable, low, high, axis, angle]), () => {
    const mesh = revolved(compile(json, [variable]), low, high, axis, angle);
    return { mesh, edges: edgesOf(mesh, false, "#5f83b0"), wires: mesh.wires.map((points) => ({ points, color: "#5f83b0", width: 0.8 })) };
  });
/** The flat region that a solid is turned from, and the lines round it. */
const regions = remembering<{ mesh: Mesh; lines: SpaceLine[] }>(6);
const regionOf = ({ json, variable, low, high }: Turning) =>
  regions(JSON.stringify([json, variable, low, high]), () => {
    const f = compile(json, [variable]);
    const xs = Array.from({ length: 97 }, (_, i) => low + ((high - low) * i) / 96);
    const curve = xs.map((x): Vector => upright([x, Number.isFinite(f(x)) ? f(x) : 0, 0]));
    const mesh: Mesh = { points: [...curve, ...xs.map((x): Vector => upright([x, 0, 0]))], triangles: [], wires: [] };
    for (let i = 0; i < 96; i += 1) mesh.triangles.push([i, 97 + i, i + 1], [i + 1, 97 + i, 98 + i]);
    return { mesh, lines: [{ points: curve, color: PALETTE.green, width: 2.6 }, { points: [low, high].map((x): Vector => upright([x, 0, 0])), color: PALETTE.green, width: 1.6 }] };
  });

export function revolutionScene(figure: Revolution, value: Turning): SpaceScene {
  const f = compile(value.json, [value.variable]);
  const { low, high } = value;
  const heights = (x: number) => (Number.isFinite(f(x)) ? f(x) : 0);
  const { mesh: whole } = solidOf(value, figure.axis, 360);
  const ground = surroundings(figure, whole, { turnedUp: true, placement: figure.placement });
  const lines = [...ground.lines];
  const bodies: Body[] = [];
  if (figure.angle > 0) {
    const { mesh, edges, wires } = solidOf(value, figure.axis, Math.min(360, figure.angle));
    bodies.push({ id: "solid", mesh, color: PALETTE.blue, opacity: figure.slice === null ? 0.92 : 0.34 });
    lines.push(...edges, ...(figure.showEdges ? wires : []));
  }
  // The flat region the solid is made from, where the turn starts.
  const region = regionOf(value);
  bodies.push({ id: "region", mesh: region.mesh, color: PALETTE.green, opacity: 0.55 });
  lines.push(...region.lines);
  if (figure.slice !== null) {
    const x = low + (high - low) * figure.slice;
    const y = heights(x);
    if (Math.abs(y) > 1e-9 && figure.angle > 0) {
      const mesh = sweptSlice(y, x, figure.axis, figure.angle);
      if (areaOf(mesh) > 1e-12) {
        bodies.push({ id: "slice", mesh, color: PALETTE.ochre, opacity: 0.85 });
        lines.push(...mesh.wires.map((points) => ({ points, color: PALETTE.ochre, width: 2 })));
      }
    }
    lines.push({ points: [upright([x, 0, 0]), upright([x, y, 0])], color: PALETTE.ochre, width: 3, onTop: true });
  }
  return { bodies, lines, labels: ground.labels, bounds: ground.bounds, whole, placement: figure.placement };
}

export interface SurfaceFacts {
  low: number;
  high: number;
  cropped: boolean;
  /** Heights are drawn at this multiple of their size, so a steep surface fits. */
  stretch: number;
}

/** `held` keeps heights at the multiple they were drawn at, while a hand is on one of them. */
export function surfaceScene(figure: Surface, f: (x: number, y: number) => number, held?: number): { scene: SpaceScene; facts: SurfaceFacts } | null {
  const mesh = surfaceMesh(f, figure.xRange, figure.yRange);
  if (!mesh) return null;
  const across = Math.max(figure.xRange[1] - figure.xRange[0], figure.yRange[1] - figure.yRange[0]);
  const tall = Math.max(mesh.high, 0) - Math.min(mesh.low, 0);
  const ratio = tall > 0 ? tall / across : 1;
  const stretch = held !== undefined ? held : ratio > 1.2 ? 10 ** Math.floor(Math.log10(1 / ratio) + 0.25) * (ratio * 10 ** Math.floor(Math.log10(1 / ratio) + 0.25) < 0.5 ? 2 : 1) : ratio < 0.02 && tall > 0 ? 10 ** Math.round(Math.log10(0.2 / ratio)) : 1;
  const drawn = stretch === 1 ? mesh : mapped(mesh, ([x, y, z]) => [x, y, z * stretch]);
  const ground = surroundings(figure, drawn, { stretch, placement: figure.placement });
  const lines = [...ground.lines];
  if (figure.showEdges) lines.push(...drawn.wires.map((points) => ({ points, color: "#0f3a6b", width: 0.8 })));
  const scene: SpaceScene = {
    bodies: [{ id: "surface", mesh: drawn, color: PALETTE.blue, opacity: figure.slice ? 0.72 : 0.94 }],
    lines,
    labels: ground.labels,
    bounds: ground.bounds,
    whole: drawn,
    placement: figure.placement,
  };
  if (figure.slice) {
    const { plane, meets } = sliceOf(figure, figure.slice, drawn, stretch);
    scene.bodies.push({ id: "slice", mesh: plane, color: PALETTE.ochre, opacity: 0.22 });
    scene.lines.push({ points: [...plane.points, plane.points[0]!], color: PALETTE.ochre, width: 1.2 }, ...meets.map((points) => ({ points, color: PALETTE.ochre, width: 3, onTop: true })));
  }
  return { scene, facts: { low: mesh.low, high: mesh.high, cropped: mesh.cropped, stretch } };
}

/** A flat cut across a surface, as tall as the surface is, and the curve where the two meet. */
function sliceOf({ xRange: [x0, x1], yRange: [y0, y1] }: Surface, { axis, at }: NonNullable<Surface["slice"]>, drawn: Mesh, stretch: number): { plane: Mesh; meets: Vector[][] } {
  const heights = drawn.points.map((p) => p[2]);
  const [low, high] = [Math.min(...heights), Math.max(...heights)];
  const where = axis === "z" ? at * stretch : at;
  const points: Vector[] = axis === "x" ? [[at, y0, low], [at, y1, low], [at, y1, high], [at, y0, high]] : axis === "y" ? [[x0, at, low], [x1, at, low], [x1, at, high], [x0, at, high]] : [[x0, y0, where], [x1, y0, where], [x1, y1, where], [x0, y1, where]];
  return { plane: { points, triangles: [[0, 1, 2], [0, 2, 3]], wires: [] }, meets: crossSection(drawn, ({ x: 0, y: 1, z: 2 } as const)[axis], where) };
}

/** The region with its slice, for the flat graph beside a solid of revolution. */
export const sliceAt = (figure: Revolution, low: number, high: number): number | null => (figure.slice === null ? null : low + (high - low) * figure.slice);
