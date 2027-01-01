"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode, type Ref } from "react";
import type { Curve, GraphDisplay, GraphView, Region, TracePoint } from "@/lib/graph/types";
import { formatCoordinate, sameViewport } from "@/lib/graph/viewport";
import { DEFAULT_VIEWPORT, type Viewport } from "@/lib/notebook/model";
import { onScreen } from "@/lib/theme/ink";
import { useTheme } from "@/lib/theme/store";
import { useActivity, useEditing } from "@/lib/editing";
import { PlaneEditor, type PlaneEditing } from "@/components/editing/plane-editing";
import { Button } from "@/components/ui/button";
import { GraphStage } from "./graph-stage";
import { GraphTools } from "./graph-tools";
import { padKey, undoKey } from "./undo-keys";

const ZOOM_STEP = 1.4;
const SAVE_PAUSE_MS = 200;

interface GraphPlotProps {
  /** The same for as long as the graph is on the page, even while it can't be drawn. */
  id: string;
  label: string;
  curves: Curve[];
  regions?: Region[];
  viewport: Viewport;
  display: GraphDisplay;
  onViewportChange(viewport: Viewport): void;
  viewRef: Ref<GraphView>;
  /** Drawn over the plot and told what part of the plane is on screen. */
  overlay?(shown: Viewport): ReactNode;
  /** What can be taken hold of or drawn on it, if it can be more than looked at. */
  editing?: PlaneEditing;
  /** Restores the view this graph starts from. The usual one, unless given. */
  onReset?(): void;
}

const NO_REGIONS: Region[] = [];

interface TraceLabel extends TracePoint {
  text: string;
  nearRight: boolean;
}

function assign(ref: Ref<GraphView>, view: GraphView | null) {
  if (typeof ref === "function") ref(view);
  else if (ref) ref.current = view;
}

export function GraphPlot(props: GraphPlotProps) {
  return (
    <GraphStage id={props.id}>
      <Plot {...props} />
    </GraphStage>
  );
}

