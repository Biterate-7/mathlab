"use client";

import { Plus, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from "react";
import { unlessSlow } from "@/lib/grapher/engine/guard";
import { plainNumber } from "@/lib/grapher/engine/write";
import { toolNamed } from "@/lib/grapher/project/construct";
import { shadeOf } from "@/lib/grapher/project/colors";
import { shortName } from "@/lib/grapher/project/studies";
import { FEATURE_NAMES, paintOver, placeText } from "@/lib/grapher/render/overlay";
import { paintPlane, ticksOf } from "@/lib/grapher/render/plane";
import type { Pen } from "@/lib/grapher/render/pen";
import { fittingView } from "@/lib/grapher/runtime/fit";
import { curveAt, featureAt, markAt, shapeAt, startOn, stepAlong, traceTo, type CurveHit } from "@/lib/grapher/runtime/hits";
import { layersOf, picturesOf, stepsOf, type Layer } from "@/lib/grapher/runtime/layers";
import type { Handle, Session } from "@/lib/grapher/runtime/session";
import { onceAFrame } from "@/lib/grapher/runtime/soon";
import { scaleOf } from "@/lib/grapher/runtime/view";
import type { Feature } from "@/lib/grapher/sampling/features";
import type { Pad } from "@/lib/sketch/pad";
import { modeOf, useStage } from "@/lib/graph/stage";
import { showToast } from "@/lib/store/ui";
import { GraphTools } from "@/components/graph/graph-tools";
import { padKey } from "@/components/graph/undo-keys";
import { IconButton } from "@/components/ui/button";
import { pick, pickedPlaces, takeTool, useBoard, useBoardApi } from "./board";
import { pointText } from "./commands";
import { useBlockId, useGraph, useSession, useSessionVersion } from "./context";
import { HandEditing } from "./hand-editing";
import { imageOf } from "./pictures";
import { undoKeyHere } from "./undo";

const STILL_PX = 4;
/** What lies over the graph and has a use of its own for the pointer. */
const OTHER = "[data-panel], .hud, button, input, select, a";
/** Whether the wheel belongs to the graph rather than to the page it is on: once it has been pressed, or has been given all the room. */
export const isEngaged = (box: HTMLElement): boolean => box.contains(document.activeElement) || box.closest("[data-stage]") !== null;
const reachOf = (event: { pointerType: string }) => (event.pointerType === "mouse" ? 1 : 1.7);
const NONE: readonly Feature[] = [];

/** The picture's parts, worked out again only when something in them has changed. */
function useLayers(session: Session): () => Layer[] {
  const cache = useRef<{ key: string; layers: Layer[] } | null>(null);
  return useCallback(() => {
    const key = session.pictureKey;
    if (cache.current?.key !== key) cache.current = { key, layers: layersOf(session) };
    return cache.current.layers;
  }, [session]);
}

type Drag =
  | { kind: "pan"; x: number; y: number }
  | { kind: "mark"; handle: Handle; item: string }
  | { kind: "trace"; id: string; stroke: number }
  | { kind: "pinch"; apart: number; x: number; y: number };

export function PlaneView({ describedBy }: { describedBy: string }) {
  const session = useSession();
  const board = useBoardApi();
  const blockId = useBlockId();
  const isEnlarged = useStage((s) => modeOf(s, blockId) !== "page");
  const [isFocused, setIsFocused] = useState(false);
  const pad = useRef<Pad | null>(null);
  const { store } = session;
  const box = useRef<HTMLDivElement>(null);
  const base = useRef<HTMLCanvasElement>(null);
  const over = useRef<HTMLCanvasElement>(null);
  const readout = useRef<HTMLParagraphElement>(null);
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const hovered = useRef<Feature | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const drag = useRef<Drag | null>(null);
  const pressed = useRef<{ x: number; y: number; isStill: boolean } | null>(null);
  const layers = useLayers(session);
  const tool = useBoard((s) => s.tool);

  const features = useCallback((): readonly Feature[] => (session.findings && session.findings.id === session.subject ? session.findings.found.features : NONE), [session]);

  /** Paints what lies over the graph, which follows the pointer. */
  const top = useRef<(() => void) | null>(null);
  const paintTop = useCallback(() => top.current?.(), []);
  useEffect(() => {
    const paintTop = onceAFrame(() => {
      const pen = sharp(over.current, session);
      if (!pen) return;
      pen.clearRect(0, 0, session.size.width, session.size.height);
      const { graph } = session.store;
      const { trace, pins, panel, picked, tool: held } = board.getState();
      const traced = trace && layers().find((l) => l.id === trace.id);
      paintOver(pen as Pen, {
        view: session.view, size: session.size, settings: graph.settings, features: features(), hovered: hovered.current,
        asymptotes: panel === "analysis" && session.findings ? session.findings.found.asymptotes : [], pins, trace: traced ? trace : null, traceColor: traced?.color ?? shadeOf("blue", graph.settings.theme),
        pointer: pointer.current, picked: pickedPlaces(session, picked), isConstructing: held !== null, isOpenEnded: held !== null && (toolNamed(held).isOpenEnded ?? false),
      });
    });
    const paintAll = onceAFrame(() => {
      const pen = sharp(base.current, session);
      if (!pen) return;
      const { settings } = session.store.graph;
      paintPlane(pen as Pen, { view: session.view, size: session.size, settings, steps: stepsOf(session), layers: layers(), pictures: picturesOf(session), imageOf: (source) => imageOf(source, () => session.paint()) });
      paintTop();
    });
    top.current = paintTop;
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(() => {
      const { clientWidth: width, clientHeight: height } = element;
      if (width > 0 && height > 0) session.setSize({ width, height });
      paintAll();
    });
    observer.observe(element);
    const stopPainting = session.onPaint(paintAll);
    const stopBoard = board.subscribe(paintTop);
    // Text drawn before the typeface arrives would be in the wrong one.
    void document.fonts?.ready.then(paintAll);
    paintAll();
    return () => {
      observer.disconnect();
      stopPainting();
      stopBoard();
      top.current = null;
      paintAll.cancel();
      paintTop.cancel();
    };
  }, [session, board, layers, features]);

  const zoomAt = useCallback((factor: number, px: number, py: number, only: "x" | "y" | null = null) => {
    const scale = scaleOf(session.view, session.size);
    session.zoom(factor, { x: scale.fromX(px), y: scale.fromY(py) }, only);
  }, [session]);
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    // React listens for the wheel passively, which would let the page scroll as well.
    const onWheel = (event: WheelEvent) => {
      if ((event.target as Element).closest("[data-panel]") || !(event.ctrlKey || isEngaged(element))) return;
      event.preventDefault();
      const { left, top } = element.getBoundingClientRect();
      const lines = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1;
      const amount = Math.max(-240, Math.min(240, (event.deltaY || event.deltaX) * lines));
      const only = session.store.graph.settings.isLocked ? null : event.shiftKey ? "x" : event.altKey ? "y" : null;
      zoomAt(Math.exp(amount * (event.ctrlKey ? 0.01 : 0.0016)), event.clientX - left, event.clientY - top, only);
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [session, zoomAt]);

  const placeOf = (event: { clientX: number; clientY: number }) => {
    const { left, top } = box.current!.getBoundingClientRect();
    return { x: event.clientX - left, y: event.clientY - top };
  };
  const setCursor = (cursor: string) => {
    if (box.current) box.current.style.cursor = cursor;
  };
  const say = (text: string) => board.setState({ said: text });
  const showTrace = (trace: CurveHit | null, isSaid = false) => {
    const { settings } = store.graph;
    board.setState({ trace, ...(trace && isSaid ? { said: placeText(trace.x, trace.y, settings) } : {}) });
  };
  const togglePin = (x: number, y: number, what: string, of: string | null) => {
    const { pins } = board.getState();
    const has = pins.some((p) => p.x === x && p.y === y);
    board.setState({ pins: has ? pins.filter((p) => p.x !== x || p.y !== y) : [...pins, { x, y, what, of }], said: has ? "" : `${what} at ${placeText(x, y, store.graph.settings)}` });
  };

  const onPointerDown = (event: PointerEvent) => {
    if (event.button > 1) return;
    const at = placeOf(event);
    // A finger may only be moving the page. The graph is chosen once it has been tapped.
    if (event.pointerType !== "touch") base.current?.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, at);
    pressed.current = { ...at, isStill: true };
    if (pointers.current.size === 2) {
      if (drag.current?.kind === "mark") session.settle();
      const [a, b] = [...pointers.current.values()] as [typeof at, typeof at];
      drag.current = { kind: "pinch", apart: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      return;
    }
    drag.current = { kind: "pan", ...at };
    if (event.button === 1) return;
    const scale = scaleOf(session.view, session.size);
    const reach = reachOf(event);
    const mark = markAt(layers(), scale, at.x, at.y, 14 * reach, true);
    if (mark) {
      drag.current = { kind: "mark", handle: mark.mark.handle!, item: mark.layer.item };
      if (!tool) store.select(mark.layer.item);
      return setCursor("grabbing");
    }
    if (tool) return;
    if (featureAt(features(), scale, at.x, at.y, 11 * reach)) return;
    const curve = curveAt(session, layers(), scale, at.x, at.y, 9 * reach);
    if (!curve) return;
    drag.current = { kind: "trace", id: curve.id, stroke: curve.stroke };
    store.select(curve.item);
    showTrace(curve);
  };
  const onPointerMove = (event: PointerEvent) => {
    const at = placeOf(event);
    pointer.current = event.pointerType === "mouse" || pointers.current.size > 0 ? at : null;
    const scale = scaleOf(session.view, session.size);
    if (readout.current) readout.current.textContent = placeText(...tidyPlace(session, at), store.graph.settings);
    if (pointers.current.has(event.pointerId)) pointers.current.set(event.pointerId, at);
    const { current } = drag;
    if (pressed.current && Math.hypot(at.x - pressed.current.x, at.y - pressed.current.y) > STILL_PX) pressed.current.isStill = false;
    if (!current) {
      const mark = markAt(layers(), scale, at.x, at.y, 14, true);
      const before = hovered.current;
      hovered.current = tool ? null : featureAt(features(), scale, at.x, at.y, 11);
      const near = !mark && !hovered.current && !tool ? curveAt(session, layers(), scale, at.x, at.y, 8) : null;
      const button = !tool && !mark ? (markAt(layers().filter((l) => l.isButton), scale, at.x, at.y, 12) ?? shapeAt(layers().filter((l) => l.isButton), scale, at.x, at.y, 6)) : null;
      setCursor(mark ? "grab" : tool ? "crosshair" : hovered.current || near || button ? "pointer" : "");
      if (before !== hovered.current || tool || store.graph.settings.hasCrosshair) paintTop();
      return;
    }
    if (pressed.current?.isStill && current.kind !== "pinch") return;
    switch (current.kind) {
      case "pan":
        session.pan(-(at.x - current.x) / scale.kx, (at.y - current.y) / scale.ky);
        drag.current = { kind: "pan", ...at };
        return setCursor("grabbing");
      case "mark": {
        let [x, y] = [scale.fromX(at.x), scale.fromY(at.y)];
        // Holding Shift keeps to the lines of the grid.
        if (event.shiftKey) [x, y] = snapped(session, x, y, Infinity);
        return session.movePoint(current.handle, x, y);
      }
      case "trace": {
        const to = traceTo(session, layers(), scale, current.id, current.stroke, at.x, at.y);
        if (!to) return;
        // It catches on points of interest as it passes them.
        const caught = featureAt(features(), scale, scale.toX(to.x), scale.toY(to.y), 6);
        drag.current = { ...current, stroke: to.stroke };
        return showTrace(caught ? { ...to, x: caught.x, y: caught.y } : to);
      }
      case "pinch": {
        const [a, b] = [...pointers.current.values()] as [typeof at, typeof at | undefined];
        if (!b) return;
        const [apart, x, y] = [Math.hypot(a.x - b.x, a.y - b.y), (a.x + b.x) / 2, (a.y + b.y) / 2];
        session.pan(-(x - current.x) / scale.kx, (y - current.y) / scale.ky);
        if (apart > 10 && current.apart > 10) zoomAt(current.apart / apart, x, y);
        drag.current = { kind: "pinch", apart, x, y };
      }
    }
  };
  const press = (at: { x: number; y: number }, reach: number) => {
    const scale = scaleOf(session.view, session.size);
    const all = layers();
    const mark = markAt(all, scale, at.x, at.y, 14 * reach);
    if (tool) {
      const shape = shapeAt(all, scale, at.x, at.y, 9 * reach);
      const [x, y] = snapped(session, scale.fromX(at.x), scale.fromY(at.y), 9);
      return pick(session, board, { point: mark?.layer.id ?? null, thing: shape?.id ?? null }, x, y);
    }
    const buttons = all.filter((l) => l.isButton);
    const button = markAt(buttons, scale, at.x, at.y, 14 * reach)?.layer ?? shapeAt(buttons, scale, at.x, at.y, 8 * reach) ?? buttons.find((l) => curveAt(session, [l], scale, at.x, at.y, 9 * reach));
    if (button) return session.perform(`${button.id}:click`);
    const feature = featureAt(features(), scale, at.x, at.y, 11 * reach);
    if (feature) return togglePin(feature.x, feature.y, FEATURE_NAMES[feature.kind], feature.of);
    if (mark) {
      store.select(mark.layer.item);
      return togglePin(mark.mark.at[0]!, mark.mark.at[1]!, "Point", mark.layer.item);
    }
    if (drag.current?.kind === "trace") return;
    const shape = shapeAt(all, scale, at.x, at.y, 9 * reach);
    showTrace(null);
    store.select(shape?.item ?? null);
  };
  const onPointerUp = (event: PointerEvent) => {
    const { current } = drag;
    pointers.current.delete(event.pointerId);
    if (current?.kind === "mark") session.settle();
    if (pressed.current?.isStill && current?.kind !== "pinch" && event.type === "pointerup" && event.button === 0) {
      base.current?.focus({ preventScroll: true });
      press(placeOf(event), reachOf(event));
    }
    pressed.current = null;
    const [left] = pointers.current.values();
    drag.current = left ? { kind: "pan", ...left } : null;
    setCursor(tool ? "crosshair" : "");
    paintTop();
  };
  const onPointerLeave = () => {
    pointer.current = null;
    hovered.current = null;
    if (readout.current) readout.current.textContent = "";
    paintTop();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (undoKeyHere(event, session, blockId, pad.current)) return event.preventDefault();
    if (padKey(event, pad.current)) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const scale = scaleOf(session.view, session.size);
    const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[event.key];
    const { trace } = board.getState();
    const far = event.shiftKey ? 4 : 1;
    if (way) {
      event.preventDefault();
      if (trace && way[0]) showTrace(stepAlong(session, layers(), scale, trace, way[0] * 8 * far) ?? trace, true);
      else session.pan((way[0]! * 40 * far) / scale.kx, (way[1]! * 40 * far) / scale.ky);
      return;
    }
    switch (event.key) {
      case "+": case "=": session.zoom(1 / 1.25); break;
      case "-": case "_": session.zoom(1.25); break;
      case "0": case "Home": session.goHome(); break;
      case "f": fitAll(session); break;
      case "t": {
        const id = session.selected;
        const start = trace ? null : id && startOn(session, layers(), scale, id, session.size.width, session.size.height);
        if (!trace && !start) say("Choose a curve to trace first.");
        showTrace(start || null, true);
        break;
      }
      case "Enter": case " ":
        if (trace) togglePin(trace.x, trace.y, "Point", trace.item);
        else if (session.selected && session.changesOf(`${session.selected}:click`)) session.perform(`${session.selected}:click`);
        else return;
        break;
      case "Escape":
        if (tool) takeTool(board, null);
        else if (trace) showTrace(null);
        else board.setState({ pins: [] });
        break;
      default: return;
    }
    event.preventDefault();
  };

  return (
    <div
      ref={box}
      data-testid="graph-plot"
      className={`absolute inset-0 overflow-hidden select-none ${isFocused || isEnlarged ? "touch-none" : "touch-pan-y"}`}
      onFocus={() => setIsFocused(true)}
      onBlur={() => setIsFocused(false)}
      onPointerDown={(event) => !(event.target as Element).closest(OTHER) && onPointerDown(event)}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onPointerLeave={onPointerLeave}
    >
      <canvas ref={base} data-graph role="application" aria-roledescription="graph" aria-label="Graph" aria-describedby={describedBy} tabIndex={0} onKeyDown={onKeyDown} className="absolute inset-0 size-full focus-visible:-outline-offset-2" />
      <canvas ref={over} aria-hidden className="pointer-events-none absolute inset-0 size-full" />
      <Handles boxRef={box} />
      <p ref={readout} aria-hidden className="pointer-events-none absolute bottom-2 left-2 rounded bg-canvas/80 px-1.5 text-xs text-muted tabular-nums empty:hidden" />
      <HandEditing blockId={blockId} frame={box} padRef={pad} />
      <div data-panel><GraphTools id={blockId} onZoomIn={() => session.zoom(1 / 1.5)} onZoomOut={() => session.zoom(1.5)} onReset={() => session.goHome()} onFit={() => fitAll(session)} /></div>
      {tool && <ToolHint />}
      <Inspector />
    </div>
  );
}

/** A canvas ready to be drawn on in ordinary pixels, however many the screen really has. */
function sharp(canvas: HTMLCanvasElement | null, { size }: Session): CanvasRenderingContext2D | null {
  const pen = canvas?.getContext("2d") ?? null;
  if (!canvas || !pen || size.width === 0) return null;
  const ratio = Math.min(3, window.devicePixelRatio || 1);
  const [width, height] = [Math.round(size.width * ratio), Math.round(size.height * ratio)];
  if (canvas.width !== width || canvas.height !== height) [canvas.width, canvas.height] = [width, height];
  pen.setTransform(ratio, 0, 0, ratio, 0, 0);
  return pen;
}
/** The place under the pointer, to as many figures as a pixel is worth. */
function tidyPlace(session: Session, { x, y }: { x: number; y: number }): [number, number] {
  const scale = scaleOf(session.view, session.size);
  const tidy = (v: number, k: number) => Number(v.toFixed(Math.min(14, Math.max(0, Math.ceil(Math.log10(k))))));
  return [tidy(scale.fromX(x), scale.kx), tidy(scale.fromY(y), scale.ky)];
}
/** The nearest crossing of grid lines, if it is within some pixels. */
function snapped(session: Session, x: number, y: number, within: number): [number, number] {
  const { settings } = session.store.graph;
  const ticks = ticksOf({ view: session.view, size: session.size, settings, steps: stepsOf(session) });
  const scale = scaleOf(session.view, session.size);
  const near = (v: number, lines: readonly number[], k: number) => {
    const best = lines.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a), Infinity);
    return Math.abs(best - v) * k <= within ? Number(best.toPrecision(12)) : v;
  };
  return [near(x, [...ticks.x.major, ...ticks.x.minor], scale.kx), near(y, [...ticks.y.major, ...ticks.y.minor], scale.ky)];
}
export function fitAll(session: Session): void {
  const view = fittingView(session);
  if (view) session.show(view);
  else showToast("There is nothing on the graph to fit yet.");
}

