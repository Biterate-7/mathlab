import { createStore, type StoreApi } from "zustand/vanilla";
import { REACH, between, type Grip, type Handle, type Pull } from "@/lib/hands/handles";
import type { Spot } from "@/lib/hands/types";
import { createPlot, type Plot } from "@/lib/math/plot";
import type { MathJson } from "@/lib/math/types";
import type { Viewport } from "@/lib/notebook/model";
import { shapeLatex, shapeOf, type Shape, type Window } from "@/lib/shape";
import { distanceToPlot } from "./near";
import { nearestOnPath } from "./path";
import { placeOf, pointAt } from "./pick";
import { formatCoordinate } from "./viewport";

/** A curve as the page has it: its equation, and what the maths engine read it as. */
export interface EditableCurve {
  id: string;
  color: string;
  latex: string;
  /** Null while its equation is still being read, or if it can’t be drawn. */
  json: MathJson | null;
}
interface Size {
  width: number;
  height: number;
}
interface EditorState {
  /** The curve being changed, as it is at this moment. It stays until the page has caught up with it. */
  live: { id: string; shape: Shape; latex: string; isHeld: boolean } | null;
  selectedId: string | null;
  /** Where the point that runs along the selected curve is, along x, y or t. */
  probe: { id: string; along: number } | null;
}

/** Curves are asked about many times between two pictures. */
const plots = new WeakMap<object, Plot | null>();
function plotOf(json: MathJson): Plot | null {
  const known = typeof json === "object" ? plots.get(json) : undefined;
  if (known !== undefined) return known;
  const result = createPlot(json);
  const plot = result.status === "plot" ? result.plot : null;
  if (typeof json === "object") plots.set(json, plot);
  return plot;
}

const windowOf = (v: Viewport): Window => ({ left: v.xMin, right: v.xMax, bottom: v.yMin, top: v.yMax });
/** Handles this far outside the graph are still worth showing, since part of them is on it. */
const MARGIN = 4;

/**
 * Lets the curves of a flat graph be taken hold of. What is held is a control
 * of the curve’s mathematics, so a parabola pulled wider is a parabola with
 * another equation. The curve on screen is always drawn from that equation.
 */
export class CurveEditor {
  readonly store: StoreApi<EditorState> = createStore(() => ({ live: null, selectedId: null, probe: null }));
  private curves: EditableCurve[] = [];
  /** Kept for as long as the equation is the one the shape was written as, so that whatever stayed put in the last drag stays put in the next. */
  private readonly shapes = new Map<string, { latex: string; json: MathJson; shape: Shape | null }>();

  constructor(private readonly commit: (id: string, latex: string, label: string) => void) {}

  /** The curves as the page has them now. */
  update(curves: EditableCurve[]): void {
    this.curves = curves;
    for (const id of this.shapes.keys()) if (!curves.some((c) => c.id === id)) this.shapes.delete(id);
    const { live } = this.store.getState();
    if (!live) return;
    const now = curves.find((c) => c.id === live.id);
    // The page has read the new equation, or it was changed in some other way.
    if (!live.isHeld && (!now || now.json !== null || now.latex !== live.latex)) this.store.setState({ live: null });
    else if (live.isHeld && !now) this.store.setState({ live: null });
  }

  select(id: string | null): void {
    const { selectedId, probe } = this.store.getState();
    if (selectedId !== id) this.store.setState({ selectedId: id, probe: probe?.id === id ? probe : null });
  }
  /** The curve whose handles are shown: the chosen one, or the first that has any. */
  get selected(): EditableCurve | null {
    const { live, selectedId } = this.store.getState();
    const id = live?.isHeld ? live.id : selectedId;
    return this.curves.find((c) => c.id === id) ?? this.curves.find((c) => c.json !== null) ?? null;
  }

  private shape(curve: EditableCurve, window: Window): Shape | null {
    const { live } = this.store.getState();
    if (live?.id === curve.id) return live.shape;
    const known = this.shapes.get(curve.id);
    if (known?.latex === curve.latex && (curve.json === null || known.json === curve.json || known.shape !== null)) return known.shape;
    if (!curve.json) return null;
    const shape = shapeOf(curve.json, window);
    this.shapes.set(curve.id, { latex: curve.latex, json: curve.json, shape });
    return shape;
  }

