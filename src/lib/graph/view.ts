import type { Layer } from "@/lib/grapher/runtime/layers";
import type { Pen } from "@/lib/grapher/render/pen";
import { paintPlane } from "@/lib/grapher/render/plane";
import { onceAFrame } from "@/lib/grapher/runtime/soon";
import { windowFor } from "@/lib/grapher/runtime/view";
import type { Window } from "@/lib/grapher/sampling/curve";
import type { Viewport } from "@/lib/notebook/model";
import { inkOn } from "@/lib/theme/ink";
import { curveLayer, regionLayer, settingsOf } from "./curves";
import { nearestOnPath } from "./path";
import type { Curve, GraphView, GraphViewOptions, Region, TracePoint } from "./types";
import { equalizeScale, panViewport, sameViewport, viewFrom, zoomViewport } from "./viewport";

const TRACE_DISTANCE = 14;
const POINT_DISTANCE = 6;

/** A flat graph of curves that are given to it, drawn by the painter that draws every graph. */
export function createGraphView(host: HTMLElement, options: GraphViewOptions): GraphView {
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  Object.assign(canvas.style, { position: "absolute", inset: "0", width: "100%", height: "100%" });
  const pen = canvas.getContext("2d");
  if (!pen) throw new Error("This browser can’t draw on a canvas.");
  host.append(canvas);

  let { display, theme } = options;
  // A canvas can't be coloured by variables, so what they come to is read for it.
  let ink = inkOn(host);
  let [width, height] = [host.clientWidth, host.clientHeight];
  let curves: Curve[] = [];
  let regions: Region[] = [];
  const fit = (v: Viewport) => (display.equalScale ? equalizeScale(v, width, height) : v);
  let viewport = fit(options.viewport);

  /** What was drawn last, which still serves while the graph is moved a little. */
  let window: Window | null = null;
  const sampled = new Map<string, { curve: Curve; layer: Layer }>();
  let filled: Layer[] = [];

  const paint = () => {
    if (width <= 0 || height <= 0) return;
    const [view, size] = [viewFrom(viewport), { width, height }];
    const next = windowFor(view, size, window);
    if (next !== window) sampled.clear();
    window = next;
    const layers = curves.map((curve) => {
      const before = sampled.get(curve.id);
      if (before && before.curve.plot === curve.plot && before.curve.color === curve.color) return before.layer;
      const layer = curveLayer(curve, next);
      sampled.set(curve.id, { curve, layer });
      return layer;
    });
    const ratio = Math.min(3, globalThis.devicePixelRatio || 1);
    const [wide, tall] = [Math.round(width * ratio), Math.round(height * ratio)];
    if (canvas.width !== wide || canvas.height !== tall) [canvas.width, canvas.height] = [wide, tall];
    pen.setTransform(ratio, 0, 0, ratio, 0, 0);
    paintPlane(pen as Pen, { view, size, settings: settingsOf(display, theme), steps: { x: null, y: null }, layers: [...filled, ...layers].map((layer) => ({ ...layer, color: ink(layer.color) })), pictures: [], imageOf: () => null });
  };
  const paintSoon = onceAFrame(paint);

  const navigate = (next: Viewport) => {
    if (sameViewport(next, viewport)) return;
    viewport = next;
    paintSoon();
    options.onNavigate(viewport);
  };

  // One finger or the mouse moves the graph. Two fingers also zoom it.
  const held = new Map<number, { x: number; y: number }>();
  const middle = () => {
    const all = [...held.values()];
    const [x, y] = [all.reduce((sum, p) => sum + p.x, 0) / all.length, all.reduce((sum, p) => sum + p.y, 0) / all.length];
    return { x, y, spread: all.length > 1 ? Math.hypot(all[0]!.x - all[1]!.x, all[0]!.y - all[1]!.y) : 0 };
  };
  const onDown = (event: PointerEvent) => {
    if (event.button !== 0 || held.size > 1) return;
    held.set(event.pointerId, { x: event.clientX, y: event.clientY });
    canvas.setPointerCapture(event.pointerId);
  };
  const onMove = (event: PointerEvent) => {
    if (!held.has(event.pointerId) || width <= 0 || height <= 0) return;
    const before = middle();
    held.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const now = middle();
    const moved = panViewport(viewport, (before.x - now.x) / width, (now.y - before.y) / height);
    const bounds = host.getBoundingClientRect();
    navigate(before.spread > 0 && now.spread > 0 ? zoomViewport(moved, before.spread / now.spread, (now.x - bounds.left) / width, 1 - (now.y - bounds.top) / height) : moved);
  };
  const onUp = (event: PointerEvent) => void held.delete(event.pointerId);
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onUp);
  paint();

  return {
    setCurves(next) {
      curves = next;
      for (const id of sampled.keys()) if (!curves.some((curve) => curve.id === id)) sampled.delete(id);
      paintSoon();
    },
    setRegions(next) {
      if (next === regions) return;
      regions = next;
      filled = regions.map(regionLayer);
      paintSoon();
    },
    setDisplay(next) {
      const isEqualized = next.equalScale && !display.equalScale;
      display = next;
      paintSoon();
      if (isEqualized) navigate(fit(viewport));
    },
    setTheme(next) {
      if (next === theme) return;
      theme = next;
      ink = inkOn(host);
      paintSoon();
    },
    setViewport(next) {
      viewport = fit(next);
      paintSoon();
    },
    getViewport: () => viewport,
    zoom: (factor, at) => navigate(zoomViewport(viewport, factor, at && width ? at.left / width : 0.5, at && height ? 1 - at.top / height : 0.5)),
    pan: (right, up) => navigate(panViewport(viewport, right, up)),
    resize(nextWidth, nextHeight) {
      if (nextWidth === width && nextHeight === height) return;
      [width, height] = [nextWidth, nextHeight];
      viewport = fit(viewport);
      // At once, as a canvas that is stretched until the next frame flickers.
      paint();
    },
    trace: (left, top) => tracePoint(curves, viewport, width, height, left, top),
    destroy() {
      paintSoon.cancel();
      sampled.clear();
      canvas.remove();
    },
  };
}

