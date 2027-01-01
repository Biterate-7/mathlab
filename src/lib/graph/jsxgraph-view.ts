import JXG from "jsxgraph";
import type { Viewport } from "@/lib/notebook/model";
import { onScreen } from "@/lib/theme/ink";
import { PALETTE, PAPER } from "@/lib/visualisation/scene";
import type { Curve, GraphDisplay, GraphView, GraphViewOptions, Region, TracePoint } from "./types";
import { nearestOnPath } from "./path";
import { equalizeScale, panViewport, sameViewport, zoomViewport } from "./viewport";

/** GraphView on top of JSXGraph (MIT licensed option). */
const COLORS = { axis: onScreen(PALETTE.axis), grid: onScreen(PALETTE.grid), label: onScreen(PALETTE.muted) };
const TRACE_DISTANCE = 14;
const POINT_DISTANCE = 6;

type Element = JXG.GeometryElement;
interface Drawn {
  curve: Curve;
  element: Element;
  /** What the element is drawn from. It can be exchanged for another of its kind, so that a curve that is dragged is never made anew. */
  now: { plot: Curve["plot"] };
}

/** Works one element out again, and no others. */
const redraw = (element: Element) => void (element as Element & { fullUpdate(): void }).fullUpdate();

const toBox = (v: Viewport): [number, number, number, number] => [v.xMin, v.yMax, v.xMax, v.yMin];

export function createGraphView(host: HTMLElement, options: GraphViewOptions): GraphView {
  let display = options.display;
  let width = host.clientWidth;
  let height = host.clientHeight;
  let drawn: Drawn[] = [];
  const filled = new Map<string, FilledCurve>();
  /** Set while the app itself moves the viewport, so that is not reported as navigation. */
  let quiet = true;

  const fit = (v: Viewport) => (display.equalScale ? equalizeScale(v, width, height) : v);

  const board: JXG.Board = JXG.JSXGraph.initBoard(host, {
    boundingbox: toBox(fit(options.viewport)),
    axis: false,
    grid: false,
    keepAspectRatio: false,
    showNavigation: false,
    showCopyright: false,
    showInfobox: false,
    title: options.label,
    keyboard: { enabled: false },
    resize: { enabled: false, throttle: 0 },
    pan: { enabled: true, needTwoFingers: false, needShift: false },
    zoom: { enabled: true, wheel: false, needShift: false, pinch: true, pinchHorizontal: false, pinchVertical: false },
  } as unknown as Partial<JXG.BoardAttributes>);

  const axes = createAxes(board);

  const getViewport = (): Viewport => {
    const [xMin, yMax, xMax, yMin] = board.getBoundingBox() as [number, number, number, number];
    return { xMin, xMax, yMin, yMax };
  };
  const applyViewport = (viewport: Viewport) => {
    quiet = true;
    board.setBoundingBox(toBox(viewport), false);
    quiet = false;
  };
  const navigate = (viewport: Viewport) => {
    if (sameViewport(viewport, getViewport())) return;
    applyViewport(viewport);
    options.onNavigate(getViewport());
  };

  board.on("boundingbox", () => {
    if (!quiet) options.onNavigate(getViewport());
  });
  // JSXGraph skips moves that come soon after the last one, and that can be the end of a drag. This runs before it lets go.
  board.on("up", (event) => {
    const { type, clientX, clientY } = event as PointerEvent;
    if (board.mode !== board.BOARD_MODE_MOVE_ORIGIN || type !== "pointerup") return;
    // Let go somewhere else, the graph stays where it was last dragged to.
    if (!host.contains(document.elementFromPoint(clientX, clientY))) return;
    const [x, y] = board.getMousePosition(event);
    const [, left, top] = board.origin.scrCoords as [number, number, number];
    if (Math.hypot(x - board.drag_dx - left, y - board.drag_dy - top) > 0.1) board.moveOrigin(x, y, true);
  });
  axes.apply(display);
  board.update();
  quiet = false;

  return {
    setCurves(curves) {
      const reusable = new Map(drawn.map((d) => [d.curve.id, d]));
      const isReused = (curve: Curve) => reusable.get(curve.id)?.curve.plot.kind === curve.plot.kind && reusable.get(curve.id)?.curve.label === curve.label;
      // Adding and removing things works everything out again, so it is only done for that.
      const isAltered = curves.length !== drawn.length || !curves.every(isReused);
      if (isAltered) board.suspendUpdate();
      drawn = curves.map((curve) => {
        const existing = reusable.get(curve.id);
        if (!existing || !isReused(curve)) return drawCurve(board, curve);
        reusable.delete(curve.id);
        const { element, now, curve: before } = existing;
        const isRestyled = before.color !== curve.color || before.look !== curve.look;
        if (isRestyled) element.setAttribute(curve.plot.kind === "point" ? { fillColor: onScreen(curve.color) } : styleOf(curve));
        if (now.plot !== curve.plot) {
          now.plot = curve.plot;
          // Only this one. The others are as they were.
          if (!isAltered) redraw(element);
        }
        return { curve, element, now };
      });
      for (const { element } of reusable.values()) board.removeObject(element);
      if (isAltered) board.unsuspendUpdate();
    },
    setRegions(regions) {
      const isAltered = regions.length !== filled.size || !regions.every((r) => filled.has(r.id));
      if (isAltered) board.suspendUpdate();
      for (const [id, { element }] of filled) {
        if (regions.some((r) => r.id === id)) continue;
        board.removeObject(element);
        filled.delete(id);
      }
      for (const region of regions) {
        const color = onScreen(region.color);
        const style = { fillColor: color, fillOpacity: region.opacity, strokeColor: color, strokeWidth: region.outline ? 1 : 0 };
        const existing = filled.get(region.id);
        if (!existing) {
          filled.set(region.id, drawRegion(board, region, style));
          continue;
        }
        existing.outline = outlineOf(region);
        const look = JSON.stringify(style);
        if (existing.look !== look) existing.element.setAttribute(style);
        existing.look = look;
        if (!isAltered) redraw(existing.element);
      }
      if (isAltered) board.unsuspendUpdate();
    },
    setDisplay(next) {
      const rescale = next.equalScale && !display.equalScale;
      display = next;
      axes.apply(display);
      if (rescale) navigate(fit(getViewport()));
      board.fullUpdate();
    },
    setViewport: (viewport) => applyViewport(fit(viewport)),
    getViewport,
    zoom(factor, at) {
      const fx = at && width ? at.left / width : 0.5;
      const fy = at && height ? 1 - at.top / height : 0.5;
      navigate(zoomViewport(getViewport(), factor, fx, fy));
    },
    pan: (right, up) => navigate(panViewport(getViewport(), right, up)),
    resize(nextWidth, nextHeight) {
      if (nextWidth === width && nextHeight === height) return;
      const viewport = getViewport();
      width = nextWidth;
      height = nextHeight;
      if (width <= 0 || height <= 0) return;
      quiet = true;
      board.resizeContainer(width, height, true, true);
      applyViewport(fit(viewport));
    },
    trace: (left, top) => tracePoint(drawn, getViewport(), width, height, left, top),
    destroy() {
      quiet = true;
      drawn = [];
      filled.clear();
      JXG.JSXGraph.freeBoard(board);
    },
  };
}

