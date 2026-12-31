import { plainNumber } from "../engine/write";
import type { Shape } from "../engine/values";
import type { GraphSettings, SpaceView } from "../project/model";
import type { Layer } from "../runtime/layers";
import { throughBox, type Box } from "../sampling/space";
import type { P3 } from "./space-camera";
import { ticksFor } from "./ticks";

/** The straight lines, flat pieces, balls and arrows that points and shapes come to in space. */
export interface Solidish {
  /** Runs of points, in the graph's own numbers. */
  lines: P3[][];
  /** Each a fan of triangles. */
  faces: P3[][];
  balls: { c: P3; r: number }[];
  arrows: { from: P3; to: P3 }[];
  points: P3[];
}
export const in3 = (p: readonly number[]): P3 => [p[0] ?? NaN, p[1] ?? NaN, p[2] ?? 0];
const isFinite3 = (p: P3) => p.every(Number.isFinite);
export const boxOf = ({ x, y, z }: Pick<SpaceView, "x" | "y" | "z">): Box => ({ x, y, z });
export const isInBox = (p: P3, box: Box): boolean => [box.x, box.y, box.z].every(([low, high], i) => p[i]! >= low - (high - low) * 1e-9 && p[i]! <= high + (high - low) * 1e-9);

export function solidish({ marks, shapes, joined }: Pick<Layer, "marks" | "shapes" | "joined">, box: Box): Solidish {
  const out: Solidish = { lines: [], faces: [], balls: [], arrows: [], points: [] };
  for (const { at } of marks) {
    const p = in3(at);
    if (isInBox(p, box)) out.points.push(p);
  }
  for (const run of joined) out.lines.push(Array.from({ length: run.length / 2 }, (_, i): P3 => [run[2 * i]!, run[2 * i + 1]!, 0]));
  for (const shape of shapes) add(shape, box, out);
  return out;
}
function add(shape: Shape, box: Box, out: Solidish): void {
  switch (shape.s) {
    case "segment": case "vector": case "line": case "ray": {
      const [a, b] = [in3(shape.a), in3(shape.b)];
      if (!isFinite3(a) || !isFinite3(b)) return;
      const isOpen = shape.s === "line" || shape.s === "ray";
      const ends = throughBox(a, b, box, shape.s === "line" ? -Infinity : 0, isOpen ? Infinity : 1);
      if (!ends) return;
      out.lines.push([...ends]);
      if (shape.s === "vector" && isInBox(b, box)) out.arrows.push({ from: a, to: b });
      return;
    }
    case "polygon": {
      const corners = shape.pts.map(in3);
      if (corners.length < 2 || !corners.every(isFinite3)) return;
      out.lines.push([...corners, corners[0]!]);
      if (corners.length > 2) out.faces.push(corners);
      return;
    }
    case "sphere":
      if (isFinite3(in3(shape.c)) && shape.r > 0) out.balls.push({ c: in3(shape.c), r: shape.r });
      return;
    case "circle": case "arc": {
      const [from, by] = shape.s === "arc" ? [shape.from, shape.by] : [0, 2 * Math.PI];
      if (!Number.isFinite(shape.r)) return;
      out.lines.push(Array.from({ length: 121 }, (_, i): P3 => {
        const a = from + (by * i) / 120;
        return [shape.c[0]! + shape.r * Math.cos(a), shape.c[1]! + shape.r * Math.sin(a), shape.c[2] ?? 0];
      }));
    }
  }
}

/** Axes, the grid on the ground, and the edges of the box. */
export interface Frame {
  minor: P3[][];
  axes: P3[][];
  edges: P3[][];
  labels: { at: P3; text: string; isName: boolean }[];
}
export function frameOf(box: Box, settings: GraphSettings): Frame {
  const out: Frame = { minor: [], axes: [], edges: [], labels: [] };
  const spans = [box.x, box.y, box.z];
  /** Zero if it can be seen, and otherwise the nearest side. */
  const zero = spans.map(([low, high]) => Math.min(high, Math.max(low, 0))) as unknown as P3;
  const ticks = spans.map((span) => ticksFor(span, 300, { step: null, divisions: 1, isPi: settings.isPi && !settings.isDegrees }, 52));
  const put = (i: number, v: number, base: P3): P3 => base.map((old, k) => (k === i ? v : old)) as unknown as P3;
  if (settings.grid !== "none") {
    for (const [i, j] of [[0, 1], [1, 0]] as const) for (const v of ticks[i]!.major) {
      const start = put(i, v, zero);
      out.minor.push([put(j, spans[j]![0], start), put(j, spans[j]![1], start)]);
    }
  }
  for (let i = 0; i < 3; i += 1) {
    const [j, k] = [(i + 1) % 3, (i + 2) % 3];
    for (const a of spans[j]!) for (const b of spans[k]!) {
      const base = put(j, a, put(k, b, zero));
      out.edges.push([put(i, spans[i]![0], base), put(i, spans[i]![1], base)]);
    }
    if (settings.hasAxes) out.axes.push([put(i, spans[i]![0], zero), put(i, spans[i]![1], zero)]);
    if (settings.hasNumbers) for (const v of ticks[i]!.major) if (Math.abs(v) > ticks[i]!.step * 1e-9 && Math.abs(v - spans[i]![1]) > ticks[i]!.step * 0.3) out.labels.push({ at: put(i, v, zero), text: ticks[i]!.label(v), isName: false });
    if (settings.hasAxes) {
      const [low, high] = spans[i]!;
      out.labels.push({ at: put(i, high + (high - low) * 0.045, zero), text: [settings.xLabel, settings.yLabel, settings.zLabel][i]!.trim() || "xyz"[i]!, isName: true });
    }
  }
  return out;
}
export const place3 = (p: P3, precision: number): string => `(${p.map((v) => plainNumber(v, precision)).join(", ")})`;
