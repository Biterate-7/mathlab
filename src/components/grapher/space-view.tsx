"use client";

import { Box, Orbit, Plus, Square, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { DEFAULT_SPACE, type SpaceView as View } from "@/lib/grapher/project/model";
import { shortName } from "@/lib/grapher/project/studies";
import { sightOf, turned, zoomedTo, type P3 } from "@/lib/grapher/render/space-camera";
import { paintLabels } from "@/lib/grapher/render/space-labels";
import { place3 } from "@/lib/grapher/render/space-scene";
import type { SpacePainter } from "@/lib/grapher/render/space-painter";
import type { Pen } from "@/lib/grapher/render/pen";
import { layersOf } from "@/lib/grapher/runtime/layers";
import type { Session } from "@/lib/grapher/runtime/session";
import { onceAFrame } from "@/lib/grapher/runtime/soon";
import { modeOf, useStage } from "@/lib/graph/stage";
import { GraphTools } from "@/components/graph/graph-tools";
import { Button, IconButton } from "@/components/ui/button";
import { useBoardApi } from "./board";
import { pointText3 } from "./commands";
import { useBlockId, useSession } from "./context";
import { isEngaged } from "./plane-view";
import { undoKeyHere } from "./undo";

const SAVED_MS = 400;
const PRESETS = [
  { name: "From above", turn: -Math.PI / 2, tilt: Math.PI / 2 },
  { name: "From the front", turn: -Math.PI / 2, tilt: 0 },
  { name: "From the side", turn: 0, tilt: 0 },
] as const;

/** Where the 3D graph is looked at from. It moves far more often than it needs saving. */
class Eye {
  view: View;
  private timer: ReturnType<typeof setTimeout> | undefined;
  constructor(private readonly session: Session) {
    this.view = session.store.graph.space;
  }
  /** Takes in changes made elsewhere, such as the ends of an axis. */
  sync(): void {
    const { space } = this.session.store.graph;
    this.view = this.timer === undefined ? space : { ...space, turn: this.view.turn, tilt: this.view.tilt, zoom: this.view.zoom, pan: this.view.pan };
  }
  move(change: Partial<View>): void {
    this.view = { ...this.view, ...change };
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.save(), SAVED_MS);
    this.session.paint();
  }
  save(): void {
    if (this.timer === undefined) return;
    clearTimeout(this.timer);
    this.timer = undefined;
    const { turn, tilt, zoom, pan, isFlat } = this.view;
    this.session.store.setSpace({ turn, tilt, zoom, pan, isFlat });
  }
}