  handles(v: Viewport, size: Size): Handle[] {
    const window = windowOf(v);
    const { selected } = this;
    const handles: Handle[] = [];
    if (selected) {
      const shape = this.shape(selected, window);
      for (const control of shape?.controls(window) ?? []) {
        const at = placeOf(control, v, size);
        handles.push({
          id: `${selected.id}:${control.id}`,
          label: control.label,
          value: describe(control, v),
          color: selected.color,
          moves: control.moves,
          spot: isOn(at, size) ? at : null,
          grab: (from) =>
            this.hold(selected, shape!, `${control.label} moved`, (to) => {
              const spot = { left: at.left + to.left - from.left, top: at.top + to.top - from.top };
              return shape!.drag(control.id, pointAt(spot, v, size), window);
            }),
        });
      }
      const probe = this.probe(selected, shape, v, size);
      if (probe) handles.push(probe);
    }
    for (const curve of this.curves) {
      const shape = this.shape(curve, window);
      const plot = shape && plotOf(shape.json);
      if (!shape || !plot || plot.kind === "point") continue;
      handles.push({
        id: `${curve.id}:body`,
        label: shape.name,
        look: "body",
        color: curve.color,
        spot: null,
        distance: (at) => distanceToPlot(plot, at, v, size),
        grab: (from) => {
          const start = pointAt(from, v, size);
          return this.hold(curve, shape, `${shape.name} moved`, (to) => {
            const end = pointAt(to, v, size);
            return shape.shift(end.x - start.x, end.y - start.y, window);
          });
        },
      });
    }
    return handles;
  }

  /** Both hands change the size of a curve that has one, such as a circle or a path, and carry it along. */
  gather(v: Viewport, size: Size): Grip | null {
    const window = windowOf(v);
    const { selected } = this;
    const shape = selected && this.shape(selected, window);
    const controls = shape?.controls(window) ?? [];
    const [centre, edge] = [controls.find((c) => c.id === "centre"), controls.find((c) => c.id === "right" || c.id === "size")];
    if (!selected || !shape || !edge || shape.name === "Ellipse") return null;
    let by: Pull = { factor: 1, dx: 0, dy: 0, twist: 0 };
    let grip: Grip | null = null;
    const sized = (factor: number): Shape => {
      if (centre) return shape.drag(edge.id, { x: centre.x + (edge.x - centre.x) * factor, y: edge.y }, window);
      // The corner of a path’s box moves away from the middle of the box.
      const middle = middleOf(shape, window);
      return shape.drag(edge.id, { x: middle.x + (edge.x - middle.x) * factor, y: middle.y + (edge.y - middle.y) * factor }, window);
    };
    const [across, up] = [(v.xMax - v.xMin) / size.width, (v.yMax - v.yMin) / size.height];
    const take = () => (grip ??= this.hold(selected, shape, "Size changed", () => {
      const larger = sized(by.factor);
      return by.dx === 0 && by.dy === 0 ? larger : larger.shift(by.dx * across, -by.dy * up, window);
    }));
    return {
      move: () => undefined,
      stretch: (pull) => {
        by = pull;
        take().move({ left: 0, top: 0 });
      },
      drop: () => grip?.drop(),
    };
  }

  /** Takes hold of a curve. Everything is worked out from the shape as it was then, so nothing builds up along the way. */
  private hold(curve: EditableCurve, start: Shape, label: string, next: (to: Spot) => Shape): Grip {
    let shape = start;
    const before = shapeLatex(start);
    this.select(curve.id);
    return {
      move: (to) => {
        const moved = next(to);
        // Some places can’t be reached. The curve then waits where it was last.
        if (!plotOf(moved.json)) return;
        shape = moved;
        this.store.setState({ live: { id: curve.id, shape, latex: shapeLatex(shape), isHeld: true } });
      },
      drop: () => {
        const { live } = this.store.getState();
        if (live?.id !== curve.id || !live.isHeld) return;
        if (live.latex === before) return this.store.setState({ live: null });
        this.store.setState({ live: { ...live, isHeld: false } });
        this.shapes.set(curve.id, { latex: live.latex, json: shape.json, shape });
        this.commit(curve.id, live.latex, label);
      },
    };
  }

