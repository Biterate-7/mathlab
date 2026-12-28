import JXG from "jsxgraph";
import type { Viewport } from "@/lib/notebook/model";
import type { Curve, GraphDisplay, GraphView, GraphViewOptions, Region, TracePoint } from "./types";
import { nearestOnPath } from "./path";
import { equalizeScale, panViewport, sameViewport, zoomViewport } from "./viewport";

/** GraphView on top of JSXGraph (MIT licensed option). */
const COLORS = { axis: "#5b6470", grid: "#e6e9ec", label: "#59626d" };
const TRACE_DISTANCE = 14;
const POINT_DISTANCE = 6;

type Element = JXG.GeometryElement;
interface Drawn {
  curve: Curve;
  element: Element;
}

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
      board.suspendUpdate();
      const kept: Drawn[] = [];
      const reusable = new Map(drawn.map((d) => [d.curve.id, d]));
      for (const curve of curves) {
        const existing = reusable.get(curve.id);
        if (existing && existing.curve.plot === curve.plot) {
          if (existing.curve.color !== curve.color || existing.curve.look !== curve.look) existing.element.setAttribute(curve.plot.kind === "point" ? { fillColor: curve.color } : styleOf(curve));
          kept.push({ curve, element: existing.element });
          reusable.delete(curve.id);
        } else {
          kept.push({ curve, element: drawCurve(board, curve) });
        }
      }
      for (const { element } of reusable.values()) board.removeObject(element);
      drawn = kept;
      board.unsuspendUpdate();
    },
    setRegions(regions) {
      board.suspendUpdate();
      for (const [id, { element }] of filled) {
        if (regions.some((r) => r.id === id)) continue;
        board.removeObject(element);
        filled.delete(id);
      }
      for (const region of regions) {
        const style = { fillColor: region.color, fillOpacity: region.opacity, strokeColor: region.color, strokeWidth: region.outline ? 1 : 0 };
        const existing = filled.get(region.id);
        if (existing) {
          existing.outline = outlineOf(region);
          existing.element.setAttribute(style);
        } else filled.set(region.id, drawRegion(board, region, style));
      }
      board.unsuspendUpdate();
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
  const shape: FilledCurve = { element, outline: outlineOf(region) };
  element.updateDataArray = () => {
    [element.dataX, element.dataY] = shape.outline;
  };
  return shape;
}

const styleOf = ({ color, look }: Curve) => ({ strokeColor: color, strokeWidth: look === "chosen" ? 3.5 : 2.5, dash: look === "proposed" ? 2 : 0 });

function drawCurve(board: JXG.Board, curve: Curve): Element {
  const { plot, color } = curve;
  const style = { ...styleOf(curve), highlight: false, fixed: true, lineCap: "round" };
  switch (plot.kind) {
    case "y-of-x":
      return board.create("functiongraph", [plot.f], style) as Element;
    case "x-of-y": {
      const [bottom, top] = [() => board.getBoundingBox()[3]!, () => board.getBoundingBox()[1]!];
      return board.create("curve", [plot.f, (t: number) => t, bottom, top], style) as Element;
    }
    case "implicit":
      return board.create("implicitcurve", [plot.f], {
        ...style,
        resolution_outer: 8,
        resolution_inner: 8,
      }) as Element;
    case "parametric":
      return board.create("curve", [plot.x, plot.y, plot.from, plot.to], style) as Element;
    case "point":
      return board.create("point", [plot.x, plot.y], {
        size: 4,
        strokeColor: "#ffffff",
        strokeWidth: 1.5,
        fillColor: color,
        withLabel: false,
        highlight: false,
        fixed: true,
        showInfobox: false,
      }) as Element;
  }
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