/** Points that can be moved, for the keyboard and for screen readers. They sit on top of the points themselves. */
function Handles({ boxRef }: { boxRef: RefObject<HTMLDivElement | null> }) {
  const session = useSession();
  useSessionVersion();
  const { settings } = useGraph((s) => s.graph);
  if (session.size.width === 0) return null;
  const scale = scaleOf(session.view, session.size);
  const marks = layersOf(session).flatMap((layer) => layer.marks.flatMap((mark, i) => (mark.handle ? [{ layer, mark, handle: mark.handle, key: `${layer.id}/${i}` }] : []))).slice(0, 80);
  return marks.map(({ layer, mark, handle, key }) => {
    const [x, y] = mark.at as [number, number];
    const name = session.statement(layer.id)?.defines?.name;
    return (
      <button
        key={key}
        type="button"
        aria-label={`Point ${name && handle.kind === "point" ? `${name.replace("_", " ")} ` : ""}at ${placeText(x, y, settings)}. The arrow keys move it.`}
        className="pointer-events-none absolute size-6 -translate-1/2 rounded-full opacity-0 focus-visible:opacity-100"
        style={{ left: scale.toX(x), top: scale.toY(y) }}
        onFocus={() => session.store.select(layer.item)}
        onKeyDown={(event) => {
          const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[event.key];
          if (event.key === "Escape") boxRef.current?.querySelector("canvas")?.focus();
          if (!way) return;
          event.preventDefault();
          const { x: across, y: up } = ticksOf({ view: session.view, size: session.size, settings, steps: { x: null, y: null } });
          const by = event.shiftKey ? 1 : 0.1;
          session.movePoint(handle, x + way[0]! * across.step * by, y + way[1]! * up.step * by);
          session.refresh();
        }}
        onKeyUp={() => session.settle()}
        onBlur={() => session.settle()}
      />
    );
  });
}