function createAxes(board: JXG.Board) {
  const create = (through: [number, number], anchor: string, offset: [number, number], anchorX: string, anchorY: string) =>
    board.create("axis", [[0, 0], through], {
      position: "sticky",
      anchor,
      anchorDist: anchor.includes("left") ? "34px" : "20px",
      firstArrow: false,
      lastArrow: false,
      highlight: false,
      fixed: true,
      strokeColor: COLORS.axis,
      strokeWidth: 1.2,
      ticks: {
        insertTicks: true,
        minTicksDistance: 44,
        minorTicks: 0,
        majorHeight: -1,
        strokeColor: COLORS.grid,
        strokeWidth: 1,
        strokeOpacity: 1,
        drawZero: false,
        label: { offset, anchorX, anchorY, fontSize: 12, strokeColor: COLORS.label, display: "internal", highlight: false, cssClass: "graph-label" },
      },
    }) as Element & { defaultTicks: Element };

  const x = create([1, 0], "left right", [0, -6], "middle", "top");
  const y = create([0, 1], "left right", [-7, 0], "right", "middle");

  return {
    apply(display: GraphDisplay) {
      for (const axis of [x, y]) {
        axis.setAttribute({ strokeOpacity: display.showAxes ? 1 : 0 });
        axis.defaultTicks.setAttribute({
          strokeOpacity: display.showGrid ? 1 : 0,
          drawLabels: display.showLabels,
        } as Record<string, unknown>);
      }
    },
  };
}

/** One path for all of a region's polygons, however many there are. */
interface FilledCurve {
  element: JXG.Curve & { dataX: number[]; dataY: number[] };
  outline: [number[], number[]];
  /** Its style, as text to compare. */
  look: string;
}

function outlineOf({ polygons }: Region): [number[], number[]] {
  const [xs, ys]: [number[], number[]] = [[], []];
  for (const polygon of polygons) {
    for (const [x, y] of [...polygon, polygon[0]!]) {
      xs.push(x);
      ys.push(y);
    }
    // NaN lifts the pen between polygons.
    xs.push(NaN);
    ys.push(NaN);
  }
  return [xs, ys];
}

