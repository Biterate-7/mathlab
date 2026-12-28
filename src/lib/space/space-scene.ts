import type { FunctionValue } from "@/lib/math/area";
import { compile } from "@/lib/math/compile";
import { DIMENSIONS, topOf } from "@/lib/math/solids";
import type { Revolution, Solid, Surface, Vector } from "@/lib/notebook/figures";
import { PALETTE, label, ticks } from "@/lib/visualisation/scene";
import type { Bounds } from "./camera";
import { crossSection } from "./section";
import {
  add, areaOf, baseBelow, creases, cutAcross, mapped, placed, revolved, scaled, size, solidMesh, subtract, surfaceMesh, sweptSlice, upright, type Mesh,
} from "./geometry";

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
}
export interface SpaceLabel {
  at: Vector;
  text: string;
  color: string;
}
export interface SpaceScene {
  bodies: Body[];
  lines: SpaceLine[];
  labels: SpaceLabel[];
  bounds: Bounds;
}

function boundsOf(meshes: Mesh[], more: Vector[] = []): Bounds {
  const [low, high]: [Vector, Vector] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
  const include = (p: Vector) => {
    for (const i of [0, 1, 2] as const) {
      low[i] = Math.min(low[i], p[i]);
      high[i] = Math.max(high[i], p[i]);
    }
  };
  for (const mesh of meshes) mesh.points.forEach(include);
  more.forEach(include);
  const center = scaled(add(low, high), 0.5);
  return { center, radius: Math.max(size(subtract(high, low)) / 2, 1e-3) };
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
export function surroundings({ showAxes, showGrid }: Frame, meshes: Mesh[], { turnedUp = false, stretch = 1 } = {}): Pick<SpaceScene, "lines" | "labels" | "bounds"> {
  const extent = boundsOf(meshes, showAxes ? [[0, 0, 0]] : []);
  const all = [...meshes.flatMap((m) => m.points), [0, 0, 0] as Vector];
  const reach = (i: 0 | 1 | 2) => [Math.min(...all.map((p) => p[i])), Math.max(...all.map((p) => p[i]))] as const;
  const [[x0, x1], [y0, y1], [floor, top]] = [reach(0), reach(1), reach(2)];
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
  const ground = showGrid || showAxes ? boundsOf(meshes, [[west, south, floor], [east, north, floor]]) : extent;
  // The far corners of the ground may run off the edge a little: the solid is what matters.
  return { lines, labels, bounds: { center: ground.center, radius: Math.max(extent.radius, ground.radius * 0.8) } };
}

export const edgesOf = (mesh: Mesh, wires: boolean, color: string): SpaceLine[] => [
  ...creases(mesh).map((points) => ({ points, color, width: 1.2 })),
  ...(wires ? mesh.wires.map((points) => ({ points, color, width: 0.8 })) : []),
];

export function solidScene(solid: Solid): SpaceScene {
  const move = placed(solid.position, solid.rotation);
  const local = solidMesh(solid);
  const whole = mapped(local, move);
  const { lines, labels, bounds } = surroundings(solid, [whole]);
  const below = baseBelow(solid);
  const cut = solid.section !== null && solid.shape !== "plane" && solid.section > 0 && solid.section < topOf(solid) ? cutAcross(local, solid.section - below) : null;
  const bodies: Body[] = [];
  if (cut) {
    const [lower, upper, face] = [mapped(cut.below, move), mapped(cut.above, move), mapped(cut.face, move)];
    bodies.push({ id: "body", mesh: lower, color: PALETTE.blue, opacity: 1 }, { id: "face", mesh: face, color: PALETTE.ochre, opacity: 1 }, { id: "rest", mesh: upper, color: PALETTE.blue, opacity: 0.13 });
    const outline = cut.outline.map(move);
    lines.push({ points: [...outline, outline[0]!], color: PALETTE.ochre, width: 2 });
    lines.push(...edgesOf(lower, solid.showEdges, "#0f3a6b"), ...edgesOf(upper, false, "#8fa9c8"));
  } else {
    bodies.push({ id: "body", mesh: whole, color: PALETTE.blue, opacity: solid.shape === "plane" ? 0.75 : 1 });
    lines.push(...edgesOf(whole, solid.showEdges, "#0f3a6b"));
  }
  for (const { from, to, text } of measures(solid, below)) {
    const [a, b] = [move(from), move(to)];
    lines.push({ points: [a, b], color: PALETTE.red, width: 1.8, onTop: true });
    labels.push({ at: scaled(add(a, b), 0.5), text, color: PALETTE.red });
  }
  return { bodies, lines, labels, bounds };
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
const made = new Map<string, { mesh: Mesh; edges: SpaceLine[] }>();
const MOST_MADE = 6;
function solidOf({ json, variable, low, high }: Turning, axis: Revolution["axis"], angle: number): { mesh: Mesh; edges: SpaceLine[] } {
  const key = JSON.stringify([json, variable, low, high, axis, angle]);
  const known = made.get(key);
  // Taken out and put back, so that the oldest is always the one longest unused.
  made.delete(key);
  const mesh = known?.mesh ?? revolved(compile(json, [variable]), low, high, axis, angle);
  const solid = known ?? { mesh, edges: edgesOf(mesh, false, "#5f83b0") };
  made.set(key, solid);
  if (made.size > MOST_MADE) made.delete(made.keys().next().value!);
  return solid;
}

export function revolutionScene(figure: Revolution, value: Turning): SpaceScene {
  const f = compile(value.json, [value.variable]);
  const { low, high } = value;
  const heights = (x: number) => (Number.isFinite(f(x)) ? f(x) : 0);
  const { mesh: whole } = solidOf(value, figure.axis, 360);
  const { lines, labels, bounds } = surroundings(figure, [whole], { turnedUp: true });
  const xs = Array.from({ length: 97 }, (_, i) => low + ((high - low) * i) / 96);
  const curve = xs.map((x): Vector => upright([x, heights(x), 0]));
  const bodies: Body[] = [];
  if (figure.angle > 0) {
    const { mesh, edges } = solidOf(value, figure.axis, Math.min(360, figure.angle));
    bodies.push({ id: "solid", mesh, color: PALETTE.blue, opacity: figure.slice === null ? 0.92 : 0.34 });
    lines.push(...edges, ...(figure.showEdges ? mesh.wires.map((points) => ({ points, color: "#5f83b0", width: 0.8 })) : []));
  }
  // The flat region the solid is made from, where the turn starts.
  const strips: Mesh = { points: [...curve, ...xs.map((x): Vector => upright([x, 0, 0]))], triangles: [], wires: [] };
  for (let i = 0; i < 96; i += 1) strips.triangles.push([i, 97 + i, i + 1], [i + 1, 97 + i, 98 + i]);
  bodies.push({ id: "region", mesh: strips, color: PALETTE.green, opacity: 0.55 });
  lines.push({ points: curve, color: PALETTE.green, width: 2.6 });
  lines.push({ points: [low, high].map((x): Vector => upright([x, 0, 0])), color: PALETTE.green, width: 1.6 });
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
  return { bodies, lines, labels, bounds };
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
  const { lines, labels, bounds } = surroundings(figure, [drawn], { stretch });
  if (figure.showEdges) lines.push(...drawn.wires.map((points) => ({ points, color: "#0f3a6b", width: 0.8 })));
  const scene: SpaceScene = {
    bodies: [{ id: "surface", mesh: drawn, color: PALETTE.blue, opacity: figure.slice ? 0.72 : 0.94 }],
    lines,
    labels,
    bounds,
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