  /** A point that runs along the curve and says how steep it is there. It changes nothing. */
  private probe(curve: EditableCurve, shape: Shape | null, v: Viewport, size: Size): Handle | null {
    const json = shape?.json ?? curve.json;
    const plot = json === null ? null : plotOf(json);
    if (!plot || plot.kind === "point" || plot.kind === "implicit") return null;
    const { probe } = this.store.getState();
    const on = runner(plot);
    const along = clampTo(plot, probe?.id === curve.id ? probe.along : startOf(plot, v), v);
    const { x, y } = on(along);
    const at = placeOf({ x, y }, v, size);
    const step = (plot.kind === "parametric" ? plot.to - plot.from : v.xMax - v.xMin) * 1e-5;
    const [before, after] = [on(along - step), on(along + step)];
    const slope = (after.y - before.y) / (after.x - before.x);
    const isSteep = Math.abs(after.x - before.x) < 1e-6 * Math.abs(after.y - before.y);
    return {
      id: `${curve.id}:probe`,
      label: "Point on the curve",
      value: `${describe({ x, y }, v)}${isSteep ? ", upright" : Number.isFinite(slope) ? `, slope ${formatCoordinate(slope, 10)}` : ""}`,
      look: "ring",
      color: curve.color,
      spot: Number.isFinite(at.left) && Number.isFinite(at.top) && isOn(at, size) ? at : null,
      grab: (from) => ({
        move: (to) => {
          const spot = { left: at.left + to.left - from.left, top: at.top + to.top - from.top };
          const next = nearestAlong(plot, spot, v, size);
          if (next !== null) this.store.setState({ probe: { id: curve.id, along: next } });
        },
        drop: () => undefined,
      }),
    };
  }
}

const isOn = (at: Spot, size: Size) => at.left >= -MARGIN && at.top >= -MARGIN && at.left <= size.width + MARGIN && at.top <= size.height + MARGIN;
const describe = (p: { x: number; y: number }, v: Viewport) => `(${formatCoordinate(p.x, v.xMax - v.xMin)}, ${formatCoordinate(p.y, v.yMax - v.yMin)})`;

function middleOf(shape: Shape, window: Window) {
  const plot = plotOf(shape.json);
  if (plot?.kind !== "parametric") return { x: (window.left + window.right) / 2, y: (window.bottom + window.top) / 2 };
  const { x, y, from, to } = plot;
  const ts = Array.from({ length: 121 }, (_, i) => from + ((to - from) * i) / 120);
  const half = (values: number[]) => (Math.min(...values) + Math.max(...values)) / 2;
  return { x: half(ts.map(x)), y: half(ts.map(y)) };
}

type Line = Exclude<Plot, { kind: "point" | "implicit" }>;
const runner = (plot: Line) => (along: number) =>
  plot.kind === "y-of-x" ? { x: along, y: plot.f(along) } : plot.kind === "x-of-y" ? { x: plot.f(along), y: along } : { x: plot.x(along), y: plot.y(along) };

function clampTo(plot: Line, along: number, v: Viewport): number {
  const [low, high] = plot.kind === "parametric" ? [plot.from, plot.to] : plot.kind === "y-of-x" ? [v.xMin, v.xMax] : [v.yMin, v.yMax];
  return Math.min(high, Math.max(low, along));
}

/** Somewhere on screen, clear of the middle, where the curve’s own handles usually are. */
function startOf(plot: Line, v: Viewport): number {
  const [low, high] = plot.kind === "parametric" ? [plot.from, plot.to] : plot.kind === "y-of-x" ? [v.xMin, v.xMax] : [v.yMin, v.yMax];
  const on = runner(plot);
  const places = [0.68, 0.3, 0.6, 0.4, 0.56, 0.44, 0.75, 0.25, 0.52].map((share) => low + (high - low) * share);
  return places.find((along) => { const p = on(along); return p.x > v.xMin && p.x < v.xMax && p.y > v.yMin && p.y < v.yMax; }) ?? places[0]!;
}

function nearestAlong(plot: Line, spot: Spot, v: Viewport, size: Size): number | null {
  if (plot.kind === "parametric") return nearestOnPath(plot, (x, y) => placeOf({ x, y }, v, size), spot)?.t ?? null;
  const here = pointAt(spot, v, size);
  const [middle, unit] = plot.kind === "y-of-x" ? [here.x, (v.xMax - v.xMin) / size.width] : [here.y, (v.yMax - v.yMin) / size.height];
  const on = runner(plot);
  let [best, least] = [null as number | null, Infinity];
  // On a steep stretch, the nearest place isn’t straight above or below.
  for (let d = -REACH; d <= REACH; d += 1) {
    const p = placeOf(on(middle + d * unit), v, size);
    const away = Number.isFinite(p.left) && Number.isFinite(p.top) ? between(p, spot) : Infinity;
    if (away < least) [best, least] = [middle + d * unit, away];
  }
  return best;
}