function ToolHint() {
  const board = useBoardApi();
  const { tool, picked } = useBoard((s) => s);
  if (!tool) return null;
  const { label, steps, isOpenEnded } = toolNamed(tool);
  return (
    <div data-panel className="absolute top-3 left-1/2 flex -translate-x-1/2 items-center gap-2 rounded-md border border-line bg-canvas py-1 pr-1 pl-3 shadow-pop">
      <strong className="font-medium">{label}</strong>
      <span className="text-muted">{steps[isOpenEnded ? 0 : picked.length]?.says}</span>
      <IconButton label="Put the tool away" onClick={() => takeTool(board, null)}><X size={14} /></IconButton>
    </div>
  );
}

/** What has been traced or pinned, in words, with a way to keep it. */
function Inspector() {
  const session = useSession();
  const board = useBoardApi();
  const { trace, pins } = useBoard((s) => s);
  const settings = useGraph((s) => s.graph.settings);
  useSessionVersion();
  const pin = pins.at(-1);
  if (!trace && !pin) return null;
  const at = trace ?? pin!;
  const keep = () => {
    const id = session.addLine(pointText(at.x, at.y), null, { color: "graphite", hasLabel: true });
    session.store.select(id);
    board.setState({ trace: null, pins: pins.filter((p) => p !== pin) });
  };
  const letter = trace && trace.t !== null ? (session.statement(trace.id)?.plots[0]?.p === "polar" ? "θ" : "t") : null;
  const gradient = trace ? gradientAt(session, trace) : null;
  return (
    <div data-panel className="absolute bottom-3 left-1/2 flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 flex-wrap items-center gap-x-4 gap-y-1 rounded-md border border-line bg-canvas py-1 pr-1 pl-3 shadow-pop">
      <span className="text-muted">{trace ? shortName(session, trace.item) || "Curve" : pin!.what}</span>
      <span className="font-medium tabular-nums">{placeText(at.x, at.y, settings)}</span>
      {letter && trace?.t !== null && <span className="tabular-nums"><span className="text-muted">{letter} = </span>{plainNumber(trace!.t!, settings.precision)}</span>}
      {gradient !== null && <span className="tabular-nums"><span className="text-muted">Gradient </span>{plainNumber(gradient, settings.precision)}</span>}
      <span className="flex items-center">
        <button type="button" className="chip" onClick={keep}><Plus size={13} aria-hidden />Add point</button>
        <IconButton label="Close" onClick={() => board.setState({ trace: null, pins: [] })}><X size={14} /></IconButton>
      </span>
    </div>
  );
}
function gradientAt(session: Session, { id, x }: CurveHit): number | null {
  if (session.engine.source(id)?.type !== "explicit") return null;
  const slope = session.engine.derivative(id, 1);
  if (!slope || slope.list || slope.kind !== "num") return null;
  const source = session.engine.source(id);
  if (source?.type !== "explicit" || source.axis !== "y") return null;
  return unlessSlow(200, () => (slope.run as unknown as (x: number) => number)(x), null);
}