export function SpaceView({ describedBy, painterRef }: { describedBy: string; painterRef: React.RefObject<{ painter: SpacePainter; view(): View } | null> }) {
  const session = useSession();
  const board = useBoardApi();
  const blockId = useBlockId();
  const isEnlarged = useStage((s) => modeOf(s, blockId) !== "page");
  const [isFocused, setIsFocused] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const over = useRef<HTMLCanvasElement>(null);
  const eye = useMemo(() => new Eye(session), [session]);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ apart: number; x: number; y: number } | null>(null);
  const start = useRef<{ x: number; y: number; isStill: boolean } | null>(null);
  const [state, setState] = useState<"opening" | "ready" | "failed">("opening");
  const [attempt, setAttempt] = useState(0);
  const [isSpinning, setIsSpinning] = useState(false);
  const [found, setFound] = useState<{ id: string; at: P3 } | null>(null);
  const [isFlat, setIsFlat] = useState(eye.view.isFlat);

  useEffect(() => {
    let painter: SpacePainter | null = null;
    let isGone = false;
    const element = box.current!;
    const paint = onceAFrame(() => {
      if (!painter) return;
      eye.sync();
      painter.setScene(layersOf(session), eye.view, session.shownSettings);
      painter.render(eye.view);
      const canvas = over.current;
      const pen = canvas?.getContext("2d");
      if (!canvas || !pen) return;
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      const [width, height] = [Math.round(painter.size.width * ratio), Math.round(painter.size.height * ratio)];
      if (canvas.width !== width || canvas.height !== height) [canvas.width, canvas.height] = [width, height];
      pen.setTransform(ratio, 0, 0, ratio, 0, 0);
      pen.clearRect(0, 0, painter.size.width, painter.size.height);
      paintLabels(pen as Pen, painter, session, eye.view);
    });
    const measure = () => {
      const { clientWidth: width, clientHeight: height } = element;
      if (width < 1 || height < 1) return;
      session.setSize({ width, height });
      painter?.resize({ width, height });
      paint();
    };
    const observer = new ResizeObserver(measure);
    const stop = session.onPaint(paint);
    const stopSaving = session.onFlush(() => eye.save());
    // The 3D engine is large, so it is fetched only when a graph needs it.
    import("@/lib/grapher/render/space-painter").then(({ SpacePainter: Painter }) => {
      if (isGone) return;
      painter = new Painter(() => setState("failed"));
      Object.assign(painter.canvas.style, { position: "absolute", inset: "0" });
      element.prepend(painter.canvas);
      painterRef.current = { painter, view: () => eye.view };
      setState("ready");
      observer.observe(element);
      measure();
    }).catch((error: unknown) => {
      console.error("The 3D view couldn’t start", error);
      if (!isGone) setState("failed");
    });
    return () => {
      isGone = true;
      observer.disconnect();
      stop();
      stopSaving();
      paint.cancel();
      eye.save();
      painter?.dispose();
      painterRef.current = null;
    };
  }, [session, eye, painterRef, attempt]);

  useEffect(() => {
    if (!isSpinning) return;
    let last = 0;
    let frame = requestAnimationFrame(function turn(now) {
      eye.move(turned(eye.view, last ? -Math.min(100, now - last) * 0.0004 : 0, 0));
      last = now;
      frame = requestAnimationFrame(turn);
    });
    return () => cancelAnimationFrame(frame);
  }, [isSpinning, eye]);
  useEffect(() => {
    const element = box.current!;
    const onWheel = (event: WheelEvent) => {
      if ((event.target as Element).closest("[data-panel]") || !(event.ctrlKey || isEngaged(element))) return;
      event.preventDefault();
      eye.move({ zoom: zoomedTo(eye.view.zoom, Math.exp(-Math.max(-240, Math.min(240, event.deltaY * (event.deltaMode === 1 ? 16 : 1))) * (event.ctrlKey ? 0.01 : 0.0014))) });
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [eye]);

  const placeOf = (event: { clientX: number; clientY: number }) => {
    const { left, top } = box.current!.getBoundingClientRect();
    return { x: event.clientX - left, y: event.clientY - top };
  };
  const slide = (dx: number, dy: number) => {
    const { zoom, pan } = eye.view;
    const k = (2 * sightOf({ ...eye.view, zoom }).half) / Math.max(1, session.size.height);
    eye.move({ pan: [pan[0] + dx * k, pan[1] - dy * k] });
  };
  const onPointerDown = (event: PointerEvent) => {
    if ((event.target as Element).closest("[data-panel]")) return;
    const at = placeOf(event);
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, at);
    start.current = { ...at, isStill: true };
    setIsSpinning(false);
  };
  const onPointerMove = (event: PointerEvent) => {
    const before = pointers.current.get(event.pointerId);
    if (!before) return;
    const at = placeOf(event);
    pointers.current.set(event.pointerId, at);
    if (start.current && Math.hypot(at.x - start.current.x, at.y - start.current.y) > 4) start.current.isStill = false;
    if (start.current?.isStill && pointers.current.size === 1) return;
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()] as [typeof at, typeof at];
      const now = { apart: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const old = gesture.current;
      gesture.current = now;
      if (!old) return;
      slide(now.x - old.x, now.y - old.y);
      if (old.apart > 10 && now.apart > 10) eye.move({ zoom: zoomedTo(eye.view.zoom, now.apart / old.apart) });
      return;
    }
    const [dx, dy] = [at.x - before.x, at.y - before.y];
    if (event.shiftKey || event.buttons & 6) slide(dx, dy);
    else eye.move(turned(eye.view, dx * 0.008, dy * 0.008));
  };
  const onPointerUp = (event: PointerEvent) => {
    if (!pointers.current.delete(event.pointerId)) return;
    gesture.current = null;
    if (!start.current?.isStill || event.type !== "pointerup") return;
    const at = placeOf(event);
    const hit = painterRef.current?.painter.hit(at.x, at.y, eye.view) ?? null;
    setFound(hit);
    session.store.select(hit?.id ?? null);
    if (!hit) return;
    board.setState({ said: `${shortName(session, hit.id)}, ${place3(hit.at, 3)}` });
    if (session.changesOf(`${hit.id}:click`)) session.perform(`${hit.id}:click`);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (undoKeyHere(event, session, blockId)) return event.preventDefault();
    if (event.target !== event.currentTarget) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (way) {
      if (event.shiftKey) slide(way[0]! * 24, way[1]! * 24);
      else eye.move(turned(eye.view, way[0]! * 0.12, way[1]! * 0.12));
    } else if (event.key === "+" || event.key === "=") eye.move({ zoom: zoomedTo(eye.view.zoom, 1.2) });
    else if (event.key === "-") eye.move({ zoom: zoomedTo(eye.view.zoom, 1 / 1.2) });
    else if (event.key === "0" || event.key === "Home") goHome();
    else if (event.key === "Escape") setFound(null);
    else return;
    event.preventDefault();
  };
  const goHome = () => {
    const { turn, tilt, zoom, pan } = DEFAULT_SPACE;
    eye.move({ turn, tilt, zoom, pan });
  };

  return (
    <div ref={box} data-graph role="application" aria-roledescription="3D graph" aria-label="Graph" aria-describedby={describedBy} tabIndex={0} onKeyDown={onKeyDown} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onContextMenu={(event) => event.preventDefault()} onFocus={() => setIsFocused(true)} onBlur={() => setIsFocused(false)} data-testid="graph-plot" className={`absolute inset-0 cursor-grab overflow-hidden select-none focus-visible:-outline-offset-2 active:cursor-grabbing ${isFocused || isEnlarged ? "touch-none" : "touch-pan-y"}`}>
      <canvas ref={over} aria-hidden className="pointer-events-none absolute inset-0 z-1 size-full" />
      {state === "opening" && <p role="status" className="absolute inset-0 grid place-items-center text-muted">Opening the 3D view</p>}
      {state === "failed" && (
        <div data-panel className="absolute inset-0 grid place-content-center justify-items-center gap-3 text-center">
          <p className="max-w-xs text-muted">The 3D view couldn’t be shown. This browser may not allow 3D graphics, or may have too many 3D views open.</p>
          <Button onClick={() => {
            setState("opening");
            setAttempt((n) => n + 1);
          }}>Try again</Button>
        </div>
      )}
      <div data-panel className="contents cursor-default [&>div]:z-2">
        <GraphTools id={blockId} canEdit={false} onZoomIn={() => eye.move({ zoom: zoomedTo(eye.view.zoom, 1.3) })} onZoomOut={() => eye.move({ zoom: zoomedTo(eye.view.zoom, 1 / 1.3) })} onReset={goHome} />
      </div>
      <div data-panel className="elevated absolute top-2 right-11 z-2 flex cursor-default rounded border border-line bg-canvas/95">
        <IconButton label={isSpinning ? "Stop turning" : "Turn slowly"} aria-pressed={isSpinning} onClick={() => setIsSpinning(!isSpinning)} className={isSpinning ? "bg-panel-strong text-ink" : ""}><Orbit size={15} /></IconButton>
        <IconButton label={isFlat ? "Use perspective" : "Remove perspective"} aria-pressed={isFlat} onClick={() => {
          eye.move({ isFlat: !isFlat });
          setIsFlat(!isFlat);
        }}>{isFlat ? <Square size={14} /> : <Box size={15} />}</IconButton>
      </div>
      <div data-panel role="group" aria-label="Look from" className="absolute right-12 bottom-3 z-2 flex cursor-default gap-1">
        {PRESETS.map(({ name, turn, tilt }) => <button key={name} type="button" className="chip bg-canvas" onClick={() => eye.move({ turn, tilt, pan: [0, 0] })}>{name}</button>)}
      </div>
      {found && (
        <div data-panel className="absolute bottom-3 left-3 z-2 flex cursor-default items-center gap-3 elevated rounded-md border border-line bg-canvas py-1 pr-1 pl-3 shadow-pop">
          <span className="text-muted">{shortName(session, found.id)}</span>
          <span className="font-medium tabular-nums">{place3(found.at, 4)}</span>
          <button type="button" className="chip" onClick={() => {
            session.store.select(session.addLine(pointText3(found.at), null, { color: "graphite", hasLabel: true }));
            setFound(null);
          }}><Plus size={13} aria-hidden />Add point</button>
          <IconButton label="Close" onClick={() => setFound(null)}><X size={14} /></IconButton>
        </div>
      )}
    </div>
  );
}
