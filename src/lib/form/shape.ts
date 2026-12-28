import { significant } from "@/lib/math/formula";
import type { MathJson } from "@/lib/math/types";
import { snap, type Shape, type Window } from "@/lib/shape";
import { pathShape, type PathPoint } from "@/lib/shape/paths";
import { functionIn, heightened, profileOf } from "@/lib/visualisation/profile";
import { opened } from "@/lib/shape/read";
import { placesAlong, pointsOf, type FormPath } from "./read";

/**
 * A path that can be taken hold of. One that is really a function, (t, f(t)), is
 * changed as the function it is, by its vertex or its amplitude. Any other is
 * changed by the points it runs through.
 */
export interface HeldPath {
  points: PathPoint[];
  /** Null if it can't go there. `spans` is how much of each axis is in the picture. */
  drag(id: string, to: number[], spans: number[]): FormPath | null;
  shift(by: number[], spans: number[]): FormPath;
  scale(by: number): FormPath;
}

export function heldPath(path: FormPath, spans: number[]): HeldPath {
  const { parts, parameter, from, to } = path;
  const along = parts.length === 2 ? parts.findIndex((part) => opened(part) === parameter) : -1;
  const shape = along < 0 ? null : heldFunction(path, along as 0 | 1);
  if (shape) return shape;
  const held = pathShape(parts, parameter, from, to, spans);
  const become = (next: { parts: MathJson[] }): FormPath => ({ ...path, parts: next.parts });
  return {
    points: held.points,
    drag: (id, place, view) => become(held.drag(id, place, view)),
    shift: (by, view) => become(held.shift(by, view)),
    scale: (by) => become(held.scale(by)),
  };
}

function heldFunction(path: FormPath, along: 0 | 1): HeldPath | null {
  const { parts, parameter, from, to } = path;
  const up = along === 0 ? 1 : 0;
  const json = parts[up]!;
  const f = pointsOf(path);
  const heights = placesAlong(path, 60).map((t) => f(t)[up]!);
  const [least, most] = [Math.min(...heights), Math.max(...heights)];
  const span = to - from;
  const room = Math.max(most - least, span) * 0.6;
  const window: Window = { left: from - span * 0.3, right: to + span * 0.3, bottom: least - room, top: most + room };
  const shape: Shape | null = profileOf({ json, variable: parameter }, window);
  if (!shape) return null;
  const become = (next: MathJson, range: Partial<FormPath> = {}): FormPath => ({ ...path, ...range, parts: along === 0 ? [parameter, next] : [next, parameter] });
  const placed = (x: number, y: number) => (along === 0 ? [x, y] : [y, x]);
  const controls = shape.controls(window).filter((c) => c.x >= from - span * 0.02 && c.x <= to + span * 0.02);
  // The ends are where the drawing stopped, unless the function has a point of its own there.
  const ends = ([["from", "Start", from], ["to", "End", to]] as const).filter(([, , t]) => !controls.some((c) => Math.abs(c.x - t) < span * 0.04));
  return {
    points: [...controls.map((c) => ({ id: c.id, label: c.label, at: placed(c.x, c.y) })), ...ends.map(([id, label, t]) => ({ id: `end:${id}`, label, at: f(t) }))],
    drag(id, place, view) {
      const [x, y] = [place[along]!, place[up]!];
      if (!id.startsWith("end:")) return become(functionIn(shape.drag(id, { x, y }, window)));
      const t = snap(x, view[along]!);
      const range = id === "end:from" ? { from: Math.min(t, to - span * 0.05) } : { to: Math.max(t, from + span * 0.05) };
      const next = become(json, range);
      return placesAlong(next, 60).every((v) => pointsOf(next)(v).every(Number.isFinite)) ? next : null;
    },
    shift(by, view) {
      const [dx, dy] = [snap(by[along]!, view[along]!), snap(by[up]!, view[up]!)];
      const round = (v: number) => significant(v, 10);
      return become(functionIn(shape.shift(dx, dy, window)), { from: round(from + dx), to: round(to + dx) });
    },
    scale: (by) => become(heightened(json, parameter, by)),
  };
}
