import type { View } from "../project/model";
import { unlessSlow } from "../engine/guard";
import { findingsOf } from "../sampling/draw";
import { layersOf } from "./layers";
import type { Session } from "./session";
import { spanOf } from "./view";

const MOST_CURVES = 12;
/** For looking at one curve over one stretch. */
const PATIENCE = 400;

/** Somewhere to look from that takes in everything of interest, or null if there is nothing to go by. */
export function fittingView(session: Session): View | null {
  const xs: number[] = [];
  const ys: number[] = [];
  const add = (x: number | undefined, y: number | undefined) => {
    if (x === undefined || y === undefined || !Number.isFinite(x) || !Number.isFinite(y)) return;
    xs.push(x);
    ys.push(y);
  };
  const layers = layersOf(session);
  for (const { marks, shapes, joined } of layers) {
    for (const { at } of marks) add(at[0], at[1]);
    for (const run of joined) for (let i = 0; i < run.length; i += 2) add(run[i], run[i + 1]);
    for (const shape of shapes) {
      if (shape.s === "polygon") for (const p of shape.pts) add(p[0], p[1]);
      else if ("c" in shape) for (const way of [-1, 1]) add(shape.c[0]! + way * shape.r, shape.c[1]! + way * shape.r);
      else for (const p of [shape.a, shape.b]) add(p[0], p[1]);
    }
  }
  const { view, size, engine } = session;
  const curves = layers.filter((layer) => layer.drawn && layer.drawn.strokes.length > 0).slice(0, MOST_CURVES);
  for (const { id, drawn } of curves) {
    // A curve that stays inside what was sampled is taken in whole.
    const [left, right, low, high] = bounds(drawn!.strokes.map((s) => s.points));
    const isWhole = left > view.x[0] - spanOf(view.x) * 0.19 && right < view.x[1] + spanOf(view.x) * 0.19 && low > view.y[0] - spanOf(view.y) * 0.19 && high < view.y[1] + spanOf(view.y) * 0.19;
    if (isWhole) {
      add(left, low);
      add(right, high);
      continue;
    }
    for (const reach of [10, 60, 400]) {
      const found = unlessSlow(PATIENCE, () => findingsOf(engine, id, curves.map((c) => c.id).filter((other) => other !== id), { x: [-reach, reach], y: [-reach * 4, reach * 4], width: size.width || 800, height: size.height || 600 }), null);
      if (!found) break;
      const { features } = found;
      if (features.length === 0) continue;
      for (const { x, y } of features.filter((f) => f.kind !== "inflection").slice(0, 24)) add(x, y);
      break;
    }
  }
  if (xs.length === 0) return null;
  const around = (values: number[]): [number, number] => {
    const [low, high] = [Math.min(...values), Math.max(...values)];
    const middle = (low + high) / 2;
    const half = Math.max((high - low) / 2, Math.abs(middle) * 0.1, 1) * 1.25;
    return [middle - half, middle + half];
  };
  return { x: around(xs), y: around(ys) };
}
function bounds(runs: readonly ArrayLike<number>[]): [number, number, number, number] {
  let [left, right, low, high] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const run of runs) for (let i = 0; i + 1 < run.length; i += 2) {
    left = Math.min(left, run[i]!);
    right = Math.max(right, run[i]!);
    low = Math.min(low, run[i + 1]!);
    high = Math.max(high, run[i + 1]!);
  }
  return [left, right, low, high];
}