function drawRegion(board: JXG.Board, region: Region, style: object): FilledCurve {
  const element = board.create("curve", [[], []], { ...style, highlight: false, fixed: true, layer: 3, lineCap: "butt" }) as FilledCurve["element"];
  const shape: FilledCurve = { element, outline: outlineOf(region), look: JSON.stringify(style) };
  element.updateDataArray = () => {
    [element.dataX, element.dataY] = shape.outline;
  };
  return shape;
}

const styleOf = ({ color, look }: Curve) => ({ strokeColor: onScreen(color), strokeWidth: look === "chosen" ? 3.5 : 2.5, dash: look === "proposed" ? 2 : 0 });

type PlotOf<K extends Curve["plot"]["kind"]> = Extract<Curve["plot"], { kind: K }>;

function drawCurve(board: JXG.Board, curve: Curve): Drawn {
  const now: Drawn["now"] = { plot: curve.plot };
  /** What it is drawn from now, which is always of the kind it was made for. */
  const of = <K extends Curve["plot"]["kind"]>() => now.plot as PlotOf<K>;
  const style = { ...styleOf(curve), highlight: false, fixed: true, lineCap: "round" };
  const make = (): Element => {
    switch (curve.plot.kind) {
      case "y-of-x":
        return board.create("functiongraph", [(x: number) => of<"y-of-x">().f(x)], style) as Element;
      case "x-of-y": {
        const [bottom, top] = [() => board.getBoundingBox()[3]!, () => board.getBoundingBox()[1]!];
        return board.create("curve", [(t: number) => of<"x-of-y">().f(t), (t: number) => t, bottom, top], style) as Element;
      }
      case "implicit":
        return board.create("implicitcurve", [(x: number, y: number) => of<"implicit">().f(x, y)], {
          ...style,
          resolution_outer: 8,
          resolution_inner: 8,
        }) as Element;
      case "parametric":
        return board.create("curve", [(t: number) => of<"parametric">().x(t), (t: number) => of<"parametric">().y(t), () => of<"parametric">().from, () => of<"parametric">().to], style) as Element;
      case "point":
        return board.create("point", [() => of<"point">().x, () => of<"point">().y], {
          size: 4,
          strokeColor: onScreen(PAPER),
          strokeWidth: 1.5,
          fillColor: onScreen(curve.color),
          ...(curve.label === undefined
            ? { withLabel: false }
            : { withLabel: true, name: curve.label, label: { offset: curve.labelOffset ?? [8, 12], fontSize: 13, color: onScreen(curve.color), strokeColor: onScreen(curve.color), highlight: false, parse: false, useMathJax: false, cssClass: "graph-point-label", highlightCssClass: "graph-point-label" } }),
          highlight: false,
          fixed: true,
          showInfobox: false,
        }) as Element;
    }
  };
  return { curve, element: make(), now };
}

function tracePoint(drawn: Drawn[], v: Viewport, width: number, height: number, left: number, top: number): TracePoint | null {
  const toX = (px: number) => v.xMin + ((v.xMax - v.xMin) * px) / width;
  const toY = (px: number) => v.yMax - ((v.yMax - v.yMin) * px) / height;
  const fromX = (x: number) => ((x - v.xMin) / (v.xMax - v.xMin)) * width;
  const fromY = (y: number) => ((v.yMax - y) / (v.yMax - v.yMin)) * height;

  let best: TracePoint | null = null;
  let distance = TRACE_DISTANCE;
  for (const { curve } of drawn) {
    const { plot } = curve;
    if (plot.kind === "implicit") continue;
    if (plot.kind === "parametric") {
      const near = nearestOnPath(plot, (x, y) => ({ left: fromX(x), top: fromY(y) }), { left, top });
      if (!near || near.away >= distance) continue;
      distance = near.away;
      best = { curveId: curve.id, color: curve.color, x: near.x, y: near.y, left: near.left, top: near.top };
      continue;
    }
    if (plot.kind === "point") {
      // A marked point wins over a curve that passes through it.
      const [px, py] = [fromX(plot.x), fromY(plot.y)];
      const away = Math.hypot(px - left, py - top) / 2;
      if (away >= Math.min(distance, POINT_DISTANCE)) continue;
      distance = 0;
      best = { curveId: curve.id, color: curve.color, x: plot.x, y: plot.y, left: px, top: py };
      continue;
    }
    const vertical = plot.kind === "y-of-x";
    const x = vertical ? toX(left) : plot.f(toY(top));
    const y = vertical ? plot.f(toX(left)) : toY(top);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const away = vertical ? Math.abs(fromY(y) - top) : Math.abs(fromX(x) - left);
    if (away >= distance) continue;
    distance = away;
    best = { curveId: curve.id, color: curve.color, x, y, left: fromX(x), top: fromY(y) };
  }
  return best;
}