export function tracePoint(curves: readonly Curve[], v: Viewport, width: number, height: number, left: number, top: number): TracePoint | null {
  const toX = (px: number) => v.xMin + ((v.xMax - v.xMin) * px) / width;
  const toY = (px: number) => v.yMax - ((v.yMax - v.yMin) * px) / height;
  const fromX = (x: number) => ((x - v.xMin) / (v.xMax - v.xMin)) * width;
  const fromY = (y: number) => ((v.yMax - y) / (v.yMax - v.yMin)) * height;

  let best: TracePoint | null = null;
  let distance = TRACE_DISTANCE;
  for (const { id: curveId, color, plot } of curves) {
    if (plot.kind === "implicit") continue;
    if (plot.kind === "parametric") {
      const near = nearestOnPath(plot, (x, y) => ({ left: fromX(x), top: fromY(y) }), { left, top });
      if (!near || near.away >= distance) continue;
      distance = near.away;
      best = { curveId, color, x: near.x, y: near.y, left: near.left, top: near.top };
      continue;
    }
    if (plot.kind === "point") {
      // A marked point wins over a curve that passes through it.
      const [px, py] = [fromX(plot.x), fromY(plot.y)];
      const away = Math.hypot(px - left, py - top) / 2;
      if (away >= Math.min(distance, POINT_DISTANCE)) continue;
      distance = 0;
      best = { curveId, color, x: plot.x, y: plot.y, left: px, top: py };
      continue;
    }
    const isUpright = plot.kind === "y-of-x";
    const x = isUpright ? toX(left) : plot.f(toY(top));
    const y = isUpright ? plot.f(toX(left)) : toY(top);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const away = isUpright ? Math.abs(fromY(y) - top) : Math.abs(fromX(x) - left);
    if (away >= distance) continue;
    distance = away;
    best = { curveId, color, x, y, left: fromX(x), top: fromY(y) };
  }
  return best;
}