/** Shows curves that a figure has worked out. The painter is the one that every graph is drawn with. */
function Plot({ id, label, curves, regions = NO_REGIONS, viewport, display, onViewportChange, viewRef, overlay, editing, onReset = () => onViewportChange({ ...DEFAULT_VIEWPORT }) }: GraphPlotProps) {
  const frame = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<GraphView | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [trace, setTrace] = useState<TraceLabel | null>(null);
  const [focused, setFocused] = useState(false);
  const [shown, setShown] = useState(viewport);
  const theme = useTheme((s) => s.theme);

  const initial = useRef({ display });
  const report = useRef(onViewportChange);
  useEffect(() => {
    report.current = onViewportChange;
  });
  const isEdited = useEditing((s) => s.activeId === id);
  const isLooking = useActivity(id) === "navigate";
  const hasOverlay = useRef(false);
  useEffect(() => {
    hasOverlay.current = overlay !== undefined || isEdited;
  });
  /** The viewport last sent to or received from the notebook. */
  const known = useRef(viewport);

  useEffect(() => {
    const host = surface.current;
    const box = frame.current;
    if (!host || !box) return;
    let instance: GraphView | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;

    const save = () => {
      clearTimeout(timer);
      timer = undefined;
      if (!instance) return;
      known.current = instance.getViewport();
      report.current(known.current);
    };
    const observer = new ResizeObserver(() => {
      instance?.resize(host.clientWidth, host.clientHeight);
      if (instance && hasOverlay.current) setShown(instance.getViewport());
      setTrace(null);
    });

    import("@/lib/graph/view").then(
      ({ createGraphView }) => {
        if (cancelled) return;
        try {
          instance = createGraphView(host, {
            ...initial.current,
            viewport: known.current,
            theme: useTheme.getState().theme,
            onNavigate: (next) => {
              setTrace(null);
              if (hasOverlay.current) setShown(next);
              clearTimeout(timer);
              timer = setTimeout(save, SAVE_PAUSE_MS);
            },
          });
          observer.observe(host);
          setShown(instance.getViewport());
          assign(viewRef, instance);
          setView(instance);
        } catch (error) {
          console.error("The graph could not be drawn", error);
          setFailed(true);
        }
      },
      (error: unknown) => {
        console.error("The graph could not be loaded", error);
        if (!cancelled) setFailed(true);
      },
    );

    // Scrolling the page should not get stuck on a graph, so the wheel only
    // zooms once the graph has been clicked, or with Ctrl held.
    const onWheel = (event: WheelEvent) => {
      if (!instance || !(event.ctrlKey || box.contains(document.activeElement))) return;
      event.preventDefault();
      const bounds = host.getBoundingClientRect();
      const amount = Math.max(-1, Math.min(1, event.deltaY / 100));
      instance.zoom(1.18 ** amount, { left: event.clientX - bounds.left, top: event.clientY - bounds.top });
    };
    box.addEventListener("wheel", onWheel, { passive: false });

    return () => {
      cancelled = true;
      box.removeEventListener("wheel", onWheel);
      observer.disconnect();
      // Leaving within the pause must not lose the last pan or zoom.
      if (timer) save();
      instance?.destroy();
      assign(viewRef, null);
      setView(null);
    };
  }, [attempt, viewRef]);

  useEffect(() => view?.setRegions(regions), [view, regions]);
  useEffect(() => view?.setCurves(curves), [view, curves]);
  useEffect(() => view?.setDisplay(display), [view, display]);
  useEffect(() => view?.setTheme(theme), [view, theme]);
  useEffect(() => {
    if (!view || sameViewport(viewport, known.current)) return;
    known.current = viewport;
    view.setViewport(viewport);
    if (hasOverlay.current) setShown(view.getViewport());
  }, [view, viewport]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!view || event.target !== event.currentTarget) return;
    if (undoKey(event, editing?.pad ?? null) || padKey(event, editing?.pad ?? null) || event.altKey || event.ctrlKey || event.metaKey) return;
    const actions: Record<string, () => void> = {
      ArrowLeft: () => view.pan(-0.1, 0),
      ArrowRight: () => view.pan(0.1, 0),
      ArrowUp: () => view.pan(0, 0.1),
      ArrowDown: () => view.pan(0, -0.1),
      "+": () => view.zoom(1 / ZOOM_STEP),
      "=": () => view.zoom(1 / ZOOM_STEP),
      "-": () => view.zoom(ZOOM_STEP),
      "0": onReset,
      Escape: () => event.currentTarget.blur(),
    };
    const action = actions[event.key];
    if (!action) return;
    event.preventDefault();
    action();
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!view || event.buttons !== 0 || event.pointerType === "touch") return setTrace(null);
    const bounds = event.currentTarget.getBoundingClientRect();
    const point = view.trace(event.clientX - bounds.left, event.clientY - bounds.top);
    if (!point) return setTrace(null);
    const { xMin, xMax, yMin, yMax } = view.getViewport();
    setTrace({
      ...point,
      text: `(${formatCoordinate(point.x, xMax - xMin)}, ${formatCoordinate(point.y, yMax - yMin)})`,
      nearRight: point.left > bounds.width - 130,
    });
  };

  if (failed) {
    return (
      <div role="alert" className="flex h-full flex-col items-start justify-center gap-3 bg-panel p-6">
        <p>The graph couldn’t be drawn. Your expressions are safe.</p>
        <Button
          onClick={() => {
            setFailed(false);
            setAttempt(attempt + 1);
          }}
        >
          Try again
        </Button>
      </div>
    );
  }

  return (
    <div
      ref={frame}
      tabIndex={0}
      role="application"
      aria-label={`${label}. Arrow keys pan, plus and minus zoom, 0 resets the view.`}
      aria-busy={!view}
      data-testid="graph-plot"
      className="group/plot relative h-full overflow-hidden focus-visible:outline-none"
      onKeyDown={onKeyDown}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onPointerDown={(event) => {
        if (event.target instanceof Element && !event.target.closest("button")) {
          event.currentTarget.focus({ preventScroll: true });
        }
      }}
      onPointerMove={onPointerMove}
      onPointerLeave={() => setTrace(null)}
    >
      <div ref={surface} className="graph-surface" />
      {view && overlay?.(shown)}
      {view && <PlaneEditor id={id} frame={frame} view={view} curves={curves} editing={editing} />}
      {trace && isLooking && (
        <div className="pointer-events-none absolute" style={{ left: trace.left, top: trace.top }} data-testid="trace">
          <span
            className="absolute size-2.5 -translate-1/2 rounded-full ring-2 ring-canvas"
            style={{ background: onScreen(trace.color) }}
          />
          <span
            className={`elevated absolute rounded border border-line bg-canvas px-1.5 py-0.5 text-xs whitespace-nowrap tabular-nums shadow-sm ${
              trace.nearRight ? "right-2.5" : "left-2.5"
            } ${trace.top < 34 ? "top-2" : "bottom-2"}`}
          >
            {trace.text}
          </span>
        </div>
      )}
      {/* Around an enlarged graph it is shown only to those using the keyboard. */}
      {focused && (
        <span
          className="pointer-events-none absolute inset-0 border-2 border-accent/40 group-data-[stage]/stage:opacity-0 group-data-[stage]/stage:group-focus-visible/plot:opacity-100"
          aria-hidden
        />
      )}
      <GraphTools id={id} onZoomIn={() => view?.zoom(1 / ZOOM_STEP)} onZoomOut={() => view?.zoom(ZOOM_STEP)} onReset={onReset} />
    </div>
  );
}
